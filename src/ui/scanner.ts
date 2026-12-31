import { roomFromQr } from '../qr'
import { rb, setHtml } from '../ruby'

const SCAN_INTERVAL_MS = 150
/** 読み取りに使う画像の長辺。大きすぎると遅くなる */
const SCAN_SIZE = 640

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError')
    return rb`カメラを使《つか》えません。ブラウザの設定《せってい》で、このページにカメラを許可《きょか》してください`
  if (name === 'NotFoundError') return rb`カメラが見《み》つかりません`
  return rb`カメラを開《ひら》けませんでした。スマホのカメラアプリで読《よ》み取《と》るか、ルームコードを入力《にゅうりょく》してください`
}

/**
 * カメラを開いてQRコードを読み取る。ルームコードが読めたら返し、やめたときは null を返す。
 * 映像はこの端末の中だけで調べ、保存も送信もしない。
 */
export function scanRoomCode(): Promise<string | null> {
  return new Promise((resolve) => {
    const el = document.createElement('div')
    el.className = 'scanner'
    el.innerHTML = rb`
      <video playsinline muted autoplay></video>
      <div class="scan-frame" aria-hidden="true"></div>
      <p class="scan-note" role="status">ホストの画面《がめん》のQRコードを映《うつ》してください</p>
      <button type="button" class="btn">やめる</button>`
    document.body.append(el)
    const video = el.querySelector('video')!
    const note = el.querySelector('.scan-note')!

    let done = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (code: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      document.removeEventListener('visibilitychange', onHide)
      el.remove()
      resolve(code)
    }
    // ほかのアプリに移ったら、カメラをつけたままにしない(許可を待っている間は閉じない)
    const onHide = () => {
      if (document.hidden && stream) finish(null)
    }
    document.addEventListener('visibilitychange', onHide)
    el.querySelector('button')!.addEventListener('click', () => finish(null))

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
      // 読み取りの部品は大きいので、使うときだけ読み込む
      const [{ default: jsQR }, media] = await Promise.all([
        import('jsqr'),
        navigator.mediaDevices
          .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
          .then((s) => {
            // 許可を待つ間に「やめる」が押されていたら、すぐ止める
            if (done) s.getTracks().forEach((t) => t.stop())
            else stream = s
            return s
          }),
      ])
      if (done) return
      video.srcObject = media
      await video.play()

      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const tick = () => {
        if (done) return
        const { videoWidth: vw, videoHeight: vh } = video
        if (vw && vh) {
          const scale = Math.min(1, SCAN_SIZE / Math.max(vw, vh))
          canvas.width = Math.round(vw * scale)
          canvas.height = Math.round(vh * scale)
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
          if (hit?.data) {
            const code = roomFromQr(hit.data)
            if (code) return finish(code)
            setHtml(note, rb`このアプリのQRコードではありません`)
          }
        }
        timer = setTimeout(tick, SCAN_INTERVAL_MS)
      }
      tick()
    }
    start().catch((e) => {
      if (done) return
      stream?.getTracks().forEach((t) => t.stop())
      setHtml(note, cameraError(e))
    })
  })
}
