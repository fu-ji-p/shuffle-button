// 人数別の出目の一覧、ハッシュ、出目の計算。すべて純粋関数。
import { DICE, MAX_PLAYERS, MIN_PLAYERS, ROULETTE_MS } from './config'

export type Face = 'R1' | 'L1' | 'R2' | 'L2' | 'R3' | 'L3' | 'R4' | 'SWAP' | 'REV' | 'SKULL'

/** 文言は「漢字《かんじ》」の形。表示するときに rb() でふりがなに変える */
export const FACE_INFO: Record<Face, { label: string; text: string }> = {
  R1: { label: '右《みぎ》1', text: '全員《ぜんいん》、手札《てふだ》を右隣《みぎどなり》の人《ひと》へ' },
  L1: { label: '左《ひだり》1', text: '全員《ぜんいん》、手札《てふだ》を左隣《ひだりどなり》の人《ひと》へ' },
  R2: { label: '右《みぎ》2', text: '全員《ぜんいん》、手札《てふだ》を｜2《ふた》つ右《みぎ》の人《ひと》へ' },
  L2: { label: '左《ひだり》2', text: '全員《ぜんいん》、手札《てふだ》を｜2《ふた》つ左《ひだり》の人《ひと》へ' },
  R3: { label: '右《みぎ》3', text: '全員《ぜんいん》、手札《てふだ》を｜3《みっ》つ右《みぎ》の人《ひと》へ' },
  L3: { label: '左《ひだり》3', text: '全員《ぜんいん》、手札《てふだ》を｜3《みっ》つ左《ひだり》の人《ひと》へ' },
  R4: { label: '右《みぎ》4', text: '全員《ぜんいん》、手札《てふだ》を｜4《よっ》つ右《みぎ》の人《ひと》へ' },
  SWAP: { label: '交換《こうかん》', text: '｜2人《ふたり》の手札《てふだ》をまるごと交換《こうかん》' },
  REV: { label: '逆回転《ぎゃくかいてん》', text: 'カードを引《ひ》く順番《じゅんばん》が逆回《ぎゃくまわ》りになる' },
  SKULL: { label: 'ドクロ', text: 'シャッフル失敗《しっぱい》 手札《てふだ》はそのまま' },
}

/** FNV-1a 32bit。UTF-8 のバイト列に対して計算する */
export function fnv1a32(input: string): number {
  const bytes = new TextEncoder().encode(input)
  let h = 0x811c9dc5
  for (const b of bytes) {
    h ^= b
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 残り人数に対応する出目の一覧 */
export function facesFor(activeCount: number): readonly Face[] {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.trunc(activeCount)))
  return DICE[n]
}

/**
 * 指示文に添える一言。残り人数が偶数のときの最も遠い出目
 * (4人の右2、6人の右3、8人の右4)は、向かいの人との交換になる。
 * 逆回転は手札を動かさない。
 */
export function faceExtra(face: Face, activeCount: number): string {
  if (face === 'REV') return '手札《てふだ》はそのまま'
  const far = activeCount >= 4 && activeCount % 2 === 0 && face === `R${activeCount / 2}`
  return far ? '向《む》かいの人《ひと》と交換《こうかん》' : ''
}

export function diceSeed(roomCode: string, gameNo: number, seq: number, nonce: number): number {
  return fnv1a32(`${roomCode}:${gameNo}:${seq}:${nonce}`)
}

/** 出目。同じ入力なら全端末で同じ値になる */
export function rollFace(
  roomCode: string,
  gameNo: number,
  seq: number,
  nonce: number,
  activeCount: number,
): Face {
  const faces = facesFor(activeCount)
  return faces[diceSeed(roomCode, gameNo, seq, nonce) % faces.length]
}

/** 種から決まる疑似乱数 (mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface RouletteFrame {
  /** ルーレット開始からのミリ秒 */
  at: number
  face: Face
}

/**
 * ルーレットの切り替わり順。徐々に減速し、最後のコマが出目になる。
 * 同じ種なら全端末で同じ並びになる。
 */
export function rouletteFrames(seed: number, faces: readonly Face[], result: Face): RouletteFrame[] {
  const kinds = [...new Set(faces)]
  // コマの間隔を等比で伸ばし、合計がルーレットの長さの85%になるよう縮尺を合わせる
  const gaps: number[] = []
  let gap = 60
  let sum = 0
  while (sum + gap < ROULETTE_MS * 0.85) {
    gaps.push(gap)
    sum += gap
    gap *= 1.13
  }
  const scale = (ROULETTE_MS * 0.85) / sum
  const count = gaps.length + 1

  // 後ろから決める。最後が出目で、隣り合うコマは必ず違う面にする
  const rand = mulberry32(seed ^ 0x9e3779b9)
  const seqFaces: Face[] = new Array(count)
  seqFaces[count - 1] = result
  for (let i = count - 2; i >= 0; i--) {
    const options = kinds.filter((k) => k !== seqFaces[i + 1])
    seqFaces[i] = options.length ? options[Math.floor(rand() * options.length)] : result
  }

  const frames: RouletteFrame[] = []
  let at = 0
  for (let i = 0; i < count; i++) {
    frames.push({ at: Math.round(at), face: seqFaces[i] })
    if (i < gaps.length) at += gaps[i] * scale
  }
  return frames
}
