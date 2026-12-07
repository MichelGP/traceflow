// Ship Battle — Multi-Day Persistent Room Client (localStorage, Device ID,
// 4-Layer Seat Recovery & Instant Wake-Up Long-Poll Sync).

import { fetchWithTimeout } from '../../../js/player.js';

const DEVICE_KEY = 'traceflow-ships:device-id:v1';
const ROOMS_KEY = 'traceflow-ships:rooms:v1';
const MAX_SAVED_ROOMS = 10;

export function getShipDeviceId() {
  try {
    let id = (localStorage.getItem(DEVICE_KEY) || '').trim();
    if (!id) {
      const rnd = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
      id = `sdev_${rnd.slice(0, 23)}`;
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
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, MAX_SAVED_ROOMS);
    localStorage.setItem(ROOMS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* ignore */ }
}

export function saveShipRoomSeat(code, seatToken, role, meta = {}) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return;
  const map = readRoomsMap();
  const prev = map[clean] || {};
  map[clean] = {
    code: clean,
    seatToken: seatToken || prev.seatToken || '',
    role: role || prev.role || '',
    opponent: meta.opponent !== undefined ? meta.opponent : (prev.opponent || ''),
    status: meta.status || prev.status || 'waiting',
    turn: meta.turn || prev.turn || 'p1',
    updatedAt: Date.now(),
  };
  writeRoomsMap(map);
}

export function loadShipRoomSeat(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  return readRoomsMap()[clean] || null;
}

export function listSavedShipRooms() {
  return Object.values(readRoomsMap())
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function removeSavedShipRoom(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return;
  const map = readRoomsMap();
  delete map[clean];
  writeRoomsMap(map);
}

export async function fetchShipRoomOnce(code, seatToken = '') {
  const clean = String(code || '').trim().toUpperCase();
  const res = await fetchWithTimeout(`/api/ships/rooms/${encodeURIComponent(clean)}?since=0`, {
    cache: 'no-store',
    headers: seatToken ? { 'X-Seat-Token': seatToken } : {},
  }, 4500);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return body?.room || null;
}

export async function createShipRoom({ name, claimToken }) {
  const res = await fetchWithTimeout('/api/ships/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      claimToken,
      deviceId: getShipDeviceId(),
    }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  saveShipRoomSeat(body.room.code, body.seatToken, body.role, {
    status: body.room.status,
    turn: body.room.turn,
  });
  return body; // { room, role, seatToken }
}

export async function joinShipRoom({ code, name, claimToken, reclaimRole = '' }) {
  const clean = String(code || '').trim().toUpperCase();
  const saved = loadShipRoomSeat(clean);
  const res = await fetchWithTimeout(`/api/ships/rooms/${encodeURIComponent(clean)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      claimToken,
      deviceId: getShipDeviceId(),
      seatToken: saved?.seatToken || '',
      reclaimRole,
    }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  if (body.seatToken && body.role && body.room?.code) {
    const opp = body.role === 'p1' ? body.room.p2?.name : body.room.p1?.name;
    saveShipRoomSeat(body.room.code, body.seatToken, body.role, {
      opponent: opp || '',
      status: body.room.status,
      turn: body.room.turn,
    });
  }
  return body; // { room, role, seatToken, needsSeatPick, spectator }
}

export async function placeShipFleet(code, seatToken, fleet) {
  const res = await fetchWithTimeout(`/api/ships/rooms/${encodeURIComponent(code)}/place`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatToken, fleet }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.room;
}

export async function fireShipShot(code, seatToken, x, y) {
  const res = await fetchWithTimeout(`/api/ships/rooms/${encodeURIComponent(code)}/fire`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatToken, x, y }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body; // { room, shot }
}

export async function sendShipAction(code, seatToken, action) {
  const res = await fetchWithTimeout(`/api/ships/rooms/${encodeURIComponent(code)}/action`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seatToken, action }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.room;
}

export class ShipRoomPoller {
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
        const res = await fetch(`/api/ships/rooms/${encodeURIComponent(this.code)}?since=${sinceParam}`, {
          cache: 'no-store',
          headers: this.seatToken ? { 'X-Seat-Token': this.seatToken } : {},
          signal: this.ctrl.signal,
        });
        clearTimeout(timeoutId);
        if (!this.active) return;

        if (res.status === 404) {
          this.stop();
          removeSavedShipRoom(this.code);
          this.onError?.('Battle sector expired after 14 days of inactivity.');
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
        if (this.forceImmediate) continue;
        failCount++;
        await new Promise((r) => setTimeout(r, Math.min(4000, 500 * failCount)));
      }
    }
  }
}
