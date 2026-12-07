// Cyber Chess — Live 2P Multiplayer Room Client (Join Key + Instant Long-Poll Sync).

import { fetchWithTimeout } from '../../../js/player.js';

const SEAT_STORAGE_PREFIX = 'traceflow-chess-seat:';

export function saveRoomSeat(code, seatToken, color) {
  try {
    sessionStorage.setItem(SEAT_STORAGE_PREFIX + code.toUpperCase(), JSON.stringify({ seatToken, color }));
  } catch { /* ignore */ }
}

export function loadRoomSeat(code) {
  try {
    const raw = sessionStorage.getItem(SEAT_STORAGE_PREFIX + code.toUpperCase());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function createLiveRoom({ name, claimToken, side, timeControl }) {
  const res = await fetchWithTimeout('/api/chess/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, claimToken, side, timeControl }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  saveRoomSeat(body.room.code, body.seatToken, body.color);
  return body; // { room, color, seatToken }
}

export async function joinLiveRoom({ code, name, claimToken }) {
  const clean = String(code || '').trim().toUpperCase();
  const saved = loadRoomSeat(clean);
  const res = await fetchWithTimeout(`/api/chess/rooms/${encodeURIComponent(clean)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      claimToken,
      seatToken: saved?.seatToken || '',
    }),
  }, 6000);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  saveRoomSeat(body.room.code, body.seatToken, body.color);
  return body; // { room, color, seatToken }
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
  }

  start(initialSeq = 0) {
    this.stop();
    this.seq = initialSeq;
    this.active = true;
    this._loop();
  }

  setSeq(seq) {
    if (seq > this.seq) this.seq = seq;
  }

  stop() {
    this.active = false;
    if (this.ctrl) {
      try { this.ctrl.abort(); } catch { /* ignore */ }
      this.ctrl = null;
    }
  }

  async _loop() {
    let failCount = 0;
    while (this.active) {
      this.ctrl = new AbortController();
      const timeoutId = setTimeout(() => this.ctrl?.abort(), 13000);
      try {
        const res = await fetch(`/api/chess/rooms/${encodeURIComponent(this.code)}?since=${this.seq}`, {
          cache: 'no-store',
          headers: this.seatToken ? { 'X-Seat-Token': this.seatToken } : {},
          signal: this.ctrl.signal,
        });
        clearTimeout(timeoutId);
        if (!this.active) return;

        if (res.status === 404) {
          this.stop();
          this.onError?.('Room expired or closed.');
          return;
        }
        if (res.ok) {
          failCount = 0;
          const body = await res.json();
          if (body?.room) {
            if (body.room.seq > this.seq) {
              this.seq = body.room.seq;
              this.onRoom?.(body.room);
            } else {
              // Still sync serverNowMs for clock drift correction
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
        failCount++;
        await new Promise((r) => setTimeout(r, Math.min(4000, 500 * failCount)));
      }
    }
  }
}
