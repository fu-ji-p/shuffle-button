import { defineConfig } from 'vitest/config'

// GitHub Pages の「ユーザー名.github.io/リポジトリ名/」で動くよう、相対パスで出力する
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
