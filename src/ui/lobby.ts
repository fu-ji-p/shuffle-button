import QRCode from 'qrcode'
import type { RoomController } from '../room'
import { meshComplete, minCapacity, playerCount, startBlock, type StartBlock } from '../state'
import { wakeLockSupported } from '../wakelock'
import { capacityButtons, esc, syncCapacityButtons, WIFI_HELP, WIFI_TIP, type Screen } from './common'

export interface LobbyOptions {
  onReady(ready: boolean): void
  onLeave(): void
}

const BLOCK_TEXT: Record<Exclude<StartBlock, null>, string> = {
  'need-players': '人数がそろうと開始できます',
  'too-many': '選んだ人数より多く参加しています',
  disconnected: '接続が切れている人がいます',
  'not-ready': '全員の「準備OK」を待っています',
  mesh: '全員が互いにつながるのを待っています',
}

const NET_ERROR_TEXT: Record<string, string> = {
  'relay-failed': '引き合わせ用の公開リレーにつながりません。時間をおいて試してください',
  'peer-connect-failed': '端末同士を直接つなげませんでした',
}

export function joinUrl(roomCode: string): string {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('room', roomCode)
  return url.toString()
}

export function mountLobby(root: HTMLElement, room: RoomController, opts: LobbyOptions): Screen {
  const code = room.state.roomCode
  root.innerHTML = `
    <main class="screen lobby">
      <header class="room-head">
        <div class="room-label">ルームコード</div>
        <div class="room-code">${esc(code)}</div>
      </header>
      <div class="qr-wrap"><img id="qr" class="qr" alt="参加用のQRコード" /></div>
      <p class="tip">QRコードを読み取るか、コードを入力して参加します。<br />${WIFI_TIP}</p>
      <div id="dyn"></div>
      <div id="capBox" class="field" hidden>
        <span>参加人数を選び直す(参加済みの人数より少なくはできません)</span>
        ${capacityButtons()}
      </div>
      <button id="ready" class="btn primary"></button>
      <button id="start" class="btn go" hidden>ゲーム開始</button>
      <p id="startNote" class="note"></p>
      <section class="howto">
        <h2>遊び方</h2>
        <ol>
          <li>ゲームが始まると画面が真っ黒になります。スマホを膝の上などに置きます。</li>
          <li>ジョーカーを持っている人は、画面のどこかを約1秒長押しします。押した端末には何も出ません。</li>
          <li>3秒後、全員の画面で同時に「SHUFFLE TIME」が始まります。出目の指示どおりに手札を渡します。</li>
          <li>押せるのは1ゲームに1人1回まで。残り2人になると押せません(2人で始めたゲームでは押せます)。</li>
          <li>あがったら、画面の右上の「あがり」を2回タップします。</li>
        </ol>
      </section>
      <button id="leave" class="btn ghost">ルームを出る</button>
    </main>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
  const dyn = $('dyn')
  const ready = $<HTMLButtonElement>('ready')
  const start = $<HTMLButtonElement>('start')
  const startNote = $('startNote')

  QRCode.toDataURL(joinUrl(code), { margin: 2, width: 480, errorCorrectionLevel: 'M' })
    .then((src) => {
      $<HTMLImageElement>('qr').src = src
    })
    .catch(() => {})

  const capBox = $('capBox')
  for (const b of capBox.querySelectorAll<HTMLButtonElement>('.cap')) {
    b.addEventListener('click', () => room.setCapacity(Number(b.dataset.cap)))
  }

  ready.addEventListener('click', () => opts.onReady(!room.state.self.ready))
  start.addEventListener('click', () => room.startGame())
  let leaveArmed = 0
  $('leave').addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement
    if (Date.now() - leaveArmed < 3000) return opts.onLeave()
    leaveArmed = Date.now()
    btn.textContent = 'もう一度タップでルームを出る'
    setTimeout(() => (btn.textContent = 'ルームを出る'), 3000)
  })

  let lastHtml = ''

  function update() {
    const s = room.state
    const hostId = s.shared.hostId
    const rows = [
      { id: s.self.playerId, name: s.self.name, ready: s.self.ready, connected: true, joinedAt: s.self.joinedAt, me: true },
      ...Object.entries(s.players).map(([id, p]) => ({
        id, name: p.name, ready: p.ready, connected: p.connected, joinedAt: p.joinedAt, me: false,
      })),
    ].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1))

    const list = rows
      .map(
        (r) => `
        <li class="player ${r.connected ? '' : 'off'}">
          <span class="dot ${r.connected ? 'on' : ''}" aria-hidden="true"></span>
          <span class="pname">${esc(r.name)}</span>
          ${r.id === hostId ? '<span class="tag">ホスト</span>' : ''}
          ${r.me ? '<span class="tag me">あなた</span>' : ''}
          <span class="pstate ${r.ready ? 'ok' : ''}">${!r.connected ? '切断中' : r.ready ? '準備OK' : '準備中'}</span>
        </li>`,
      )
      .join('')

    const n = playerCount(s)
    const cap = s.shared.capacity
    let mesh = ''
    if (n === 1) mesh = '<p class="mesh">ほかの参加者を待っています…</p>'
    else if (meshComplete(s)) mesh = '<p class="mesh ok">全員が互いにつながっています</p>'
    else mesh = '<p class="mesh">接続を確認しています…</p>'

    const alerts: string[] = []
    if (hostId === null) alerts.push('ホストを探しています。ルームコードが正しいか確認してください')
    if (room.showWifiHelp) alerts.push(WIFI_HELP)
    if (room.netError && NET_ERROR_TEXT[room.netError]) alerts.push(NET_ERROR_TEXT[room.netError])
    if (!wakeLockSupported) alerts.push('この端末は画面の点灯を保てません。自動ロックをオフにしてください')

    const html = `
      <h2 class="list-head">参加者 <span>${hostId === null ? `${n}人` : `${cap}人中${n}人`}</span></h2>
      <ul class="players">${list}</ul>
      ${mesh}
      ${alerts.map((a) => `<p class="alert">${esc(a)}</p>`).join('')}`
    if (html !== lastHtml) {
      dyn.innerHTML = html
      lastHtml = html
    }

    ready.textContent = s.self.ready ? '準備OK ✓(タップで取り消し)' : '準備OK'
    ready.classList.toggle('done', s.self.ready)

    capBox.hidden = !room.isHost
    if (room.isHost) syncCapacityButtons(capBox, cap, minCapacity(s))

    const block = startBlock(s)
    start.hidden = !room.isHost
    start.disabled = block !== null
    startNote.textContent = room.isHost
      ? block
        ? block === 'need-players'
          ? `あと${cap - n}人そろうと開始できます`
          : BLOCK_TEXT[block]
        : '全員そろいました。開始できます'
      : hostId === null
        ? ''
        : 'ホストがゲームを開始するのを待っています'
  }

  update()
  return { update, destroy() {} }
}
