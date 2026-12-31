import { LONG_PRESS_MS } from '../config'
import { attachLongPress } from '../longpress'
import type { RoomController } from '../room'
import { people, rb, setHtml } from '../ruby'
import { activeCount, allConnected } from '../state'
import type { Screen } from './common'

export interface StandbyOptions {
  onLeave(): void
}

const ARM_MS = 3000

/** 待機画面。黒一色で、全面がシャッフルボタン (F-10) */
export function mountStandby(root: HTMLElement, room: RoomController, opts: StandbyOptions): Screen {
  root.innerHTML = rb`
    <main class="screen standby" id="pad">
      <button id="menuBtn" class="corner tl" data-no-press aria-label="メニュー">≡</button>
      <button id="outBtn" class="corner tr" data-no-press></button>
      <div id="menu" class="menu" data-no-press hidden>
        <button id="next" class="menu-item host-only">次《つぎ》のゲーム</button>
        <button id="lobby" class="menu-item host-only">ロビーに戻《もど》る</button>
        <button id="leave" class="menu-item"></button>
        <button id="close" class="menu-item">メニューをしまう</button>
      </div>
      <p id="notice" class="notice" role="status" hidden><span>新《あたら》しいゲームが<br />始《はじ》まりました</span></p>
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
  // メニューを開いてから押すので、1回のタップで出る
  $('leave').addEventListener('click', () => opts.onLeave())

  function update() {
    const s = room.state
    const armed = Date.now() - armedAt < ARM_MS
    const outLabel = armed
      ? s.self.out
        ? rb`もう一度《いちど》で取《と》り消《け》し`
        : rb`もう一度《いちど》タップ`
      : s.self.out
        ? rb`あがり済《ず》み`
        : 'あがり'
    setHtml(outBtn, outLabel)
    setHtml(remain, `のこり${people(activeCount(s))}`)
    $('notice').hidden = !room.showNewGame
    // 接続が切れている間だけ赤い点を出す。自分が使用済みかどうかは出さない
    dot.hidden = allConnected(s)
    setHtml($('leave'), room.isHost ? rb`ルームを閉《と》じる(全員《ぜんいん》が出《で》ます)` : rb`ルームを出《で》る`)
    for (const el of root.querySelectorAll<HTMLElement>('.host-only')) el.hidden = !room.isHost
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
