// 作成・参加・あがり・次のゲーム・ホスト引き継ぎ。通信と状態をつなぐ。
import {
  COLLISION_WINDOW_MS,
  DEFAULT_CAPACITY,
  HOST_TIMEOUT_MS,
  MAX_PLAYERS,
  MESH_WARNING_MS,
  NEW_GAME_NOTICE_MS,
  REJOIN_EMPTY_MS,
  RESEND_INTERVAL_MS,
} from './config'
import { connect, type MsgType, type Net } from './net'
import { people, rb } from './ruby'
import { applySync, canFire, confirmUsed, makeFire, receiveFire, syncMsg } from './shuffle'
import {
  applyGame,
  applyHello,
  clipName,
  createState,
  gameMsg,
  hostUpdate,
  isExtraPlayer,
  isHost,
  isOverCapacity,
  meshComplete,
  minCapacity,
  parseFire,
  parseGame,
  parseHello,
  parseSync,
  pickSuccessor,
  playerCount,
  pruneLobby,
  selfHello,
  setDisconnected,
  startBlock,
  type State,
} from './state'
import { rejoinable, save, type Saved } from './storage'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // I O 0 1 は紛らわしいので使わない

export function newRoomCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(r, (x) => CODE_CHARS[x % CODE_CHARS.length]).join('')
}

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

const now = () => performance.now()

/** 送った fire が戻ってくるのを待つ時間 */
const FIRE_ECHO_WAIT_MS = 3000

export class RoomController {
  state: State
  /** 直近の通信エラーの種類(ロビーに小さく出す) */
  netError: string | null = null
  /** ルームから外れた理由(ふりがな付きの HTML)。入っている間は null */
  closedReason: string | null = null
  /** ホストが閉じた、または戻ったらだれもいなかったために外れたとき true */
  roomGone = false

  private net: Net
  private peerToPlayer = new Map<string, string>()
  private listeners = new Set<() => void>()
  private lastHello = ''
  private hostAbsentSince: number | null = null
  private troubleSince: number | null = null
  private newGameAt: number | null = null
  private fireSentAt: number | null = null
  private lastResendAt = 0
  /** 抜けたルームに戻ってきて、まだだれとも会えていない間 true */
  private rejoining: boolean
  private emptySince: number | null = null
  private timer: ReturnType<typeof setInterval>

