import test from 'node:test';
import assert from 'node:assert/strict';

import { COLORS, SIDES, TILE_VALUES } from '../js/constants.js';
import {
  HostMatchController,
  countColors,
  evaluateGameWinner,
  evaluateMatchWinner,
  getNextFirstPlayer,
  getNextGameFirstPlayer,
  getTileColor,
  isUpsetRound,
  judgeRound,
  normalizeRoomId,
} from '../js/game-logic.js';
import { chooseAiTile } from '../js/ai.js';

test('getTileColor: 奇数は白、偶数は黒、範囲外は例外', () => {
  for (const odd of [1, 3, 5, 7, 9]) {
    assert.equal(getTileColor(odd), COLORS.WHITE);
  }
  for (const even of [2, 4, 6, 8]) {
    assert.equal(getTileColor(even), COLORS.BLACK);
  }
  assert.throws(() => getTileColor(0), RangeError);
  assert.throws(() => getTileColor(10), RangeError);
  assert.throws(() => getTileColor(1.5), RangeError);
});

test('countColors: 白と黒の枚数を正確に集計する', () => {
  assert.deepEqual(countColors(TILE_VALUES), { white: 5, black: 4 });
  assert.deepEqual(countColors([2, 4, 6]), { white: 0, black: 3 });
  assert.deepEqual(countColors([]), { white: 0, black: 0 });
});

test('judgeRound: 全81通り（1〜9 × 1〜9）の勝敗と下剋上を検証', () => {
  for (const h of TILE_VALUES) {
    for (const g of TILE_VALUES) {
      const actual = judgeRound(h, g);
      let expected;
      if (h === g) {
        expected = 'draw';
      } else if (h === 1 && g === 9) {
        expected = SIDES.HOST;
      } else if (h === 9 && g === 1) {
        expected = SIDES.GUEST;
      } else {
        expected = h > g ? SIDES.HOST : SIDES.GUEST;
      }
      assert.equal(actual, expected, `host=${h}, guest=${g}`);
    }
  }
  assert.equal(isUpsetRound(1, 9), true);
  assert.equal(isUpsetRound(9, 1), true);
  assert.equal(isUpsetRound(1, 8), false);
});

test('先攻決定ロジック: ラウンド継承とゲーム間先攻交代', () => {
  assert.equal(getNextFirstPlayer(SIDES.HOST, SIDES.GUEST), SIDES.HOST);
  assert.equal(getNextFirstPlayer(SIDES.GUEST, SIDES.HOST), SIDES.GUEST);
  assert.equal(getNextFirstPlayer('draw', SIDES.HOST), SIDES.HOST);
  assert.equal(getNextFirstPlayer('draw', SIDES.GUEST), SIDES.GUEST);

  assert.equal(getNextGameFirstPlayer(SIDES.HOST, SIDES.HOST), SIDES.GUEST);
  assert.equal(getNextGameFirstPlayer(SIDES.GUEST, SIDES.GUEST), SIDES.HOST);
  assert.equal(getNextGameFirstPlayer('draw', SIDES.HOST), SIDES.GUEST);
  assert.equal(getNextGameFirstPlayer('draw', SIDES.GUEST), SIDES.HOST);
});

test('evaluateGameWinner: 早期決着の境界値と9ラウンド終了判定', () => {
  // 3-0 で残り3ラウンド（ラウンド6終了時）はまだ逆転可能（3-3）なので継続
  assert.equal(evaluateGameWinner(3, 0, 6), null);
  // 3-0 で残り2ラウンド（ラウンド7終了時）は逆転不可能なので確定
  assert.equal(evaluateGameWinner(3, 0, 7), SIDES.HOST);
  // 5-0（ラウンド5終了時、残り4ラウンド）は確定
  assert.equal(evaluateGameWinner(5, 0, 5), SIDES.HOST);
  // 0-4（ラウンド6終了時、残り3ラウンド）はゲスト確定
  assert.equal(evaluateGameWinner(0, 4, 6), SIDES.GUEST);
  // 9ラウンド終了時に同点なら引き分け
  assert.equal(evaluateGameWinner(2, 2, 9), 'draw');
  assert.equal(evaluateGameWinner(4, 3, 9), SIDES.HOST);
});

test('evaluateMatchWinner & normalizeRoomId', () => {
  assert.equal(evaluateMatchWinner(1, 1), null);
  assert.equal(evaluateMatchWinner(2, 1), SIDES.HOST);
  assert.equal(evaluateMatchWinner(0, 2), SIDES.GUEST);

  assert.equal(normalizeRoomId(' ab34x '), 'koolon-ab34x');
  assert.equal(normalizeRoomId('KOOLON-XY9Z2'), 'koolon-xy9z2');
  assert.equal(normalizeRoomId('   '), '');
});

