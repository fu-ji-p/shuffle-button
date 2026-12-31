import { MAX_PLAYERS, MIN_PLAYERS } from '../config'
import { rb } from '../ruby'

export interface Screen {
  /** 状態が変わったとき、および一定間隔で呼ばれる */
  update(): void
  destroy(): void
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export const WIFI_TIP = rb`インターネットにつながっていれば、Wi-Fiでもモバイル回線《かいせん》でも遊《あそ》べます`
export const WIFI_HELP =
  rb`つながらない人《ひと》がいます。全員《ぜんいん》がこのページを読《よ》み込《こ》み直《なお》してください。それでもだめなら、Wi-Fiを切《き》ってモバイル回線《かいせん》で試《ため》してください`

/** 参加人数(2〜8人)を選ぶボタンの並び */
export function capacityButtons(): string {
  let html = ''
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    html += `<button type="button" class="cap" data-cap="${n}" aria-pressed="false">${n}</button>`
  }
  return `<div class="caps" role="group" aria-label="参加人数">${html}</div>`
}

/** 選択中の人数と、選べない人数(min 未満)を反映する */
export function syncCapacityButtons(root: ParentNode, selected: number, min = MIN_PLAYERS): void {
  for (const b of root.querySelectorAll<HTMLButtonElement>('.cap')) {
    const n = Number(b.dataset.cap)
    b.setAttribute('aria-pressed', String(n === selected))
    b.disabled = n < min
  }
}
