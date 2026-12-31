// 発動条件の判定、fire の検証、同時押しの解決。すべて純粋関数。
import {
  COLLISION_WINDOW_MS,
  COOLDOWN_MS,
  COOLDOWN_VERIFY_MS,
  FIRE_DELAY_MS,
  SHOW_TOTAL_MS,
} from './config'
import { activeCount, allConnected, minActive, type FireMsg, type State, type SyncMsg } from './state'

/** 自分が今、発動できるか (F-12) */
export function canFire(state: State, now: number): boolean {
  const { shared, self, lastShuffle, firedBy } = state
  if (shared.phase !== 'playing') return false // (a)
  if (self.usedGameNo === shared.gameNo) return false // (b)
  if (firedBy[shared.gameNo]?.includes(self.playerId)) return false
  if (self.out) return false // (c)
  if (activeCount(state) < minActive(state)) return false // (d)
  if (lastShuffle && now - lastShuffle.receivedAt < COOLDOWN_MS) return false // (e)
  if (!allConnected(state)) return false // (f)
  return true
}

export function makeFire(state: State, nonce: number): FireMsg {
  return {
    gameNo: state.shared.gameNo,
    seq: state.lastSeq + 1,
    nonce: nonce >>> 0,
    activeCount: activeCount(state),
  }
}

function withFired(firedBy: Record<number, string[]>, gameNo: number, add: string, remove?: string | null) {
  const list = (firedBy[gameNo] ?? []).filter((id) => id !== remove && id !== add)
  return { ...firedBy, [gameNo]: [...list, add] }
}

/**
 * fire を受け取る(自分が押した分も同じ関数を通す)。
 * 検証 (F-17) に通れば演出を予約し、同時押し (F-14) なら nonce の小さい方を残す。
 * 無視する場合は同じ state をそのまま返す。
 */
export function receiveFire(state: State, fire: FireMsg, senderId: string, now: number): State {
  const { shared, self, players, lastShuffle: last } = state
  if (shared.phase !== 'playing' || fire.gameNo !== shared.gameNo) return state
  const min = minActive(state)
  if (fire.activeCount < min || activeCount(state) < min) return state

  const sender = senderId === self.playerId ? self : players[senderId]
  if (!sender || sender.out) return state
  if (state.firedBy[fire.gameNo]?.includes(senderId)) return state

  // 予約から一定時間内に届いた別の人の fire は「同時押し」として比べる。
  // seq が食い違っていても比べる(片方の端末の seq が古い場合に全端末で結果をそろえるため)
  const competing =
    last !== null &&
    last.senderId !== null &&
    last.senderId !== senderId &&
    last.gameNo === fire.gameNo &&
    now - last.receivedAt <= COLLISION_WINDOW_MS

  if (competing) {
    const wins =
      fire.nonce < last.nonce || (fire.nonce === last.nonce && senderId < last.senderId!)
    if (!wins) return state
    // 開始時刻は先に予約したものを保つ
    return {
      ...state,
      lastShuffle: { ...fire, senderId, receivedAt: last.receivedAt, startAt: last.startAt },
      firedBy: withFired(state.firedBy, fire.gameNo, senderId, last.senderId),
      lastSeq: Math.max(state.lastSeq, fire.seq),
    }
  }

  if (last && now - last.receivedAt < COOLDOWN_VERIFY_MS) return state

  return {
    ...state,
    lastShuffle: { ...fire, senderId, receivedAt: now, startAt: now + FIRE_DELAY_MS },
    firedBy: withFired(state.firedBy, fire.gameNo, senderId),
    lastSeq: Math.max(state.lastSeq, fire.seq),
  }
}

/** 押した端末が、送信の少しあとに呼ぶ。自分の fire が採用されていれば使用済みにする */
export function confirmUsed(state: State, fire: FireMsg): State {
  const last = state.lastShuffle
  const mine =
    last !== null &&
    last.senderId === state.self.playerId &&
    last.gameNo === fire.gameNo &&
    last.seq === fire.seq &&
    last.nonce === fire.nonce
  if (!mine) return state
  return { ...state, self: { ...state.self, usedGameNo: fire.gameNo } }
}

/** 演出の途中でつながった相手から届く sync を反映する (F-24) */
export function applySync(state: State, sync: SyncMsg, now: number): State {
  if (sync.elapsed >= SHOW_TOTAL_MS) return state
  const startAt = now - sync.elapsed
  const last = state.lastShuffle
  if (last) {
    const same = last.gameNo === sync.gameNo && last.seq === sync.seq && last.nonce === sync.nonce
    // 手元と同じか、手元より古い発動なら何もしない
    if (same || startAt <= last.startAt + COLLISION_WINDOW_MS) return state
  }
  const { gameNo, seq, nonce, activeCount: count } = sync
  return {
    ...state,
    lastShuffle: {
      gameNo,
      seq,
      nonce,
      activeCount: count,
      senderId: null,
      receivedAt: startAt - FIRE_DELAY_MS,
      startAt,
    },
    lastSeq: Math.max(state.lastSeq, seq),
  }
}

export function syncMsg(state: State, now: number): SyncMsg | null {
  const last = state.lastShuffle
  if (!last || last.gameNo !== state.shared.gameNo || now >= last.startAt + SHOW_TOTAL_MS) return null
  const { gameNo, seq, nonce, activeCount: count } = last
  return { gameNo, seq, nonce, activeCount: count, elapsed: Math.round(now - last.startAt) }
}

/** 演出開始からの経過ミリ秒。演出中でなければ null */
export function showElapsed(state: State, now: number): number | null {
  const last = state.lastShuffle
  // 次のゲームに移ったら、前のゲームの演出は打ち切る
  if (!last || last.gameNo !== state.shared.gameNo) return null
  const elapsed = now - last.startAt
  return elapsed >= 0 && elapsed < SHOW_TOTAL_MS ? elapsed : null
}
