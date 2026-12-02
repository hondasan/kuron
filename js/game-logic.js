import {
  COLORS,
  GAMES_TO_WIN_MATCH,
  MAX_ROUNDS,
  ROOM_PREFIX,
  SIDES,
  TILE_VALUES,
} from './constants.js';

/**
 * タイル値（1〜9）の色を返す。奇数=white、偶数=black。
 * @param {number} value
 * @returns {'white'|'black'}
 */
export function getTileColor(value) {
  if (!Number.isInteger(value) || value < 1 || value > 9) {
    throw new RangeError(`Invalid tile value: ${value}`);
  }
  return value % 2 === 1 ? COLORS.WHITE : COLORS.BLACK;
}

/**
 * タイル配列から白・黒の残数を集計する。
 * @param {number[]} tiles
 * @returns {{ white: number, black: number }}
 */
export function countColors(tiles) {
  let white = 0;
  let black = 0;
  for (const val of tiles) {
    if (getTileColor(val) === COLORS.WHITE) {
      white += 1;
    } else {
      black += 1;
    }
  }
  return { white, black };
}

/**
 * 1ラウンドの勝敗を判定する（1 vs 9 の下剋上ルールを含む）。
 * @param {number} hostVal
 * @param {number} guestVal
 * @returns {'host'|'guest'|'draw'}
 */
export function judgeRound(hostVal, guestVal) {
  getTileColor(hostVal);
  getTileColor(guestVal);

  if (hostVal === guestVal) {
    return 'draw';
  }
  if (hostVal === 1 && guestVal === 9) {
    return SIDES.HOST;
  }
  if (hostVal === 9 && guestVal === 1) {
    return SIDES.GUEST;
  }
  return hostVal > guestVal ? SIDES.HOST : SIDES.GUEST;
}

/**
 * 答え合わせ開示後表示用の下剋上判定（1 vs 9）。
 * @param {number} hostVal
 * @param {number} guestVal
 * @returns {boolean}
 */
export function isUpsetRound(hostVal, guestVal) {
  return (hostVal === 1 && guestVal === 9) || (hostVal === 9 && guestVal === 1);
}

/**
 * 次ラウンドの先攻を決定する。引き分け時は前ラウンドの先攻を維持。
 * @param {'host'|'guest'|'draw'} roundWinner
 * @param {'host'|'guest'} currentFirst
 * @returns {'host'|'guest'}
 */
export function getNextFirstPlayer(roundWinner, currentFirst) {
  if (roundWinner === 'draw') {
    return currentFirst;
  }
  return roundWinner;
}

/**
 * 第2ゲーム以降のラウンド1先攻を決定する。
 * 前ゲームの敗者が先攻、前ゲームが引き分けなら前ゲーム初手先攻と交互。
 * @param {'host'|'guest'|'draw'} prevGameWinner
 * @param {'host'|'guest'} prevGameFirst
 * @returns {'host'|'guest'}
 */
export function getNextGameFirstPlayer(prevGameWinner, prevGameFirst) {
  if (prevGameWinner === SIDES.HOST) {
    return SIDES.GUEST;
  }
  if (prevGameWinner === SIDES.GUEST) {
    return SIDES.HOST;
  }
  return prevGameFirst === SIDES.HOST ? SIDES.GUEST : SIDES.HOST;
}

/**
 * 現在のラウンド終了時点でのゲーム勝敗を評価する（早期決着含む）。
 * @param {number} hostWins
 * @param {number} guestWins
 * @param {number} roundNumber 完了したラウンド番号（1〜9）
 * @returns {'host'|'guest'|'draw'|null}
 */
export function evaluateGameWinner(hostWins, guestWins, roundNumber) {
  const remainingRounds = MAX_ROUNDS - roundNumber;
  if (Math.abs(hostWins - guestWins) > remainingRounds) {
    return hostWins > guestWins ? SIDES.HOST : SIDES.GUEST;
  }
  if (roundNumber >= MAX_ROUNDS) {
    if (hostWins > guestWins) return SIDES.HOST;
    if (guestWins > hostWins) return SIDES.GUEST;
    return 'draw';
  }
  return null;
}

/**
 * マッチ勝者（2ゲーム先取）を評価する。
 * @param {number} hostGames
 * @param {number} guestGames
 * @returns {'host'|'guest'|null}
 */
export function evaluateMatchWinner(hostGames, guestGames) {
  if (hostGames >= GAMES_TO_WIN_MATCH) return SIDES.HOST;
  if (guestGames >= GAMES_TO_WIN_MATCH) return SIDES.GUEST;
  return null;
}

