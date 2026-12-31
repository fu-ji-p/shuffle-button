// 設定ファイル。サイコロの配分や時間はここだけを書き換えれば変わる。
import type { Face } from './dice'

/** Trystero の appId。アプリ固有の固定文字列 */
export const APP_ID = 'kfj-babanuki-shuffle-button-v1'

/** ホストが選べる参加人数 */
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 8
export const DEFAULT_CAPACITY = 4

/** 発動できる残り人数の下限。2人で始めたゲームだけは残り2人でも発動できる */
export const MIN_ACTIVE = 3

/**
 * 残り人数ごとの出目の一覧(仮の配分)。面の数は決まっておらず、各面は等確率。
 * 同じ面を複数書くと、そのぶん出やすくなる。
 */
export const DICE: Record<number, readonly Face[]> = {
  2: ['SWAP', 'SWAP', 'SKULL'],
  3: ['R1', 'L1', 'SKULL'],
  4: ['R1', 'L1', 'R2', 'SKULL'],
  5: ['R1', 'L1', 'R2', 'L2', 'SKULL', 'SKULL'],
  6: ['R1', 'L1', 'R2', 'L2', 'R3', 'SKULL', 'SKULL'],
  7: ['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'SKULL', 'SKULL'],
  8: ['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'R4', 'SKULL', 'SKULL'],
}

/** 長押しの成立時間 (F-10) */
export const LONG_PRESS_MS = 800
/** 発動成立から演出開始まで (F-20) */
export const FIRE_DELAY_MS = 3000
/** 同時押しとみなす時間 */
export const COLLISION_WINDOW_MS = 500
/** 前回の発動からの間隔。押す側の判定 (F-12 e) */
export const COOLDOWN_MS = 20000
/** 受け取る側の判定 (F-17)。端末間の受信時刻のずれの分だけ甘くする */
export const COOLDOWN_VERIFY_MS = 19000

/** 演出の長さ (F-21) */
export const WARNING_MS = 2000
export const ROULETTE_MS = 3000
export const RESULT_MS = 10000
export const SHOW_TOTAL_MS = WARNING_MS + ROULETTE_MS + RESULT_MS

/** ホストがこの時間戻らなければ引き継ぐ (F-42) */
export const HOST_TIMEOUT_MS = 15000
/** この時間つながらなければ Wi-Fi の案内を出す (F-05) */
export const MESH_WARNING_MS = 30000
/** ロビーで切断したままの人を一覧から消すまでの時間 */
export const LOBBY_PRUNE_MS = 30000
/** 相手ごとの生存確認の間隔 */
export const PING_INTERVAL_MS = 5000
