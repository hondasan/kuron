import { COLORS, MAX_ROUNDS, SIDES, STATES, TILE_VALUES } from './constants.js';
import { getTileColor, isUpsetRound } from './game-logic.js';

const CHINESE_CREST_SVG = `
<svg class="tile-emblem" viewBox="0 0 44 44" fill="none" aria-hidden="true">
  <polygon points="22,3 35,8.5 41,22 35,35.5 22,41 9,35.5 3,22 9,8.5" stroke="currentColor" stroke-width="1.8" />
  <polygon points="22,9 31,13 35,22 31,31 22,35 13,31 9,22 13,13" stroke="currentColor" stroke-width="1.2" opacity="0.7" />
  <rect x="17" y="17" width="10" height="10" transform="rotate(45 22 22)" stroke="currentColor" stroke-width="1.4" />
  <circle cx="22" cy="22" r="2.6" fill="currentColor" />
</svg>
`;

/**
 * UI レンダリング＆DOM操作モジュール。
 */
export class GameUI {
  constructor() {
    this.el = {
      lobbyScreen: document.getElementById('lobby-screen'),
      gameScreen: document.getElementById('game-screen'),

      nicknameInput: document.getElementById('nickname-input'),
      lobbyRulesBtn: document.getElementById('lobby-rules-btn'),
      lobbyMuteBtn: document.getElementById('lobby-mute-btn'),

      modeTabs: [...document.querySelectorAll('.mode-tab')],
      panelOnline: document.getElementById('panel-online'),
      panelCpu: document.getElementById('panel-cpu'),

      hostSetupBox: document.getElementById('host-setup-box'),
      hostWaitingBox: document.getElementById('host-waiting-box'),
      createRoomBtn: document.getElementById('create-room-btn'),
      hostErrorMsg: document.getElementById('host-error-msg'),
      waitingRoomId: document.getElementById('waiting-room-id'),
      inviteUrlInput: document.getElementById('invite-url-input'),
      copyInviteBtn: document.getElementById('copy-invite-btn'),
      cancelHostBtn: document.getElementById('cancel-host-btn'),

      joinRoomForm: document.getElementById('join-room-form'),
      roomIdInput: document.getElementById('room-id-input'),
      joinRoomBtn: document.getElementById('join-room-btn'),
      joinErrorMsg: document.getElementById('join-error-msg'),

      startCpuBtn: document.getElementById('start-cpu-btn'),

      gameBadge: document.getElementById('game-badge'),
      roundBadge: document.getElementById('round-badge'),
      modeBadge: document.getElementById('mode-badge'),
      gameRulesBtn: document.getElementById('game-rules-btn'),
      gameMuteBtn: document.getElementById('game-mute-btn'),
      leaveGameBtn: document.getElementById('leave-game-btn'),

      oppColorDot: document.getElementById('opp-color-dot'),
      oppName: document.getElementById('opp-name'),
      oppRoleTag: document.getElementById('opp-role-tag'),
      oppFirstBadge: document.getElementById('opp-first-badge'),
      oppTurnBadge: document.getElementById('opp-turn-badge'),
      oppGameStars: document.getElementById('opp-game-stars'),
      oppRoundWins: document.getElementById('opp-round-wins'),
      oppWhiteCount: document.getElementById('opp-white-count'),
      oppBlackCount: document.getElementById('opp-black-count'),
      oppWhiteTiles: document.getElementById('opp-white-tiles'),
      oppBlackTiles: document.getElementById('opp-black-tiles'),

      turnStatusText: document.getElementById('turn-status-text'),
      timerWrap: document.getElementById('timer-wrap'),
      timerBar: document.getElementById('timer-bar'),
      timerText: document.getElementById('timer-text'),
      oppSlot: document.getElementById('opp-slot'),
      mySlot: document.getElementById('my-slot'),
      judgeCore: document.getElementById('judge-core'),
      judgeLabel: document.getElementById('judge-label'),
      historyGrid: document.getElementById('history-grid'),

      myColorDot: document.getElementById('my-color-dot'),
      myName: document.getElementById('my-name'),
      myRoleTag: document.getElementById('my-role-tag'),
      myFirstBadge: document.getElementById('my-first-badge'),
      myGameStars: document.getElementById('my-game-stars'),
      myRoundWins: document.getElementById('my-round-wins'),
      myHandGrid: document.getElementById('my-hand-grid'),
      confirmTileBtn: document.getElementById('confirm-tile-btn'),

      resultOverlay: document.getElementById('result-overlay'),
      resultKicker: document.getElementById('result-kicker'),
      resultTitle: document.getElementById('result-title'),
      resultSubtitle: document.getElementById('result-subtitle'),
      resMyLabel: document.getElementById('res-my-label'),
      resMyScore: document.getElementById('res-my-score'),
      resMyGames: document.getElementById('res-my-games'),
      resOppLabel: document.getElementById('res-opp-label'),
      resOppScore: document.getElementById('res-opp-score'),
      resOppGames: document.getElementById('res-opp-games'),
      revealRequestBtn: document.getElementById('reveal-request-btn'),
      revealStatusText: document.getElementById('reveal-status-text'),
      revealTableWrap: document.getElementById('reveal-table-wrap'),
      revThMy: document.getElementById('rev-th-my'),
      revThOpp: document.getElementById('rev-th-opp'),
      revealTableBody: document.getElementById('reveal-table-body'),
      nextActionBtn: document.getElementById('next-action-btn'),
      nextWaitText: document.getElementById('next-wait-text'),
      resultLobbyBtn: document.getElementById('result-lobby-btn'),

      connectingOverlay: document.getElementById('connecting-overlay'),
      connectingRoomText: document.getElementById('connecting-room-text'),
      cancelConnectBtn: document.getElementById('cancel-connect-btn'),

      disconnectOverlay: document.getElementById('disconnect-overlay'),
      disconnectReason: document.getElementById('disconnect-reason'),
      disconnectLobbyBtn: document.getElementById('disconnect-lobby-btn'),

      rulesOverlay: document.getElementById('rules-overlay'),
      closeRulesBtn: document.getElementById('close-rules-btn'),

      toast: document.getElementById('toast'),
    };

    this._toastTimer = null;
    this._handButtons = new Map();
    this._buildHandGrid();
  }

