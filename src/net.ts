// Trystero の包み。入室、送受信、接続の監視。通信に関わるコードはこのファイルだけに置く。
//
// 引き合わせ方式を替えるときは、下の import の読み込み元だけを差し替える。
//   Nostr(既定):  'trystero'
//   MQTT:         npm i @trystero-p2p/mqtt     → '@trystero-p2p/mqtt'
//   BitTorrent:   npm i @trystero-p2p/torrent  → '@trystero-p2p/torrent'
import { joinRoom, type JsonValue, type MessageAction, type Room } from 'trystero'
import { APP_ID, PING_INTERVAL_MS } from './config'

export const MSG_TYPES = ['hello', 'game', 'fire', 'sync'] as const
export type MsgType = (typeof MSG_TYPES)[number]

export interface NetHandlers {
  onPeerJoin(peerId: string): void
  onPeerLeave(peerId: string): void
  onMessage(type: MsgType, data: unknown, peerId: string): void
  onError(code: string): void
}

export interface Net {
  /** target を省くと全員へ送る */
  send(type: MsgType, data: object, target?: string): void
  peerIds(): string[]
  /** 相手がいるはずなのに誰ともつながらないとき、入り直すかどうか */
  setExpectPeers(expect: boolean): void
  leave(): Promise<void>
}

const PING_TIMEOUT_MS = 4000
const REJOIN_AFTER_ALONE_MS = 15000
const REJOIN_MIN_INTERVAL_MS = 30000

export function connect(roomCode: string, handlers: NetHandlers): Net {
  let room: Room
  let actions: Record<MsgType, MessageAction<JsonValue>>
  const alive = new Set<string>()
  const fails = new Map<string, number>()
  let closed = false
  let expectPeers = false
  let openedAt = 0
  let aloneSince: number | null = null

  const markAlive = (peerId: string) => {
    fails.set(peerId, 0)
    if (alive.has(peerId)) return
    alive.add(peerId)
    handlers.onPeerJoin(peerId)
  }
  const markDead = (peerId: string) => {
    fails.delete(peerId)
    if (!alive.delete(peerId)) return
    handlers.onPeerLeave(peerId)
  }

  function open() {
    openedAt = performance.now()
    aloneSince = null
    // ルームコードを password にも渡し、引き合わせの情報を暗号化する。
    // 参加者の識別は自前の playerId で行うので、Trystero 側の ID は使い捨てにする。
    const r = joinRoom({ appId: APP_ID, password: roomCode, identity: 'none' }, roomCode)
    room = r
    const made = {} as Record<MsgType, MessageAction<JsonValue>>
    for (const type of MSG_TYPES) {
      const action = r.makeAction<JsonValue>(type)
      action.onMessage((data, { peerId }) => {
        if (r !== room || closed) return
        markAlive(peerId)
        handlers.onMessage(type, data, peerId)
      })
      made[type] = action
    }
    actions = made
    r.onPeerJoin(({ peerId }) => {
      if (r === room && !closed) markAlive(peerId)
    })
    r.onPeerLeave(({ peerId }) => {
      if (r === room && !closed) markDead(peerId)
    })
    r.onError((err) => {
      if (r === room && !closed) handlers.onError(err.code)
    })
  }

  async function reopen() {
    const old = room
    for (const id of [...alive]) markDead(id)
    try {
      await old.leave()
    } catch {
      // 抜けるのに失敗しても入り直す
    }
    if (!closed) open()
  }

  const pingOnce = (r: Room, peerId: string) =>
    Promise.race([
      r.ping(peerId).then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PING_TIMEOUT_MS)),
    ]).catch(() => false)

  // 相手ごとの生存確認。2回続けて返事がなければ切断とみなす
  const timer = setInterval(() => {
    if (closed) return
    const r = room
    const present = new Set(Object.keys(r.getPeers()))
    for (const id of [...alive]) if (!present.has(id)) markDead(id)
    for (const id of present) {
      void pingOnce(r, id).then((ok) => {
        if (r !== room || closed) return
        if (ok) return markAlive(id)
        const n = (fails.get(id) ?? 0) + 1
        fails.set(id, n)
        if (n >= 2) markDead(id)
      })
    }

    // 誰ともつながらない状態が続いたら、ルームに入り直す
    const now = performance.now()
    if (alive.size > 0 || !expectPeers) {
      aloneSince = null
    } else {
      aloneSince ??= now
      if (now - aloneSince > REJOIN_AFTER_ALONE_MS && now - openedAt > REJOIN_MIN_INTERVAL_MS) {
        void reopen()
      }
    }
  }, PING_INTERVAL_MS)

  // 機内モードなどから戻ったら入り直す
  const onOnline = () => {
    if (!closed && performance.now() - openedAt > 3000) void reopen()
  }
  window.addEventListener('online', onOnline)

  open()

  return {
    send(type, data, target) {
      if (closed) return
      actions[type].send(data as JsonValue, target ? { target } : undefined).catch(() => {})
    },
    peerIds: () => [...alive],
    setExpectPeers(expect) {
      expectPeers = expect
    },
    async leave() {
      closed = true
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
      try {
        await room.leave()
      } catch {
        // 何もしない
      }
    },
  }
}
