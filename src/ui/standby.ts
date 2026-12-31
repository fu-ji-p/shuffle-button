import { LONG_PRESS_MS } from '../config'
import { attachLongPress } from '../longpress'
import type { RoomController } from '../room'
import { activeCount, allConnected } from '../state'
import type { Screen } from './common'

export interface StandbyOptions {
  onLeave(): void
}

const ARM_MS = 3000

/** 待機画面。黒一色で、全面がシャッフルボタン (F-10) */
export function mountStandby(root: HTMLElement, room: RoomController, opts: StandbyOptions): Screen {
  root.innerHTML = `
    <main class="screen standby" id="pad">
      <button id="menuBtn" class="corner tl" data-no-press aria-label="メニュー">≡</button>
      <button id="outBtn" class="corner tr" data-no-press></button>
      <div id="menu" class="menu" data-no-press hidden>
        <button id="next" class="menu-item host-only">次のゲーム</button>
        <button id="lobby" class="menu-item host-only">ロビーに戻る</button>
        <button id="leave" class="menu-item">ルームを出る</button>
        <button id="close" class="menu-item">閉じる</button>
      </div>
      <div class="foot">
        <span id="remain"></span><span id="dot" class="reddot" hidden></span>
      </div>
    </main>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
  const pad = $('pad')
  const menu = $('menu')
  const outBtn = $<HTMLButtonElement>('outBtn')
  const remain = $('remain')
  const dot = $('dot')

  // 長押しが成立しても、この画面には何も出さない (F-11, F-13)
  const detach = attachLongPress(pad, LONG_PRESS_MS, () => room.press())

  // 「あがり」は2回タップで申告・取り消し (F-40)
  let armedAt = 0
  let armTimer: ReturnType<typeof setTimeout> | undefined
  outBtn.addEventListener('click', () => {
    clearTimeout(armTimer)
    if (Date.now() - armedAt < ARM_MS) {
      armedAt = 0
      room.setOut(!room.state.self.out)
    } else {
      armedAt = Date.now()
      armTimer = setTimeout(() => {
        armedAt = 0
        update()
      }, ARM_MS)
    }
    update()
  })

  $('menuBtn').addEventListener('click', () => {
    menu.hidden = !menu.hidden
    leaveArmed = 0
    update()
  })
  $('close').addEventListener('click', () => (menu.hidden = true))
  $('next').addEventListener('click', () => {
    menu.hidden = true
    room.nextGame()
  })
  $('lobby').addEventListener('click', () => {
    menu.hidden = true
    room.backToLobby()
  })
  let leaveArmed = 0
  $('leave').addEventListener('click', () => {
    if (Date.now() - leaveArmed < ARM_MS) return opts.onLeave()
    leaveArmed = Date.now()
    update()
  })

  function update() {
    const s = room.state
    const armed = Date.now() - armedAt < ARM_MS
    outBtn.textContent = armed
      ? s.self.out
        ? 'もう一度で取り消し'
        : 'もう一度タップ'
      : s.self.out
        ? 'あがり済み'
        : 'あがり'
    remain.textContent = `のこり${activeCount(s)}人`
    // 接続が切れている間だけ赤い点を出す。自分が使用済みかどうかは出さない
    dot.hidden = allConnected(s)
    for (const el of root.querySelectorAll<HTMLElement>('.host-only')) el.hidden = !room.isHost
    $('leave').textContent = Date.now() - leaveArmed < ARM_MS ? 'もう一度タップで出る' : 'ルームを出る'
  }

  update()
  return {
    update,
    destroy() {
      clearTimeout(armTimer)
      detach()
    },
  }
}
