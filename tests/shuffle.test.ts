import { describe, expect, it } from 'vitest'
import { SHOW_TOTAL_MS } from '../src/config'
import { applySync, canFire, confirmUsed, makeFire, receiveFire, showElapsed, syncMsg } from '../src/shuffle'
import { hostUpdate, setDisconnected, type FireMsg, type State } from '../src/state'
import { ids, playing, setOut } from './helpers'

const fire = (nonce: number, over: Partial<FireMsg> = {}): FireMsg => ({
  gameNo: 1, seq: 1, nonce, activeCount: 4, ...over,
})

describe('発動できる条件 (F-12)', () => {
  it('条件を全て満たせば押せる', () => {
    expect(canFire(playing(4), 100000)).toBe(true)
  })
  it('ロビー・使用済み・あがり・残り2人・20秒以内・切断中は押せない', () => {
    const s = playing(4)
    expect(canFire({ ...s, shared: { ...s.shared, phase: 'lobby' } }, 0)).toBe(false)
    expect(canFire({ ...s, self: { ...s.self, usedGameNo: 1 } }, 0)).toBe(false)
    expect(canFire(setOut(s, ids[0]), 0)).toBe(false)
    expect(canFire(setOut(setOut(s, ids[1]), ids[2]), 0)).toBe(false)
    expect(canFire(setDisconnected(s, ids[3], 0), 0)).toBe(false)
    const after = receiveFire(s, fire(5), ids[1], 1000)
    expect(canFire(after, 1000 + 19999)).toBe(false)
    expect(canFire(after, 1000 + 20000)).toBe(true)
  })
  it('2人で始めたゲームでは、残り2人でも押せる', () => {
    expect(canFire(playing(2), 0)).toBe(true)
    // 3人以上で始めたゲームは、残り2人で押せなくなる
    expect(canFire(setOut(playing(3), ids[2]), 0)).toBe(false)
    // 2人で始めても、1人あがれば押せない
    expect(canFire(setOut(playing(2), ids[1]), 0)).toBe(false)
  })
  it('次のゲームになれば、また押せる', () => {
    const s = playing(4, 0, 2)
    expect(canFire({ ...s, self: { ...s.self, usedGameNo: 1 } }, 0)).toBe(true)
  })
})

describe('fire の検証 (F-17)', () => {
  it('合格したら受信の3秒後に演出を予約する', () => {
    const s = receiveFire(playing(4), fire(5), ids[1], 1000)
    expect(s.lastShuffle).toMatchObject({ nonce: 5, receivedAt: 1000, startAt: 4000 })
    expect(s.firedBy[1]).toEqual([ids[1]])
    expect(showElapsed(s, 3999)).toBeNull()
    expect(showElapsed(s, 4500)).toBe(500)
    expect(showElapsed(s, 4000 + SHOW_TOTAL_MS)).toBeNull()
  })
  it('使用済みの人の fire は無視する', () => {
    let s = receiveFire(playing(4), fire(5), ids[1], 0)
    const again = receiveFire(s, fire(9, { seq: 2 }), ids[1], 60000)
    expect(again).toBe(s)
    // 別の人なら通る
    s = receiveFire(s, fire(9, { seq: 2 }), ids[2], 60000)
    expect(s.lastShuffle?.nonce).toBe(9)
  })
  it('あがった人の fire は無視する', () => {
    const s = setOut(playing(5), ids[1])
    expect(receiveFire(s, fire(5), ids[1], 0)).toBe(s)
  })
  it('残り2人の fire は無視する', () => {
    const s = setOut(setOut(playing(4), ids[2]), ids[3])
    expect(receiveFire(s, fire(5, { activeCount: 2 }), ids[1], 0)).toBe(s)
    expect(receiveFire(s, fire(5, { activeCount: 3 }), ids[1], 0)).toBe(s)
  })
  it('2人で始めたゲームでは、残り2人の fire を受け入れる', () => {
    const s = receiveFire(playing(2), fire(5, { activeCount: 2 }), ids[1], 1000)
    expect(s.lastShuffle).toMatchObject({ nonce: 5, activeCount: 2, startAt: 4000 })
    // 3人で始めたゲームの残り2人では、同じ fire を無視する
    const three = setOut(playing(3), ids[2])
    expect(receiveFire(three, fire(5, { activeCount: 2 }), ids[1], 1000)).toBe(three)
  })
  it('20秒以内の再発動は無視する', () => {
    const s = receiveFire(playing(4), fire(5), ids[1], 0)
    expect(receiveFire(s, fire(3, { seq: 2 }), ids[2], 10000)).toBe(s)
    expect(receiveFire(s, fire(3, { seq: 2 }), ids[2], 20000).lastShuffle?.nonce).toBe(3)
  })
  it('別のゲーム番号、知らない送り主、ロビー中の fire は無視する', () => {
    const s = playing(4)
    expect(receiveFire(s, fire(5, { gameNo: 2 }), ids[1], 0)).toBe(s)
    expect(receiveFire(s, fire(5), 'p-unknown0', 0)).toBe(s)
    const lobby: State = { ...s, shared: { ...s.shared, phase: 'lobby' } }
    expect(receiveFire(lobby, fire(5), ids[1], 0)).toBe(lobby)
  })
})

