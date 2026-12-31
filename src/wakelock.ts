// Screen Wake Lock API。ゲーム中の自動消灯を防ぐ。
export const wakeLockSupported = 'wakeLock' in navigator

let wanted = false
let sentinel: WakeLockSentinel | null = null

async function acquire() {
  if (!wakeLockSupported || !wanted || sentinel || document.visibilityState !== 'visible') return
  try {
    const s = await navigator.wakeLock.request('screen')
    sentinel = s
    s.addEventListener('release', () => {
      if (sentinel === s) sentinel = null
    })
    if (!wanted) void s.release()
  } catch {
    // 省電力モードなどで取得できないことがある。次の機会に取り直す
  }
}

export function setWakeLock(on: boolean): void {
  wanted = on
  if (on) void acquire()
  else if (sentinel) {
    void sentinel.release()
    sentinel = null
  }
}

// タブが前面に戻ったら取り直す
document.addEventListener('visibilitychange', () => void acquire())
