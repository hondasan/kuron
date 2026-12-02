export const TILE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const MAX_ROUNDS = 9;
export const GAMES_TO_WIN_MATCH = 2;

export const COLORS = Object.freeze({
  WHITE: 'white',
  BLACK: 'black',
});

export const SIDES = Object.freeze({
  HOST: 'host',
  GUEST: 'guest',
});

export const STATES = Object.freeze({
  LOBBY: 'LOBBY',
  MY_TURN: 'MY_TURN',
  OPPONENT_TURN: 'OPPONENT_TURN',
  JUDGING: 'JUDGING',
  ROUND_RESULT: 'ROUND_RESULT',
  GAME_END: 'GAME_END',
  MATCH_END: 'MATCH_END',
});

export const MSG = Object.freeze({
  HELLO: 'HELLO',
  GAME_START: 'GAME_START',
  PLAY_TILE: 'PLAY_TILE',
  OPPONENT_PLACED: 'OPPONENT_PLACED',
  ROUND_RESULT: 'ROUND_RESULT',
  READY_NEXT: 'READY_NEXT',
  REMATCH_REQUEST: 'REMATCH_REQUEST',
  TIMEOUT_AUTO_TILE: 'TIMEOUT_AUTO_TILE',
  REVEAL_REQUEST: 'REVEAL_REQUEST',
  REVEAL_HISTORY: 'REVEAL_HISTORY',
  PING: 'PING',
  PONG: 'PONG',
  LEAVE: 'LEAVE',
});

export const TIMINGS = Object.freeze({
  JUDGING_MS: 1200,
  ROUND_RESULT_MS: 1500,
  HOST_TIMEOUT_GRACE_MS: 2000,
  PEER_CONNECT_TIMEOUT_MS: 12000,
  HEARTBEAT_INTERVAL_MS: 2500,
  HEARTBEAT_TIMEOUT_MS: 7500,
  CPU_THINK_MIN_MS: 650,
  CPU_THINK_MAX_MS: 1050,
});

export const TURN_TIME_OPTIONS = [0, 30, 60];

export const ROOM_PREFIX = 'koolon-';
export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const ROOM_CODE_LENGTH = 5;

export const STORAGE_KEYS = Object.freeze({
  NICKNAME: 'koolon_nickname',
  MUTED: 'koolon_muted',
});