describe('同時押し (F-14)', () => {
  it('どの受信順でも nonce の小さい1件が採用される', () => {
    const fires: Array<[FireMsg, string]> = [
      [fire(700), ids[1]],
      [fire(42), ids[2]],
      [fire(9000), ids[3]],
    ]
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
    for (const order of orders) {
      let s = playing(4)
      order.forEach((i, k) => {
        s = receiveFire(s, fires[i][0], fires[i][1], 1000 + k * 100)
      })
      expect(s.lastShuffle).toMatchObject({ nonce: 42, senderId: ids[2] })
      // 開始時刻は最初に予約したもの
      expect(s.lastShuffle?.startAt).toBe(4000)
      // 採用されなかった人は使用済みにならない
      expect(s.firedBy[1]).toEqual([ids[2]])
    }
  })
  it('seq が食い違っていても同じ1件にそろう', () => {
    const a: [FireMsg, string] = [fire(700, { seq: 1 }), ids[1]]
    const b: [FireMsg, string] = [fire(42, { seq: 3 }), ids[2]]
    const ab = receiveFire(receiveFire(playing(4), ...a, 0), ...b, 100)
    const ba = receiveFire(receiveFire(playing(4), ...b, 0), ...a, 100)
    expect(ab.lastShuffle).toMatchObject({ nonce: 42, seq: 3 })
    expect(ba.lastShuffle).toMatchObject({ nonce: 42, seq: 3 })
  })
  it('500ms を過ぎて届いたものは同時押しにならず無視される', () => {
    const s = receiveFire(playing(4), fire(700), ids[1], 0)
    expect(receiveFire(s, fire(42), ids[2], 501)).toBe(s)
  })
  it('押した端末は、採用されたときだけ使用済みになる', () => {
    const mine = makeFire(playing(4), 700)
    expect(mine).toEqual({ gameNo: 1, seq: 1, nonce: 700, activeCount: 4 })
    const won = receiveFire(playing(4), mine, ids[0], 0)
    expect(confirmUsed(won, mine).self.usedGameNo).toBe(1)
    const lost = receiveFire(won, fire(42), ids[2], 200)
    expect(confirmUsed(lost, mine).self.usedGameNo).toBe(0)
    expect(canFire(lost, 30000)).toBe(true)
  })
})

describe('次のゲーム', () => {
  it('前のゲームの演出は打ち切り、途中から来た端末にも送らない', () => {
    const s = receiveFire(playing(4), fire(5), ids[1], 0)
    expect(showElapsed(s, 4000)).toBe(1000)
    const next = hostUpdate(s, { gameNo: 2 })
    expect(showElapsed(next, 4000)).toBeNull()
    expect(syncMsg(next, 4000)).toBeNull()
  })
})

describe('演出途中の復帰 (F-24)', () => {
  it('sync を受けた端末は経過時間に応じた位置から表示する', () => {
    const sender = receiveFire(playing(4, 1), fire(5), ids[2], 0)
    const msg = syncMsg(sender, 3000 + 6200)!
    expect(msg).toMatchObject({ nonce: 5, elapsed: 6200 })
    const joined = applySync(playing(4, 0), msg, 500000)
    expect(showElapsed(joined, 500000)).toBe(6200)
    expect(joined.lastShuffle?.nonce).toBe(5)
  })
  it('手元と同じ発動の sync では開始時刻を変えない。終わった演出は送らない', () => {
    const s = receiveFire(playing(4), fire(5), ids[1], 0)
    expect(applySync(s, { ...fire(5), elapsed: 900 }, 4000)).toBe(s)
    expect(syncMsg(s, 3000 + SHOW_TOTAL_MS)).toBeNull()
  })
})
