// 状態と、メッセージを受けて状態を更新する純粋関数。
import { LOBBY_PRUNE_MS, MAX_PLAYERS, MIN_ACTIVE, MIN_PLAYERS, NAME_MAX } from './config'

export type Phase = 'lobby' | 'playing'

/** 共有する値。ホストの値を正とする。rev は更新のたびに増える通し番号 */
export interface Shared {
  hostId: string | null
  phase: Phase
  gameNo: number
  rev: number
  /** ホストが選んだ参加人数 */
  capacity: number
  /** ゲーム開始時の人数。ロビーでは 0 */
  startCount: number
}

export interface Self {
  playerId: string
  name: string
  ready: boolean
  out: boolean
  joinedAt: number
  /** 最後に使った gameNo。他の端末へは送らない */
  usedGameNo: number
}

export interface Player {
  name: string
  ready: boolean
  out: boolean
  joinedAt: number
  peerCount: number
  connected: boolean
  disconnectedAt: number | null
}

/** 採用された発動 */
export interface Adopted {
  gameNo: number
  seq: number
  nonce: number
  activeCount: number
  /** 検証用。画面には出さない。sync で知った場合は null */
  senderId: string | null
  receivedAt: number
  /** 演出の開始時刻(この端末の経過時計) */
  startAt: number
}

export interface State {
  roomCode: string
  self: Self
  shared: Shared
  players: Record<string, Player>
  firedBy: Record<number, string[]>
  lastShuffle: Adopted | null
  lastSeq: number
}

export interface HelloMsg {
  playerId: string
  name: string
  ready: boolean
  out: boolean
  joinedAt: number
  peerCount: number
}
export interface GameMsg {
  hostId: string
  phase: Phase
  gameNo: number
  rev: number
  capacity: number
  startCount: number
}
export interface FireMsg {
  gameNo: number
  seq: number
  nonce: number
  activeCount: number
}
export interface SyncMsg extends FireMsg {
  /** 演出開始からの経過ミリ秒。開始前なら負 */
  elapsed: number
}

// ---- 受信データの検査 ----

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function clipName(name: string): string {
  return Array.from(name.trim()).slice(0, NAME_MAX).join('')
}

export function parseHello(v: unknown): HelloMsg | null {
  if (!isObj(v)) return null
  const { playerId, name, ready, out, joinedAt, peerCount } = v
  if (typeof playerId !== 'string' || playerId.length < 8 || playerId.length > 64) return null
  if (typeof name !== 'string' || typeof ready !== 'boolean' || typeof out !== 'boolean') return null
  if (!isNum(joinedAt) || !isInt(peerCount)) return null
  return { playerId, name: clipName(name) || '?', ready, out, joinedAt, peerCount }
}

export function parseGame(v: unknown): GameMsg | null {
  if (!isObj(v)) return null
  const { hostId, phase, gameNo, rev, capacity, startCount } = v
  if (typeof hostId !== 'string') return null
  if (phase !== 'lobby' && phase !== 'playing') return null
  if (!isInt(gameNo) || !isInt(rev) || gameNo < 0 || rev < 1) return null
  if (!isInt(capacity) || capacity < MIN_PLAYERS || capacity > MAX_PLAYERS) return null
  if (!isInt(startCount) || startCount < 0 || startCount > MAX_PLAYERS) return null
  return { hostId, phase, gameNo, rev, capacity, startCount }
}

export function parseFire(v: unknown): FireMsg | null {
  if (!isObj(v)) return null
  const { gameNo, seq, nonce, activeCount } = v
  if (!isInt(gameNo) || !isInt(seq) || !isInt(nonce) || !isInt(activeCount)) return null
  if (nonce < 0 || nonce > 0xffffffff || seq < 1) return null
  return { gameNo, seq, nonce, activeCount }
}

export function parseSync(v: unknown): SyncMsg | null {
  const fire = parseFire(v)
  if (!fire || !isObj(v) || !isNum(v.elapsed)) return null
  return { ...fire, elapsed: v.elapsed }
}

// ---- 状態の作成と更新 ----

export function createState(
  roomCode: string,
  self: Self,
  shared?: Shared,
  lastSeq = 0,
): State {
  return {
    roomCode,
    self,
    // ホストから game が届くまでは、人数を最大として扱う
    shared: shared ?? { hostId: null, phase: 'lobby', gameNo: 0, rev: 0, capacity: MAX_PLAYERS, startCount: 0 },
    players: {},
    firedBy: {},
    lastShuffle: null,
    lastSeq,
  }
}

export function selfHello(state: State): HelloMsg {
  const { playerId, name, ready, out, joinedAt } = state.self
  return { playerId, name, ready, out, joinedAt, peerCount: connectedCount(state) }
}

export function applyHello(state: State, msg: HelloMsg): State {
  if (msg.playerId === state.self.playerId) return state
  const player: Player = {
    name: msg.name,
    ready: msg.ready,
    out: msg.out,
    joinedAt: msg.joinedAt,
    peerCount: msg.peerCount,
    connected: true,
    disconnectedAt: null,
  }
  return { ...state, players: { ...state.players, [msg.playerId]: player } }
}

export function setDisconnected(state: State, playerId: string, now: number): State {
  const p = state.players[playerId]
  if (!p || !p.connected) return state
  return {
    ...state,
    players: { ...state.players, [playerId]: { ...p, connected: false, disconnectedAt: now } },
  }
}

function resetForNewGame(state: State): State {
  const players: Record<string, Player> = {}
  for (const [id, p] of Object.entries(state.players)) players[id] = { ...p, out: false }
  return { ...state, self: { ...state.self, out: false }, players }
}

