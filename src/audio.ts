// Web Audio API による合成音。音源ファイルは使わない。
let ctx: AudioContext | null = null

/** 画面のタップの中で呼ぶ。音は出さない */
export function unlock(): void {
  try {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') void ctx.resume()
  } catch {
    // 音が使えない端末でも画面だけで成立させる
  }
}

function tone(
  type: OscillatorType,
  freq: number,
  start: number,
  duration: number,
  volume: number,
  endFreq?: number,
) {
  if (!ctx || ctx.state !== 'running') return
  const t0 = ctx.currentTime + start
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration)
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + duration + 0.02)
}

/** 準備OKの確認音 */
export function chime(): void {
  tone('sine', 880, 0, 0.12, 0.25)
  tone('sine', 1320, 0.1, 0.2, 0.25)
}

/** 警告音。高低2音を繰り返す */
export function siren(durationMs: number): void {
  const step = 0.25
  const steps = Math.floor(durationMs / 1000 / step)
  for (let i = 0; i < steps; i++) {
    tone('square', i % 2 === 0 ? 932 : 622, i * step, step * 0.92, 0.16)
    tone('sawtooth', i % 2 === 0 ? 466 : 311, i * step, step * 0.92, 0.1)
  }
}

/** ルーレットが1コマ進む音 */
export function tick(): void {
  tone('square', 1400, 0, 0.035, 0.12)
}

/** 出目の確定音 */
export function reveal(skull: boolean): void {
  if (skull) {
    tone('sawtooth', 220, 0, 0.9, 0.22, 55)
    tone('square', 110, 0.05, 1.1, 0.16, 41)
  } else {
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((f, i) => tone('triangle', f, i * 0.09, 0.22, 0.24))
    for (const f of [523.25, 783.99, 1046.5]) tone('triangle', f, 0.4, 0.9, 0.16)
  }
}
