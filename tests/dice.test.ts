import { describe, expect, it } from 'vitest'
import { DICE, ROULETTE_MS } from '../src/config'
import { diceSeed, faceExtra, facesFor, fnv1a32, rollFace, rouletteFrames } from '../src/dice'

describe('fnv1a32', () => {
  it('既知の値と一致する', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5)
    expect(fnv1a32('a')).toBe(0xe40c292c)
    expect(fnv1a32('foobar')).toBe(0xbf9cf968)
  })
})

describe('人数別の出目の一覧', () => {
  it('2〜8人それぞれの一覧が仕様どおり', () => {
    expect(facesFor(2)).toEqual(['SWAP', 'SWAP', 'SKULL'])
    expect(facesFor(3)).toEqual(['R1', 'L1', 'REV', 'SKULL'])
    expect(facesFor(4)).toEqual(['R1', 'L1', 'R2', 'REV', 'SKULL'])
    expect(facesFor(5)).toEqual(['R1', 'L1', 'R2', 'L2', 'REV', 'SKULL', 'SKULL'])
    expect(facesFor(6)).toEqual(['R1', 'L1', 'R2', 'L2', 'R3', 'REV', 'SKULL', 'SKULL'])
    expect(facesFor(7)).toEqual(['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'REV', 'SKULL', 'SKULL'])
    expect(facesFor(8)).toEqual(['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'R4', 'REV', 'SKULL', 'SKULL'])
  })
  it('設定にあるのは2〜8人だけで、「交換」は2人のときだけ出る', () => {
    expect(Object.keys(DICE).map(Number)).toEqual([2, 3, 4, 5, 6, 7, 8])
    for (let n = 3; n <= 8; n++) expect(facesFor(n)).not.toContain('SWAP')
  })
  it('「逆回転」は3人以上のときだけ出る', () => {
    expect(facesFor(2)).not.toContain('REV')
    for (let n = 3; n <= 8; n++) expect(facesFor(n)).toContain('REV')
  })
  it('範囲外の人数は近い方の一覧を使う', () => {
    expect(facesFor(1)).toBe(facesFor(2))
    expect(facesFor(9)).toBe(facesFor(8))
  })
})

describe('出目', () => {
  it('同じ入力なら必ず同じ出目になる', () => {
    for (let n = 2; n <= 8; n++) {
      for (let nonce = 0; nonce < 100; nonce++) {
        const a = rollFace('ABC234', 3, 7, nonce * 7919, n)
        expect(rollFace('ABC234', 3, 7, nonce * 7919, n)).toBe(a)
        expect(facesFor(n)).toContain(a)
      }
    }
  })
  it('ハッシュを面の数で割った余りの面を選ぶ', () => {
    const seed = diceSeed('ABC234', 1, 1, 12345)
    expect(seed).toBe(fnv1a32('ABC234:1:1:12345'))
    for (let n = 2; n <= 8; n++) {
      const faces = facesFor(n)
      expect(rollFace('ABC234', 1, 1, 12345, n)).toBe(faces[seed % faces.length])
    }
  })
  it('乱数を変えると、どの人数でも各面がおおむね等確率で出る', () => {
    for (let n = 2; n <= 8; n++) {
      const size = facesFor(n).length
      const hits = new Array(size).fill(0)
      const total = size * 1000
      for (let nonce = 0; nonce < total; nonce++) hits[diceSeed('ABC234', 1, 1, nonce * 2654435761) % size]++
      for (const h of hits) expect(h).toBeGreaterThan(800)
    }
  })
})

describe('指示文に添える一言', () => {
  it('残り人数が偶数のときの最も遠い出目にだけ「向かいの人と交換」と添える', () => {
    expect(faceExtra('R2', 4)).toBe('向《む》かいの人《ひと》と交換《こうかん》')
    expect(faceExtra('R3', 6)).toBe('向《む》かいの人《ひと》と交換《こうかん》')
    expect(faceExtra('R4', 8)).toBe('向《む》かいの人《ひと》と交換《こうかん》')
    expect(faceExtra('R1', 4)).toBe('')
    expect(faceExtra('R2', 5)).toBe('')
    expect(faceExtra('R2', 6)).toBe('')
    expect(faceExtra('R3', 7)).toBe('')
    expect(faceExtra('SWAP', 2)).toBe('')
    expect(faceExtra('SKULL', 4)).toBe('')
    expect(faceExtra('REV', 4)).toBe('手札《てふだ》はそのまま')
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
  it('隣り合うコマは違う面で、間隔は徐々に広がる(面が2種類の2人でも)', () => {
    for (const n of [2, 3, 8]) {
      const f = rouletteFrames(7, facesFor(n), 'SKULL')
      for (let i = 1; i < f.length; i++) {
        expect(f[i].face).not.toBe(f[i - 1].face)
        if (i > 1) expect(f[i].at - f[i - 1].at).toBeGreaterThanOrEqual(f[i - 1].at - f[i - 2].at - 1)
      }
    }
  })
})
