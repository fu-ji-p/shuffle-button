// 端末に保存する値。再接続のとき同じ参加者として戻るために使う (F-06)。
import type { Shared } from './state'

export interface SavedSession {
  roomCode: string
  joinedAt: number
  out: boolean
  usedGameNo: number
  lastSeq: number
  shared: Shared
}

export interface Saved {
  playerId: string
  name: string
  session: SavedSession | null
}

// 1台のPCでタブを並べて試すときは ?player=2 のように付けると、タブごとに別の参加者になる
const ns = new URLSearchParams(location.search).get('player')
const KEY = 'shuffle-button.v1' + (ns ? `.${ns}` : '')

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

export function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const v = JSON.parse(raw) as Partial<Saved>
      if (typeof v.playerId === 'string' && v.playerId.length >= 8) {
        return { playerId: v.playerId, name: typeof v.name === 'string' ? v.name : '', session: v.session ?? null }
      }
    }
  } catch {
    // 壊れていたら作り直す
  }
  const fresh: Saved = { playerId: newId(), name: '', session: null }
  save(fresh)
  return fresh
}

export function save(saved: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // 保存できない端末でも遊べるようにする
  }
}