  _buildHandGrid() {
    this.el.myHandGrid.innerHTML = '';
    for (const val of TILE_VALUES) {
      const color = getTileColor(val);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tile-btn ${color === COLORS.WHITE ? 'is-white' : 'is-black'}`;
      btn.dataset.value = String(val);
      btn.setAttribute('aria-label', `${val}（${color === COLORS.WHITE ? '白' : '黒'}）`);

      const numSpan = document.createElement('span');
      numSpan.className = 'tile-num';
      numSpan.textContent = String(val);

      const tagSpan = document.createElement('span');
      tagSpan.className = 'tile-color-tag';
      tagSpan.textContent = color === COLORS.WHITE ? '白' : '黒';

      btn.append(numSpan, tagSpan);
      this.el.myHandGrid.appendChild(btn);
      this._handButtons.set(val, btn);
    }
  }

  showScreen(name) {
    const isGame = name === 'game';
    this.el.lobbyScreen.hidden = isGame;
    this.el.gameScreen.hidden = !isGame;
  }

  switchLobbyTab(tabName) {
    for (const tab of this.el.modeTabs) {
      const active = tab.dataset.tab === tabName;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    this.el.panelOnline.hidden = tabName !== 'online';
    this.el.panelCpu.hidden = tabName !== 'cpu';
  }

  setMuteState(muted) {
    const icon = muted ? '🔇' : '🔊';
    this.el.lobbyMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.el.lobbyMuteBtn.querySelector('.mute-icon').textContent = icon;
    this.el.lobbyMuteBtn.querySelector('.mute-label').textContent = muted ? '音声オフ' : '音声オン';

    this.el.gameMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.el.gameMuteBtn.textContent = icon;
  }

  setHostWaiting({ waiting, roomId = '', inviteUrl = '' }) {
    this.el.hostSetupBox.hidden = waiting;
    this.el.hostWaitingBox.hidden = !waiting;
    if (waiting) {
      this.el.waitingRoomId.textContent = roomId;
      this.el.inviteUrlInput.value = inviteUrl;
      this.clearErrors();
    }
  }

  setHostError(msg) {
    this.el.hostErrorMsg.textContent = msg || '';
    this.el.hostErrorMsg.hidden = !msg;
  }

  setJoinError(msg) {
    this.el.joinErrorMsg.textContent = msg || '';
    this.el.joinErrorMsg.hidden = !msg;
  }

  clearErrors() {
    this.setHostError('');
    this.setJoinError('');
  }

  showConnecting(roomId) {
    this.el.connectingRoomText.textContent = `ルーム「${roomId}」に接続しています…`;
    this.el.connectingOverlay.hidden = false;
  }

  hideConnecting() {
    this.el.connectingOverlay.hidden = true;
  }

  showDisconnect(reason) {
    this.el.disconnectReason.textContent = reason || '対戦相手との接続が切れました。';
    this.el.disconnectOverlay.hidden = false;
  }

  hideDisconnect() {
    this.el.disconnectOverlay.hidden = true;
  }

  setRulesOpen(open) {
    this.el.rulesOverlay.hidden = !open;
  }

  showToast(message) {
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
    }
    this.el.toast.textContent = message;
    this.el.toast.hidden = false;
    this._toastTimer = setTimeout(() => {
      this.el.toast.hidden = true;
    }, 2400);
  }

  /**
   * 対戦画面全体のレンダリング（相手の数字は一切受け取らない）。
   */
  renderGame({
    gameNumber,
    round,
    modeLabel,
    mySide,
    myName,
    oppName,
    myGames,
    oppGames,
    myRoundWins,
    oppRoundWins,
    oppRemainingCounts,
    myAvailableSet,
    selectedTile,
    state,
    firstPlayer,
    myPlacedVal,
    oppPlacedColor,
    judgeVisual, // 'idle' | 'judging' | 'host' | 'guest' | 'draw'
    judgeLabel,
    historyItems, // Array<{ round, oppColor, winner, myVal, myColor }>
    turnStatusText,
  }) {
    const oppSide = mySide === SIDES.HOST ? SIDES.GUEST : SIDES.HOST;

    this.el.gameBadge.textContent = `${gameNumber}戦目`;
    this.el.roundBadge.textContent = `${round} / ${MAX_ROUNDS} 回`;
    this.el.modeBadge.textContent = modeLabel;

    // カラー・名前・先攻バッジ
    this.el.myColorDot.className = `side-dot ${mySide === SIDES.HOST ? 'side-host' : 'side-guest'}`;
    this.el.myName.textContent = myName;
    this.el.myRoleTag.textContent = mySide === SIDES.HOST ? '赤' : '青';
    this.el.myFirstBadge.hidden = firstPlayer !== mySide;

    this.el.oppColorDot.className = `side-dot ${oppSide === SIDES.HOST ? 'side-host' : 'side-guest'}`;
    this.el.oppName.textContent = oppName;
    this.el.oppRoleTag.textContent = oppSide === SIDES.HOST ? '赤' : '青';
    if (this.el.oppFirstBadge) {
      this.el.oppFirstBadge.hidden = firstPlayer !== oppSide;
    }
    this.el.oppTurnBadge.hidden = state !== STATES.OPPONENT_TURN;

    // 獲得戦数（金印）・現在の勝利数
    this._renderStars(this.el.myGameStars, myGames);
    this._renderStars(this.el.oppGameStars, oppGames);
    this.el.myRoundWins.textContent = String(myRoundWins);
    this.el.oppRoundWins.textContent = String(oppRoundWins);

    // 相手の残り手札（白5枠・黒4枠：残数のみ表示し位置からの推測を構造的に防止）
    this.el.oppWhiteCount.textContent = String(oppRemainingCounts.white);
    this.el.oppBlackCount.textContent = String(oppRemainingCounts.black);
    this._renderMiniBacks(this.el.oppWhiteTiles, oppRemainingCounts.white, 5, COLORS.WHITE);
    this._renderMiniBacks(this.el.oppBlackTiles, oppRemainingCounts.black, 4, COLORS.BLACK);

    // ステータス表示
    this.el.turnStatusText.textContent = turnStatusText;
    this.el.turnStatusText.classList.toggle('is-my-turn', state === STATES.MY_TURN);

    // スロット描画
    this._renderMySlot(myPlacedVal);
    this._renderOppSlot(oppPlacedColor);

    // 判定コア
    this.el.judgeCore.dataset.state = judgeVisual;
    this.el.judgeLabel.textContent = judgeLabel;

    // 履歴バー（1〜9回）
    this._renderHistoryBar(historyItems, round, mySide);

    // 手札（MY_TURN のみ操作可能）
    const canInteract = state === STATES.MY_TURN;
    for (const val of TILE_VALUES) {
      const btn = this._handButtons.get(val);
      const available = myAvailableSet.has(val);
      const selected = canInteract && available && selectedTile === val;
      btn.classList.toggle('is-used', !available);
      btn.classList.toggle('is-selected', selected);
      btn.disabled = !canInteract || !available;
    }

    // 決定ボタン
    const readyToSubmit = canInteract && selectedTile !== null && myAvailableSet.has(selectedTile);
    this.el.confirmTileBtn.disabled = !readyToSubmit;
    this.el.confirmTileBtn.classList.toggle('is-ready', readyToSubmit);
    if (readyToSubmit) {
      const cLabel = getTileColor(selectedTile) === COLORS.WHITE ? '白' : '黒';
      this.el.confirmTileBtn.textContent = `「${selectedTile}（${cLabel}）」を場に出す`;
    } else if (state === STATES.MY_TURN) {
      this.el.confirmTileBtn.textContent = '手札から牌を選んでください';
    } else if (state === STATES.OPPONENT_TURN) {
      this.el.confirmTileBtn.textContent = '相手の選択を待っています…';
    } else if (state === STATES.JUDGING) {
      this.el.confirmTileBtn.textContent = '判定中…';
    } else {
      this.el.confirmTileBtn.textContent = '次のラウンドを準備中…';
    }
  }

  _renderStars(container, count) {
    const stars = container.querySelectorAll('.star');
    stars.forEach((star, idx) => {
      star.classList.toggle('is-won', idx < count);
    });
  }

  _renderMiniBacks(container, count, maxCount, color) {
    container.innerHTML = '';
    for (let i = 0; i < maxCount; i += 1) {
      const el = document.createElement('span');
      if (i < count) {
        el.className = `mini-tile-3d ${color === COLORS.WHITE ? 'is-white' : 'is-black'}`;
      } else {
        el.className = 'mini-slot-empty';
      }
      container.appendChild(el);
    }
  }

  _renderMySlot(val) {
    const slot = this.el.mySlot;
    slot.innerHTML = '';
    if (val === null) {
      slot.className = 'card-slot is-empty';
      const span = document.createElement('span');
      span.className = 'slot-placeholder';
      span.textContent = '選択';
      slot.appendChild(span);
      return;
    }
    const color = getTileColor(val);
    slot.className = 'card-slot is-filled';
    const tile = document.createElement('div');
    tile.className = `arena-tile ${color === COLORS.WHITE ? 'is-white' : 'is-black'}`;

    const num = document.createElement('span');
    num.className = 'arena-tile-num';
    num.textContent = String(val);

    const sub = document.createElement('span');
    sub.className = 'arena-tile-sub';
    sub.textContent = color === COLORS.WHITE ? '白・奇数' : '黒・偶数';

    tile.append(num, sub);
    slot.appendChild(tile);
  }

  _renderOppSlot(oppColor) {
    const slot = this.el.oppSlot;
    slot.innerHTML = '';
    if (!oppColor) {
      slot.className = 'card-slot is-empty';
      const span = document.createElement('span');
      span.className = 'slot-placeholder';
      span.textContent = '待機';
      slot.appendChild(span);
      return;
    }
    slot.className = 'card-slot is-filled';
    const tile = document.createElement('div');
    tile.className = `arena-tile ${oppColor === COLORS.WHITE ? 'is-white' : 'is-black'}`;
    tile.innerHTML = CHINESE_CREST_SVG;

    const sub = document.createElement('span');
    sub.className = 'arena-tile-sub';
    sub.textContent = oppColor === COLORS.WHITE ? '白' : '黒';
    tile.appendChild(sub);
    slot.appendChild(tile);
  }

  _renderHistoryBar(historyItems, currentRound, mySide) {
    const byRound = new Map(historyItems.map((item) => [item.round, item]));
    this.el.historyGrid.innerHTML = '';

    for (let r = 1; r <= MAX_ROUNDS; r += 1) {
      const cell = document.createElement('div');
      cell.className = `hist-cell ${r === currentRound ? 'is-current' : ''}`;

      const rLabel = document.createElement('span');
      rLabel.className = 'hist-r';
      rLabel.textContent = String(r);
      cell.appendChild(rLabel);

      const item = byRound.get(r);
      if (item) {
        const oppDot = document.createElement('span');
        oppDot.className = `hist-opp-dot ${item.oppColor === COLORS.WHITE ? 'is-white' : 'is-black'}`;
        oppDot.title = `相手：${item.oppColor === COLORS.WHITE ? '白' : '黒'}`;

        const resSpan = document.createElement('span');
        let resClass = 'is-draw';
        let resSymbol = '分';
        if (item.winner === mySide) {
          resClass = mySide === SIDES.HOST ? 'is-host' : 'is-guest';
          resSymbol = '勝';
        } else if (item.winner !== 'draw') {
          resClass = item.winner === SIDES.HOST ? 'is-host' : 'is-guest';
          resSymbol = '敗';
        }
        resSpan.className = `hist-res ${resClass}`;
        resSpan.textContent = resSymbol;

        const myBadge = document.createElement('span');
        myBadge.className = `hist-my-val ${item.myColor === COLORS.WHITE ? 'is-white' : 'is-black'}`;
        myBadge.textContent = String(item.myVal);

        cell.append(oppDot, resSpan, myBadge);
      } else {
        const empty = document.createElement('span');
        empty.className = 'hist-r';
        empty.textContent = '・';
        cell.appendChild(empty);
      }

      this.el.historyGrid.appendChild(cell);
    }
  }

  renderTimer({ visible, remainingSeconds, totalSeconds }) {
    this.el.timerWrap.hidden = !visible;
    if (!visible) return;
    const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 1;
    const urgent = remainingSeconds <= 5;
    this.el.timerBar.style.width = `${ratio * 100}%`;
    this.el.timerBar.classList.toggle('is-urgent', urgent);
    this.el.timerText.textContent = `${Math.max(0, Math.ceil(remainingSeconds))}秒`;
    this.el.timerText.classList.toggle('is-urgent', urgent);
  }

  showResultOverlay({
    isMatchEnd,
    gameNumber,
    winner, // 'host' | 'guest' | 'draw'
    mySide,
    myName,
    oppName,
    myRoundWins,
    oppRoundWins,
    myGames,
    oppGames,
  }) {
    this.el.resultKicker.textContent = isMatchEnd
      ? '対局終了'
      : `第${gameNumber}戦 決着`;

    const iWon = winner === mySide;
    const isDraw = winner === 'draw';
    this.el.resultTitle.className = `result-title ${
      isDraw ? 'is-draw' : iWon ? 'is-win' : 'is-lose'
    }`;

    if (isMatchEnd) {
      this.el.resultTitle.textContent = iWon ? '最終勝利' : '最終敗北';
      this.el.resultSubtitle.textContent = iWon
        ? '2戦先取で最終勝利を収めました！'
        : `${oppName} が2戦を先取しました。`;
      this.el.nextActionBtn.textContent = 'もう一戦する';
    } else if (isDraw) {
      this.el.resultTitle.textContent = `${gameNumber}戦目 引き分け`;
      this.el.resultSubtitle.textContent = '同点引き分けのため、次の対戦へ進みます。';
      this.el.nextActionBtn.textContent = '次の対戦へ';
    } else {
      this.el.resultTitle.textContent = iWon ? `${gameNumber}戦目 勝利` : `${gameNumber}戦目 敗北`;
      this.el.resultSubtitle.textContent = iWon
        ? `${gameNumber}戦目を獲得しました！`
        : `${oppName} が${gameNumber}戦目を獲得しました。`;
      this.el.nextActionBtn.textContent = '次の対戦へ';
    }

    this.el.resMyLabel.textContent = myName;
    this.el.resMyScore.textContent = String(myRoundWins);
    this.el.resMyGames.textContent = `${myGames}勝`;

    this.el.resOppLabel.textContent = oppName;
    this.el.resOppScore.textContent = String(oppRoundWins);
    this.el.resOppGames.textContent = `${oppGames}勝`;

    this.el.revThMy.textContent = myName;
    this.el.revThOpp.textContent = oppName;

    // 答え合わせ・準備状態初期化
    this.el.revealRequestBtn.disabled = false;
    this.el.revealRequestBtn.textContent = '履歴を公開する（答え合わせ）';
    this.el.revealStatusText.textContent = '双方が希望すると、このゲームの数字を開示します';
    this.el.revealTableWrap.hidden = true;
    this.el.revealTableBody.innerHTML = '';

    this.el.nextActionBtn.disabled = false;
    this.el.nextWaitText.hidden = true;
    this.el.resultOverlay.hidden = false;
  }

  hideResultOverlay() {
    this.el.resultOverlay.hidden = true;
  }

  updateRevealStatus({ myRequested, oppRequested, revealed }) {
    if (revealed) {
      this.el.revealRequestBtn.disabled = true;
      this.el.revealRequestBtn.textContent = '履歴を公開しました';
      this.el.revealStatusText.textContent = '双方の合意により、このゲームの全手を開示しました';
      return;
    }
    if (myRequested) {
      this.el.revealRequestBtn.disabled = true;
      this.el.revealRequestBtn.textContent = '公開希望を送信済み';
      this.el.revealStatusText.textContent = '相手の公開合意を待っています…';
    } else if (oppRequested) {
      this.el.revealRequestBtn.disabled = false;
      this.el.revealStatusText.textContent = '相手が答え合わせ（履歴公開）を希望しています';
    }
  }

  /**
   * 双方合意後にのみ呼ばれる答え合わせテーブル描画。
   */
  renderRevealHistory(rounds, mySide) {
    this.el.revealTableBody.innerHTML = '';
    for (const item of rounds) {
      const tr = document.createElement('tr');
      const myVal = mySide === SIDES.HOST ? item.hostVal : item.guestVal;
      const oppVal = mySide === SIDES.HOST ? item.guestVal : item.hostVal;
      const myColor = getTileColor(myVal);
      const oppColor = getTileColor(oppVal);

      const tdR = document.createElement('td');
      tdR.textContent = `${item.round}`;

      const tdMy = document.createElement('td');
      const myBadge = document.createElement('span');
      myBadge.className = `rev-badge ${myColor === COLORS.WHITE ? 'is-white' : 'is-black'}`;
      myBadge.textContent = String(myVal);
      tdMy.appendChild(myBadge);

      const tdRes = document.createElement('td');
      if (item.winner === mySide) {
        tdRes.textContent = '勝ち';
        tdRes.style.color = '#f5da93';
      } else if (item.winner === 'draw') {
        tdRes.textContent = '引分';
        tdRes.style.color = '#d8b25c';
      } else {
        tdRes.textContent = '負け';
        tdRes.style.color = '#ff9c90';
      }
      if (isUpsetRound(item.hostVal, item.guestVal)) {
        const upset = document.createElement('span');
        upset.className = 'upset-tag';
        upset.textContent = '下剋上';
        tdRes.appendChild(upset);
      }

      const tdOpp = document.createElement('td');
      const oppBadge = document.createElement('span');
      oppBadge.className = `rev-badge ${oppColor === COLORS.WHITE ? 'is-white' : 'is-black'}`;
      oppBadge.textContent = String(oppVal);
      tdOpp.appendChild(oppBadge);

      tr.append(tdR, tdMy, tdRes, tdOpp);
      this.el.revealTableBody.appendChild(tr);
    }
    this.el.revealTableWrap.hidden = false;
  }

  setNextWait(waiting) {
    this.el.nextActionBtn.disabled = waiting;
    this.el.nextWaitText.hidden = !waiting;
  }
}
