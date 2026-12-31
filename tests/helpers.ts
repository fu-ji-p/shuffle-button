import { createState, applyHello, type State } from '../src/state'

export const ids = [
  'p-aaaaaaaa', 'p-bbbbbbbb', 'p-cccccccc', 'p-dddddddd',
  'p-eeeeeeee', 'p-ffffffff', 'p-gggggggg', 'p-hhhhhhhh',
]

/** n 人で始めたゲーム中の、ids[me] の端末から見た状態 */
export function playing(n: number, me = 0, gameNo = 1): State {
  let s = createState(
    'ABC234',
    { playerId: ids[me], name: `P${me}`, ready: true, out: false, joinedAt: 1000 + me, usedGameNo: 0 },
    { hostId: ids[0], phase: 'playing', gameNo, rev: 2, capacity: n, startCount: n },
  )
  for (let i = 0; i < n; i++) {
    if (i === me) continue
    s = applyHello(s, {
      playerId: ids[i],
      name: `P${i}`,
      ready: true,
      out: false,
      joinedAt: 1000 + i,
      peerCount: n - 1,
    })
  }
  return s
}

export function setOut(s: State, id: string): State {
  if (id === s.self.playerId) return { ...s, self: { ...s.self, out: true } }
  return { ...s, players: { ...s.players, [id]: { ...s.players[id], out: true } } }
}
