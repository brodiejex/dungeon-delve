// Online rooms, using PeerJS (WebRTC) so there's no server to run.
// The host's device keeps the real game; everyone else connects straight to
// it with a room code, sends their moves, and receives what they may see.

(function (root) {
  'use strict';

  const PREFIX = 'dungeon-delve-v1-';
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O, they look like 1 and 0
  const JOIN_TIMEOUT = 15000;

  // Relay servers (TURN) carry the game when two devices can't connect directly.
  const RELAY_SERVERS = [
    { urls: 'turn:global.relay.metered.ca:80', username: '76ccc332b2e79fad6c657245', credential: '0W7cA5Z2R5yLszvM' },
    { urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: '76ccc332b2e79fad6c657245', credential: '0W7cA5Z2R5yLszvM' },
    { urls: 'turn:global.relay.metered.ca:443', username: '76ccc332b2e79fad6c657245', credential: '0W7cA5Z2R5yLszvM' },
    { urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: '76ccc332b2e79fad6c657245', credential: '0W7cA5Z2R5yLszvM' },
  ];

  function peerOptions() {
    if (!RELAY_SERVERS.length) return {};
    return { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...RELAY_SERVERS] } };
  }

  const available = () => typeof root.Peer === 'function';

  function makeCode() {
    return Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  }

  function friendlyError(err) {
    switch (err && err.type) {
      case 'peer-unavailable': return 'No room with that code. Check the code and that the host is still in the lobby.';
      case 'network':
      case 'server-error':
      case 'socket-error':
      case 'socket-closed': return 'Could not reach the online service. Check your internet connection.';
      case 'browser-incompatible': return 'This browser does not support online play.';
      default: return (err && err.message) || 'Something went wrong with the connection.';
    }
  }

  // Open a room. handlers: onConnect(conn), onMessage(conn, msg), onDisconnect(conn), onError(text).
  // Resolves with { code, send(conn, msg), close() }.
  function host(handlers, attempt = 0) {
    if (!available()) return Promise.reject(new Error('Online play could not load. Check your internet connection and reload.'));
    return new Promise((resolve, reject) => {
      const code = makeCode();
      const peer = new root.Peer(PREFIX + code, peerOptions());
      const conns = new Set();
      let opened = false;

      peer.on('open', () => {
        opened = true;
        resolve({
          code,
          send(conn, msg) { if (conn.open) conn.send(msg); },
          close() {
            conns.forEach((c) => { try { c.send({ t: 'closed' }); } catch (e) { /* already gone */ } });
            setTimeout(() => peer.destroy(), 300);
          },
        });
      });
      peer.on('connection', (conn) => {
        conns.add(conn);
        conn.on('open', () => handlers.onConnect(conn));
        conn.on('data', (msg) => handlers.onMessage(conn, msg));
        conn.on('close', () => { conns.delete(conn); handlers.onDisconnect(conn); });
        conn.on('error', () => { conns.delete(conn); handlers.onDisconnect(conn); });
      });
      // Losing the matchmaking service doesn't drop players already connected.
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      peer.on('error', (err) => {
        if (!opened && err.type === 'unavailable-id' && attempt < 5) {
          peer.destroy();
          host(handlers, attempt + 1).then(resolve, reject);
        } else if (!opened) {
          peer.destroy();
          reject(new Error(friendlyError(err)));
        } else if (err.type !== 'peer-unavailable') {
          handlers.onError(friendlyError(err));
        }
      });
    });
  }

  // Join a room. handlers: onMessage(msg), onClose().
  // Resolves with { send(msg), close() } once connected to the host.
  function join(code, handlers) {
    if (!available()) return Promise.reject(new Error('Online play could not load. Check your internet connection and reload.'));
    return new Promise((resolve, reject) => {
      const peer = new root.Peer(peerOptions());
      let connected = false;
      const fail = (text) => {
        if (connected) return;
        clearTimeout(timer);
        peer.destroy();
        reject(new Error(text));
      };
      const timer = setTimeout(() => fail('The room did not answer. Check the code and try again.'), JOIN_TIMEOUT);

      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true });
        conn.on('open', () => {
          connected = true;
          clearTimeout(timer);
          resolve({
            send(msg) { if (conn.open) conn.send(msg); },
            close() { conn.close(); setTimeout(() => peer.destroy(), 300); },
          });
        });
        conn.on('data', handlers.onMessage);
        conn.on('close', () => { if (connected) handlers.onClose(); });
      });
      peer.on('error', (err) => {
        if (connected) { if (err.type !== 'peer-unavailable') handlers.onClose(); return; }
        fail(friendlyError(err));
      });
    });
  }

  root.Net = { available, host, join };
})(typeof window !== 'undefined' ? window : globalThis);
