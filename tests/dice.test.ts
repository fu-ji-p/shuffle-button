import { describe, expect, it } from 'vitest'
import { DICE, ROULETTE_MS } from '../src/config'
import { diceSeed, facesFor, fnv1a32, rollFace, rouletteFrames, type Face } from '../src/dice'

const count = (faces: readonly Face[]) =>
  faces.reduce<Record<string, number>>((m, f) => ({ ...m, [f]: (m[f] ?? 0) + 1 }), {})

describe('fnv1a32', () => {
  it('既知の値と一致する', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5)
    expect(fnv1a32('a')).toBe(0xe40c292c)
    expect(fnv1a32('foobar')).toBe(0xbf9cf968)
  })
})

describe('6面の配分', () => {
  it('どの人数でも6面ある', () => {
    for (const faces of Object.values(DICE)) expect(faces).toHaveLength(6)
  })
  it('3人: 右1×2 左1×2 ドクロ×2', () => {
    expect(count(facesFor(3))).toEqual({ R1: 2, L1: 2, SKULL: 2 })
  })
  it('4人: 右1×2 左1×2 対面×1 ドクロ×1', () => {
    expect(count(facesFor(4))).toEqual({ R1: 2, L1: 2, OPP: 1, SKULL: 1 })
  })
  it('5人以上: 右1 左1 右2 左2 ドクロ×2', () => {
    const want = { R1: 1, L1: 1, R2: 1, L2: 1, SKULL: 2 }
    expect(count(facesFor(5))).toEqual(want)
    expect(count(facesFor(6))).toEqual(want)
  })
})

describe('出目', () => {
  it('同じ入力なら必ず同じ出目になる', () => {
    for (let nonce = 0; nonce < 200; nonce++) {
      const a = rollFace('ABC234', 3, 7, nonce * 7919, 4)
      const b = rollFace('ABC234', 3, 7, nonce * 7919, 4)
      expect(a).toBe(b)
      expect(facesFor(4)).toContain(a)
    }
  })
  it('ハッシュを6で割った余りの面を選ぶ', () => {
    const seed = diceSeed('ABC234', 1, 1, 12345)
    expect(seed).toBe(fnv1a32('ABC234:1:1:12345'))
    expect(rollFace('ABC234', 1, 1, 12345, 5)).toBe(facesFor(5)[seed % 6])
  })
  it('乱数を変えると6面がおおむね均等に出る', () => {
    const hits = new Array(6).fill(0)
    for (let nonce = 0; nonce < 6000; nonce++) hits[diceSeed('ABC234', 1, 1, nonce * 2654435761) % 6]++
    for (const h of hits) expect(h).toBeGreaterThan(800)
  })
})

describe('ルーレット', () => {
  it('同じ種なら同じ並びで、最後が出目になる', () => {
    const faces = facesFor(5)
    const a = rouletteFrames(42, faces, 'R2')
    const b = rouletteFrames(42, faces, 'R2')
    expect(a).toEqual(b)
    expect(a.at(-1)!.face).toBe('R2')
    expect(a[0].at).toBe(0)
    expect(a.at(-1)!.at).toBeLessThan(ROULETTE_MS)
  })
  it('隣り合うコマは違う面で、間隔は徐々に広がる', () => {
    const f = rouletteFrames(7, facesFor(3), 'SKULL')
    for (let i = 1; i < f.length; i++) {
      expect(f[i].face).not.toBe(f[i - 1].face)
      if (i > 1) expect(f[i].at - f[i - 1].at).toBeGreaterThanOrEqual(f[i - 1].at - f[i - 2].at - 1)
    }
  })
})
