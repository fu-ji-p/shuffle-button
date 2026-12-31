/** 読み取ったQRコードの中身からルームコードを取り出す。このアプリのものでなければ null */
export function roomFromQr(text: string): string | null {
  const valid = (s: string | null) => (s && /^[A-Z0-9]{6}$/i.test(s) ? s.toUpperCase() : null)
  try {
    // URL は開かず、ルームコードだけを使う
    return valid(new URL(text).searchParams.get('room'))
  } catch {
    return valid(text.trim())
  }
}
