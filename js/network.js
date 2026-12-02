import {
  MSG,
  ROOM_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_PREFIX,
  TIMINGS,
} from './constants.js';
import { normalizeRoomId } from './game-logic.js';

/**
 * 紛らわしい文字を除いた短いルームIDを生成する。
 * @returns {string}
 */
export function generateRoomId() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return `${ROOM_PREFIX}${code}`;
}

/**
 * 現在のページURLから招待URLを生成する。
 * @param {string} roomId
 * @returns {string}
 */
export function buildInviteUrl(roomId) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomId);
  return url.toString();
}

function translatePeerError(err) {
  const type = err?.type || '';
  if (type === 'peer-unavailable') {
    return '指定されたルームが見つかりません。IDを確認してください。';
  }
  if (type === 'network' || type === 'server-error' || type === 'socket-error') {
    return 'シグナリングサーバーに接続できませんでした。通信環境を確認してください。';
  }
  if (type === 'browser-incompatible') {
    return 'このブラウザは WebRTC オンライン対戦に対応していません。';
  }
  if (type === 'webrtc') {
    return 'P2P 通信の確立に失敗しました。再試行してください。';
  }
  return '通信エラーが発生しました。時間をおいて再度お試しください。';
}

/**
 * PeerJS をラップしたホスト／ゲスト P2P 通信トランスポート。
 * 注意: 秘匿性維持のため、受信・送信データの内容を console.log に出力しない。
 */