  constructor(
    private saved: Saved,
    roomCode: string,
    asHost: boolean,
    capacity = DEFAULT_CAPACITY,
  ) {
    const session = saved.session?.roomCode === roomCode ? saved.session : null
    const left = rejoinable(saved)
    const old = session ?? (left?.roomCode === roomCode ? left : null)
    this.rejoining = !session && old !== null
    saved.left = null
    const playerId = saved.playerId
    this.state = createState(
      roomCode,
      {
        playerId,
        name: clipName(saved.name) || 'ななし',
        // 音を鳴らすには画面のタップが要るので、ロビーでは読み込みのたびに押し直してもらう
        ready: old?.shared.phase === 'playing',
        out: old?.out ?? false,
        // 自分で抜けた人は最後尾に並び直す。空いた席にほかの人が入っていたら、その人を優先する
        joinedAt: session?.joinedAt ?? Date.now(),
        usedGameNo: old?.usedGameNo ?? 0,
      },
      old
        ? // 古い版で保存した値には人数がないので補う
          { ...old.shared, capacity: old.shared.capacity ?? MAX_PLAYERS, startCount: old.shared.startCount ?? 0 }
        : asHost
          ? { hostId: playerId, phase: 'lobby', gameNo: 0, rev: 1, capacity, startCount: 0 }
          : undefined,
      old?.lastSeq ?? 0,
    )
    this.persist()

    this.net = connect(roomCode, {
      onPeerJoin: (peerId) => this.onPeerJoin(peerId),
      onPeerLeave: (peerId) => this.onPeerLeave(peerId),
      onMessage: (type, data, peerId) => this.onMessage(type, data, peerId),
      onError: (code) => {
        this.netError = code || null
        this.emit()
      },
    })
    this.timer = setInterval(() => this.housekeeping(), 1000)
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  get isHost(): boolean {
    return isHost(this.state)
  }

  /** 新しいゲームが始まった直後か(全員の画面に同じお知らせを出す) */
  get showNewGame(): boolean {
    return this.newGameAt !== null && now() - this.newGameAt < NEW_GAME_NOTICE_MS
  }

  /** つながらない状態が30秒続いているか (F-05) */
  get showWifiHelp(): boolean {
    return this.troubleSince !== null && now() - this.troubleSince > MESH_WARNING_MS
  }

  // ---- 操作 ----

  setReady(ready: boolean) {
    this.update({ ...this.state, self: { ...this.state.self, ready } })
  }

  setOut(out: boolean) {
    if (this.state.shared.phase !== 'playing') return
    this.update({ ...this.state, self: { ...this.state.self, out } })
  }

  /** ホストがロビーで参加人数を選び直す。参加済みの人数より少なくはできない */
  setCapacity(capacity: number) {
    const s = this.state
    if (!this.isHost || s.shared.phase !== 'lobby' || capacity === s.shared.capacity) return
    if (!Number.isInteger(capacity) || capacity < minCapacity(s) || capacity > MAX_PLAYERS) return
    this.hostSet({ capacity })
  }

  startGame() {
    if (!this.isHost || startBlock(this.state) !== null) return
    this.beginGame()
  }

  nextGame() {
    if (!this.isHost) return
    this.beginGame()
  }

  backToLobby() {
    if (!this.isHost) return
    this.hostSet({ phase: 'lobby', startCount: 0 })
  }

  private beginGame() {
    this.hostSet({
      phase: 'playing',
      gameNo: this.state.shared.gameNo + 1,
      startCount: playerCount(this.state),
    })
  }

  /** 長押しが成立したときに呼ぶ。条件を満たさなければ黙って何もしない (F-13) */
  press() {
    const t = now()
    if (!canFire(this.state, t) || !this.net.online()) return
    // 送った fire が中継から戻るまでは、重ねて送らない
    if (this.fireSentAt !== null && t - this.fireSentAt < FIRE_ECHO_WAIT_MS) return
    this.fireSentAt = t
    const nonce = crypto.getRandomValues(new Uint32Array(1))[0]
    // ここでは予約しない。中継から戻ってきた自分の fire を、他の端末と同じように受信して予約する。
    // こうすると、押した端末だけ演出が早く始まることがない
    this.net.send('fire', makeFire(this.state, nonce))
  }

  /** 「ルームを出る」。ホストが押したときは、ほかの全員にも出てもらう */
  exit() {
    const host = this.isHost
    if (host) this.net.send('close', {})
    void this.leave('', !host)
  }

  /** canReturn が true なら、あとで戻れるように記録を残す */
  async leave(reason = '', canReturn = false) {
    this.closedReason = reason
    clearInterval(this.timer)
    const { session } = this.saved
    this.saved.left = canReturn && session ? { ...session, leftAt: Date.now() } : null
    this.saved.session = null
    save(this.saved)
    await this.net.leave()
    this.emit()
  }

  /** ページを離れずに接続だけ閉じる(保存した参加情報は残す) */
  dispose() {
    clearInterval(this.timer)
    void this.net.leave()
  }

  // ---- 通信 ----

  private onPeerJoin(peerId: string) {
    this.net.send('hello', selfHello(this.state), peerId)
    const game = this.isHost ? gameMsg(this.state) : null
    if (game) this.net.send('game', game, peerId)
    const sync = syncMsg(this.state, now())
    if (sync) this.net.send('sync', sync, peerId)
  }

  private onPeerLeave(peerId: string) {
    const playerId = this.peerToPlayer.get(peerId)
    this.peerToPlayer.delete(peerId)
    if (!playerId) return
    // 読み込み直した人は新しい接続で戻ってくる。古い接続が消えただけなら切断にしない
    if ([...this.peerToPlayer.values()].includes(playerId)) return
    this.update(setDisconnected(this.state, playerId, now()))
  }

  private onMessage(type: MsgType, data: unknown, peerId: string) {
    if (type === 'hello') {
      const msg = parseHello(data)
      if (!msg || msg.playerId === this.state.self.playerId) return
      // 人数を超えて来た人は一覧に入れない(相手は自分から抜ける)
      if (isExtraPlayer(this.state, msg)) return
      this.peerToPlayer.set(peerId, msg.playerId)
      const next = applyHello(this.state, msg)
      if (this.leaveIfFull(next)) return
      this.update(next)
      return
    }

    // 自分が送った fire が中継から戻ってきた
    if (peerId === this.net.selfId) {
      const msg = type === 'fire' ? parseFire(data) : null
      if (!msg) return
      this.fireSentAt = null
      this.update(receiveFire(this.state, msg, this.state.self.playerId, now()))
      setTimeout(() => this.update(confirmUsed(this.state, msg)), COLLISION_WINDOW_MS)
      return
    }

    const senderId = this.peerToPlayer.get(peerId)
    if (!senderId) return // hello がまだの相手からは受け取らない

    if (type === 'close') {
      // ホスト本人が閉じたときだけ従う。接続が切れただけなら引き継ぎ (F-42) になる
      if (senderId !== this.state.shared.hostId) return
      this.roomGone = true
      void this.leave(rb`ホストがルームを閉《と》じました`)
    } else if (type === 'game') {
      const msg = parseGame(data)
      if (!msg) return
      const next = applyGame(this.state, msg, senderId)
      if (this.leaveIfFull(next)) return
      this.update(next)
    } else if (type === 'fire') {
      const msg = parseFire(data)
      if (msg) this.update(receiveFire(this.state, msg, senderId, now()))
    } else if (type === 'sync') {
      const msg = parseSync(data)
      if (msg) this.update(applySync(this.state, msg, now()))
    }
  }

  // ---- 内部 ----

  /** 選ばれた人数を超えて参加していたら、自分から抜ける */
  private leaveIfFull(next: State): boolean {
    if (!isOverCapacity(next)) return false
    void this.leave(rb`このルームは満員《まんいん》です(${people(next.shared.capacity)}まで)`)
    return true
  }

  private hostSet(patch: Parameters<typeof hostUpdate>[1]) {
    this.update(hostUpdate(this.state, patch))
    const game = gameMsg(this.state)
    if (game) this.net.send('game', game)
  }

  private update(next: State) {
    if (next === this.state) return
    const { phase, gameNo } = next.shared
    if (phase === 'playing' && gameNo !== this.state.shared.gameNo) this.newGameAt = now()
    this.state = next
    this.persist()
    this.broadcastHelloIfChanged()
    this.emit()
  }

  private broadcastHelloIfChanged() {
    const hello = selfHello(this.state)
    const json = JSON.stringify(hello)
    if (json === this.lastHello) return
    this.lastHello = json
    this.net.send('hello', hello)
  }

  private persist() {
    const { roomCode, self, shared, lastSeq } = this.state
    this.saved.name = self.name
    this.saved.session = {
      roomCode,
      joinedAt: self.joinedAt,
      out: self.out,
      usedGameNo: self.usedGameNo,
      lastSeq,
      shared,
    }
    save(this.saved)
  }

  private emit() {
    for (const fn of this.listeners) fn()
  }

  private housekeeping() {
    if (this.closedReason !== null) return
    const t = now()
    const s = this.state

    // 中継は取りこぼすことがあるので、自分の状態を定期的に送り直す。
    // どれも「同じ内容なら何も起きない」メッセージなので、重ねて届いても問題ない
    if (t - this.lastResendAt >= RESEND_INTERVAL_MS && this.net.peerIds().length > 0) {
      this.lastResendAt = t
      this.net.send('hello', selfHello(s))
      const game = this.isHost ? gameMsg(s) : null
      if (game) this.net.send('game', game)
      const sync = syncMsg(s, t)
      if (sync) this.net.send('sync', sync)
    }

    // 戻ったのにだれもいなければ、ルームはもう閉じられている。1人で残らずトップへ戻す
    if (this.rejoining) {
      if (playerCount(s) > 1) this.rejoining = false
      else if (this.net.online()) {
        this.emptySince ??= t
        if (t - this.emptySince > REJOIN_EMPTY_MS) {
          this.roomGone = true
          void this.leave(rb`ルームにだれもいませんでした。もう閉《と》じられたかもしれません`, true)
          return
        }
      }
    }

    // ホストが戻らなければ、参加順が最も早い人が引き継ぐ (F-42)
    const hostId = s.shared.hostId
    const hostHere = hostId === s.self.playerId || (hostId !== null && s.players[hostId]?.connected)
    if (hostId === null || hostHere) {
      this.hostAbsentSince = null
    } else {
      this.hostAbsentSince ??= t
      if (t - this.hostAbsentSince > HOST_TIMEOUT_MS && pickSuccessor(s) === s.self.playerId) {
        this.hostAbsentSince = null
        this.hostSet({})
      }
    }

    // つながらない状態が続いている時間を測る (F-05)
    const alone = playerCount(s) === 1
    const trouble = alone ? !isHost(s) : !meshComplete(s)
    const before = this.showWifiHelp
    this.troubleSince = trouble ? (this.troubleSince ?? t) : null

    const pruned = pruneLobby(this.state, t)
    if (pruned !== this.state) this.update(pruned)
    else if (before !== this.showWifiHelp) this.emit()
  }
}