/**
 * game メッセージを反映する。送り主がそのホスト本人で、手元より新しいものだけ受け入れる。
 * 同じ rev で2人がホストを名乗った場合は、hostId の小さい方に全端末がそろえる。
 */
export function applyGame(state: State, msg: GameMsg, senderId: string): State {
  if (senderId !== msg.hostId) return state
  const cur = state.shared
  const newer =
    msg.rev > cur.rev || (msg.rev === cur.rev && cur.hostId !== null && msg.hostId < cur.hostId)
  if (!newer) return state
  const next: State = {
    ...state,
    shared: {
      hostId: msg.hostId,
      phase: msg.phase,
      gameNo: msg.gameNo,
      rev: msg.rev,
      capacity: msg.capacity,
      startCount: msg.startCount,
    },
  }
  return msg.gameNo !== cur.gameNo ? resetForNewGame(next) : next
}

/** ホスト自身が共有の値を変える */
export function hostUpdate(
  state: State,
  patch: Partial<Pick<Shared, 'phase' | 'gameNo' | 'capacity' | 'startCount'>>,
): State {
  const cur = state.shared
  const next: State = {
    ...state,
    shared: { ...cur, ...patch, hostId: state.self.playerId, rev: cur.rev + 1 },
  }
  return next.shared.gameNo !== cur.gameNo ? resetForNewGame(next) : next
}

export function gameMsg(state: State): GameMsg | null {
  const { hostId, phase, gameNo, rev, capacity, startCount } = state.shared
  return hostId === null ? null : { hostId, phase, gameNo, rev, capacity, startCount }
}

export function isHost(state: State): boolean {
  return state.shared.hostId === state.self.playerId
}

/** 自分と直接つながっている参加者の数 */
export function connectedCount(state: State): number {
  return Object.values(state.players).filter((p) => p.connected).length
}

export function playerCount(state: State): number {
  return Object.keys(state.players).length + 1
}

/** まだ手札を持っている人数 */
export function activeCount(state: State): number {
  return (state.self.out ? 0 : 1) + Object.values(state.players).filter((p) => !p.out).length
}

/** 発動できる残り人数の下限。2人で始めたゲームだけは残り2人でも発動できる */
export function minActive(state: State): number {
  return state.shared.startCount === 2 ? 2 : MIN_ACTIVE
}

/** ホストが選べる人数の下限(参加済みの人数より少なくはできない) */
export function minCapacity(state: State): number {
  return Math.max(MIN_PLAYERS, playerCount(state))
}

/** 自分が参加者全員とつながっているか */
export function allConnected(state: State): boolean {
  return Object.values(state.players).every((p) => p.connected)
}

/** 全員が互いに直接つながっているか(各端末が報告する接続数が人数−1か) */
export function meshComplete(state: State): boolean {
  const need = playerCount(state) - 1
  return allConnected(state) && Object.values(state.players).every((p) => p.peerCount >= need)
}

export type StartBlock = 'need-players' | 'too-many' | 'disconnected' | 'not-ready' | 'mesh' | null

/** ゲームを開始できない理由。開始できるなら null (F-07)。人数は選んだ人数ちょうどが条件 */
export function startBlock(state: State): StartBlock {
  const n = playerCount(state)
  if (n < state.shared.capacity) return 'need-players'
  if (n > state.shared.capacity) return 'too-many'
  if (!allConnected(state)) return 'disconnected'
  if (!state.self.ready || !Object.values(state.players).every((p) => p.ready)) return 'not-ready'
  if (!meshComplete(state)) return 'mesh'
  return null
}

/** つながっている人(自分を含む)のうち、参加順が最も早い人 (F-42) */
export function pickSuccessor(state: State): string {
  const list: Array<[number, string]> = [[state.self.joinedAt, state.self.playerId]]
  for (const [id, p] of Object.entries(state.players)) {
    if (p.connected) list.push([p.joinedAt, id])
  }
  list.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
  return list[0][1]
}

/** 自分より先に参加した人が、選ばれた人数ぶんいるか(超えた人は自分から抜ける) */
export function isOverCapacity(state: State): boolean {
  const me: [number, string] = [state.self.joinedAt, state.self.playerId]
  const earlier = Object.entries(state.players).filter(
    ([id, p]) => p.connected && (p.joinedAt < me[0] || (p.joinedAt === me[0] && id < me[1])),
  )
  return earlier.length >= state.shared.capacity
}

/**
 * 届いた hello が、選ばれた人数を超えて来た人のものか。
 * つながっている人だけで人数が埋まっていて、その全員より後から来た知らない人なら true。
 * (その人は自分から抜けるので、一覧には入れない)
 */
export function isExtraPlayer(state: State, msg: HelloMsg): boolean {
  if (msg.playerId === state.self.playerId || state.players[msg.playerId]) return false
  const present: Array<[number, string]> = [[state.self.joinedAt, state.self.playerId]]
  for (const [id, p] of Object.entries(state.players)) if (p.connected) present.push([p.joinedAt, id])
  if (present.length < state.shared.capacity) return false
  return present.every(([at, id]) => at < msg.joinedAt || (at === msg.joinedAt && id < msg.playerId))
}

/** ロビーで切断したまま戻らない人を一覧から外す */
export function pruneLobby(state: State, now: number): State {
  if (state.shared.phase !== 'lobby') return state
  const entries = Object.entries(state.players)
  const kept = entries.filter(
    ([, p]) => p.connected || p.disconnectedAt === null || now - p.disconnectedAt < LOBBY_PRUNE_MS,
  )
  return kept.length === entries.length ? state : { ...state, players: Object.fromEntries(kept) }
}
