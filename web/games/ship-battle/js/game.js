// Ship Battle — Space-Themed Zeeslag (VS AI & Multi-Day Persistent Join-Key 2P)
// 60 FPS zero-shadowBlur Canvas 2D renderer, tactile drag/tap deployment, Hit = Bonus Shot.

import {
  FLEET_BY_ID,
  FLEET_DEFS,
  GRID_SIZE,
  ShipBattleAI,
  cloneFleet,
  markSunkShotsResolved,
  randomFleet,
  serializeFleetForAPI,
  shipCells,
  shipContains,
  tryPlaceShip,
} from './fleet.js';
import {
  ShipRoomPoller,
  createShipRoom,
  fetchShipRoomOnce,
  fireShipShot,
  joinShipRoom,
  listSavedShipRooms,
  placeShipFleet,
  removeSavedShipRoom,
  saveShipRoomSeat,
  sendShipAction,
} from './net.js';
import { ShipAudio } from './audio.js';
import {
  clearScoreFeedback,
  getClaimToken,
  getPlayerName,
  submitGameScore,
  wireScoreForm,
} from '../../../js/player.js';
import { initGameTelemetry, trackEvent } from '../../../js/telemetry.js';

const LOCAL_SCORES_KEY = 'traceflow-ship-battle:scores:v1';
const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const $ = (id) => document.getElementById(id);