export class PeerTransport {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.connectTimer = null;
    this.heartbeatInterval = null;
    this.lastSeenAt = 0;
    this.destroyed = false;
    this.wasConnected = false;
    this._onPageHide = () => {
      this.sendLeaveAndDestroy();
    };
  }

  _assertPeerAvailable() {
    if (typeof window.Peer !== 'function') {
      throw new Error('PeerJS ライブラリを読み込めませんでした。オフライン環境では CPU 練習モードをご利用ください。');
    }
  }

  _clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  _startHeartbeat(onDisconnect) {
    this._stopHeartbeat();
    this.lastSeenAt = Date.now();
    window.addEventListener('pagehide', this._onPageHide);
    window.addEventListener('beforeunload', this._onPageHide);

    this.heartbeatInterval = setInterval(() => {
      if (this.destroyed || !this.wasConnected || !this.conn || !this.conn.open) {
        return;
      }
      if (Date.now() - this.lastSeenAt > TIMINGS.HEARTBEAT_TIMEOUT_MS) {
        this._stopHeartbeat();
        onDisconnect?.('対戦相手との応答が途絶えました。');
        this.destroy();
        return;
      }
      try {
        this.conn.send({ type: MSG.PING });
      } catch {
        // ignore send errors; close/timeout will handle
      }
    }, TIMINGS.HEARTBEAT_INTERVAL_MS);
  }

  _stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    window.removeEventListener('pagehide', this._onPageHide);
    window.removeEventListener('beforeunload', this._onPageHide);
  }

  /**
   * ホストとしてルームを開設する。
   */
  hostRoom({ onReady, onConnected, onMessage, onDisconnect, onError }) {
    this.destroy();
    this.destroyed = false;
    this.wasConnected = false;

    try {
      this._assertPeerAvailable();
    } catch (err) {
      onError?.(err.message);
      return;
    }

    let attempts = 0;
    const maxAttempts = 5;

    const tryCreatePeer = () => {
      if (this.destroyed) return;
      attempts += 1;
      const roomId = generateRoomId();
      const peer = new window.Peer(roomId, { debug: 0 });
      this.peer = peer;

      peer.on('open', (id) => {
        if (this.destroyed || this.peer !== peer) return;
        onReady?.({
          roomId: id,
          inviteUrl: buildInviteUrl(id),
        });
      });

      peer.on('connection', (conn) => {
        if (this.destroyed || this.peer !== peer) {
          conn.close();
          return;
        }
        // 既に別の相手と接続済み／接続中なら拒否
        if (this.conn) {
          conn.on('open', () => conn.close());
          return;
        }
        this.conn = conn;
        this._wireConnection(conn, { onConnected, onMessage, onDisconnect, onError });
      });

      peer.on('error', (err) => {
        if (this.destroyed || this.peer !== peer) return;
        if (err?.type === 'unavailable-id' && attempts < maxAttempts) {
          try {
            peer.destroy();
          } catch {
            // ignore
          }
          tryCreatePeer();
          return;
        }
        if (this.wasConnected) {
          onDisconnect?.(translatePeerError(err));
        } else {
          onError?.(translatePeerError(err));
        }
      });

      peer.on('disconnected', () => {
        if (this.destroyed || this.peer !== peer) return;
        if (!this.wasConnected) {
          onError?.('シグナリングサーバーとの接続が切断されました。');
        }
      });
    };

    tryCreatePeer();
  }

  /**
   * ゲストとしてルームへ参加する。
   */
  joinRoom(rawRoomId, { onConnected, onMessage, onDisconnect, onError }) {
    this.destroy();
    this.destroyed = false;
    this.wasConnected = false;

    const targetId = normalizeRoomId(rawRoomId);
    if (!targetId) {
      onError?.('ルームIDを入力してください。');
      return;
    }

    try {
      this._assertPeerAvailable();
    } catch (err) {
      onError?.(err.message);
      return;
    }

    const peer = new window.Peer({ debug: 0 });
    this.peer = peer;

    this.connectTimer = setTimeout(() => {
      if (this.destroyed || this.wasConnected) return;
      this.destroy();
      onError?.('接続がタイムアウトしました。ルームIDや通信環境を確認してください。');
    }, TIMINGS.PEER_CONNECT_TIMEOUT_MS);

    peer.on('open', () => {
      if (this.destroyed || this.peer !== peer) return;
      const conn = peer.connect(targetId, { reliable: true });
      this.conn = conn;
      this._wireConnection(conn, { onConnected, onMessage, onDisconnect, onError });
    });

    peer.on('error', (err) => {
      if (this.destroyed || this.peer !== peer) return;
      this._clearConnectTimer();
      if (this.wasConnected) {
        onDisconnect?.(translatePeerError(err));
      } else {
        this.destroy();
        onError?.(translatePeerError(err));
      }
    });
  }

  _wireConnection(conn, { onConnected, onMessage, onDisconnect, onError }) {
    conn.on('open', () => {
      if (this.destroyed || this.conn !== conn) return;
      this._clearConnectTimer();
      this.wasConnected = true;
      this._startHeartbeat(onDisconnect);
      onConnected?.();
    });

    conn.on('data', (data) => {
      if (this.destroyed || this.conn !== conn) return;
      this.lastSeenAt = Date.now();
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') {
        return;
      }
      if (data.type === MSG.PING) {
        try {
          if (conn.open) conn.send({ type: MSG.PONG });
        } catch {
          // ignore
        }
        return;
      }
      if (data.type === MSG.PONG) {
        return;
      }
      if (data.type === MSG.LEAVE) {
        this._stopHeartbeat();
        this.destroy();
        onDisconnect?.('対戦相手が退出しました。');
        return;
      }
      onMessage?.(data);
    });

    conn.on('close', () => {
      if (this.destroyed || this.conn !== conn) return;
      this._clearConnectTimer();
      this._stopHeartbeat();
      if (this.wasConnected) {
        onDisconnect?.('対戦相手との接続が切れました。');
      } else {
        onError?.('接続が閉じられました。');
      }
    });

    conn.on('error', () => {
      if (this.destroyed || this.conn !== conn) return;
      this._clearConnectTimer();
      this._stopHeartbeat();
      if (this.wasConnected) {
        onDisconnect?.('対戦相手との通信エラーにより切断されました。');
      } else {
        onError?.('対戦相手への接続に失敗しました。');
      }
    });
  }

  sendLeaveAndDestroy() {
    if (!this.destroyed && this.conn && this.conn.open) {
      try {
        this.conn.send({ type: MSG.LEAVE });
      } catch {
        // ignore
      }
    }
    this.destroy();
  }

  send(payload) {
    if (this.destroyed || !this.conn || !this.conn.open) {
      return false;
    }
    this.conn.send(payload);
    return true;
  }

  isConnected() {
    return Boolean(!this.destroyed && this.conn && this.conn.open);
  }

  destroy() {
    this.destroyed = true;
    this._clearConnectTimer();
    this._stopHeartbeat();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }
}
