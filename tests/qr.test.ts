import { describe, expect, it } from 'vitest'
import { roomFromQr } from '../src/qr'

describe('QRコードの中身', () => {
  it('参加用のURLか、6文字のコードからルームコードを取り出す', () => {
    expect(roomFromQr('https://fu-ji-p.github.io/shuffle-button/?room=X4EWX9')).toBe('X4EWX9')
    expect(roomFromQr(' x4ewx9 ')).toBe('X4EWX9')
  })
  it('関係のないQRコードは受け付けない', () => {
    for (const s of ['https://example.com/', 'https://example.com/?room=toolong1', 'WIFI:S:home;;', '', 'あいうえおか'])
      expect(roomFromQr(s)).toBeNull()
  })
})