function coordLabel(x, y) {
  return `${COLS[x] || '?'}-${y + 1}`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

class ShipBattleGame {
  constructor() {
    this.audio = new ShipAudio();
    this.canvas = $('radar-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.frameEl = $('radar-frame');

    this.size = 360;
    this.dpr = 1;
    this.pad = 22;
    this.cell = 32;

    // Static deep-space starfield (normalized 0..1)
    this.stars = Array.from({ length: 48 }, (_, i) => ({
      x: ((i * 73 + 17) % 97) / 97,
      y: ((i * 41 + 29) % 89) / 89,
      r: (i % 3 === 0) ? 1.4 : 0.85,
      a: 0.16 + ((i * 19) % 35) / 100,
    }));

    // Active mode & state
    this.mode = 'ai'; // 'ai' | 'live'
    this.aiTier = 'admiral';
    this.ai = new ShipBattleAI('admiral');
    this.phase = 'deploy'; // 'deploy' | 'waiting_opp' | 'playing' | 'finished'
    this.view = 'self'; // 'enemy' | 'self'
    this.turn = 'self'; // 'self' | 'enemy'
    this.winner = ''; // 'self' | 'enemy' | ''
    this.endReason = '';
    this.matchActive = false;
    this.scoreSubmitted = false;
    this.lastMatchScore = 0;
    this.lastAccuracy = 0;

    // Fleets & shots
    this.myFleet = randomFleet();
    this.enemyFleet = []; // Only used locally in AI mode; NEVER exists on client in Live 2P!
    this.enemySunk = [];  // Revealed sunk enemy ships (or all enemy ships when finished)
    this.myShots = [];
    this.enemyShots = [];
    this.selectedShipId = FLEET_DEFS[0].id;
    this.dragState = null;
    this.hoverCell = null;

    // Live 2P room state
    this.roomCode = '';
    this.seatToken = '';
    this.myRole = ''; // 'p1' | 'p2' | '' (spectator)
    this.spectator = false;
    this.lastRoom = null;
    this.poller = null;
    this.pendingSeatCode = '';
    this.busyAction = false;
    this.aiTimer = null;
    this.autoReturnTimer = null;
    this.toastTimer = null;
    this.endShownSeq = -1;

    // Localized visual effects (rings + plasma particles — zero screen flashes!)
    this.effects = [];
    this.particles = [];
    this.lastFrameTs = performance.now();

    this._bindUI();
    this._setupResize();
    this._renderDeployChips();
    this._syncFleetStrips();
    this._loop(performance.now());

    initGameTelemetry('ship-battle');

    // Check for ?join=KEY invite link
    const params = new URLSearchParams(window.location.search);
    const joinKey = (params.get('join') || '').trim().toUpperCase();
    if (/^[A-Z2-9]{6}$/.test(joinKey)) {
      this._openLobby('live');
      $('live-join-input').value = joinKey;
      this._handleJoinRoom(joinKey);
    } else {
      this._openLobby('ai');
    }
  }

  _setupResize() {
    const resize = () => {
      const rect = this.frameEl.getBoundingClientRect();
      const s = Math.max(220, Math.floor(Math.min(rect.width, rect.height)));
      if (!s) return;
      this.size = s;
      this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.round(s * this.dpr);
      this.canvas.height = Math.round(s * this.dpr);
      this.pad = Math.round(Math.max(18, s * 0.062));
      this.cell = (s - this.pad * 2) / GRID_SIZE;
    };
    resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(resize);
      ro.observe(this.frameEl);
    }
    window.addEventListener('resize', resize);
  }

  _bindUI() {
    // Header
    $('btn-menu').addEventListener('click', () => {
      this.audio.select();
      this._openLobby(this.mode === 'live' ? 'live' : 'ai');
    });

    $('btn-mute').addEventListener('click', () => {
      const next = !this.audio.muted;
      this.audio.setMuted(next);
      $('btn-mute').textContent = next ? '🔇' : '🔊';
      if (!next) this.audio.select();
    });

    // Lobby tabs & close
    $('btn-close-lobby').addEventListener('click', () => {
      $('lobby-modal').classList.add('hidden');
    });
    $('tab-ai').addEventListener('click', () => this._switchLobbyTab('ai'));
    $('tab-live').addEventListener('click', () => this._switchLobbyTab('live'));

    document.querySelectorAll('.tier-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.select();
        document.querySelectorAll('.tier-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.aiTier = btn.dataset.tier || 'admiral';
      });
    });

    $('btn-start-ai').addEventListener('click', () => {
      this.audio.deploy();
      this._startAIMatch();
    });

    // Live 2P create / join / share / seat pick
    $('btn-create-room').addEventListener('click', () => this._handleCreateRoom());
    $('live-join-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = ($('live-join-input').value || '').trim().toUpperCase();
      if (raw.length < 6) {
        this._setLiveFeedback('Enter the 6-character Join Key.', true);
        return;
      }
      this._handleJoinRoom(raw);
    });

    $('btn-copy-key').addEventListener('click', () => this._copyText(this.roomCode, 'Join Key copied!'));
    $('btn-copy-link').addEventListener('click', () => {
      const url = `${window.location.origin}/games/ship-battle/?join=${encodeURIComponent(this.roomCode)}`;
      this._copyText(url, 'Invite link copied!');
    });
    $('btn-go-deploy').addEventListener('click', () => {
      this.audio.select();
      $('lobby-modal').classList.add('hidden');
    });

    $('btn-reclaim-p1').addEventListener('click', () => this._handleJoinRoom(this.pendingSeatCode, 'p1'));
    $('btn-reclaim-p2').addEventListener('click', () => this._handleJoinRoom(this.pendingSeatCode, 'p2'));
    $('btn-watch-spectator').addEventListener('click', () => this._handleJoinRoom(this.pendingSeatCode, 'spectator'));
    $('btn-cancel-seat-pick').addEventListener('click', () => {
      this.pendingSeatCode = '';
      $('live-seat-pick-box').classList.add('hidden');
      $('live-create-box').classList.remove('hidden');
      this._setLiveFeedback('');
    });

    // View tabs & docks
    $('btn-view-enemy').addEventListener('click', () => this._setView('enemy'));
    $('btn-view-self').addEventListener('click', () => this._setView('self'));
    $('btn-toggle-radar').addEventListener('click', () => {
      this.audio.select();
      this._setView(this.view === 'enemy' ? 'self' : 'enemy');
    });

    const showKeyShare = () => {
      if (!this.roomCode) return;
      this.audio.select();
      this._openLobby('live');
      $('live-create-box').classList.add('hidden');
      $('live-seat-pick-box').classList.add('hidden');
      $('live-key-box').classList.remove('hidden');
      $('live-key-display').textContent = this.roomCode;
      $('btn-go-deploy').textContent = this.phase === 'deploy' ? '🚀 DEPLOY MY FLEET NOW' : '◀ RETURN TO BATTLE';
      this._setLiveFeedback('');
    };
    $('btn-room-key').addEventListener('click', showKeyShare);
    $('btn-banner-key').addEventListener('click', showKeyShare);

    // Deployment dock
    $('btn-shuffle').addEventListener('click', () => {
      if (this.phase !== 'deploy') return;
      this.audio.select();
      this.myFleet = randomFleet();
      this._renderDeployChips();
      this._syncFleetStrips();
    });

    $('btn-rotate').addEventListener('click', () => {
      if (this.phase !== 'deploy') return;
      this._rotateSelectedShip();
    });

    $('btn-deploy').addEventListener('click', () => {
      if (this.phase !== 'deploy') return;
      this._confirmDeploy();
    });

    $('btn-surrender').addEventListener('click', () => this._handleSurrender());

    // End modal & score form
    const scoreForm = $('score-form');
    const scoreInput = $('score-name');
    wireScoreForm(scoreForm, scoreInput);
    scoreForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.scoreSubmitted || this.lastMatchScore <= 0) return;
      const btn = $('btn-save-score');
      btn.disabled = true;
      const res = await submitGameScore({
        game: 'ship-battle',
        name: scoreInput.value,
        score: this.lastMatchScore,
        sector: this.lastAccuracy,
        localKey: LOCAL_SCORES_KEY,
        formEl: scoreForm,
      });
      if (res.ok) {
        this.scoreSubmitted = true;
        scoreForm.classList.add('hidden');
      } else if (res.claimedConflict) {
        btn.disabled = false;
      } else {
        this.scoreSubmitted = true;
      }
      this._renderLeaderboard(res.scores || []);
    });

    $('btn-rematch').addEventListener('click', () => this._handleRematch());
    $('btn-play-again').addEventListener('click', () => {
      this.audio.select();
      $('end-modal').classList.add('hidden');
      if (this.mode === 'ai') {
        this._startAIMatch();
      } else {
        this._openLobby('live');
      }
    });
    $('btn-open-lobby').addEventListener('click', () => {
      this.audio.select();
      $('end-modal').classList.add('hidden');
      this._openLobby(this.mode === 'live' ? 'live' : 'ai');
    });

    // Canvas pointer controls
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverCell = null;
    });
  }

  _clearTimers() {
    if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; }
    if (this.autoReturnTimer) { clearTimeout(this.autoReturnTimer); this.autoReturnTimer = null; }
  }

  _stopPoller() {
    if (this.poller) {
      this.poller.stop();
      this.poller = null;
    }
  }

  _showToast(msg, ms = 1800) {
    const el = $('radar-toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  async _copyText(txt, okMsg) {
    try {
      await navigator.clipboard.writeText(txt);
      this._setLiveFeedback(okMsg, false);
      this._showToast(okMsg);
    } catch {
      this._setLiveFeedback(`Share code: ${txt}`, false);
    }
  }

  _setLiveFeedback(msg, isErr = false) {
    const el = $('live-feedback');
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.classList.toggle('err', Boolean(isErr));
    el.classList.remove('hidden');
  }

  _openLobby(tab = 'ai') {
    $('lobby-modal').classList.remove('hidden');
    $('btn-close-lobby').classList.toggle('hidden', !this.matchActive);
    this._switchLobbyTab(tab);
  }

  _switchLobbyTab(tab) {
    const isLive = tab === 'live';
    $('tab-ai').classList.toggle('active', !isLive);
    $('tab-live').classList.toggle('active', isLive);
    $('tab-ai').setAttribute('aria-selected', String(!isLive));
    $('tab-live').setAttribute('aria-selected', String(isLive));
    $('panel-ai').classList.toggle('hidden', isLive);
    $('panel-live').classList.toggle('hidden', !isLive);

    if (isLive) {
      $('live-create-box').classList.remove('hidden');
      $('live-seat-pick-box').classList.add('hidden');
      $('live-key-box').classList.add('hidden');
      this._setLiveFeedback('');
      this._refreshActiveRooms();
    }
  }

  async _refreshActiveRooms() {
    const saved = listSavedShipRooms();
    const wrap = $('live-active-wrap');
    const list = $('live-active-list');
    if (!saved.length) {
      wrap.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    wrap.classList.remove('hidden');
    this._renderActiveRoomsList(saved);

    // Refresh live status from server in parallel
    const refreshed = await Promise.all(saved.map(async (item) => {
      try {
        const room = await fetchShipRoomOnce(item.code, item.seatToken);
        if (!room) {
          removeSavedShipRoom(item.code);
          return null;
        }
        const opp = item.role === 'p1' ? room.p2?.name : room.p1?.name;
        const mySeat = item.role === 'p1' ? room.p1 : room.p2;
        saveShipRoomSeat(item.code, item.seatToken, item.role, {
          opponent: opp || '',
          status: room.status,
          turn: room.turn,
        });
        return {
          ...item,
          opponent: opp || 'Waiting for opponent',
          status: room.status,
          turn: room.turn,
          myReady: Boolean(mySeat?.ready),
        };
      } catch {
        return item;
      }
    }));
    const alive = refreshed.filter(Boolean);
    if (!alive.length) {
      wrap.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    this._renderActiveRoomsList(alive);
  }

  _renderActiveRoomsList(items) {
    const list = $('live-active-list');
    list.innerHTML = '';
    for (const item of items) {
      const needsDeploy = (item.status === 'waiting' || item.status === 'placing') && item.myReady === false;
      const myTurn = item.status === 'playing' && item.turn === item.role;
      const row = document.createElement('div');
      row.className = `active-room-row${(myTurn || needsDeploy) ? ' my-turn' : ''}`;

      let badge = '';
      if (needsDeploy) badge = '<span class="turn-tag">DEPLOY NOW</span>';
      else if (myTurn) badge = '<span class="turn-tag">⚡ YOUR TURN</span>';
      else if (item.status === 'finished') badge = '<span class="turn-tag">FINISHED</span>';

      const oppLabel = item.opponent ? `vs ${item.opponent}` : 'Waiting for opponent';
      const statusText = item.status === 'playing'
        ? (myTurn ? 'Your salvo!' : 'Opponent firing…')
        : item.status === 'finished'
          ? 'Battle finished · tap for rematch'
          : (item.myReady ? 'Fleet locked · waiting on foe' : 'Deploy your 5 starships');

      row.innerHTML = `
        <div class="active-room-info">
          <div class="active-room-top">
            <span class="active-room-code">${escapeHtml(item.code)}</span>
            <span>${escapeHtml(oppLabel)}</span>
            ${badge}
          </div>
          <div class="active-room-sub">${escapeHtml(statusText)}</div>
        </div>
        <button class="resume-btn" type="button">RESUME</button>
        <button class="forget-btn" type="button" title="Remove from list" aria-label="Remove">✕</button>
      `;

      row.querySelector('.resume-btn').addEventListener('click', () => {
        this.audio.select();
        this._handleJoinRoom(item.code);
      });
      row.querySelector('.forget-btn').addEventListener('click', () => {
        removeSavedShipRoom(item.code);
        this._refreshActiveRooms();
      });
      list.appendChild(row);
    }
  }

  // --- AI Mode Lifecycle ---
  _startAIMatch() {
    this._stopPoller();
    this._clearTimers();
    this.mode = 'ai';
    this.roomCode = '';
    this.seatToken = '';
    this.myRole = 'p1';
    this.spectator = false;
    this.lastRoom = null;
    this.ai = new ShipBattleAI(this.aiTier);

    this.myFleet = randomFleet();
    this.enemyFleet = randomFleet();
    this.enemySunk = [];
    this.myShots = [];
    this.enemyShots = [];
    this.selectedShipId = FLEET_DEFS[0].id;
    this.phase = 'deploy';
    this.view = 'self';
    this.turn = 'self';
    this.winner = '';
    this.endReason = '';
    this.matchActive = true;
    this.scoreSubmitted = false;
    this.effects = [];
    this.particles = [];

    $('lobby-modal').classList.add('hidden');
    $('end-modal').classList.add('hidden');
    $('mode-pill').textContent = `SPACE ZEESLAG · VS ${this.aiTier.toUpperCase()} AI`;
    $('opp-name').textContent = this.aiTier === 'admiral' ? 'ADMIRAL AI' : 'CADET AI';
    $('self-name').textContent = getPlayerName();
    $('opp-series').classList.add('hidden');
    $('self-series').classList.add('hidden');
    $('btn-room-key').classList.add('hidden');
    $('btn-banner-key').classList.add('hidden');

    this._renderDeployChips();
    this._syncUI();
    trackEvent('ship-battle', 'start', { view: `ai-${this.aiTier}` });
  }

  // --- Live 2P Lifecycle ---
  async _handleCreateRoom() {
    if (this.busyAction) return;
    this.busyAction = true;
    this._setLiveFeedback('Creating persistent sector…');
    try {
      const name = getPlayerName();
      const body = await createShipRoom({
        name,
        claimToken: getClaimToken(name),
      });
      this._enterLiveRoom(body.room, body.role, body.seatToken, false, true);
      this._setLiveFeedback('');
    } catch (err) {
      this._setLiveFeedback(err.message || 'Could not create battle sector.', true);
    } finally {
      this.busyAction = false;
    }
  }

  async _handleJoinRoom(code, reclaimRole = '') {
    if (this.busyAction) return;
    const clean = String(code || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(clean)) {
      this._setLiveFeedback('Invalid 6-character Join Key.', true);
      return;
    }
    this.busyAction = true;
    this._setLiveFeedback(`Connecting to sector ${clean}…`);
    try {
      const name = getPlayerName();
      const body = await joinShipRoom({
        code: clean,
        name,
        claimToken: getClaimToken(name),
        reclaimRole,
      });

      if (body.needsSeatPick) {
        this.pendingSeatCode = clean;
        $('live-create-box').classList.add('hidden');
        $('live-key-box').classList.add('hidden');
        $('live-seat-pick-box').classList.remove('hidden');
        $('seat-pick-code').textContent = clean;
        const p1 = body.room?.p1;
        const p2 = body.room?.p2;
        $('btn-reclaim-p1').textContent = `🚀 CONTINUE AS ${p1?.name || 'COMMANDER 1'}${p1?.verified ? ' 🔒' : ''}`;
        $('btn-reclaim-p2').textContent = `🚀 CONTINUE AS ${p2?.name || 'COMMANDER 2'}${p2?.verified ? ' 🔒' : ''}`;
        this._setLiveFeedback('');
        return;
      }

      this._enterLiveRoom(body.room, body.role || '', body.seatToken || '', Boolean(body.spectator), false);
      $('lobby-modal').classList.add('hidden');
      this._setLiveFeedback('');
    } catch (err) {
      this._setLiveFeedback(err.message || 'Could not join sector.', true);
    } finally {
      this.busyAction = false;
    }
  }

  _enterLiveRoom(room, role, seatToken, spectator, showKeyShare) {
    this._stopPoller();
    this._clearTimers();
    this.mode = 'live';
    this.roomCode = room.code;
    this.myRole = role;
    this.seatToken = seatToken;
    this.spectator = spectator;
    this.matchActive = true;
    this.lastRoom = null;
    this.endShownSeq = -1;
    this.myFleet = randomFleet();
    this.selectedShipId = FLEET_DEFS[0].id;
    this.effects = [];
    this.particles = [];

    // Update URL cleanly without reloading so refresh keeps Join Key handy
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('join', room.code);
      window.history.replaceState({}, '', url.toString());
    } catch { /* ignore */ }

    $('end-modal').classList.add('hidden');
    this._applyLiveRoom(room, true);

    if (showKeyShare) {
      $('live-create-box').classList.add('hidden');
      $('live-seat-pick-box').classList.add('hidden');
      $('live-key-box').classList.remove('hidden');
      $('live-key-display').textContent = room.code;
      $('btn-go-deploy').textContent = '🚀 DEPLOY MY FLEET NOW';
    }

    this.poller = new ShipRoomPoller(
      room.code,
      seatToken,
      (nextRoom, isHeartbeat) => {
        if (!isHeartbeat) this._applyLiveRoom(nextRoom, false);
      },
      (errMsg) => {
        this._showToast(errMsg, 3500);
        this._openLobby('live');
        this._setLiveFeedback(errMsg, true);
      },
    );
    this.poller.start(room.seq || 0);
    trackEvent('ship-battle', 'start', { view: spectator ? 'live-spectator' : 'live-2p' });
  }

  _applyLiveRoom(room, isInitial) {
    const prev = this.lastRoom;
    this.lastRoom = room;
    if (this.poller) this.poller.setSeq(room.seq || 0);

    const role = this.myRole || room.myRole || '';
    const isP2 = role === 'p2';
    const myPub = isP2 ? room.p2 : room.p1;
    const oppPub = isP2 ? room.p1 : room.p2;

    if (!this.spectator && role && this.seatToken) {
      saveShipRoomSeat(room.code, this.seatToken, role, {
        opponent: oppPub?.name || '',
        status: room.status,
        turn: room.turn,
      });
    }

    // Detect newly arrived enemy shots for audio + localized plasma FX
    const prevEnemyCount = prev?.enemyShots?.length || 0;
    const nextEnemyShots = Array.isArray(room.enemyShots) ? room.enemyShots : [];
    if (!isInitial && nextEnemyShots.length > prevEnemyCount) {
      const latest = nextEnemyShots[nextEnemyShots.length - 1];
      this._spawnShotFX(latest.x, latest.y, latest.hit, latest.sunkId, 'self');
      if (latest.sunkId) {
        this.audio.sunk();
        if (this.view !== 'self') this._showToast(`💥 YOUR ${latest.sunkId.toUpperCase()} SUNK AT ${coordLabel(latest.x, latest.y)}!`, 2400);
      } else if (latest.hit) {
        this.audio.hit();
        if (this.view !== 'self') this._showToast(`🔥 ENEMY HIT AT ${coordLabel(latest.x, latest.y)}!`, 1800);
      } else {
        this.audio.miss();
        if (this.view !== 'self') this._showToast(`ENEMY MISSED ${coordLabel(latest.x, latest.y)} — YOUR TURN!`, 1800);
      }
    }

    // Rematch reset detection: finished -> placing
    if (prev && prev.status === 'finished' && room.status === 'placing') {
      $('end-modal').classList.add('hidden');
      this.endShownSeq = -1;
      this.myFleet = randomFleet();
      this.selectedShipId = FLEET_DEFS[0].id;
      this._showToast('⚔ REMATCH — DEPLOY YOUR FLEET!', 2200);
    }

    // Populate fleets & shots from authoritative server snapshot
    if (Array.isArray(room.myFleet) && room.myFleet.length === FLEET_DEFS.length) {
      this.myFleet = cloneFleet(room.myFleet);
    }
    this.enemySunk = Array.isArray(room.enemySunk) ? cloneFleet(room.enemySunk) : [];
    this.myShots = Array.isArray(room.myShots) ? room.myShots.slice() : [];
    this.enemyShots = nextEnemyShots.slice();

    // Determine phase
    const prevPhase = this.phase;
    if (room.status === 'finished') {
      this.phase = 'finished';
      this.winner = this.spectator ? room.winner : (room.winner === role ? 'self' : 'enemy');
      this.endReason = room.reason || 'fleet_destroyed';
    } else if (room.status === 'playing') {
      this.phase = 'playing';
      this.turn = this.spectator ? (room.turn === 'p1' ? 'self' : 'enemy') : (room.turn === role ? 'self' : 'enemy');
      if (prevPhase !== 'playing') {
        this.view = 'enemy';
        this.audio.deploy();
        this._showToast('⚔ BATTLE STATIONS! FIRE AT WILL!', 2000);
      }
    } else {
      // 'waiting' or 'placing'
      if (this.spectator) {
        this.phase = 'waiting_opp';
        this.view = 'enemy';
      } else if (myPub?.ready) {
        this.phase = 'waiting_opp';
        this.view = 'self';
      } else {
        this.phase = 'deploy';
        this.view = 'self';
      }
    }

    // Update top chrome & player strips
    const roleTag = this.spectator ? 'SPECTATOR' : `KEY ${room.code}`;
    $('mode-pill').textContent = `LIVE 2P · ${roleTag} · 14-DAY ROOM`;
    $('self-name').textContent = `${myPub?.name || 'YOU'}${myPub?.verified ? ' ✓' : ''}`;
    $('opp-name').textContent = oppPub
      ? `${oppPub.name}${oppPub.verified ? ' ✓' : ''}`
      : 'WAITING FOR OPPONENT…';
    $('self-series').textContent = String(myPub?.score ?? 0);
    $('opp-series').textContent = String(oppPub?.score ?? 0);
    $('self-series').classList.remove('hidden');
    $('opp-series').classList.remove('hidden');
    $('btn-room-key').classList.remove('hidden');
    $('btn-room-key').textContent = `🔑 ${room.code}`;
    $('btn-banner-key').classList.toggle('hidden', room.status === 'playing' || room.status === 'finished');
    $('btn-banner-key').textContent = `🔑 ${room.code}`;

    this._renderDeployChips();
    this._syncUI();

    if (room.status === 'finished' && this.endShownSeq !== room.seq) {
      this.endShownSeq = room.seq;
      this._showEndModal();
    } else if (room.status === 'finished') {
      this._updateRematchUI();
    }
  }

  // --- Deployment Controls ---
  _renderDeployChips() {
    const bar = $('deploy-ships');
    bar.innerHTML = '';
    for (const spec of FLEET_DEFS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ship-chip${this.selectedShipId === spec.id ? ' selected' : ''}`;
      btn.innerHTML = `<strong>${spec.short}</strong><span>${'▪'.repeat(spec.len)}</span>`;
      btn.addEventListener('click', () => {
        if (this.phase !== 'deploy') return;
        this.audio.select();
        if (this.selectedShipId === spec.id) {
          this._rotateSelectedShip();
        } else {
          this.selectedShipId = spec.id;
          this._renderDeployChips();
        }
      });
      bar.appendChild(btn);
    }
  }

  _rotateSelectedShip() {
    const idx = this.myFleet.findIndex((s) => s.id === this.selectedShipId);
    if (idx < 0) return;
    const cur = this.myFleet[idx];
    const nextDir = cur.dir === 'h' ? 'v' : 'h';
    // Try rotating in place, or nudging up to 2 cells so rotation near edges/ships feels effortless
    const offsets = [[0, 0], [-1, 0], [0, -1], [1, 0], [0, 1], [-2, 0], [0, -2]];
    for (const [dx, dy] of offsets) {
      const placed = tryPlaceShip(this.myFleet, cur.id, cur.x + dx, cur.y + dy, nextDir);
      if (placed) {
        this.myFleet[idx] = placed;
        this.audio.select();
        return;
      }
    }
    this._showToast('No room to rotate here — drag ship first', 1400);
  }

  async _confirmDeploy() {
    if (this.mode === 'ai') {
      this.phase = 'playing';
      this.turn = 'self';
      this.view = 'enemy';
      this.audio.deploy();
      this._syncUI();
      this._showToast('🎯 TAP ANY SECTOR TO FIRE!', 1700);
      return;
    }

    if (this.busyAction || !this.roomCode || !this.seatToken) return;
    this.busyAction = true;
    $('btn-deploy').disabled = true;
    try {
      const room = await placeShipFleet(this.roomCode, this.seatToken, serializeFleetForAPI(this.myFleet));
      this.audio.deploy();
      this._applyLiveRoom(room, false);
    } catch (err) {
      this._showToast(err.message || 'Deployment failed', 2000);
    } finally {
      this.busyAction = false;
      $('btn-deploy').disabled = false;
    }
  }

  // --- Combat Firing ---
  async _fireAt(x, y) {
    if (this.phase !== 'playing' || this.spectator || this.turn !== 'self') return;
    if (this.myShots.some((s) => s.x === x && s.y === y)) {
      this._showToast('Already fired at ' + coordLabel(x, y), 1000);
      return;
    }

    if (this.mode === 'ai') {
      this._fireVsAI(x, y);
      return;
    }

    if (this.busyAction || !this.roomCode || !this.seatToken) return;
    this.busyAction = true;
    try {
      this.audio.torpedo();
      const body = await fireShipShot(this.roomCode, this.seatToken, x, y);
      const shot = body.shot;
      if (shot) {
        this._spawnShotFX(shot.x, shot.y, shot.hit, shot.sunkId, 'enemy');
        if (shot.sunkId) {
          this.audio.sunk();
          this._showToast(`💥 ${shot.sunkId.toUpperCase()} SUNK! BONUS SHOT!`, 1800);
        } else if (shot.hit) {
          this.audio.hit();
          this._showToast(`⚡ HIT AT ${coordLabel(shot.x, shot.y)}! BONUS SHOT!`, 1500);
        } else {
          this.audio.miss();
        }
      }
      if (body.room) {
        this._applyLiveRoom(body.room, false);
      }
    } catch (err) {
      this._showToast(err.message || 'Shot failed', 1600);
    } finally {
      this.busyAction = false;
    }
  }

  _fireVsAI(x, y) {
    this.audio.torpedo();
    const shot = { x, y, hit: false, sunkId: '', seq: this.myShots.length + 1 };
    let allSunk = true;
    let newlySunkShip = null;

    for (const sh of this.enemyFleet) {
      if (shipContains(sh, x, y)) {
        shot.hit = true;
        sh.hits = (sh.hits || 0) + 1;
        if (sh.hits >= sh.len) {
          sh.sunk = true;
          shot.sunkId = sh.id;
          newlySunkShip = sh;
          this.enemySunk.push({ ...sh });
        }
      }
      if (!sh.sunk) allSunk = false;
    }
    this.myShots.push(shot);
    this._spawnShotFX(x, y, shot.hit, shot.sunkId, 'enemy', newlySunkShip);

    if (allSunk) {
      this.audio.sunk();
      setTimeout(() => this.audio.win(), 260);
      this.phase = 'finished';
      this.winner = 'self';
      this.endReason = 'fleet_destroyed';
      this.enemySunk = cloneFleet(this.enemyFleet);
      this._syncUI();
      setTimeout(() => this._showEndModal(), 520);
      return;
    }

    if (shot.sunkId) {
      this.audio.sunk();
      this._showToast(`💥 ${shot.sunkId.toUpperCase()} SUNK! BONUS SHOT!`, 1700);
      this._syncUI();
      return;
    }
    if (shot.hit) {
      this.audio.hit();
      this._showToast(`⚡ DIRECT HIT AT ${coordLabel(x, y)}! BONUS SHOT!`, 1300);
      this._syncUI();
      return;
    }

    // Miss -> AI's turn!
    this.audio.miss();
    this.turn = 'enemy';
    this._syncUI();
    this._clearTimers();
    this.aiTimer = setTimeout(() => {
      this._setView('self');
      this.aiTimer = setTimeout(() => this._runAIShot(), 420);
    }, 360);
  }

  _runAIShot() {
    if (this.mode !== 'ai' || this.phase !== 'playing' || this.turn !== 'enemy') return;
    const remainingLens = this.myFleet.filter((s) => !s.sunk).map((s) => s.len);
    const pick = this.ai.chooseShot(this.enemyShots, remainingLens);

    const shot = { x: pick.x, y: pick.y, hit: false, sunkId: '', seq: this.enemyShots.length + 1 };
    let allSunk = true;
    let sunkShip = null;

    for (const sh of this.myFleet) {
      if (shipContains(sh, pick.x, pick.y)) {
        shot.hit = true;
        sh.hits = (sh.hits || 0) + 1;
        if (sh.hits >= sh.len) {
          sh.sunk = true;
          shot.sunkId = sh.id;
          sunkShip = sh;
        }
      }
      if (!sh.sunk) allSunk = false;
    }
    this.enemyShots.push(shot);
    if (sunkShip) markSunkShotsResolved(this.enemyShots, sunkShip);
    this._spawnShotFX(pick.x, pick.y, shot.hit, shot.sunkId, 'self', sunkShip);

    if (allSunk) {
      this.audio.sunk();
      setTimeout(() => this.audio.lose(), 280);
      this.phase = 'finished';
      this.winner = 'enemy';
      this.endReason = 'fleet_destroyed';
      this.enemySunk = cloneFleet(this.enemyFleet);
      this._syncUI();
      setTimeout(() => this._showEndModal(), 620);
      return;
    }

    if (shot.hit) {
      if (shot.sunkId) {
        this.audio.sunk();
        this._showToast(`💥 AI SUNK YOUR ${shot.sunkId.toUpperCase()}!`, 1500);
      } else {
        this.audio.hit();
        this._showToast(`🔥 AI HIT ${coordLabel(pick.x, pick.y)} — BONUS SHOT!`, 1200);
      }
      this._syncUI();
      this.aiTimer = setTimeout(() => this._runAIShot(), 640);
      return;
    }

    // AI missed -> back to player's turn!
    this.audio.miss();
    this.turn = 'self';
    this._syncUI();
    this.autoReturnTimer = setTimeout(() => {
      if (this.phase === 'playing' && this.turn === 'self') {
        this._setView('enemy');
      }
    }, 620);
  }

  async _handleSurrender() {
    if (this.phase !== 'playing' || this.spectator) return;
    if (this.mode === 'ai') {
      this._clearTimers();
      this.audio.lose();
      this.phase = 'finished';
      this.winner = 'enemy';
      this.endReason = 'resign';
      this.enemySunk = cloneFleet(this.enemyFleet);
      this._syncUI();
      this._showEndModal();
      return;
    }
    if (this.busyAction || !this.roomCode || !this.seatToken) return;
    this.busyAction = true;
    try {
      const room = await sendShipAction(this.roomCode, this.seatToken, 'resign');
      this._applyLiveRoom(room, false);
    } catch (err) {
      this._showToast(err.message || 'Could not surrender', 1600);
    } finally {
      this.busyAction = false;
    }
  }

  async _handleRematch() {
    if (this.mode !== 'live' || this.spectator || !this.roomCode || !this.seatToken || this.busyAction) return;
    this.busyAction = true;
    try {
      const room = await sendShipAction(this.roomCode, this.seatToken, 'rematch');
      this.audio.select();
      this._applyLiveRoom(room, false);
      this._updateRematchUI();
    } catch (err) {
      this._showToast(err.message || 'Rematch error', 1600);
    } finally {
      this.busyAction = false;
    }
  }

  // --- End Modal & Leaderboard ---
  async _showEndModal() {
    const modal = $('end-modal');
    modal.classList.remove('hidden');

    const myShotsCount = this.myShots.length;
    const myHits = this.myShots.filter((s) => s.hit).length;
    const acc = myShotsCount > 0 ? Math.round((myHits / myShotsCount) * 100) : 0;
    const shipsLeft = this.myFleet.filter((s) => !s.sunk).length;
    this.lastAccuracy = acc;

    if (this.mode === 'ai') {
      const won = this.winner === 'self';
      $('end-title').textContent = won ? '🏆 SECTOR CLEARED' : '💥 FLEET LOST';
      $('end-sub').textContent = won
        ? `${this.aiTier.toUpperCase()} AI DEFEATED`
        : (this.endReason === 'resign' ? 'SURRENDERED TO ENEMY FLEET' : 'ALL STARSHIPS DESTROYED');
      $('end-stats').textContent = `Shots: ${myShotsCount} · Hits: ${myHits} (${acc}% ACC) · Surviving Ships: ${shipsLeft}/5`;
      $('live-end-section').classList.add('hidden');
      $('btn-play-again').classList.remove('hidden');

      if (won) {
        // Accuracy + efficiency + fleet survival score
        const mult = this.aiTier === 'admiral' ? 1.5 : 1.0;
        const rawScore = (1200 + acc * 24 + shipsLeft * 260 + Math.max(0, 60 - myShotsCount) * 35) * mult;
        this.lastMatchScore = Math.round(rawScore);
        $('score-section').classList.remove('hidden');
        $('end-score-val').textContent = this.lastMatchScore.toLocaleString();
        $('score-form').classList.remove('hidden');
        $('btn-save-score').disabled = false;
        clearScoreFeedback($('score-form'));
        this.scoreSubmitted = false;
        trackEvent('ship-battle', 'victory', { score: this.lastMatchScore, sector: acc, view: `ai-${this.aiTier}` });
        await this._loadLeaderboard();
      } else {
        this.lastMatchScore = 0;
        $('score-section').classList.add('hidden');
        trackEvent('ship-battle', 'gameover', { score: 0, sector: acc, view: `ai-${this.aiTier}` });
      }
      return;
    }

    // Live 2P End Modal
    const room = this.lastRoom;
    const winPub = room?.winner === 'p1' ? room?.p1 : room?.p2;
    const iWon = !this.spectator && room?.winner === this.myRole;
    $('end-title').textContent = this.spectator
      ? '🏆 BATTLE COMPLETE'
      : (iWon ? '🏆 VICTORY!' : '💥 DEFEAT');
    $('end-sub').textContent = `${(winPub?.name || 'COMMANDER').toUpperCase()} WINS${this.endReason === 'resign' ? ' (SURRENDER)' : ''}`;
    $('end-stats').textContent = `Your shots: ${myShotsCount} · Hits: ${myHits} (${acc}% ACC)`;
    $('score-section').classList.add('hidden');
    $('live-end-section').classList.remove('hidden');
    $('btn-play-again').classList.add('hidden');
    this._updateRematchUI();
  }

  _updateRematchUI() {
    const room = this.lastRoom;
    if (!room) return;
    const p1 = room.p1;
    const p2 = room.p2;
    $('live-series-summary').textContent =
      `SERIES: ${p1?.name || 'P1'} ${p1?.score ?? 0} — ${p2?.score ?? 0} ${p2?.name || 'P2'} · KEY ${room.code}`;
    const btn = $('btn-rematch');
    const st = $('rematch-status');
    if (this.spectator) {
      btn.classList.add('hidden');
      st.classList.add('hidden');
      return;
    }
    btn.classList.remove('hidden');
    if (room.rematchBy === this.myRole) {
      btn.disabled = true;
      btn.textContent = '⏳ REMATCH REQUESTED';
      st.textContent = 'Waiting for opponent to accept rematch…';
      st.classList.remove('hidden');
    } else if (room.rematchBy && room.rematchBy !== this.myRole) {
      btn.disabled = false;
      btn.textContent = '⚔ ACCEPT REMATCH!';
      st.textContent = 'Opponent wants a rematch on this Join Key!';
      st.classList.remove('hidden');
    } else {
      btn.disabled = false;
      btn.textContent = '⚔ REQUEST REMATCH';
      st.classList.add('hidden');
    }
  }

  async _loadLeaderboard() {
    let scores = [];
    try {
      const res = await fetch('/api/scores/ship-battle', { cache: 'no-store' });
      if (res.ok) {
        const body = await res.json();
        if (Array.isArray(body.scores)) scores = body.scores;
      }
    } catch { /* fallback local */ }
    if (!scores.length) {
      try {
        scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      } catch { scores = []; }
    }
    this._renderLeaderboard(scores);
  }

  _renderLeaderboard(scores) {
    const list = $('lb-list');
    list.innerHTML = '';
    if (!scores.length) {
      list.innerHTML = '<li class="lb-row"><span class="lb-rank">—</span><span class="lb-name">Be the first Admiral!</span><span></span><span></span></li>';
      return;
    }
    scores.slice(0, 10).forEach((row, idx) => {
      const li = document.createElement('li');
      li.className = 'lb-row';
      const ver = row.verified ? '<span class="lb-ver" title="Claimed Tag">✓</span>' : '';
      const accTxt = row.sector ? `${row.sector}%` : '';
      li.innerHTML = `
        <span class="lb-rank">#${idx + 1}</span>
        <span class="lb-name">${escapeHtml(row.name)}${ver}</span>
        <span class="lb-acc">${escapeHtml(accTxt)}</span>
        <span class="lb-score">${Number(row.score || 0).toLocaleString()}</span>
      `;
      list.appendChild(li);
    });
  }

  // --- UI Synchronization ---
  _setView(v) {
    this.view = v === 'enemy' ? 'enemy' : 'self';
    this._syncUI();
  }

  _syncUI() {
    const isDeploy = this.phase === 'deploy';
    const isCombat = this.phase === 'playing' || this.phase === 'finished';

    $('deploy-ships').classList.toggle('hidden', !isDeploy);
    $('deploy-dock').classList.toggle('hidden', !isDeploy);
    $('combat-dock').classList.toggle('hidden', isDeploy);
    $('view-tabs').classList.toggle('hidden', !isCombat);

    const enemyActive = this.view === 'enemy';
    $('btn-view-enemy').classList.toggle('active', enemyActive);
    $('btn-view-enemy').classList.toggle('enemy-mode', enemyActive);
    $('btn-view-self').classList.toggle('active', !enemyActive);
    $('btn-view-enemy').setAttribute('aria-selected', String(enemyActive));
    $('btn-view-self').setAttribute('aria-selected', String(!enemyActive));
    $('radar-frame').classList.toggle('target-mode', isCombat && enemyActive);
    $('btn-toggle-radar').textContent = enemyActive ? '🛡 My Fleet' : '🎯 Enemy Radar';
    $('btn-surrender').disabled = this.phase !== 'playing' || this.spectator;

    // Status banner
    const banner = $('status-banner');
    banner.className = 'status-banner';
    const txt = $('status-text');

    if (this.phase === 'deploy') {
      txt.textContent = 'Drag or tap ships to position · tap again to rotate';
    } else if (this.phase === 'waiting_opp') {
      banner.classList.add('ready');
      if (this.spectator) {
        txt.textContent = 'Commanders are deploying their starships…';
      } else {
        const oppJoined = Boolean(this.myRole === 'p1' ? this.lastRoom?.p2 : this.lastRoom?.p1);
        txt.textContent = oppJoined
          ? 'Fleet locked! Waiting for opponent to deploy…'
          : `Fleet locked! Share Key ${this.roomCode} — safe to close screen`;
      }
    } else if (this.phase === 'playing') {
      if (this.spectator) {
        const turnName = this.lastRoom?.turn === 'p1' ? (this.lastRoom?.p1?.name || 'P1') : (this.lastRoom?.p2?.name || 'P2');
        txt.textContent = `👁 Spectating · ${turnName}'s salvo`;
      } else if (this.turn === 'self') {
        const lastShot = this.myShots[this.myShots.length - 1];
        if (lastShot && lastShot.hit && this.mode === 'ai') {
          banner.classList.add('hit');
          txt.textContent = '⚡ DIRECT HIT — BONUS SHOT! Fire again!';
        } else if (this.mode === 'live' && this.lastRoom?.lastEvent) {
          banner.classList.add(lastShot?.hit ? 'hit' : 'ready');
          txt.textContent = `🎯 YOUR SALVO · ${this.lastRoom.lastEvent}`;
        } else {
          banner.classList.add('ready');
          txt.textContent = '🎯 YOUR TURN — Tap Enemy Radar to fire!';
        }
      } else {
        banner.classList.add('enemy');
        txt.textContent = this.mode === 'ai'
          ? '⚠ INCOMING ENEMY VOLLEY…'
          : `⏳ Waiting for ${$('opp-name').textContent} (safe to close screen)`;
      }
    } else {
      txt.textContent = this.winner === 'self' ? '🏆 VICTORY — Enemy fleet annihilated!' : '💥 BATTLE COMPLETE';
    }

    // Active turn glow on strips
    $('self-strip').classList.toggle('active-turn', this.phase === 'deploy' || (this.phase === 'playing' && this.turn === 'self'));
    $('opp-strip').classList.toggle('enemy-turn', this.phase === 'playing' && this.turn === 'enemy');

    this._syncFleetStrips();
  }

  _syncFleetStrips() {
    // Player fleet pips
    const myPips = $('self-pips');
    myPips.innerHTML = '';
    let myAlive = 0;
    for (const spec of FLEET_DEFS) {
      const sh = this.myFleet.find((s) => s.id === spec.id) || { len: spec.len, hits: 0, sunk: false };
      if (!sh.sunk) myAlive++;
      const el = document.createElement('span');
      el.className = `ship-pip${sh.sunk ? ' sunk' : ''}`;
      for (let i = 0; i < spec.len; i++) {
        const seg = document.createElement('i');
        seg.className = `pip-seg${(!sh.sunk && i < (sh.hits || 0)) ? ' hit' : ''}`;
        el.appendChild(seg);
      }
      myPips.appendChild(el);
    }
    $('self-stats').textContent = `${myAlive}/5`;

    // Enemy fleet pips (strict fog-of-war: only shows which ships are SUNK!)
    const sunkIds = new Set(this.enemySunk.filter((s) => s.sunk).map((s) => s.id));
    const oppPips = $('opp-pips');
    oppPips.innerHTML = '';
    let oppAlive = 0;
    for (const spec of FLEET_DEFS) {
      const isSunk = sunkIds.has(spec.id);
      if (!isSunk) oppAlive++;
      const el = document.createElement('span');
      el.className = `ship-pip enemy-pip${isSunk ? ' sunk' : ''}`;
      for (let i = 0; i < spec.len; i++) {
        const seg = document.createElement('i');
        seg.className = 'pip-seg';
        el.appendChild(seg);
      }
      oppPips.appendChild(el);
    }
    $('opp-count').textContent = `${oppAlive}/5`;
  }

  // --- Pointer Input on Canvas ---
  _eventToCell(e) {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const gx = Math.floor((px - this.pad) / this.cell);
    const gy = Math.floor((py - this.pad) / this.cell);
    if (gx < 0 || gx >= GRID_SIZE || gy < 0 || gy >= GRID_SIZE) return null;
    return { x: gx, y: gy };
  }

  _onPointerDown(e) {
    this.audio.unlock();
    const cell = this._eventToCell(e);
    if (!cell) return;

    if (this.phase === 'deploy') {
      const hitShip = this.myFleet.find((s) => shipContains(s, cell.x, cell.y));
      if (hitShip) {
        const wasSelected = this.selectedShipId === hitShip.id;
        this.selectedShipId = hitShip.id;
        this._renderDeployChips();
        this.dragState = {
          shipId: hitShip.id,
          offsetX: cell.x - hitShip.x,
          offsetY: cell.y - hitShip.y,
          moved: false,
          wasSelected,
        };
      } else {
        // Tap empty sector -> relocate currently selected ship right there!
        const idx = this.myFleet.findIndex((s) => s.id === this.selectedShipId);
        if (idx >= 0) {
          const cur = this.myFleet[idx];
          const placed = tryPlaceShip(this.myFleet, cur.id, cell.x, cell.y, cur.dir);
          if (placed) {
            this.myFleet[idx] = placed;
            this.audio.select();
          } else {
            this._showToast('Blocked — try another sector or rotate', 1200);
          }
        }
      }
      return;
    }

    if (this.phase === 'playing' && this.view === 'enemy' && this.turn === 'self' && !this.spectator) {
      this._fireAt(cell.x, cell.y);
    }
  }

  _onPointerMove(e) {
    const cell = this._eventToCell(e);
    this.hoverCell = cell;

    if (this.phase === 'deploy' && this.dragState && cell) {
      const idx = this.myFleet.findIndex((s) => s.id === this.dragState.shipId);
      if (idx < 0) return;
      const cur = this.myFleet[idx];
      const nx = cell.x - this.dragState.offsetX;
      const ny = cell.y - this.dragState.offsetY;
      if (nx === cur.x && ny === cur.y) return;
      const placed = tryPlaceShip(this.myFleet, cur.id, nx, ny, cur.dir);
      if (placed) {
        this.myFleet[idx] = placed;
        this.dragState.moved = true;
      }
    }
  }

  _onPointerUp() {
    if (this.phase === 'deploy' && this.dragState) {
      if (!this.dragState.moved && this.dragState.wasSelected) {
        this._rotateSelectedShip();
      } else if (this.dragState.moved) {
        this.audio.select();
      }
    }
    this.dragState = null;
  }

  // --- Localized Plasma & Sonar Visual FX (No Screen Flashes!) ---
  _spawnShotFX(gx, gy, hit, sunkId, boardView, sunkShipObj = null) {
    const addBurst = (cx, cy, color, count, maxR) => {
      this.effects.push({
        gx: cx,
        gy: cy,
        view: boardView,
        color,
        maxR,
        age: 0,
        dur: hit ? 0.58 : 0.48,
      });
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + Math.random() * 0.45;
        const spd = (hit ? 46 : 24) + Math.random() * (hit ? 85 : 30);
        this.particles.push({
          gx: cx,
          gy: cy,
          ox: 0,
          oy: 0,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          view: boardView,
          color: i % 2 === 0 ? color : '#fef08a',
          size: hit ? (2 + Math.random() * 2.5) : 1.5,
          age: 0,
          dur: hit ? (0.45 + Math.random() * 0.25) : 0.32,
        });
      }
    };

    if (hit) {
      addBurst(gx, gy, '#fb923c', 16, 1.35);
      if (sunkId) {
        const sh = sunkShipObj
          || (boardView === 'enemy' ? this.enemySunk.find((s) => s.id === sunkId) : this.myFleet.find((s) => s.id === sunkId));
        if (sh) {
          shipCells(sh).forEach((c) => addBurst(c.x, c.y, '#f43f5e', 10, 1.55));
        }
      }
    } else {
      addBurst(gx, gy, '#38bdf8', 6, 0.9);
    }
  }

  // --- 60 FPS Zero-shadowBlur Canvas 2D Space Radar Renderer ---
  _loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
    this.lastFrameTs = ts;

    this._updateFX(dt);
    this._render(ts / 1000);
    requestAnimationFrame((nextTs) => this._loop(nextTs));
  }

  _updateFX(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].age += dt;
      if (this.effects[i].age >= this.effects[i].dur) this.effects.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      p.ox += p.vx * dt;
      p.oy += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if (p.age >= p.dur) this.particles.splice(i, 1);
    }
  }

  _render(t) {
    const ctx = this.ctx;
    const S = this.size;
    const pad = this.pad;
    const cell = this.cell;
    const gridPx = cell * GRID_SIZE;
    const isEnemyRadar = this.view === 'enemy' && (this.phase === 'playing' || this.phase === 'finished');

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Deep space backdrop
    ctx.fillStyle = isEnemyRadar ? '#070614' : '#040a17';
    ctx.fillRect(0, 0, S, S);

    // Subtle starfield
    for (const st of this.stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${st.a})`;
      ctx.beginPath();
      ctx.arc(st.x * S, st.y * S, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Radar range rings & subtle rotating sweep beam inside grid
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad, pad, gridPx, gridPx);
    ctx.clip();

    const cx = pad + gridPx * 0.5;
    const cy = pad + gridPx * 0.5;
    const sweepColor = isEnemyRadar ? '244, 63, 94' : '56, 189, 248';
    ctx.strokeStyle = `rgba(${sweepColor}, 0.08)`;
    ctx.lineWidth = 1;
    for (const frac of [0.22, 0.42, 0.62]) {
      ctx.beginPath();
      ctx.arc(cx, cy, gridPx * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle radar sweep wedge (zero shadowBlur!)
    const ang = (t * 0.68) % (Math.PI * 2);
    ctx.fillStyle = `rgba(${sweepColor}, 0.055)`;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, gridPx * 0.78, ang - 0.36, ang);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(${sweepColor}, 0.22)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * gridPx * 0.78, cy + Math.sin(ang) * gridPx * 0.78);
    ctx.stroke();

    // 3. 10x10 Grid lines
    ctx.strokeStyle = isEnemyRadar ? 'rgba(244, 63, 94, 0.16)' : 'rgba(56, 189, 248, 0.17)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_SIZE; i++) {
      const p = pad + i * cell;
      ctx.beginPath();
      ctx.moveTo(p, pad);
      ctx.lineTo(p, pad + gridPx);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, p);
      ctx.lineTo(pad + gridPx, p);
      ctx.stroke();
    }

    // 4. Ships layer
    if (isEnemyRadar) {
      // Draw ONLY revealed sunk enemy ships (or all enemy ships once finished)
      for (const sh of this.enemySunk) {
        this._drawStarship(ctx, sh, true, false, t);
      }
    } else {
      for (const sh of this.myFleet) {
        const selected = this.phase === 'deploy' && sh.id === this.selectedShipId;
        this._drawStarship(ctx, sh, false, selected, t);
      }
    }

    // 5. Shots layer (plasma hits & sonar misses)
    const shots = isEnemyRadar ? this.myShots : this.enemyShots;
    for (const s of shots) {
      this._drawShotMarker(ctx, s, t);
    }

    // 6. Targeting reticle on Enemy Radar when hovering during your turn
    if (isEnemyRadar && this.phase === 'playing' && this.turn === 'self' && !this.spectator && this.hoverCell) {
      const { x, y } = this.hoverCell;
      const already = this.myShots.some((s) => s.x === x && s.y === y);
      if (!already) {
        const rx = pad + x * cell;
        const ry = pad + y * cell;
        const pulse = 0.65 + 0.35 * Math.sin(t * 7);
        ctx.fillStyle = `rgba(244, 63, 94, ${0.14 * pulse})`;
        ctx.fillRect(rx + 1, ry + 1, cell - 2, cell - 2);
        ctx.strokeStyle = `rgba(251, 113, 133, ${0.85 * pulse})`;
        ctx.lineWidth = 1.8;
        const corner = cell * 0.28;
        ctx.beginPath();
        ctx.moveTo(rx + 2, ry + corner); ctx.lineTo(rx + 2, ry + 2); ctx.lineTo(rx + corner, ry + 2);
        ctx.moveTo(rx + cell - corner, ry + 2); ctx.lineTo(rx + cell - 2, ry + 2); ctx.lineTo(rx + cell - 2, ry + corner);
        ctx.moveTo(rx + 2, ry + cell - corner); ctx.lineTo(rx + 2, ry + cell - 2); ctx.lineTo(rx + corner, ry + cell - 2);
        ctx.moveTo(rx + cell - corner, ry + cell - 2); ctx.lineTo(rx + cell - 2, ry + cell - 2); ctx.lineTo(rx + cell - 2, ry + cell - corner);
        ctx.stroke();
      }
    }

    // 7. Localized shockwaves & plasma particles
    const curView = isEnemyRadar ? 'enemy' : 'self';
    for (const fx of this.effects) {
      if (fx.view !== curView) continue;
      const p = fx.age / fx.dur;
      const x = pad + (fx.gx + 0.5) * cell;
      const y = pad + (fx.gy + 0.5) * cell;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 2.2 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(x, y, cell * (0.2 + p * fx.maxR), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const pt of this.particles) {
      if (pt.view !== curView) continue;
      const p = pt.age / pt.dur;
      const x = pad + (pt.gx + 0.5) * cell + pt.ox;
      const y = pad + (pt.gy + 0.5) * cell + pt.oy;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(x, y, pt.size * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 8. Crisp outer border & A-J / 1-10 sector coordinates
    ctx.strokeStyle = isEnemyRadar ? 'rgba(244, 63, 94, 0.52)' : 'rgba(56, 189, 248, 0.52)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, gridPx, gridPx);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.82)';
    ctx.font = `700 ${Math.max(9, Math.round(pad * 0.48))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < GRID_SIZE; i++) {
      ctx.fillText(COLS[i], pad + (i + 0.5) * cell, pad * 0.52);
      ctx.fillText(String(i + 1), pad * 0.5, pad + (i + 0.5) * cell);
    }

    ctx.restore();
  }

  _drawStarship(ctx, sh, isEnemy, selected, t) {
    const pad = this.pad;
    const cell = this.cell;
    const w = sh.len * cell;
    const h = cell;
    const cx = pad + (sh.dir === 'h' ? (sh.x + sh.len * 0.5) : (sh.x + 0.5)) * cell;
    const cy = pad + (sh.dir === 'v' ? (sh.y + sh.len * 0.5) : (sh.y + 0.5)) * cell;
    const spec = FLEET_BY_ID[sh.id] || { accent: '#38bdf8' };

    ctx.save();
    ctx.translate(cx, cy);
    if (sh.dir === 'v') ctx.rotate(Math.PI / 2);

    const hw = w * 0.46;
    const hh = h * 0.36;

    // Selection highlight halo during deployment
    if (selected) {
      const pulse = 0.55 + 0.45 * Math.sin(t * 6);
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.75 * pulse})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(-w * 0.48, -h * 0.46, w * 0.96, h * 0.92);
    }

    const baseFill = sh.sunk
      ? 'rgba(127, 29, 29, 0.52)'
      : isEnemy
        ? 'rgba(159, 18, 57, 0.42)'
        : 'rgba(14, 116, 144, 0.42)';
    const strokeCol = sh.sunk
      ? '#f87171'
      : isEnemy
        ? '#fb7185'
        : spec.accent;

    // Thruster glow at stern (left side in local coords)
    if (!sh.sunk) {
      const thrust = 0.45 + 0.35 * Math.sin(t * 14 + sh.len);
      ctx.fillStyle = isEnemy
        ? `rgba(251, 113, 133, ${thrust})`
        : `rgba(56, 189, 248, ${thrust})`;
      ctx.beginPath();
      ctx.moveTo(-hw, -hh * 0.42);
      ctx.lineTo(-hw - cell * 0.14, 0);
      ctx.lineTo(-hw, hh * 0.42);
      ctx.closePath();
      ctx.fill();
    }

    // Distinct sci-fi starship silhouette by class
    ctx.beginPath();
    if (sh.id === 'dreadnought') {
      // Heavy twin-prow capital flagship
      ctx.moveTo(-hw, -hh * 0.72);
      ctx.lineTo(hw * 0.42, -hh * 0.88);
      ctx.lineTo(hw, -hh * 0.42);
      ctx.lineTo(hw * 0.76, 0);
      ctx.lineTo(hw, hh * 0.42);
      ctx.lineTo(hw * 0.42, hh * 0.88);
      ctx.lineTo(-hw, hh * 0.72);
      ctx.lineTo(-hw * 0.86, 0);
    } else if (sh.id === 'cruiser') {
      // Swept-wing heavy cruiser
      ctx.moveTo(-hw, -hh * 0.55);
      ctx.lineTo(-hw * 0.15, -hh * 0.95);
      ctx.lineTo(hw * 0.55, -hh * 0.48);
      ctx.lineTo(hw, 0);
      ctx.lineTo(hw * 0.55, hh * 0.48);
      ctx.lineTo(-hw * 0.15, hh * 0.95);
      ctx.lineTo(-hw, hh * 0.55);
    } else if (sh.id === 'destroyer') {
      // Angular fast-attack destroyer
      ctx.moveTo(-hw, -hh * 0.65);
      ctx.lineTo(hw * 0.2, -hh * 0.78);
      ctx.lineTo(hw, 0);
      ctx.lineTo(hw * 0.2, hh * 0.78);
      ctx.lineTo(-hw, hh * 0.65);
      ctx.lineTo(-hw * 0.72, 0);
    } else if (sh.id === 'corvette') {
      // Delta-wing interceptor
      ctx.moveTo(-hw, -hh * 0.92);
      ctx.lineTo(hw * 0.18, -hh * 0.44);
      ctx.lineTo(hw, 0);
      ctx.lineTo(hw * 0.18, hh * 0.44);
      ctx.lineTo(-hw, hh * 0.92);
      ctx.lineTo(-hw * 0.65, 0);
    } else {
      // Needle-nose scout frigate
      ctx.moveTo(-hw, -hh * 0.52);
      ctx.lineTo(0, -hh * 0.72);
      ctx.lineTo(hw, 0);
      ctx.lineTo(0, hh * 0.72);
      ctx.lineTo(-hw, hh * 0.52);
    }
    ctx.closePath();

    // Soft outer double-stroke neon glow (zero shadowBlur!)
    ctx.fillStyle = baseFill;
    ctx.fill();
    ctx.strokeStyle = sh.sunk ? 'rgba(248, 113, 113, 0.28)' : 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Dorsal cockpit / reactor spine accent
    ctx.fillStyle = sh.sunk ? 'rgba(248, 113, 113, 0.45)' : 'rgba(224, 242, 254, 0.72)';
    ctx.beginPath();
    ctx.ellipse(hw * 0.14, 0, Math.max(3, hw * 0.18), hh * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawShotMarker(ctx, s, t) {
    const cx = this.pad + (s.x + 0.5) * this.cell;
    const cy = this.pad + (s.y + 0.5) * this.cell;
    const r = this.cell * 0.28;

    if (s.hit) {
      const pulse = 0.85 + 0.15 * Math.sin(t * 7 + s.x + s.y);
      // Outer orange halo
      ctx.fillStyle = 'rgba(249, 115, 22, 0.28)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.35 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Crisp crimson X + bright core
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.78, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.78);
      ctx.moveTo(cx + r * 0.78, cy - r * 0.78);
      ctx.lineTo(cx - r * 0.78, cy + r * 0.78);
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Cool space sonar miss marker
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function boot() {
  window.__shipBattle = new ShipBattleGame();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
