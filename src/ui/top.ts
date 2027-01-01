import { DEFAULT_CAPACITY, NAME_MAX } from '../config'
import { normalizeCode } from '../room'
import { rb, setHtml } from '../ruby'
import { clipName } from '../state'
import { scanRoomCode } from './scanner'
import { capacityButtons, esc, syncCapacityButtons, WIFI_TIP, type Screen } from './common'

export interface TopOptions {
  name: string
  code: string
  /** QRコードや参加用URLから開いたとき true。名前の欄と「参加する」だけを出す */
  invited: boolean
  /** ふりがな付きの HTML */
  message: string
  /** さっき抜けたルームのコード。なければ null */
  rejoinCode: string | null
  onRejoin(code: string): void
  /** QRコードを読み取ったが、名前がまだのとき。名前を入れる画面へ移る */
  onScanned(code: string): void
  onCreate(name: string, capacity: number): void
  onJoin(name: string, code: string): void
  /** 招待の画面から、普段のトップ画面へ移る */
  onHome(): void
}

export function mountTop(root: HTMLElement, opts: TopOptions): Screen {
  return opts.invited ? mountInvited(root, opts) : mountHome(root, opts)
}

const nameField = (name: string) => rb`
      <label class="field">
        <span>なまえ(${NAME_MAX}文字《もじ》まで)</span>
        <input id="name" type="text" maxlength="${NAME_MAX}" autocomplete="off" enterkeyhint="done"
          placeholder="れい: たろう" value="${esc(name)}" />
      </label>`

/** 名前の欄を読む。空なら案内を出して null を返す */
function readName(root: HTMLElement): string | null {
  const input = root.querySelector<HTMLInputElement>('#name')!
  const v = clipName(input.value)
  if (v) return v
  setHtml(root.querySelector('#error')!, rb`なまえを入《い》れてください`)
  input.focus()
  return null
}

/** QRコードから開いたときの画面 */
function mountInvited(root: HTMLElement, opts: TopOptions): Screen {
  root.innerHTML = rb`
    <main class="screen top">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true"></div>
        <h1>シャッフル<br />ボタン</h1>
      </div>
      ${opts.message ? `<p class="alert">${opts.message}</p>` : ''}
      <div class="room-head">
        <div class="room-label">参加《さんか》するルーム</div>
        <div class="room-code">${esc(opts.code)}</div>
      </div>
      ${nameField(opts.name)}
      <button id="join" class="btn primary">参加《さんか》する</button>
      <p id="error" class="error" role="alert"></p>
      <button id="home" class="btn ghost">ほかのルームに入《はい》る・ルームを作《つく》る</button>
    </main>`

  const join = () => {
    const n = readName(root)
    if (n) opts.onJoin(n, opts.code)
  }
  root.querySelector('#join')!.addEventListener('click', join)
  root.querySelector<HTMLInputElement>('#name')!.addEventListener('keydown', (e) => {
    // 日本語の変換を確定する Enter では参加しない
    if (e.key === 'Enter' && !e.isComposing) join()
  })
  root.querySelector('#home')!.addEventListener('click', () => opts.onHome())

  return { update() {}, destroy() {} }
}

function mountHome(root: HTMLElement, opts: TopOptions): Screen {
  root.innerHTML = rb`
    <main class="screen top">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true"></div>
        <h1>シャッフル<br />ボタン</h1>
        <p class="brand-sub">ババ抜《ぬ》きの「シャッフルタイム」をスマホで</p>
      </div>
      ${opts.message ? `<p class="alert">${opts.message}</p>` : ''}
      ${opts.rejoinCode ? rb`<button id="rejoin" class="btn go">さっきのルームに戻《もど》る<br /><span class="rejoin-code">${esc(opts.rejoinCode)}</span></button>` : ''}
      ${nameField(opts.name)}
      <div class="field">
        <span>参加人数《さんかにんずう》(ルームを作《つく》る人《ひと》が選《えら》びます)</span>
        ${capacityButtons()}
      </div>
      <button id="create" class="btn primary">ルームを作《つく》る</button>
      <div class="divider"><span>または</span></div>
      <button id="scan" class="btn">QRコードを読《よ》み取《と》って参加《さんか》</button>
      <label class="field">
        <span>ルームコード(6文字《もじ》)</span>
        <input id="code" class="code-input" type="text" maxlength="6" autocomplete="off"
          autocapitalize="characters" spellcheck="false" enterkeyhint="go"
          placeholder="ABC234" value="${esc(opts.code)}" />
      </label>
      <button id="join" class="btn">参加《さんか》する</button>
      <p id="error" class="error" role="alert"></p>
      <p class="tip">${WIFI_TIP}</p>
      <div class="kofi">
        <p>☕ このアプリが役《やく》に立《た》ったら、コーヒー｜1杯分《いっぱいぶん》の支援《しえん》をいただけると嬉《うれ》しいです</p>
        <a href="https://ko-fi.com/fu_ji_p" target="_blank" rel="noopener noreferrer" aria-label="Ko-fiでサポートする">
          <img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Ko-fi でサポートする" height="36" />
        </a>
      </div>
    </main>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!
  const code = $<HTMLInputElement>('code')
  const error = $('error')

  code.addEventListener('input', () => {
    code.value = normalizeCode(code.value)
  })
  let capacity = DEFAULT_CAPACITY
  syncCapacityButtons(root, capacity)
  for (const b of root.querySelectorAll<HTMLButtonElement>('.cap')) {
    b.addEventListener('click', () => {
      capacity = Number(b.dataset.cap)
      syncCapacityButtons(root, capacity)
    })
  }
  root.querySelector('#rejoin')?.addEventListener('click', () => opts.onRejoin(opts.rejoinCode!))
  $('create').addEventListener('click', () => {
    const n = readName(root)
    if (n) opts.onCreate(n, capacity)
  })
  const join = () => {
    const n = readName(root)
    if (!n) return
    const c = normalizeCode(code.value)
    if (c.length !== 6) {
      setHtml(error, rb`ルームコードは6文字《もじ》です`)
      code.focus()
      return
    }
    opts.onJoin(n, c)
  }
  $('join').addEventListener('click', join)
  $('scan').addEventListener('click', async () => {
    const c = await scanRoomCode()
    if (!c) return
    const n = clipName(root.querySelector<HTMLInputElement>('#name')!.value)
    if (n) opts.onJoin(n, c)
    else opts.onScanned(c)
  })
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join()
  })

  return { update() {}, destroy() {} }
}
