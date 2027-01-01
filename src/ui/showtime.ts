import * as audio from '../audio'
import { RESULT_MS, ROULETTE_MS, WARNING_MS } from '../config'
import {
  diceSeed,
  FACE_INFO,
  faceExtra,
  facesFor,
  rollFace,
  rouletteFrames,
  type Face,
  type RouletteFrame,
} from '../dice'
import type { RoomController } from '../room'
import { rb, setHtml } from '../ruby'
import { showElapsed } from '../shuffle'
import type { Screen } from './common'

const ARROW = '<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M4 21h52V3l40 27-40 27V39H4z"/></svg>'
const SKULL =
  '<svg viewBox="0 0 100 100" aria-hidden="true"><path fill-rule="evenodd" d="M50 6C25 6 9 23 9 45c0 13 6 23 16 29v10c0 4 3 7 7 7h36c4 0 7-3 7-7V74c10-6 16-16 16-29C91 23 75 6 50 6zM33 36a11 11 0 1 0 0 22a11 11 0 0 0 0-22zm34 0a11 11 0 1 0 0 22a11 11 0 0 0 0-22zM50 58l-6 12h12zM40 78h4v13h-4zm8 0h4v13h-4zm8 0h4v13h-4z"/></svg>'

/** 左回りの丸い矢印 */
const REVERSE =
  '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M28 28A32 32 0 1 1 18 54" fill="none" stroke="currentColor" stroke-width="13"/><path d="M8 8v38h38z"/></svg>'

/** 矢印を n 本並べる。左向きは全体を反転する */
const arrows = (n: number, left = false) =>
  `<span class="arrows n${n}${left ? ' flip' : ''}">${ARROW.repeat(n)}</span>`

const ICON: Record<Face, string> = {
  R1: arrows(1),
  L1: arrows(1, true),
  R2: arrows(2),
  L2: arrows(2, true),
  R3: arrows(3),
  L3: arrows(3, true),
  R4: arrows(4),
  SWAP: `<span class="arrows stack"><span>${ARROW}</span><span class="flip">${ARROW}</span></span>`,
  REV: `<span class="skull">${REVERSE}</span>`,
  SKULL: `<span class="skull">${SKULL}</span>`,
}

type Stage = 'warning' | 'roulette' | 'result'

/** 音や振動は、ちょうどその時刻を通過したときだけ出す(途中から表示した端末では鳴らさない) */
const crossed = (prev: number, cur: number, at: number) => prev < at && cur >= at && cur - at < 400

/** シャッフルタイムの演出。表示は開始からの経過時間だけで決まり、全端末で同じになる (F-22) */
export function mountShowtime(root: HTMLElement, room: RoomController): Screen {
  root.innerHTML = rb`
    <main class="screen showtime" id="show" data-stage="">
      <div class="warn">
        <div class="stripes"></div>
        <div class="warn-text"><span>SHUFFLE</span><span>TIME</span></div>
        <div class="stripes"></div>
      </div>
      <div class="dice">
        <div id="label" class="face-label"></div>
        <div id="icon" class="face-icon"></div>
        <p id="text" class="face-text"></p>
        <p id="extra" class="face-extra"></p>
        <p class="face-note">「隣《となり》」は、まだ手札《てふだ》を持《も》っている人《ひと》だけで数《かぞ》えます</p>
        <div class="bar"><div id="bar"></div></div>
      </div>
    </main>`

  const $ = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!
  const show = $('show')
  const label = $('label')
  const icon = $('icon')
  const text = $('text')
  const extra = $('extra')
  const bar = $('bar')

  let key = ''
  let result: Face = 'SKULL'
  let frames: RouletteFrame[] = []
  let prev = -1
  let shownFace: Face | null = null
  let shownStage: Stage | '' = ''

  function setFace(face: Face) {
    if (face === shownFace) return
    shownFace = face
    setHtml(label, rb(FACE_INFO[face].label))
    icon.innerHTML = ICON[face]
    show.dataset.face = face
  }

  function update() {
    const last = room.state.lastShuffle
    const elapsed = showElapsed(room.state, performance.now())
    if (!last || elapsed === null) return

    const k = `${last.gameNo}:${last.seq}:${last.nonce}`
    if (k !== key) {
      key = k
      const faces = facesFor(last.activeCount)
      const { roomCode } = room.state
      result = rollFace(roomCode, last.gameNo, last.seq, last.nonce, last.activeCount)
      frames = rouletteFrames(diceSeed(roomCode, last.gameNo, last.seq, last.nonce), faces, result)
      prev = -1
      shownFace = null
    }

    const stage: Stage =
      elapsed < WARNING_MS ? 'warning' : elapsed < WARNING_MS + ROULETTE_MS ? 'roulette' : 'result'
    if (stage !== shownStage) {
      shownStage = stage
      show.dataset.stage = stage
    }

    if (crossed(prev, elapsed, 0)) {
      audio.siren(WARNING_MS)
      navigator.vibrate?.(300) // Android だけ振動する (F-23)
    }

    if (stage === 'roulette') {
      const t = elapsed - WARNING_MS
      let i = 0
      while (i + 1 < frames.length && frames[i + 1].at <= t) i++
      const before = shownFace
      setFace(frames[i].face)
      if (before !== shownFace && crossed(prev, elapsed, WARNING_MS + frames[i].at)) audio.tick()
    } else if (stage === 'result') {
      setFace(result)
      setHtml(text, rb(FACE_INFO[result].text))
      setHtml(extra, rb(faceExtra(result, last.activeCount)))
      const left = 1 - (elapsed - WARNING_MS - ROULETTE_MS) / RESULT_MS
      bar.style.transform = `scaleX(${Math.max(0, left).toFixed(3)})`
      if (crossed(prev, elapsed, WARNING_MS + ROULETTE_MS)) {
        audio.reveal(result === 'SKULL')
        navigator.vibrate?.([120, 60, 320])
      }
    }
    prev = elapsed
  }

  update()
  return { update, destroy() {} }
}
