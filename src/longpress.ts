// 長押しとキー入力の検出。押下中も成立後も、画面には何も出さない (F-11)。

/**
 * el の上での長押しと、任意のキーの長押し (F-16) を検出する。
 * data-no-press を付けた要素の上では反応しない。戻り値は解除用の関数。
 */
export function attachLongPress(el: HTMLElement, ms: number, onFire: () => void): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  const start = (key: string) => {
    if (timers.has(key)) return
    timers.set(
      key,
      setTimeout(() => {
        // 離すまで同じ押下では再発動しない
        timers.set(key, setTimeout(() => {}, 0))
        onFire()
      }, ms),
    )
  }
  const end = (key: string) => {
    const t = timers.get(key)
    if (t !== undefined) clearTimeout(t)
    timers.delete(key)
  }

  const skip = (e: Event) => e.target instanceof Element && e.target.closest('[data-no-press]') !== null

  const down = (e: PointerEvent) => {
    if (!skip(e)) start(`p${e.pointerId}`)
  }
  const up = (e: PointerEvent) => end(`p${e.pointerId}`)
  const keyDown = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.target instanceof HTMLInputElement) return
    start(`k${e.code}`)
  }
  const keyUp = (e: KeyboardEvent) => end(`k${e.code}`)
  const stop = (e: Event) => e.preventDefault()
  const clear = () => [...timers.keys()].forEach(end)

  el.addEventListener('pointerdown', down)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('contextmenu', stop)
  el.addEventListener('selectstart', stop)
  el.addEventListener('dblclick', stop)
  el.addEventListener('touchmove', stop, { passive: false })
  el.addEventListener('gesturestart', stop)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', clear)

  return () => {
    clear()
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.removeEventListener('contextmenu', stop)
    el.removeEventListener('selectstart', stop)
    el.removeEventListener('dblclick', stop)
    el.removeEventListener('touchmove', stop)
    el.removeEventListener('gesturestart', stop)
    window.removeEventListener('keydown', keyDown)
    window.removeEventListener('keyup', keyUp)
    window.removeEventListener('blur', clear)
  }
}
