import { COLORS, TILE_VALUES } from './constants.js';
import { getTileColor, judgeRound } from './game-logic.js';

/**
 * AI視点の勝敗スコアを返す。
 * judgeRound(hostVal, guestVal) を使い、AIをhost側として評価する。
 */
function scorePair(aiVal, oppVal) {
  const res = judgeRound(aiVal, oppVal);
  if (res === 'host') return 1.0;
  if (res === 'draw') return 0.12;
  return -1.0;
}

/**
 * 公開情報（相手の色・残り白黒枚数・過去ラウンドのAI手と相手色＆勝敗）のみから
 * 相手の残り候補タイルごとの重みを推定する。
 */
function estimateOpponentWeights(opponentRemainingCounts, history) {
  const weights = new Map();
  for (const val of TILE_VALUES) {
    const color = getTileColor(val);
    const rem = color === COLORS.WHITE ? opponentRemainingCounts.white : opponentRemainingCounts.black;
    weights.set(val, rem > 0 ? 1.0 : 0);
  }

  if (!Array.isArray(history) || history.length === 0) {
    return weights;
  }

  // 過去ラウンドで「相手がその色のタイルでAIの数字に勝った/負けた/引き分けた」情報から、
  // 既に消費された可能性が高い数字の残存重みを下げる（完全に0にはしない安全策）。
  for (const entry of history) {
    if (!entry || !entry.opponentColor || typeof entry.aiVal !== 'number') continue;
    const sameColorCandidates = TILE_VALUES.filter((v) => getTileColor(v) === entry.opponentColor);
    const matchingUsed = sameColorCandidates.filter((v) => {
      const outcomeIfOppWasV = judgeRound(entry.aiVal, v);
      // entry.winner は 'ai' | 'opponent' | 'draw'
      if (entry.winner === 'ai') return outcomeIfOppWasV === 'host';
      if (entry.winner === 'opponent') return outcomeIfOppWasV === 'guest';
      return outcomeIfOppWasV === 'draw';
    });

    if (matchingUsed.length > 0) {
      const decay = 1 / matchingUsed.length;
      for (const usedVal of matchingUsed) {
        const cur = weights.get(usedVal);
        if (cur > 0) {
          weights.set(usedVal, Math.max(0.08, cur * (1 - 0.65 * decay)));
        }
      }
    }
  }

  return weights;
}

/**
 * 確率的重み付き選択（ソフトマックス温度付き）。
 */
function pickSoftmax(scoredMoves, temperature, rng) {
  let maxScore = -Infinity;
  for (const m of scoredMoves) {
    if (m.score > maxScore) maxScore = m.score;
  }
  const exps = scoredMoves.map((m) => Math.exp((m.score - maxScore) / temperature));
  const sum = exps.reduce((a, b) => a + b, 0);
  let r = rng() * sum;
  for (let i = 0; i < scoredMoves.length; i += 1) {
    r -= exps[i];
    if (r <= 0) {
      return scoredMoves[i].tile;
    }
  }
  return scoredMoves[scoredMoves.length - 1].tile;
}

/**
 * 公平情報ベースのCPUタイル選択。
 * @param {{
 *   aiHand: number[],
 *   opponentRemainingCounts: { white: number, black: number },
 *   opponentPlacedColor: 'white'|'black'|null,
 *   history?: Array<{ aiVal: number, opponentColor: 'white'|'black', winner: 'ai'|'opponent'|'draw' }>,
 *   difficulty?: 'easy'|'hard',
 *   rng?: () => number
 * }} params
 * @returns {number}
 */
