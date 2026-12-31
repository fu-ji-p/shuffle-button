// ふりがな。画面に出す文言は「漢字《かんじ》」の形で書き、rb`...` で <ruby> に変える。
//
//   rb`手札《てふだ》を渡《わた》す`   直前の漢字の並びに付く
//   rb`｜1人《ひとり》`               漢字以外も含めるときは、始まりに ｜ を置く
//
// ${...} で差し込んだ値は変換もエスケープもしない(名前などは esc() を通してから差し込む)。

const PATTERN = /｜([^｜《]+)《([^》]+)》|([一-鿿々]+)《([^》]+)》/g

const convert = (s: string) =>
  s.replace(PATTERN, (_m, a, aRead, b, bRead) => `<ruby>${a ?? b}<rt>${aRead ?? bRead}</rt></ruby>`)

export function rb(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === 'string') return convert(text)
  return text.map((s, i) => convert(s) + (i < values.length ? String(values[i]) : '')).join('')
}

/** 「3人」など。人数で読み方が変わる */
export function people(n: number): string {
  const special: Record<number, string> = { 1: 'ひとり', 2: 'ふたり', 4: 'よにん' }
  return special[n] ? rb(`｜${n}人《${special[n]}》`) : rb(`${n}人《にん》`)
}

const shown = new WeakMap<Element, string>()

/** 中身が変わったときだけ書き換える(毎回作り直すと、押している途中のタップが消えるため) */
export function setHtml(el: Element, html: string): void {
  if (shown.get(el) === html) return
  shown.set(el, html)
  el.innerHTML = html
}
