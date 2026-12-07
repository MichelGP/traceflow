// Cyber Chess — Multi-Day Persistent Room Client (localStorage, Device ID,
// 4-Layer Seat Recovery & Instant Wake-Up Long-Poll Sync).

import { fetchWithTimeout } from '../../../js/player.js';

const DEVICE_KEY = 'traceflow-chess:device-id:v1';
const ROOMS_KEY = 'traceflow-chess:rooms:v1';
const MAX_SAVED_ROOMS = 10;

export function getDeviceId() {
  try {
    let id = (localStorage.getItem(DEVICE_KEY) || '').trim();
    if (!id) {
      const rnd = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      id = `dev_${rnd.slice(0, 24)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

function readRoomsMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(ROOMS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeRoomsMap(map) {
  try {
    // Keep at most MAX_SAVED_ROOMS most recently updated rooms
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, MAX_SAVED_ROOMS);
    localStorage.setItem(ROOMS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* ignore */ }
}

export function saveRoomSeat(code, seatToken, color, meta = {}) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return;
  const map = readRoomsMap();
  const prev = map[clean] || {};
  map[clean] = {
    code: clean,
    seatToken: seatToken || prev.seatToken || '',
    color: color || prev.color || '',
    opponent: meta.opponent !== undefined ? meta.opponent : (prev.opponent || ''),
    status: meta.status || prev.status || 'playing',
    turn: meta.turn || prev.turn || 'w',
    movesCount: meta.movesCount !== undefined ? meta.movesCount : (prev.movesCount || 0),
    updatedAt: Date.now(),
  };
  writeRoomsMap(map);
}

export function loadRoomSeat(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  return readRoomsMap()[clean] || null;
}

export function listSavedRooms() {
  return Object.values(readRoomsMap())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function removeSavedRoom(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return;
  const map = readRoomsMap();
  delete map[clean];
  writeRoomsMap(map);
}

export async function fetchRoomOnce(code, seatToken = '') {
  const clean = String(code || '').trim().toUpperCase();
  const res = await fetchWithTimeout(`/api/chess/rooms/${encodeURIComponent(clean)}?since=0`, {
    cache: 'no-store',
    headers: seatToken ? { 'X-Seat-Token': seatToken } : {},
  }, 4500);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return body?.room || null;
}

export async function createLiveRoom({ name, claimToken, side, timeControl }) {
  const res = await fetchWithTimeout('/api/chess/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      claimToken,
      deviceId: getDeviceId(),
      side,
      timeControl,
    }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  saveRoomSeat(body.room.code, body.seatToken, body.color, {
    status: body.room.status,
    turn: body.room.turn,
    movesCount: body.room.moves?.length || 0,
  });
  return body; // { room, color, seatToken }
}

export async function joinLiveRoom({ code, name, claimToken, reclaimColor = '' }) {
  const clean = String(code || '').trim().toUpperCase();
  const saved = loadRoomSeat(clean);
  const res = await fetchWithTimeout(`/api/chess/rooms/${encodeURIComponent(clean)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      claimToken,
      deviceId: getDeviceId(),
      seatToken: saved?.seatToken || '',
      reclaimColor,
    }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  if (body.seatToken && body.color && body.room?.code) {
    const opp = body.color === 'w' ? body.room.black?.name : body.room.white?.name;
    saveRoomSeat(body.room.code, body.seatToken, body.color, {
      opponent: opp || '',
      status: body.room.status,
      turn: body.room.turn,
      movesCount: body.room.moves?.length || 0,
    });
  }
  return body; // { room, color, seatToken, needsSeatPick, spectator }
}

export async function sendLiveMove(code, payload) {
  const res = await fetchWithTimeout(`/api/chess/rooms/${encodeURIComponent(code)}/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.room;
}

export async function sendLiveAction(code, seatToken, action) {
  const res = await fetchWithTimeout(`/api/chess/rooms/${encodeURIComponent(code)}/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatToken, action }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.room;
}

export class RoomPoller {
  constructor(code, seatToken, onRoom, onError) {
    this.code = code;
    this.seatToken = seatToken;
    this.onRoom = onRoom;
    this.onError = onError;
    this.seq = 0;
    this.active = false;
    this.ctrl = null;
    this.forceImmediate = false;

    this._onWake = () => {
      if (!this.active) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      // Immediately break out of any suspended fetch after phone screen unlock!
      this.forceImmediate = true;
      if (this.ctrl) {
        try { this.ctrl.abort(); } catch { /* ignore */ }
      }
    };
  }

  start(initialSeq = 0) {
    this.stop();
    this.seq = initialSeq;
    this.active = true;
    document.addEventListener('visibilitychange', this._onWake);
    window.addEventListener('focus', this._onWake);
    window.addEventListener('online', this._onWake);
    this._loop();
  }

  setSeq(seq) {
    if (seq > this.seq) this.seq = seq;
  }

  stop() {
    this.active = false;
    document.removeEventListener('visibilitychange', this._onWake);
    window.removeEventListener('focus', this._onWake);
    window.removeEventListener('online', this._onWake);
    if (this.ctrl) {
      try { this.ctrl.abort(); } catch { /* ignore */ }
      this.ctrl = null;
    }
  }

  async _loop() {
    let failCount = 0;
    while (this.active) {
      const immediate = this.forceImmediate;
      this.forceImmediate = false;
      const sinceParam = immediate ? 0 : this.seq;

      this.ctrl = new AbortController();
      const timeoutId = setTimeout(() => this.ctrl?.abort(), 13000);
      try {
        const res = await fetch(`/api/chess/rooms/${encodeURIComponent(this.code)}?since=${sinceParam}`, {
          cache: 'no-store',
          headers: this.seatToken ? { 'X-Seat-Token': this.seatToken } : {},
          signal: this.ctrl.signal,
        });
        clearTimeout(timeoutId);
        if (!this.active) return;

        if (res.status === 404) {
          this.stop();
          removeSavedRoom(this.code);
          this.onError?.('Room expired after 14 days of inactivity.');
          return;
        }
        if (res.ok) {
          failCount = 0;
          const body = await res.json();
          if (body?.room) {
            if (body.room.seq > this.seq || immediate) {
              this.seq = Math.max(this.seq, body.room.seq);
              this.onRoom?.(body.room, false);
            } else {
              this.onRoom?.(body.room, true);
            }
          }
        } else {
          failCount++;
          await new Promise((r) => setTimeout(r, Math.min(4000, 600 * failCount)));
        }
      } catch {
        clearTimeout(timeoutId);
        if (!this.active) return;
        if (this.forceImmediate) continue; // Woke up from sleep -> retry immediately!
        failCount++;
        await new Promise((r) => setTimeout(r, Math.min(4000, 500 * failCount)));
      }
    }
  }
}