test('HostMatchController: 秘匿性・不正手拒否・答え合わせ合意ゲート・マッチ進行', () => {
  const ctrl = new HostMatchController({ turnTimeLimit: 30, rng: () => 0.1 }); // 0.1 < 0.5 → host先攻
  const g1 = ctrl.startNewMatch();
  assert.equal(g1.gameNumber, 1);
  assert.equal(g1.firstPlayer, SIDES.HOST);

  // 手番違い・ラウンド違いを拒否
  assert.equal(ctrl.submitTile(SIDES.GUEST, 1, 5).ok, false);
  assert.equal(ctrl.submitTile(SIDES.HOST, 2, 5).ok, false);

  // 5ラウンド連続ホスト勝利で早期決着するシナリオ
  for (let r = 1; r <= 5; r += 1) {
    const firstVal = r + 4; // 5,6,7,8,9
    const secondVal = r; // 1,2,3,4,5 -> 常にホスト勝ち（R5は9 vs 5）
    const p1 = ctrl.submitTile(SIDES.HOST, r, firstVal);
    assert.equal(p1.ok, true);
    assert.equal(p1.phase, 'first_placed');
    assert.equal('value' in p1, false);

    // 同じタイルの再利用不可（既に消費済み）
    const p2 = ctrl.submitTile(SIDES.GUEST, r, secondVal);
    assert.equal(p2.ok, true);
    assert.equal(p2.phase, 'round_resolved');

    // 公開結果に数字が絶対に含まれないこと
    assert.equal('hostVal' in p2.result, false);
    assert.equal('guestVal' in p2.result, false);
    assert.equal(p2.result.winner, SIDES.HOST);

    if (r < 5) {
      assert.equal(p2.result.gameWinner, null);
    } else {
      assert.equal(p2.result.gameWinner, SIDES.HOST);
      assert.equal(p2.result.hostGames, 1);
      assert.equal(p2.result.matchWinner, null);
    }
  }

  // 使用済みタイル再提出不可（ゲーム終了済み）
  assert.equal(ctrl.submitTile(SIDES.HOST, 6, 1).ok, false);

  // 答え合わせ：片方のみの希望では開示されない
  assert.equal(ctrl.getRevealHistory(), null);
  const rev1 = ctrl.requestReveal(SIDES.HOST);
  assert.equal(rev1.agreed, false);
  assert.equal(rev1.rounds, null);
  assert.equal(ctrl.getRevealHistory(), null);

  // 双方合意後のみ開示
  const rev2 = ctrl.requestReveal(SIDES.GUEST);
  assert.equal(rev2.agreed, true);
  assert.equal(rev2.rounds.length, 5);
  assert.deepEqual(rev2.rounds[0], { round: 1, hostVal: 5, guestVal: 1, winner: SIDES.HOST });

  // 次ゲーム合意 → 第2ゲームは前ゲーム敗者の guest が先攻
  assert.equal(ctrl.requestReadyNext(SIDES.HOST), false);
  assert.equal(ctrl.requestReadyNext(SIDES.GUEST), true);
  const g2 = ctrl.startNextGame();
  assert.equal(g2.gameNumber, 2);
  assert.equal(g2.firstPlayer, SIDES.GUEST);
  assert.equal(ctrl.getRevealHistory(), null);

  // pickAutoTile が手札内の値を返すこと
  const autoTile = ctrl.pickAutoTile(SIDES.GUEST);
  assert.equal(TILE_VALUES.includes(autoTile), true);
});

test('chooseAiTile: easy/hard ともに常に合法手を返しエッジケースに耐える', () => {
  for (const difficulty of ['easy', 'hard']) {
    for (let i = 0; i < 40; i += 1) {
      const hand = [1, 4, 7, 9];
      const pickFirst = chooseAiTile({
        aiHand: hand,
        opponentRemainingCounts: { white: 2, black: 2 },
        opponentPlacedColor: null,
        history: [{ aiVal: 6, opponentColor: COLORS.WHITE, winner: 'ai' }],
        difficulty,
      });
      assert.equal(hand.includes(pickFirst), true);

      const pickSecond = chooseAiTile({
        aiHand: hand,
        opponentRemainingCounts: { white: 0, black: 3 },
        opponentPlacedColor: COLORS.BLACK,
        history: [],
        difficulty,
      });
      assert.equal(hand.includes(pickSecond), true);
    }

    assert.equal(
      chooseAiTile({
        aiHand: [3],
        opponentRemainingCounts: { white: 1, black: 0 },
        opponentPlacedColor: COLORS.WHITE,
        difficulty,
      }),
      3,
    );
  }
});
