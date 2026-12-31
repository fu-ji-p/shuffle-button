// 通信の包み。入室、送受信、接続の監視。通信に関わるコードはこのファイルだけに置く。
//
// 方式: 公開の MQTT 中継サーバー(ブローカー)を経由して送る。
//   スマホ同士の直接通信(WebRTC)は、家庭用 Wi-Fi でも通らないことがあったためやめた。
//   中継を通るデータは、ルームコードから作った鍵で暗号化する(AES-GCM)。
//   複数の中継に同時につなぎ、同じメッセージを全部に送って、先に届いた方を使う。
//
// 別の方式(Firebase など)に替えるときは、このファイルの connect() だけを書き換える。
import mqtt, { type MqttClient } from 'mqtt'
import { APP_ID, BROKERS, PEER_TIMEOUT_MS, PING_INTERVAL_MS } from './config'

export const MSG_TYPES = ['hello', 'game', 'fire', 'sync', 'close'] as const
export type MsgType = (typeof MSG_TYPES)[number]

export interface NetHandlers {
  onPeerJoin(peerId: string): void
  onPeerLeave(peerId: string): void
  /** 自分が送った fire は、中継から戻ってきたものが peerId = selfId で届く */
  onMessage(type: MsgType, data: unknown, peerId: string): void
  /** 中継につながらないとき 'relay-failed'、つながったら '' */
  onError(code: string): void
}

export interface Net {
  /** この接続の ID(ページを読み込むたびに変わる) */
  readonly selfId: string
  /** target を省くと全員へ送る */
  send(type: MsgType, data: object, target?: string): void
  peerIds(): string[]
  /** 中継に1つでもつながっているか */
  online(): boolean
  leave(): Promise<void>
}

/** 中継を通る封筒。f=送り主 s=通し番号 k=種類 t=宛先 d=中身 */
interface Envelope {
  f: string
  s: number
  k: MsgType | 'ping' | 'bye'
  t?: string
  d?: unknown
}