/**
 * ルームID入力文字列を正規化する。
 * @param {string} raw
 * @returns {string}
 */
export function normalizeRoomId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  return cleaned.startsWith(ROOM_PREFIX) ? cleaned : `${ROOM_PREFIX}${cleaned}`;
}

/**
 * 相手側サイドを返す。
 * @param {'host'|'guest'} side
 * @returns {'host'|'guest'}
 */
export function oppositeSide(side) {
  return side === SIDES.HOST ? SIDES.GUEST : SIDES.HOST;
}

/**
 * ホスト権威型のマッチ＆ゲーム状態コントローラー。
 * 相手の数字を秘匿したまま公開ペイロードを生成し、双方合意時のみ答え合わせ履歴を開示する。
 */
export class HostMatchController {
  /**
   * @param {{ turnTimeLimit?: number, rng?: () => number }} [options]
   */
  constructor({ turnTimeLimit = 0, rng = Math.random } = {}) {
    this.turnTimeLimit = turnTimeLimit;
    this.rng = rng;
    this.gameNumber = 0;
    this.hostGames = 0;
    this.guestGames = 0;
    this.matchWinner = null;
    this._resetGameState(SIDES.HOST);
  }

  /**
   * @param {'host'|'guest'} firstPlayer
   */
  _resetGameState(firstPlayer) {
    this.round = 1;
    this.gameFirstPlayer = firstPlayer;
    this.firstPlayer = firstPlayer;
    this.hands = {
      [SIDES.HOST]: [...TILE_VALUES],
      [SIDES.GUEST]: [...TILE_VALUES],
    };
    this.pending = {
      [SIDES.HOST]: null,
      [SIDES.GUEST]: null,
    };
    this.hostWins = 0;
    this.guestWins = 0;
    this.gameWinner = null;
    this.roundHistory = [];
    this.revealVotes = { [SIDES.HOST]: false, [SIDES.GUEST]: false };
    this.readyNextVotes = { [SIDES.HOST]: false, [SIDES.GUEST]: false };
    this.rematchVotes = { [SIDES.HOST]: false, [SIDES.GUEST]: false };
  }

  /**
   * 新規マッチを開始し、GAME_START ペイロード情報を返す。
   */
  startNewMatch() {
    this.gameNumber = 1;
    this.hostGames = 0;
    this.guestGames = 0;
    this.matchWinner = null;
    const first = this.rng() < 0.5 ? SIDES.HOST : SIDES.GUEST;
    this._resetGameState(first);
    return this.getGameStartPayload();
  }

  /**
   * 次のゲームを開始し、GAME_START ペイロード情報を返す。
   */
  startNextGame() {
    if (this.matchWinner !== null || this.gameWinner === null) {
      throw new Error('Cannot start next game before current game finishes or after match ends');
    }
    this.gameNumber += 1;
    const nextFirst = getNextGameFirstPlayer(this.gameWinner, this.gameFirstPlayer);
    this._resetGameState(nextFirst);
    return this.getGameStartPayload();
  }

  getGameStartPayload() {
    return {
      gameNumber: this.gameNumber,
      firstPlayer: this.firstPlayer,
      hostGames: this.hostGames,
      guestGames: this.guestGames,
      turnTimeLimit: this.turnTimeLimit,
    };
  }

  /**
   * 現在の手番サイドを返す。両者配置済みまたはゲーム終了時は null。
   * @returns {'host'|'guest'|null}
   */
  getCurrentTurnSide() {
    if (this.gameWinner !== null) return null;
    if (this.pending[this.firstPlayer] === null) {
      return this.firstPlayer;
    }
    const second = oppositeSide(this.firstPlayer);
    if (this.pending[second] === null) {
      return second;
    }
    return null;
  }

  /**
   * 指定サイドの残り手札からランダムに1枚選ぶ（タイムアウト自動配置用）。
   * @param {'host'|'guest'} side
   * @returns {number}
   */
  pickAutoTile(side) {
    const hand = this.hands[side];
    if (!hand || hand.length === 0) {
      throw new Error(`No remaining tiles for ${side}`);
    }
    const idx = Math.floor(this.rng() * hand.length);
    return hand[Math.min(idx, hand.length - 1)];
  }

