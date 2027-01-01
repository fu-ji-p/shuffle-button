// 設定ファイル。サイコロの配分や時間はここだけを書き換えれば変わる。
import type { Face } from './dice'

/**
 * アプリ固有の固定文字列。中継上の話題名と暗号鍵のもとに使う。
 * 出目の一覧を変えたら番号を上げる(古い版と混ざると、端末ごとに違う出目が出るため)
 */
export const APP_ID = 'kfj-babanuki-shuffle-button-v4'

/**
 * 公開の MQTT 中継サーバー(WebSocket)。全部に同時につなぎ、先に届いた方を使う。
 * 全員が同じ一覧を使う必要がある。
 */
export const BROKERS: readonly string[] = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
]

/** 名前の最大文字数 */
export const NAME_MAX = 20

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
  3: ['R1', 'L1', 'REV', 'SKULL'],
  4: ['R1', 'L1', 'R2', 'REV', 'SKULL'],
  5: ['R1', 'L1', 'R2', 'L2', 'REV', 'SKULL', 'SKULL'],
  6: ['R1', 'L1', 'R2', 'L2', 'R3', 'REV', 'SKULL', 'SKULL'],
  7: ['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'REV', 'SKULL', 'SKULL'],
  8: ['R1', 'L1', 'R2', 'L2', 'R3', 'L3', 'R4', 'REV', 'SKULL', 'SKULL'],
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
/** 新しいゲームが始まったことを、待機画面に出しておく時間 */
export const NEW_GAME_NOTICE_MS = 3000
/** 「ルームを出る」で抜けたあと、戻るボタンを出しておく時間 */
export const REJOIN_LIMIT_MS = 3 * 60 * 60 * 1000
/** 戻ったルームにだれもいないと判断するまでの時間 */
export const REJOIN_EMPTY_MS = 10000
export const SHOW_TOTAL_MS = WARNING_MS + ROULETTE_MS + RESULT_MS

/** ホストがこの時間戻らなければ引き継ぐ (F-42) */
export const HOST_TIMEOUT_MS = 15000
/** この時間つながらなければ Wi-Fi の案内を出す (F-05) */
export const MESH_WARNING_MS = 30000
/** ロビーで切断したままの人を一覧から消すまでの時間 */
export const LOBBY_PRUNE_MS = 30000
/** 生存確認を送る間隔 */
export const PING_INTERVAL_MS = 2000
/** この時間なにも届かない相手は切断とみなす */
export const PEER_TIMEOUT_MS = 7000
/** 自分の状態を送り直す間隔(取りこぼしの回復用) */
export const RESEND_INTERVAL_MS = 4000
