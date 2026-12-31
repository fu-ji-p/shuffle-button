// 設定ファイル。サイコロの配分や時間はここだけを書き換えれば変わる。
import type { Face } from './dice'

/** Trystero の appId。アプリ固有の固定文字列 */
export const APP_ID = 'kfj-babanuki-shuffle-button-v1'

export const MIN_PLAYERS = 3
export const MAX_PLAYERS = 6

/**
 * 残り人数ごとの6面の内訳(仮の配分)。必ず6個ずつ書く。
 * 5 は「5人以上」を表す。
 */
export const DICE: Record<3 | 4 | 5, readonly Face[]> = {
  3: ['R1', 'R1', 'L1', 'L1', 'SKULL', 'SKULL'],
  4: ['R1', 'R1', 'L1', 'L1', 'OPP', 'SKULL'],
  5: ['R1', 'L1', 'R2', 'L2', 'SKULL', 'SKULL'],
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
