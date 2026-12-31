import { describe, expect, it } from 'vitest'
import {
  activeCount,
  applyGame,
  applyHello,
  createState,
  hostUpdate,
  isOverCapacity,
  meshComplete,
  parseFire,
  parseHello,
  pickSuccessor,
  pruneLobby,
  setDisconnected,
  startBlock,
  type State,
} from '../src/state'
import { ids, playing, setOut } from './helpers'

function lobby(n: number, me = 0): State {
  const s = playing(n, me)
  return { ...s, shared: { ...s.shared, phase: 'lobby', gameNo: 0, rev: 1 } }
}

describe('hello', () => {
  it('参加者を追加・更新する。自分の hello は無視する', () => {
    let s = createState('ABC234', {
      playerId: ids[0], name: 'A', ready: false, out: false, joinedAt: 1, usedGameNo: 0,
    })
    s = applyHello(s, { playerId: ids[1], name: 'B', ready: false, out: false, joinedAt: 2, peerCount: 1 })
    s = applyHello(s, { playerId: ids[1], name: 'B', ready: true, out: false, joinedAt: 2, peerCount: 1 })
    s = applyHello(s, { playerId: ids[0], name: 'X', ready: true, out: false, joinedAt: 2, peerCount: 1 })
    expect(Object.keys(s.players)).toEqual([ids[1]])
    expect(s.players[ids[1]].ready).toBe(true)
  })
  it('名前は8文字までに切る。形式が違うものは捨てる', () => {
    const ok = parseHello({ playerId: ids[1], name: 'あいうえおかきくけこ', ready: true, out: false, joinedAt: 1, peerCount: 0 })
    expect(ok?.name).toBe('あいうえおかきく')
    expect(parseHello({ playerId: ids[1], name: 'B' })).toBeNull()
    expect(parseFire({ gameNo: 1, seq: 1, nonce: -1, activeCount: 3 })).toBeNull()
  })
})

describe('ゲーム開始の条件 (F-07)', () => {
  it('3人以上・全員準備OK・全員が互いにつながっているときだけ開始できる', () => {
    expect(startBlock(lobby(2))).toBe('need-players')
    expect(startBlock(lobby(3))).toBeNull()
    expect(startBlock(lobby(6))).toBeNull()
  })
  it('準備がまだの人がいると開始できない', () => {
    const s = lobby(3)
    const p = s.players[ids[1]]
    expect(startBlock({ ...s, players: { ...s.players, [ids[1]]: { ...p, ready: false } } })).toBe('not-ready')
    expect(startBlock({ ...s, self: { ...s.self, ready: false } })).toBe('not-ready')
  })
  it('誰かの接続数が足りないと開始できない', () => {
    const s = lobby(4)
    const p = s.players[ids[2]]
    const partial = { ...s, players: { ...s.players, [ids[2]]: { ...p, peerCount: 2 } } }
    expect(meshComplete(partial)).toBe(false)
    expect(startBlock(partial)).toBe('mesh')
    expect(startBlock(setDisconnected(s, ids[2], 0))).toBe('disconnected')
  })
})

describe('game メッセージ', () => {
  it('ホスト本人からの新しい値だけ受け入れる', () => {
    const s = lobby(3, 1)
    const started = applyGame(s, { hostId: ids[0], phase: 'playing', gameNo: 1, rev: 2 }, ids[0])
    expect(started.shared.phase).toBe('playing')
    // ホスト以外が送ったもの、古いものは無視
    expect(applyGame(s, { hostId: ids[0], phase: 'playing', gameNo: 1, rev: 2 }, ids[2])).toBe(s)
    expect(applyGame(started, { hostId: ids[0], phase: 'lobby', gameNo: 1, rev: 1 }, ids[0])).toBe(started)
  })
  it('次のゲームで全員のあがり状態が消える', () => {
    let s = setOut(setOut(playing(4, 1), ids[1]), ids[2])
    expect(activeCount(s)).toBe(2)
    s = applyGame(s, { hostId: ids[0], phase: 'playing', gameNo: 2, rev: 3 }, ids[0])
    expect(activeCount(s)).toBe(4)
    expect(s.self.out).toBe(false)
  })
  it('ホストが値を変えると rev が増える', () => {
    const s = hostUpdate(setOut(playing(3, 0), ids[0]), { gameNo: 2 })
    expect(s.shared).toEqual({ hostId: ids[0], phase: 'playing', gameNo: 2, rev: 3 })
    expect(s.self.out).toBe(false)
  })
  it('同じ rev で2人がホストを名乗ったら、どの受信順でも同じ人にそろう', () => {
    const s = playing(4, 3)
    const a = { hostId: ids[1], phase: 'playing' as const, gameNo: 1, rev: 3 }
    const b = { hostId: ids[2], phase: 'playing' as const, gameNo: 1, rev: 3 }
    expect(applyGame(applyGame(s, a, ids[1]), b, ids[2]).shared.hostId).toBe(ids[1])
    expect(applyGame(applyGame(s, b, ids[2]), a, ids[1]).shared.hostId).toBe(ids[1])
  })
})

describe('ホスト引き継ぎと定員', () => {
  it('つながっている人のうち参加順が最も早い人が引き継ぐ (F-42)', () => {
    const s = setDisconnected(playing(4, 2), ids[0], 0)
    expect(pickSuccessor(s)).toBe(ids[1])
    expect(pickSuccessor(setDisconnected(s, ids[1], 0))).toBe(ids[2])
  })
  it('7人目は定員オーバーになる', () => {
    let s = lobby(6, 0)
    expect(isOverCapacity(s)).toBe(false)
    s = createState('ABC234', {
      playerId: 'p-zzzzzzzz', name: 'Z', ready: false, out: false, joinedAt: 9999, usedGameNo: 0,
    })
    for (let i = 0; i < 6; i++) {
      s = applyHello(s, { playerId: ids[i], name: 'P', ready: true, out: false, joinedAt: 1000 + i, peerCount: 5 })
    }
    expect(isOverCapacity(s)).toBe(true)
  })
  it('ロビーで切断したままの人は一覧から外れる。ゲーム中は残す', () => {
    const s = setDisconnected(lobby(3), ids[1], 1000)
    expect(Object.keys(pruneLobby(s, 20000).players)).toHaveLength(2)
    expect(Object.keys(pruneLobby(s, 40000).players)).toHaveLength(1)
    const p = setDisconnected(playing(3), ids[1], 1000)
    expect(pruneLobby(p, 40000)).toBe(p)
  })
})
