import QRCode from 'qrcode'
import type { RoomController } from '../room'
import { people, rb, setHtml } from '../ruby'
import { meshComplete, minCapacity, playerCount, startBlock, type StartBlock } from '../state'
import { wakeLockSupported } from '../wakelock'
import { capacityButtons, esc, syncCapacityButtons, WIFI_HELP, WIFI_TIP, type Screen } from './common'

export interface LobbyOptions {
  onReady(ready: boolean): void
  onLeave(): void
}

const BLOCK_TEXT: Record<Exclude<StartBlock, null>, string> = {
  'need-players': rb`人数《にんずう》がそろうと開始《かいし》できます`,
  'too-many': rb`選《えら》んだ人数《にんずう》より多《おお》く参加《さんか》しています`,
  disconnected: rb`接続《せつぞく》が切《き》れている人《ひと》がいます`,
  'not-ready': rb`全員《ぜんいん》の「準備《じゅんび》OK」を待《ま》っています`,
  mesh: rb`全員《ぜんいん》がつながるのを待《ま》っています`,
}

const NET_ERROR_TEXT: Record<string, string> = {
  'relay-failed': rb`中継《ちゅうけい》サーバーにつながりません。通信環境《つうしんかんきょう》を確認《かくにん》して、時間《じかん》をおいて試《ため》してください`,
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
  root.innerHTML = rb`
    <main class="screen lobby">
      <header class="room-head">
        <div class="room-label">ルームコード</div>
        <div class="room-code">${esc(code)}</div>
      </header>
      <div class="qr-wrap"><img id="qr" class="qr" alt="参加用のQRコード" /></div>
      <p class="tip">QRコードを読《よ》み取《と》るか、コードを入力《にゅうりょく》して参加《さんか》します。<br />${WIFI_TIP}</p>
      <div id="dyn"></div>
      <div id="capBox" class="field" hidden>
        <span>参加人数《さんかにんずう》を選《えら》び直《なお》す(参加済《さんかず》みの人数《にんずう》より少《すく》なくはできません)</span>
        ${capacityButtons()}
      </div>
      <button id="ready" class="btn primary"></button>
      <button id="start" class="btn go" hidden>ゲーム開始《かいし》</button>
      <p id="startNote" class="note"></p>
      <section class="howto">
        <h2>遊《あそ》び方《かた》</h2>
        <ol>
          <li>ゲームが始《はじ》まると画面《がめん》が真《ま》っ黒《くろ》になります。スマホを膝《ひざ》の上《うえ》などに置《お》きます。</li>
          <li>ジョーカーを持《も》っている人《ひと》は、画面《がめん》のどこかを約《やく》1秒《びょう》、長押《ながお》しします。押《お》した端末《たんまつ》には何《なに》も出《で》ません。</li>
          <li>3秒後《びょうご》、全員《ぜんいん》の画面《がめん》で同時《どうじ》に「SHUFFLE TIME」が始《はじ》まります。出目《でめ》の指示《しじ》どおりに手札《てふだ》を渡《わた》します。</li>
          <li>押《お》せるのは1ゲームに｜1人《ひとり》1回《かい》まで。残《のこ》り｜2人《ふたり》になると押《お》せません(｜2人《ふたり》で始《はじ》めたゲームでは押《お》せます)。</li>
          <li>あがったら、画面《がめん》の右上《みぎうえ》の「あがり」を2回《かい》タップします。</li>
        </ol>
      </section>
      <button id="leave" class="btn ghost"></button>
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
  // 1回のタップで出る(同じコードを入れれば戻れるので、確認は挟まない)
  $('leave').addEventListener('click', () => opts.onLeave())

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
          <span class="pstate ${r.ready ? 'ok' : ''}">${!r.connected ? rb`切断中《せつだんちゅう》` : r.ready ? rb`準備《じゅんび》OK` : rb`準備中《じゅんびちゅう》`}</span>
        </li>`,
      )
      .join('')

    const n = playerCount(s)
    const cap = s.shared.capacity
    let mesh = ''
    if (n === 1) mesh = rb`<p class="mesh">ほかの参加者《さんかしゃ》を待《ま》っています…</p>`
    else if (meshComplete(s)) mesh = rb`<p class="mesh ok">全員《ぜんいん》がつながっています</p>`
    else mesh = rb`<p class="mesh">接続《せつぞく》を確認《かくにん》しています…</p>`

    const alerts: string[] = []
    if (hostId === null) alerts.push(rb`ホストを探《さが》しています。ルームコードが正《ただ》しいか確認《かくにん》してください`)
    if (room.showWifiHelp) alerts.push(WIFI_HELP)
    if (room.netError && NET_ERROR_TEXT[room.netError]) alerts.push(NET_ERROR_TEXT[room.netError])
    if (!wakeLockSupported) alerts.push(rb`この端末《たんまつ》は画面《がめん》の点灯《てんとう》を保《たも》てません。自動《じどう》ロックをオフにしてください`)

    const html = rb`
      <h2 class="list-head"><span class="list-title">参加者《さんかしゃ》</span> <span>${hostId === null ? people(n) : rb`${people(cap)}中《ちゅう》 ${people(n)}`}</span></h2>
      <ul class="players">${list}</ul>
      ${mesh}
      ${alerts.map((a) => `<p class="alert">${a}</p>`).join('')}`
    if (html !== lastHtml) {
      dyn.innerHTML = html
      lastHtml = html
    }

    setHtml(ready, s.self.ready ? rb`準備《じゅんび》OK ✓(タップで取《と》り消《け》し)` : rb`準備《じゅんび》OK`)
    ready.classList.toggle('done', s.self.ready)

    setHtml($('leave'), room.isHost ? rb`ルームを閉《と》じる(全員《ぜんいん》が出《で》ます)` : rb`ルームを出《で》る`)
    capBox.hidden = !room.isHost
    if (room.isHost) syncCapacityButtons(capBox, cap, minCapacity(s))

    const block = startBlock(s)
    start.hidden = !room.isHost
    start.disabled = block !== null
    const note = room.isHost
      ? block
        ? block === 'need-players'
          ? rb`あと${people(cap - n)}そろうと開始《かいし》できます`
          : BLOCK_TEXT[block]
        : rb`全員《ぜんいん》そろいました。開始《かいし》できます`
      : hostId === null
        ? ''
        : rb`ホストがゲームを開始《かいし》するのを待《ま》っています`
    setHtml(startNote, note)
  }

  update()
  return { update, destroy() {} }
}
