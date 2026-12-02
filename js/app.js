import {
  COLORS,
  MSG,
  SIDES,
  STATES,
  STORAGE_KEYS,
  TILE_VALUES,
  TIMINGS,
} from './constants.js';
import {
  HostMatchController,
  countColors,
  getTileColor,
  normalizeRoomId,
  oppositeSide,
} from './game-logic.js';
import { chooseAiTile } from './ai.js';
import { PeerTransport } from './network.js';
import { SoundEngine } from './sound.js';
import { GameUI } from './ui.js';

class KoolonApp {
  constructor() {
    this.ui = new GameUI();
    this.sound = new SoundEngine();
    this.transport = new PeerTransport();

    // セッション設定
    this.onlineTimerSec = 0;
    this.cpuDifficulty = 'hard';
    this.cpuTimerSec = 0;

    // 実行中の対戦状態
    this.mode = null; // 'online-host' | 'online-guest' | 'cpu'
    this.mySide = SIDES.HOST;
    this.hostCtrl = null; // HostMatchController (online-host / cpu 時のみ保持)
    this.state = STATES.LOBBY;
    this.turnTimeLimit = 0;

    this.gameNumber = 1;
    this.round = 1;
    this.firstPlayer = SIDES.HOST;
    this.myName = 'HOST';
    this.oppName = 'GUEST';
    this.myGames = 0;
    this.oppGames = 0;
    this.myRoundWins = 0;
    this.oppRoundWins = 0;

    this.myAvailableSet = new Set(TILE_VALUES);
    this.oppRemainingCounts = { white: 5, black: 4 };
    this.selectedTile = null;
    this.myPlacedVal = null;
    this.oppPlacedColor = null;
    this.judgeVisual = 'idle';
    this.judgeLabel = 'READY';
    this.historyItems = []; // { round, oppColor, winner, myVal, myColor }

    // 答え合わせ・次ゲーム合意状態（ゲスト視点やUI表示用）
    this.myRevealRequested = false;
    this.oppRevealRequested = false;
    this.revealed = false;
    this.lastCompletedResult = null;

    // 世代トークン＆タイマー管理（切断・退出時のレース防止）
    this.sessionToken = 0;
    this.timers = new Set();
    this.countdownInterval = null;
    this.hostGraceTimer = null;
    this.judgingSoundStop = null;
    this.turnDeadlineMs = 0;
    this.lastBeepSecond = -1;

    this._initProfile();
    this._bindEvents();
    this.ui.setMuteState(this.sound.isMuted());
    this._checkAutoJoinFromUrl();
  }