const RELAY_FAIL_AFTER_MS = 8000
const enc = new TextEncoder()
const dec = new TextDecoder()

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** ルームコードから、暗号鍵と、中継上の話題名(トピック)を作る */
async function deriveRoom(roomCode: string): Promise<{ key: CryptoKey; topic: string }> {
  const material = await crypto.subtle.importKey('raw', enc.encode(roomCode), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode(`${APP_ID}/key`), iterations: 100_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  // トピックからルームコードが読めないよう、ハッシュにする
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${APP_ID}/topic/${roomCode}`))
  return { key, topic: `${APP_ID}/${hex(new Uint8Array(digest)).slice(0, 32)}` }
}

async function seal(key: CryptoKey, env: Envelope): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(env)))
  const out = new Uint8Array(12 + body.byteLength)
  out.set(iv)
  out.set(new Uint8Array(body), 12)
  return toBase64(out)
}

async function open(key: CryptoKey, text: string): Promise<Envelope | null> {
  try {
    const raw = fromBase64(text)
    const body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12))
    const env = JSON.parse(dec.decode(body)) as Envelope
    return typeof env.f === 'string' && typeof env.s === 'number' && typeof env.k === 'string' ? env : null
  } catch {
    return null // 別のルームや壊れたデータは捨てる
  }
}

export function connect(roomCode: string, handlers: NetHandlers): Net {
  const selfId = hex(crypto.getRandomValues(new Uint8Array(8)))
  const clients: MqttClient[] = []
  const lastHeard = new Map<string, number>() // つながっている相手 → 最後に何か届いた時刻
  const lastSeq = new Map<string, number>() // 送り主 → 受け取り済みの通し番号
  let seq = 0
  let closed = false
  let room: { key: CryptoKey; topic: string } | null = null
  let offlineSince: number | null = performance.now()
  let reportedFail = false
  let lastPingAt = 0
  // 暗号化・復号は非同期なので、順番が入れ替わらないよう1件ずつ処理する
  let sendChain: Promise<unknown> = Promise.resolve()
  let recvChain: Promise<unknown> = Promise.resolve()

  const online = () => clients.some((c) => c.connected)

  const markAlive = (peerId: string) => {
    const known = lastHeard.has(peerId)
    lastHeard.set(peerId, performance.now())
    if (!known) handlers.onPeerJoin(peerId)
  }
  const markDead = (peerId: string) => {
    if (lastHeard.delete(peerId)) handlers.onPeerLeave(peerId)
  }

  function publish(k: Envelope['k'], d?: unknown, t?: string): Promise<unknown> {
    sendChain = sendChain.then(async () => {
      if (!room || closed) return
      const env: Envelope = { f: selfId, s: ++seq, k }
      if (t) env.t = t
      if (d !== undefined) env.d = d
      const text = await seal(room.key, env)
      // つながっている中継にだけ送る(切れている間の分をためて、後から届くのを防ぐ)
      for (const c of clients) {
        if (c.connected) c.publish(room.topic, text, { qos: k === 'ping' ? 0 : 1 })
      }
    }).catch(() => {})
    return sendChain
  }

  async function receive(text: string) {
    if (!room || closed) return
    const env = await open(room.key, text)
    if (!env || closed) return

    // 同じメッセージが複数の中継から届くので、通し番号で1回だけ受け取る
    if (env.s <= (lastSeq.get(env.f) ?? 0)) return
    lastSeq.set(env.f, env.s)

    if (env.f === selfId) {
      // 自分の fire は、中継から戻ってきた時点を「受信」として扱う(全端末で開始時刻をそろえるため)
      if (env.k === 'fire') handlers.onMessage('fire', env.d, selfId)
      return
    }
    if (env.k === 'bye') return markDead(env.f)
    markAlive(env.f)
    if (env.t && env.t !== selfId) return
    if ((MSG_TYPES as readonly string[]).includes(env.k)) {
      handlers.onMessage(env.k as MsgType, env.d, env.f)
    }
  }

  void deriveRoom(roomCode).then((r) => {
    if (closed) return
    room = r
    for (const url of BROKERS) {
      const c = mqtt.connect(url, { keepalive: 20, reconnectPeriod: 2000, connectTimeout: 10_000, clean: true })
      c.on('connect', () => {
        c.subscribe(r.topic, { qos: 1 })
        void publish('ping')
      })
      c.on('message', (_topic, payload) => {
        const text = dec.decode(payload)
        recvChain = recvChain.then(() => receive(text)).catch(() => {})
      })
      c.on('error', () => {}) // 再接続は mqtt.js が自動で行う
      clients.push(c)
    }
  })

  const timer = setInterval(() => {
    if (closed) return
    const now = performance.now()

    // 生存確認。一定時間なにも届かない相手は切断とみなす
    if (online() && now - lastPingAt >= PING_INTERVAL_MS) {
      lastPingAt = now
      void publish('ping')
    }
    for (const [id, at] of [...lastHeard]) if (now - at > PEER_TIMEOUT_MS) markDead(id)

    // 中継につながらない状態が続いたら知らせる
    if (online()) {
      offlineSince = null
      if (reportedFail) {
        reportedFail = false
        handlers.onError('')
      }
    } else {
      offlineSince ??= now
      if (!reportedFail && now - offlineSince > RELAY_FAIL_AFTER_MS) {
        reportedFail = true
        handlers.onError('relay-failed')
      }
    }
  }, 500)

  // ページを閉じるときは、すぐ抜けたことを伝える
  const onHide = () => void publish('bye')
  window.addEventListener('pagehide', onHide)

  return {
    selfId,
    send(type, data, target) {
      void publish(type, data, target)
    },
    peerIds: () => [...lastHeard.keys()],
    online,
    async leave() {
      if (closed) return
      await publish('bye')
      closed = true
      clearInterval(timer)
      window.removeEventListener('pagehide', onHide)
      for (const c of clients) c.end()
    },
  }
}
