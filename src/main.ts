// 起動と、画面の切り替え。
import './styles.css'
import * as audio from './audio'
import { newRoomCode, normalizeCode, RoomController } from './room'
import { showElapsed } from './shuffle'
import { load, rejoinable, save } from './storage'
import type { Screen } from './ui/common'
import { mountLobby } from './ui/lobby'
import { mountShowtime } from './ui/showtime'
import { mountStandby } from './ui/standby'
import { mountTop } from './ui/top'
import { setWakeLock } from './wakelock'

type ScreenName = 'top' | 'lobby' | 'standby' | 'showtime'

const root = document.querySelector<HTMLElement>('#app')!
const saved = load()

let room: RoomController | null = null
let current: { name: ScreenName; screen: Screen } | null = null
let topMessage = ''

/** URL に入っているルームコード。なければ空文字 */
const roomInUrl = () => normalizeCode(new URLSearchParams(location.search).get('room') ?? '')

function clearRoomInUrl() {
  const url = new URL(location.href)
  url.searchParams.delete('room')
  history.replaceState(null, '', url)
}

function wantedScreen(): ScreenName {
  if (!room) return 'top'
  if (room.state.shared.phase === 'lobby') return 'lobby'
  return showElapsed(room.state, performance.now()) === null ? 'standby' : 'showtime'
}

function enter(code: string, asHost: boolean, capacity?: number) {
  room = new RoomController(saved, code, asHost, capacity)
  room.subscribe(render)
  // 読み込み直しても同じルームに戻れるよう、URL にルームコードを残す
  const url = new URL(location.href)
  url.searchParams.set('room', code)
  history.replaceState(null, '', url)
  render()
}

function leave() {
  const r = room
  if (!r) return
  room = null
  // 画面と URL を先に戻す。通信の後始末は待たない(つながりかけの相手がいると時間がかかる)
  r.exit()
  clearRoomInUrl()
  render()
}

function mount(name: ScreenName): Screen {
  switch (name) {
    case 'top':
      return mountTop(root, {
        name: saved.name,
        code: roomInUrl(),
        invited: roomInUrl().length === 6,
        message: topMessage,
        onCreate(name, capacity) {
          saved.name = name
          save(saved)
          enter(newRoomCode(), true, capacity)
        },
        onJoin(name, code) {
          saved.name = name
          save(saved)
          enter(code, false)
        },
        rejoinCode: rejoinable(saved)?.roomCode ?? null,
        onRejoin(code) {
          enter(code, false)
        },
        onScanned(code) {
          const url = new URL(location.href)
          url.searchParams.set('room', code)
          history.replaceState(null, '', url)
          current = null
          render()
        },
        onHome() {
          clearRoomInUrl()
          current = null
          render()
        },
      })
    case 'lobby':
      return mountLobby(root, room!, {
        onReady(ready) {
          // このタップで音と画面の点灯維持を有効にする
          audio.unlock()
          if (ready) audio.chime()
          room?.setReady(ready)
        },
        onLeave: leave,
      })
    case 'standby':
      return mountStandby(root, room!, { onLeave: leave })
    case 'showtime':
      return mountShowtime(root, room!)
  }
}

function render() {
  // 満員などでルームから外れたときはトップへ戻る
  if (room && room.closedReason !== null) {
    topMessage = room.closedReason
    // なくなったルームの参加画面は出さず、普段のトップ画面へ戻す
    if (room.roomGone) clearRoomInUrl()
    room = null
  }
  const name = wantedScreen()
  if (!current || current.name !== name) {
    current?.screen.destroy()
    current = { name, screen: mount(name) }
    document.body.dataset.screen = name
    topMessage = ''
  } else {
    current.screen.update()
  }
  // 準備OKのあとと、ゲーム中は画面を点灯させておく
  setWakeLock(room !== null && (room.state.self.ready || room.state.shared.phase === 'playing'))
}

// 読み込み直したあとでも音が出るよう、どのタップでも音の準備だけはしておく(音は出さない)
window.addEventListener('pointerdown', () => audio.unlock(), { passive: true })
window.addEventListener('keydown', () => audio.unlock())

// 演出は経過時間で進むので、一定間隔で描き直す
setInterval(render, 33)
document.addEventListener('visibilitychange', render)

// 同じルームに参加していた端末は、同じ参加者として復帰する (F-06)
const session = saved.session
const urlRoom = roomInUrl()
if (session && (!urlRoom || urlRoom === session.roomCode)) {
  enter(session.roomCode, false)
} else {
  render()
}