  _initProfile() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.NICKNAME) || '';
      this.ui.el.nicknameInput.value = saved;
    } catch {
      // ignore
    }
  }

  _getNickname(fallback) {
    const raw = this.ui.el.nicknameInput.value.trim().slice(0, 12);
    return raw || fallback;
  }

  _saveNickname(raw) {
    try {
      localStorage.setItem(STORAGE_KEYS.NICKNAME, raw.trim().slice(0, 12));
    } catch {
      // ignore
    }
  }

  _bindEvents() {
    this.ui.el.nicknameInput.addEventListener('input', (e) => {
      this._saveNickname(e.target.value);
    });

    // タブ切替
    this.ui.el.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        this.ui.switchLobbyTab(tab.dataset.tab);
      });
    });

    // セグメントボタン（オンライン持ち時間 / CPU難易度 / CPU持ち時間）
    document.querySelectorAll('[data-online-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onlineTimerSec = Number(btn.dataset.onlineTimer);
        this._activateSegment('[data-online-timer]', btn);
      });
    });
    document.querySelectorAll('[data-cpu-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cpuDifficulty = btn.dataset.cpuDiff;
        this._activateSegment('[data-cpu-diff]', btn);
      });
    });
    document.querySelectorAll('[data-cpu-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cpuTimerSec = Number(btn.dataset.cpuTimer);
        this._activateSegment('[data-cpu-timer]', btn);
      });
    });

    // サウンドミュート
    const onMuteToggle = () => {
      const muted = this.sound.toggleMute();
      this.ui.setMuteState(muted);
    };
    this.ui.el.lobbyMuteBtn.addEventListener('click', onMuteToggle);
    this.ui.el.gameMuteBtn.addEventListener('click', onMuteToggle);

    // ルールモーダル
    this.ui.el.lobbyRulesBtn.addEventListener('click', () => this.ui.setRulesOpen(true));
    this.ui.el.gameRulesBtn.addEventListener('click', () => this.ui.setRulesOpen(true));
    this.ui.el.closeRulesBtn.addEventListener('click', () => this.ui.setRulesOpen(false));
    this.ui.el.rulesOverlay.addEventListener('click', (e) => {
      if (e.target === this.ui.el.rulesOverlay) this.ui.setRulesOpen(false);
    });

    // ホストルーム作成＆待機キャンセル
    this.ui.el.createRoomBtn.addEventListener('click', () => this._startHosting());
    this.ui.el.cancelHostBtn.addEventListener('click', () => this._returnToLobby());
    this.ui.el.copyInviteBtn.addEventListener('click', () => this._copyInviteUrl());

    // ゲスト参加＆接続キャンセル
    this.ui.el.joinRoomForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._joinAsGuest(this.ui.el.roomIdInput.value);
    });
    this.ui.el.cancelConnectBtn.addEventListener('click', () => this._returnToLobby());

    // CPU練習開始
    this.ui.el.startCpuBtn.addEventListener('click', () => this._startCpuMatch());

    // 手札タイル選択＆確定
    this.ui.el.myHandGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.tile-btn');
      if (!btn || btn.disabled) return;
      const val = Number(btn.dataset.value);
      this._onSelectTile(val);
    });
    this.ui.el.confirmTileBtn.addEventListener('click', () => this._onConfirmTile());

    // オーバーレイ操作
    this.ui.el.revealRequestBtn.addEventListener('click', () => this._onRequestReveal());
    this.ui.el.nextActionBtn.addEventListener('click', () => this._onNextAction());
    this.ui.el.resultLobbyBtn.addEventListener('click', () => this._returnToLobby());
    this.ui.el.disconnectLobbyBtn.addEventListener('click', () => this._returnToLobby());
    this.ui.el.leaveGameBtn.addEventListener('click', () => this._returnToLobby());
  }

  _activateSegment(selector, activeBtn) {
    document.querySelectorAll(selector).forEach((el) => {
      el.classList.toggle('is-active', el === activeBtn);
    });
  }

  _checkAutoJoinFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room) {
      this.ui.el.roomIdInput.value = room;
      this._joinAsGuest(room);
    }
  }

  _clearQueryParam() {
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }

  _clearAllTimers() {
    for (const id of this.timers) {
      clearTimeout(id);
    }
    this.timers.clear();
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    if (this.hostGraceTimer) {
      clearTimeout(this.hostGraceTimer);
      this.hostGraceTimer = null;
    }
    if (this.judgingSoundStop) {
      this.judgingSoundStop.stop();
      this.judgingSoundStop = null;
    }
    this.ui.renderTimer({ visible: false, remainingSeconds: 0, totalSeconds: 0 });
  }

  _schedule(fn, ms) {
    const token = this.sessionToken;
    const id = setTimeout(() => {
      this.timers.delete(id);
      if (token !== this.sessionToken) return;
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  _returnToLobby() {
    this.sessionToken += 1;
    this._clearAllTimers();
    this.transport.sendLeaveAndDestroy();
    this.hostCtrl = null;
    this.mode = null;
    this.state = STATES.LOBBY;
    this.ui.hideConnecting();
    this.ui.hideResultOverlay();
    this.ui.hideDisconnect();
    this.ui.setHostWaiting({ waiting: false });
    this.ui.clearErrors();
    this.ui.showScreen('lobby');
    this._clearQueryParam();
  }

  async _copyInviteUrl() {
    const url = this.ui.el.inviteUrlInput.value;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.ui.showToast('招待URLをコピーしました');
    } catch {
      this.ui.el.inviteUrlInput.select();
      this.ui.showToast('URLを選択しました（手動でコピーしてください）');
    }
  }

  // ==================== オンライン：ホスト ====================

  _startHosting() {
    this.ui.clearErrors();
    this.sessionToken += 1;
    const token = this.sessionToken;

    this.mode = 'online-host';
    this.mySide = SIDES.HOST;
    this.myName = this._getNickname('HOST');
    this.oppName = 'GUEST';
    this.turnTimeLimit = this.onlineTimerSec;

    this.ui.el.createRoomBtn.disabled = true;

    this.transport.hostRoom({
      onReady: ({ roomId, inviteUrl }) => {
        if (token !== this.sessionToken) return;
        this.ui.el.createRoomBtn.disabled = false;
        this.ui.setHostWaiting({ waiting: true, roomId, inviteUrl });
      },
      onConnected: () => {
        if (token !== this.sessionToken) return;
        this.ui.setHostWaiting({ waiting: false });
        this.transport.send({ type: MSG.HELLO, name: this.myName });

        this.hostCtrl = new HostMatchController({ turnTimeLimit: this.turnTimeLimit });
        const payload = this.hostCtrl.startNewMatch();
        this.transport.send({
          type: MSG.GAME_START,
          ...payload,
          hostName: this.myName,
          guestName: this.oppName,
        });
        this._beginGameLocally({ ...payload, hostName: this.myName, guestName: this.oppName });
      },
      onMessage: (msg) => {
        if (token !== this.sessionToken) return;
        this._handleHostIncoming(msg);
      },
      onDisconnect: (reason) => {
        if (token !== this.sessionToken) return;
        this._onPeerDisconnected(reason);
      },
      onError: (msg) => {
        if (token !== this.sessionToken) return;
        this.ui.el.createRoomBtn.disabled = false;
        this.ui.setHostWaiting({ waiting: false });
        this.ui.setHostError(msg);
      },
    });
  }

  // ==================== オンライン：ゲスト ====================

  _joinAsGuest(rawRoomId) {
    this.ui.clearErrors();
    const normalized = normalizeRoomId(rawRoomId);
    if (!normalized) {
      this.ui.setJoinError('ルームIDを入力してください。');
      return;
    }

    this.sessionToken += 1;
    const token = this.sessionToken;

    this.mode = 'online-guest';
    this.mySide = SIDES.GUEST;
    this.myName = this._getNickname('GUEST');
    this.oppName = 'HOST';
    this.hostCtrl = null;

    this.ui.showConnecting(normalized);

    this.transport.joinRoom(normalized, {
      onConnected: () => {
        if (token !== this.sessionToken) return;
        this.ui.hideConnecting();
        this.transport.send({ type: MSG.HELLO, name: this.myName });
      },
      onMessage: (msg) => {
        if (token !== this.sessionToken) return;
        this._handleGuestIncoming(msg);
      },
      onDisconnect: (reason) => {
        if (token !== this.sessionToken) return;
        this._onPeerDisconnected(reason);
      },
      onError: (msg) => {
        if (token !== this.sessionToken) return;
        this.ui.hideConnecting();
        this.ui.setJoinError(msg);
        this._clearQueryParam();
      },
    });
  }

  _onPeerDisconnected(reason) {
    this.sessionToken += 1;
    this._clearAllTimers();
    this.transport.destroy();
    if (this.state !== STATES.LOBBY) {
      this.ui.hideResultOverlay();
      this.ui.showDisconnect(reason);
    } else {
      this.ui.setHostWaiting({ waiting: false });
      this.ui.setHostError(reason);
    }
  }

  // ==================== CPU 練習モード ====================

  _startCpuMatch() {
    this.sessionToken += 1;
    this.transport.destroy();
    this.mode = 'cpu';
    this.mySide = SIDES.HOST;
    this.myName = this._getNickname('PLAYER');
    this.oppName = this.cpuDifficulty === 'easy' ? 'CPU (よわい)' : 'CPU (つよい)';
    this.turnTimeLimit = this.cpuTimerSec;

    this.hostCtrl = new HostMatchController({ turnTimeLimit: this.turnTimeLimit });
    const payload = this.hostCtrl.startNewMatch();
    this._beginGameLocally({ ...payload, hostName: this.myName, guestName: this.oppName });
  }

  // ==================== ゲーム開始・進行共通 ====================

  _beginGameLocally({ gameNumber, firstPlayer, hostGames, guestGames, turnTimeLimit, hostName, guestName }) {
    this._clearAllTimers();
    this.ui.hideResultOverlay();
    this.ui.hideDisconnect();
    this.ui.showScreen('game');

    if (hostName && this.mySide === SIDES.GUEST) {
      this.oppName = hostName;
    }
    if (guestName && this.mySide === SIDES.HOST && this.mode !== 'cpu') {
      // HELLO が後着した場合はそちらで上書きされる
      this.oppName = this.oppName || guestName;
    }

    this.gameNumber = gameNumber;
    this.turnTimeLimit = typeof turnTimeLimit === 'number' ? turnTimeLimit : 0;
    this.round = 1;
    this.firstPlayer = firstPlayer;
    this.myGames = this.mySide === SIDES.HOST ? hostGames : guestGames;
    this.oppGames = this.mySide === SIDES.HOST ? guestGames : hostGames;
    this.myRoundWins = 0;
    this.oppRoundWins = 0;

    this.myAvailableSet = new Set(TILE_VALUES);
    this.oppRemainingCounts = { white: 5, black: 4 };
    this.selectedTile = null;
    this.myPlacedVal = null;
    this.oppPlacedColor = null;
    this.judgeVisual = 'idle';
    this.judgeLabel = 'READY';
    this.historyItems = [];
    this.myRevealRequested = false;
    this.oppRevealRequested = false;
    this.revealed = false;
    this.lastCompletedResult = null;

    this._enterTurnState(firstPlayer);
  }

  _enterTurnState(turnSide) {
    this._stopTurnTimers();
    if (turnSide === this.mySide) {
      this.state = STATES.MY_TURN;
      this.selectedTile = null;
      this._startTurnCountdown();
      this._render();
    } else {
      this.state = STATES.OPPONENT_TURN;
      this._startTurnCountdown();
      if (this.mode === 'online-host' && this.turnTimeLimit > 0) {
        this._startHostFallbackGrace();
      }
      this._render();
      if (this.mode === 'cpu') {
        this._triggerCpuMove();
      }
    }
  }

  _stopTurnTimers() {
    if (this.countdownInterval) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
    if (this.hostGraceTimer) {
      clearTimeout(this.hostGraceTimer);
      this.hostGraceTimer = null;
    }
    this.ui.renderTimer({ visible: false, remainingSeconds: 0, totalSeconds: 0 });
  }

  _startTurnCountdown() {
    if (this.turnTimeLimit <= 0) {
      this.ui.renderTimer({ visible: false, remainingSeconds: 0, totalSeconds: 0 });
      return;
    }

    const token = this.sessionToken;
    this.turnDeadlineMs = Date.now() + this.turnTimeLimit * 1000;
    this.lastBeepSecond = -1;

    const updateTick = () => {
      if (token !== this.sessionToken) return;
      if (this.state !== STATES.MY_TURN && this.state !== STATES.OPPONENT_TURN) {
        this._stopTurnTimers();
        return;
      }
      const remMs = Math.max(0, this.turnDeadlineMs - Date.now());
      const remSec = remMs / 1000;
      this.ui.renderTimer({
        visible: true,
        remainingSeconds: remSec,
        totalSeconds: this.turnTimeLimit,
      });

      const ceilSec = Math.ceil(remSec);
      if (this.state === STATES.MY_TURN && ceilSec > 0 && ceilSec <= 5 && ceilSec !== this.lastBeepSecond) {
        this.lastBeepSecond = ceilSec;
        this.sound.playTimerTick();
      }

      if (remMs <= 0) {
        clearInterval(this.countdownInterval);
        this.countdownInterval = null;
        if (this.state === STATES.MY_TURN) {
          this._autoSubmitMyTurn();
        }
      }
    };

    updateTick();
    this.countdownInterval = setInterval(updateTick, 200);
  }

  _startHostFallbackGrace() {
    if (this.hostGraceTimer) clearTimeout(this.hostGraceTimer);
    const token = this.sessionToken;
    const waitMs = this.turnTimeLimit * 1000 + TIMINGS.HOST_TIMEOUT_GRACE_MS;

    this.hostGraceTimer = setTimeout(() => {
      this.hostGraceTimer = null;
      if (token !== this.sessionToken) return;
      if (this.mode !== 'online-host' || this.state !== STATES.OPPONENT_TURN) return;
      if (!this.hostCtrl || this.hostCtrl.getCurrentTurnSide() !== SIDES.GUEST) return;

      const autoVal = this.hostCtrl.pickAutoTile(SIDES.GUEST);
      this.transport.send({
        type: MSG.TIMEOUT_AUTO_TILE,
        round: this.round,
        value: autoVal,
      });
      this._processHostSubmit(SIDES.GUEST, this.round, autoVal);
    }, waitMs);
  }

  _autoSubmitMyTurn() {
    if (this.state !== STATES.MY_TURN) return;
    let val = this.selectedTile;
    if (val === null || !this.myAvailableSet.has(val)) {
      const pool = [...this.myAvailableSet];
      val = pool[Math.floor(Math.random() * pool.length)];
    }
    this.ui.showToast(`時間切れのため「${val}」を自動セットしました`);
    this._commitMyTile(val);
  }

  // ==================== プレイヤー入力 ====================

  _onSelectTile(val) {
    if (this.state !== STATES.MY_TURN) return;
    if (!this.myAvailableSet.has(val)) return;
    this.selectedTile = this.selectedTile === val ? null : val;
    this.sound.playSelect();
    this._render();
  }

  _onConfirmTile() {
    if (this.state !== STATES.MY_TURN) return;
    if (this.selectedTile === null || !this.myAvailableSet.has(this.selectedTile)) return;
    this._commitMyTile(this.selectedTile);
  }

  _commitMyTile(val) {
    this._stopTurnTimers();
    this.myAvailableSet.delete(val);
    this.myPlacedVal = val;
    this.selectedTile = null;
    this.sound.playPlace();

    if (this.mode === 'online-guest') {
      // 自分が先攻なら相手手番へ、自分が後攻なら判定待機（結果到着でJUDGINGへ）
      this.state = this.firstPlayer === SIDES.GUEST ? STATES.OPPONENT_TURN : STATES.JUDGING;
      if (this.state === STATES.OPPONENT_TURN) {
        this._startTurnCountdown();
      }
      this._render();
      this.transport.send({
        type: MSG.PLAY_TILE,
        round: this.round,
        value: val,
      });
      return;
    }

    // ホスト（オンラインホスト / CPU戦）
    this._processHostSubmit(SIDES.HOST, this.round, val);
  }

  // ==================== CPU 行動 ====================

  _triggerCpuMove() {
    const delay =
      TIMINGS.CPU_THINK_MIN_MS +
      Math.random() * (TIMINGS.CPU_THINK_MAX_MS - TIMINGS.CPU_THINK_MIN_MS);

    this._schedule(() => {
      if (this.mode !== 'cpu' || this.state !== STATES.OPPONENT_TURN) return;
      const aiHand = [...this.hostCtrl.hands[SIDES.GUEST]];
      const playerRemCounts = countColors(this.hostCtrl.hands[SIDES.HOST]);
      const playerPlacedColor =
        this.firstPlayer === SIDES.HOST && this.myPlacedVal !== null
          ? getTileColor(this.myPlacedVal)
          : null;

      // 公平情報のみをAIへ渡す（相手の数字は渡さない）
      const aiHistory = this.hostCtrl.roundHistory.map((h) => ({
        aiVal: h.guestVal,
        opponentColor: h.hostColor,
        winner: h.winner === SIDES.GUEST ? 'ai' : h.winner === SIDES.HOST ? 'opponent' : 'draw',
      }));

      const chosen = chooseAiTile({
        aiHand,
        opponentRemainingCounts: playerRemCounts,
        opponentPlacedColor: playerPlacedColor,
        history: aiHistory,
        difficulty: this.cpuDifficulty,
      });

      this._processHostSubmit(SIDES.GUEST, this.round, chosen);
    }, delay);
  }

  // ==================== ホスト側：手番処理 & 結果配信 ====================

  _handleHostIncoming(msg) {
    switch (msg.type) {
      case MSG.HELLO:
        if (typeof msg.name === 'string' && msg.name.trim()) {
          this.oppName = msg.name.trim().slice(0, 12);
          this._render();
        }
        break;
      case MSG.PLAY_TILE:
        if (this.state !== STATES.OPPONENT_TURN) return;
        this._processHostSubmit(SIDES.GUEST, msg.round, msg.value);
        break;
      case MSG.REVEAL_REQUEST:
        this._handleHostRevealVote(SIDES.GUEST);
        break;
      case MSG.READY_NEXT:
        if (this.hostCtrl && this.hostCtrl.requestReadyNext(SIDES.GUEST)) {
          const payload = this.hostCtrl.startNextGame();
          this.transport.send({ type: MSG.GAME_START, ...payload });
          this._beginGameLocally(payload);
        }
        break;
      case MSG.REMATCH_REQUEST:
        if (this.hostCtrl && this.hostCtrl.requestRematch(SIDES.GUEST)) {
          const payload = this.hostCtrl.startNewMatch();
          this.transport.send({ type: MSG.GAME_START, ...payload });
          this._beginGameLocally(payload);
        }
        break;
      default:
        break;
    }
  }

  _processHostSubmit(side, round, value) {
    if (!this.hostCtrl) return;
    const outcome = this.hostCtrl.submitTile(side, round, value);
    if (!outcome.ok) return;

    if (outcome.phase === 'first_placed') {
      if (side === SIDES.HOST) {
        // 自分が先攻で置いた → ゲストへ通知して相手手番へ
        if (this.mode === 'online-host') {
          this.transport.send({
            type: MSG.OPPONENT_PLACED,
            round: outcome.round,
            color: outcome.color,
          });
        }
        this._enterTurnState(SIDES.GUEST);
      } else {
        // 相手が先攻で置いた → 色のみ反映して自分の手番へ
        this.oppPlacedColor = outcome.color;
        this._consumeOpponentColor(outcome.color);
        this.sound.playPlace();
        this._enterTurnState(SIDES.HOST);
      }
      return;
    }

    // phase === 'round_resolved'
    const res = outcome.result;
    if (side === SIDES.GUEST) {
      const oppColor = res.guestColor;
      this.oppPlacedColor = oppColor;
      this._consumeOpponentColor(oppColor);
      this.sound.playPlace();
    }

    if (this.mode === 'online-host') {
      this.transport.send({
        type: MSG.ROUND_RESULT,
        ...res,
      });
    }
    this._runJudgingSequence(res);
  }

  // ==================== ゲスト側：受信処理 ====================

  _handleGuestIncoming(msg) {
    switch (msg.type) {
      case MSG.HELLO:
        if (typeof msg.name === 'string' && msg.name.trim()) {
          this.oppName = msg.name.trim().slice(0, 12);
          this._render();
        }
        break;
      case MSG.GAME_START:
        this._beginGameLocally(msg);
        break;
      case MSG.OPPONENT_PLACED:
        if (this.state !== STATES.OPPONENT_TURN || msg.round !== this.round) return;
        this.oppPlacedColor = msg.color;
        this._consumeOpponentColor(msg.color);
        this.sound.playPlace();
        this._enterTurnState(SIDES.GUEST);
        break;
      case MSG.TIMEOUT_AUTO_TILE:
        // ホスト側の時間切れフォールバック発動時の手札同期
        if (msg.round === this.round && this.myAvailableSet.has(msg.value)) {
          this._stopTurnTimers();
          this.myAvailableSet.delete(msg.value);
          this.myPlacedVal = msg.value;
          this.selectedTile = null;
          this.sound.playPlace();
          this.ui.showToast(`通信遅延/時間切れのため「${msg.value}」が自動セットされました`);
          if (this.firstPlayer === SIDES.GUEST) {
            this._enterTurnState(SIDES.HOST);
          } else {
            this.state = STATES.JUDGING;
            this._render();
          }
        }
        break;
      case MSG.ROUND_RESULT:
        this._onGuestRoundResult(msg);
        break;
      case MSG.REVEAL_REQUEST:
        this.oppRevealRequested = true;
        this.ui.updateRevealStatus({
          myRequested: this.myRevealRequested,
          oppRequested: this.oppRevealRequested,
          revealed: this.revealed,
        });
        break;
      case MSG.REVEAL_HISTORY:
        if (Array.isArray(msg.rounds)) {
          this.revealed = true;
          this.ui.updateRevealStatus({
            myRequested: true,
            oppRequested: true,
            revealed: true,
          });
          this.ui.renderRevealHistory(msg.rounds, this.mySide);
        }
        break;
      default:
        break;
    }
  }

  _onGuestRoundResult(res) {
    if (this.myPlacedVal === null) {
      // 何らかの理由で手札未消費だった場合は安全側で消費なしのまま続行しないよう防御
      return;
    }
    if (this.oppPlacedColor === null) {
      this.oppPlacedColor = res.hostColor;
      this._consumeOpponentColor(res.hostColor);
      this.sound.playPlace();
    }
    this._runJudgingSequence(res);
  }

  _consumeOpponentColor(color) {
    if (color === COLORS.WHITE && this.oppRemainingCounts.white > 0) {
      this.oppRemainingCounts.white -= 1;
    } else if (color === COLORS.BLACK && this.oppRemainingCounts.black > 0) {
      this.oppRemainingCounts.black -= 1;
    }
  }

  // ==================== 判定演出（1.2s）→ 結果表示（1.5s） ====================

  _runJudgingSequence(res) {
    this._stopTurnTimers();
    this.state = STATES.JUDGING;
    this.judgeVisual = 'judging';
    this.judgeLabel = 'JUDGING';
    this._render();

    this.judgingSoundStop = this.sound.playJudging(TIMINGS.JUDGING_MS);

    this._schedule(() => {
      if (this.judgingSoundStop) {
        this.judgingSoundStop.stop();
        this.judgingSoundStop = null;
      }

      this.state = STATES.ROUND_RESULT;
      this.myRoundWins = this.mySide === SIDES.HOST ? res.hostWins : res.guestWins;
      this.oppRoundWins = this.mySide === SIDES.HOST ? res.guestWins : res.hostWins;
      this.myGames = this.mySide === SIDES.HOST ? res.hostGames : res.guestGames;
      this.oppGames = this.mySide === SIDES.HOST ? res.guestGames : res.hostGames;

      const oppColor = this.mySide === SIDES.HOST ? res.guestColor : res.hostColor;
      const myColor = this.mySide === SIDES.HOST ? res.hostColor : res.guestColor;
      this.historyItems.push({
        round: res.round,
        oppColor,
        winner: res.winner,
        myVal: this.myPlacedVal,
        myColor,
      });

      this.judgeVisual = res.winner;
      if (res.winner === 'draw') {
        this.judgeLabel = 'DRAW';
        this.sound.playDraw();
      } else if (res.winner === this.mySide) {
        this.judgeLabel = 'WIN';
        this.sound.playWin();
      } else {
        this.judgeLabel = 'LOSE';
        this.sound.playLose();
      }
      this._render();

      this._schedule(() => {
        if (res.gameWinner !== null) {
          this._enterEndOverlay(res);
          return;
        }
        // 次ラウンドへ
        this.round = res.round + 1;
        this.firstPlayer = res.nextFirst;
        this.myPlacedVal = null;
        this.oppPlacedColor = null;
        this.judgeVisual = 'idle';
        this.judgeLabel = 'READY';
        this._enterTurnState(res.nextFirst);
      }, TIMINGS.ROUND_RESULT_MS);
    }, TIMINGS.JUDGING_MS);
  }

  _enterEndOverlay(res) {
    this.lastCompletedResult = res;
    const isMatchEnd = res.matchWinner !== null;
    this.state = isMatchEnd ? STATES.MATCH_END : STATES.GAME_END;

    if (isMatchEnd) {
      if (res.matchWinner === this.mySide) {
        this.sound.playMatchWin();
      } else {
        this.sound.playMatchLose();
      }
    }

    this.ui.showResultOverlay({
      isMatchEnd,
      gameNumber: this.gameNumber,
      winner: isMatchEnd ? res.matchWinner : res.gameWinner,
      mySide: this.mySide,
      myName: this.myName,
      oppName: this.oppName,
      myRoundWins: this.myRoundWins,
      oppRoundWins: this.oppRoundWins,
      myGames: this.myGames,
      oppGames: this.oppGames,
    });
  }

  // ==================== 答え合わせ（双方合意制） ====================

  _onRequestReveal() {
    if (this.state !== STATES.GAME_END && this.state !== STATES.MATCH_END) return;
    if (this.myRevealRequested || this.revealed) return;
    this.myRevealRequested = true;

    if (this.mode === 'cpu') {
      this.hostCtrl.requestReveal(SIDES.HOST);
      const outcome = this.hostCtrl.requestReveal(SIDES.GUEST);
      if (outcome.agreed && outcome.rounds) {
        this.revealed = true;
        this.ui.updateRevealStatus({ myRequested: true, oppRequested: true, revealed: true });
        this.ui.renderRevealHistory(outcome.rounds, this.mySide);
      }
      return;
    }

    if (this.mode === 'online-host') {
      this.transport.send({ type: MSG.REVEAL_REQUEST });
      this._handleHostRevealVote(SIDES.HOST);
      return;
    }

    // online-guest
    this.ui.updateRevealStatus({
      myRequested: true,
      oppRequested: this.oppRevealRequested,
      revealed: false,
    });
    this.transport.send({ type: MSG.REVEAL_REQUEST });
  }

  _handleHostRevealVote(side) {
    if (!this.hostCtrl) return;
    if (side === SIDES.GUEST) {
      this.oppRevealRequested = true;
    }
    const outcome = this.hostCtrl.requestReveal(side);
    if (outcome.agreed && outcome.rounds) {
      this.revealed = true;
      this.transport.send({
        type: MSG.REVEAL_HISTORY,
        rounds: outcome.rounds,
      });
      this.ui.updateRevealStatus({ myRequested: true, oppRequested: true, revealed: true });
      this.ui.renderRevealHistory(outcome.rounds, this.mySide);
    } else {
      this.ui.updateRevealStatus({
        myRequested: this.myRevealRequested,
        oppRequested: this.oppRevealRequested,
        revealed: false,
      });
    }
  }

  // ==================== 次ゲーム / リマッチ ====================

  _onNextAction() {
    if (this.state === STATES.GAME_END) {
      if (this.mode === 'cpu') {
        const payload = this.hostCtrl.startNextGame();
        this._beginGameLocally(payload);
        return;
      }
      this.ui.setNextWait(true);
      if (this.mode === 'online-host') {
        if (this.hostCtrl.requestReadyNext(SIDES.HOST)) {
          const payload = this.hostCtrl.startNextGame();
          this.transport.send({ type: MSG.GAME_START, ...payload });
          this._beginGameLocally(payload);
        }
      } else {
        this.transport.send({ type: MSG.READY_NEXT });
      }
      return;
    }

    if (this.state === STATES.MATCH_END) {
      if (this.mode === 'cpu') {
        const payload = this.hostCtrl.startNewMatch();
        this._beginGameLocally(payload);
        return;
      }
      this.ui.setNextWait(true);
      if (this.mode === 'online-host') {
        if (this.hostCtrl.requestRematch(SIDES.HOST)) {
          const payload = this.hostCtrl.startNewMatch();
          this.transport.send({ type: MSG.GAME_START, ...payload });
          this._beginGameLocally(payload);
        }
      } else {
        this.transport.send({ type: MSG.REMATCH_REQUEST });
      }
    }
  }

  // ==================== 描画ヘルパー ====================

  _render() {
    let statusText = '';
    if (this.state === STATES.MY_TURN) {
      if (this.firstPlayer === this.mySide) {
        statusText = 'あなたの先攻です。手札から1枚セットしてください。';
      } else {
        const oppColorJp = this.oppPlacedColor === COLORS.WHITE ? '白（奇数）' : '黒（偶数）';
        statusText = `相手は【${oppColorJp}】をセット。あなたの後攻です。`;
      }
    } else if (this.state === STATES.OPPONENT_TURN) {
      statusText =
        this.firstPlayer === this.mySide
          ? `${this.oppName}（後攻）の選択を待っています...`
          : `${this.oppName}（先攻）の選択を待っています...`;
    } else if (this.state === STATES.JUDGING) {
      statusText = '勝敗判定中...';
    } else if (this.state === STATES.ROUND_RESULT) {
      if (this.judgeVisual === 'draw') {
        statusText = '引き分け！ 先攻はそのまま維持されます。';
      } else if (this.judgeVisual === this.mySide) {
        statusText = 'ラウンド勝利！ 次ラウンドの先攻を獲得しました。';
      } else {
        statusText = 'ラウンド敗北。次ラウンドは相手が先攻です。';
      }
    }

    const modeLabel =
      this.mode === 'cpu'
        ? this.cpuDifficulty === 'easy'
          ? 'CPU EASY'
          : 'CPU HARD'
        : this.mySide === SIDES.HOST
          ? 'ONLINE HOST'
          : 'ONLINE GUEST';

    this.ui.renderGame({
      gameNumber: this.gameNumber,
      round: this.round,
      modeLabel,
      mySide: this.mySide,
      myName: this.myName,
      oppName: this.oppName,
      myGames: this.myGames,
      oppGames: this.oppGames,
      myRoundWins: this.myRoundWins,
      oppRoundWins: this.oppRoundWins,
      oppRemainingCounts: this.oppRemainingCounts,
      myAvailableSet: this.myAvailableSet,
      selectedTile: this.selectedTile,
      state: this.state,
      firstPlayer: this.firstPlayer,
      myPlacedVal: this.myPlacedVal,
      oppPlacedColor: this.oppPlacedColor,
      judgeVisual: this.judgeVisual,
      judgeLabel: this.judgeLabel,
      historyItems: this.historyItems,
      turnStatusText: statusText,
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new KoolonApp();
});
