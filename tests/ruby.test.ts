import { describe, expect, it } from 'vitest'
import { people, rb } from '../src/ruby'

describe('ふりがな', () => {
  it('漢字の並びと、｜で始めた範囲に付く', () => {
    expect(rb`手札《てふだ》を渡《わた》す`).toBe('<ruby>手札<rt>てふだ</rt></ruby>を<ruby>渡<rt>わた</rt></ruby>す')
    expect(rb`あと｜1人《ひとり》`).toBe('あと<ruby>1人<rt>ひとり</rt></ruby>')
  })
  it('差し込んだ値(名前など)は変換しない', () => {
    expect(rb`人《ひと》:${'山《やま》'}`).toBe('<ruby>人<rt>ひと</rt></ruby>:山《やま》')
  })
  it('人数の読み方', () => {
    const read = (n: number) => people(n).match(/<rt>(.+)<\/rt>/)![1]
    expect([1, 2, 3, 4, 5].map(read)).toEqual(['ひとり', 'ふたり', 'にん', 'よにん', 'にん'])
  })
  it('画面の文言に、ふりがなの付け忘れがない', () => {
    const files = import.meta.glob<string>(['../src/**/*.ts', '!../src/ruby.ts'], {
      query: '?raw', import: 'default', eager: true,
    })
    expect(Object.keys(files).length).toBeGreaterThan(10)
    const missing: string[] = []
    for (const [path, src] of Object.entries(files)) {
      const code = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '')
        .replace(/(aria-label|alt)="[^"]*"/g, '') // 読み上げ用で、画面には出ない
      for (const m of code.matchAll(/[一-鿿々]+(?![一-鿿々《])/g)) missing.push(`${path}: ${m[0]}`)
    }
    expect(missing).toEqual([])
  })
})
