export interface Screen {
  /** 状態が変わったとき、および一定間隔で呼ばれる */
  update(): void
  destroy(): void
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export const WIFI_TIP = '全員が同じWi-Fiにつなぐとつながりやすくなります'
export const WIFI_HELP =
  '同じWi-Fiにつないでいるか確認してください。つながらないWi-Fiではテザリングを試してください'