  /**
   * タイルを提出する。
   * @param {'host'|'guest'} side
   * @param {number} round
   * @param {number} value
   */
  submitTile(side, round, value) {
    if (this.gameWinner !== null || this.matchWinner !== null) {
      return { ok: false, reason: 'GAME_ALREADY_ENDED' };
    }
    if (round !== this.round) {
      return { ok: false, reason: 'ROUND_MISMATCH' };
    }
    const expectedSide = this.getCurrentTurnSide();
    if (side !== expectedSide) {
      return { ok: false, reason: 'NOT_YOUR_TURN' };
    }
    const hand = this.hands[side];
    const idx = hand.indexOf(value);
    if (idx === -1) {
      return { ok: false, reason: 'TILE_NOT_AVAILABLE' };
    }

    hand.splice(idx, 1);
    this.pending[side] = value;

    // 先攻の配置完了
    if (side === this.firstPlayer) {
      return {
        ok: true,
        phase: 'first_placed',
        round: this.round,
        side,
        color: getTileColor(value),
      };
    }

    // 後攻の配置完了 → ラウンド判定
    const hostVal = this.pending[SIDES.HOST];
    const guestVal = this.pending[SIDES.GUEST];
    const hostColor = getTileColor(hostVal);
    const guestColor = getTileColor(guestVal);
    const winner = judgeRound(hostVal, guestVal);

    if (winner === SIDES.HOST) {
      this.hostWins += 1;
    } else if (winner === SIDES.GUEST) {
      this.guestWins += 1;
    }

    const completedRound = this.round;
    const nextFirst = getNextFirstPlayer(winner, this.firstPlayer);
    const gameWinner = evaluateGameWinner(this.hostWins, this.guestWins, completedRound);

    if (gameWinner === SIDES.HOST) {
      this.hostGames += 1;
    } else if (gameWinner === SIDES.GUEST) {
      this.guestGames += 1;
    }

    const matchWinner = evaluateMatchWinner(this.hostGames, this.guestGames);
    this.gameWinner = gameWinner;
    this.matchWinner = matchWinner;

    this.roundHistory.push({
      round: completedRound,
      hostVal,
      guestVal,
      hostColor,
      guestColor,
      winner,
    });

    // 次ラウンド準備（ゲーム継続時）
    if (gameWinner === null) {
      this.round += 1;
      this.firstPlayer = nextFirst;
      this.pending[SIDES.HOST] = null;
      this.pending[SIDES.GUEST] = null;
    }

    // 注意: 公開結果には数字 (hostVal / guestVal) を含めない
    return {
      ok: true,
      phase: 'round_resolved',
      result: {
        round: completedRound,
        winner,
        hostColor,
        guestColor,
        hostWins: this.hostWins,
        guestWins: this.guestWins,
        nextFirst,
        gameWinner,
        matchWinner,
        hostGames: this.hostGames,
        guestGames: this.guestGames,
      },
    };
  }

  /**
   * 答え合わせ（履歴公開）希望を登録する。双方合意時のみ rounds を返す。
   * @param {'host'|'guest'} side
   */
  requestReveal(side) {
    if (this.gameWinner === null) {
      return { ok: false, agreed: false, rounds: null };
    }
    this.revealVotes[side] = true;
    const agreed = this.revealVotes[SIDES.HOST] && this.revealVotes[SIDES.GUEST];
    return {
      ok: true,
      agreed,
      rounds: agreed ? this.getRevealHistory() : null,
    };
  }

  /**
   * 双方合意後のみ数字入りラウンド履歴を返す。未合意時は null。
   */
  getRevealHistory() {
    if (
      this.gameWinner === null ||
      !this.revealVotes[SIDES.HOST] ||
      !this.revealVotes[SIDES.GUEST]
    ) {
      return null;
    }
    return this.roundHistory.map((item) => ({
      round: item.round,
      hostVal: item.hostVal,
      guestVal: item.guestVal,
      winner: item.winner,
    }));
  }

  /**
   * 次ゲーム進行の合意を登録する。
   * @param {'host'|'guest'} side
   * @returns {boolean} 双方合意に達したか
   */
  requestReadyNext(side) {
    if (this.gameWinner === null || this.matchWinner !== null) {
      return false;
    }
    this.readyNextVotes[side] = true;
    return this.readyNextVotes[SIDES.HOST] && this.readyNextVotes[SIDES.GUEST];
  }

  /**
   * リマッチの合意を登録する。
   * @param {'host'|'guest'} side
   * @returns {boolean} 双方合意に達したか
   */
  requestRematch(side) {
    if (this.matchWinner === null) {
      return false;
    }
    this.rematchVotes[side] = true;
    return this.rematchVotes[SIDES.HOST] && this.rematchVotes[SIDES.GUEST];
  }
}