export function chooseAiTile({
  aiHand,
  opponentRemainingCounts,
  opponentPlacedColor = null,
  history = [],
  difficulty = 'hard',
  rng = Math.random,
}) {
  if (!Array.isArray(aiHand) || aiHand.length === 0) {
    throw new Error('aiHand must contain at least one tile');
  }
  if (aiHand.length === 1) {
    return aiHand[0];
  }

  if (difficulty === 'easy') {
    const idx = Math.floor(rng() * aiHand.length);
    return aiHand[Math.min(idx, aiHand.length - 1)];
  }

  const weights = estimateOpponentWeights(opponentRemainingCounts, history);
  const oppHasWhite = opponentRemainingCounts.white > 0;
  const oppHasBlack = opponentRemainingCounts.black > 0;

  if (opponentPlacedColor !== null) {
    // 後攻：相手が出した色（白 or 黒）に絞って期待値を計算
    const candidates = TILE_VALUES.filter(
      (v) => getTileColor(v) === opponentPlacedColor && weights.get(v) > 0,
    );
    const effectiveCandidates =
      candidates.length > 0
        ? candidates
        : TILE_VALUES.filter((v) => getTileColor(v) === opponentPlacedColor);

    const totalWeight = effectiveCandidates.reduce((acc, v) => acc + Math.max(0.1, weights.get(v)), 0);

    const scored = aiHand.map((tile) => {
      let ev = 0;
      for (const oppVal of effectiveCandidates) {
        const w = Math.max(0.1, weights.get(oppVal)) / totalWeight;
        ev += w * scorePair(tile, oppVal);
      }

      // 温存戦略・過剰戦力温存ペナルティ
      let strategicAdjust = 0;
      if (tile === 1 && opponentPlacedColor === COLORS.BLACK && oppHasWhite) {
        // 相手に白が残っているのに黒に対して1を切るのは勿体ない
        strategicAdjust -= 0.25;
      }
      if (tile === 9 && opponentPlacedColor === COLORS.WHITE) {
        // 相手の白に1が含まれているリスクを警戒
        strategicAdjust -= 0.12;
      }
      // 高いカードを温存する微小バイアス（同等の期待勝率なら温存しやすい手を選ぶ）
      strategicAdjust -= (tile - 5) * 0.015;

      return { tile, score: ev + strategicAdjust };
    });

    return pickSoftmax(scored, 0.22, rng);
  }

  // 先攻：自分が出した色を見た相手が最適に近い反撃をしてくることを織り込む
  const allOppCandidates = TILE_VALUES.filter((v) => weights.get(v) > 0);
  const effectiveOpp = allOppCandidates.length > 0 ? allOppCandidates : [...TILE_VALUES];

  const scored = aiHand.map((tile) => {
    // 相手視点で、AIのtileの色に対して良さそうな手を選ばれやすいと仮定
    let expectedAgainstBest = 0;
    let totalW = 0;

    for (const oppVal of effectiveOpp) {
      const baseW = Math.max(0.1, weights.get(oppVal));
      // 相手はAIの色を見て、有利になりやすい数字を選びやすいと重み付け
      const oppAdv = -scorePair(tile, oppVal);
      const responseFactor = Math.exp(oppAdv * 0.85);
      const w = baseW * responseFactor;
      expectedAgainstBest += w * scorePair(tile, oppVal);
      totalW += w;
    }

    const ev = totalW > 0 ? expectedAgainstBest / totalW : 0;

    let strategicAdjust = 0;
    if (tile === 1 && oppHasWhite) {
      // 先攻で1を出すと相手が白(9)と誤認しない限り中堅白や黒で処理されやすいため温存寄り
      strategicAdjust -= 0.14;
    }
    if (tile === 9 && oppHasWhite) {
      // 先攻9は白なので相手の1に狩られやすい
      strategicAdjust -= 0.16;
    }
    if (tile === 8 && oppHasBlack && !oppHasWhite) {
      // 相手の白（1と9）が尽きていれば8は強い
      strategicAdjust += 0.15;
    }
    // 序盤は中堅帯を少し優先し、極端な数字を温存
    strategicAdjust -= Math.abs(tile - 5) * 0.01;

    return { tile, score: ev + strategicAdjust };
  });

  return pickSoftmax(scored, 0.26, rng);
}
