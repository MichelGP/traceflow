// Cyber Chess — 60 FPS Zero-shadowBlur Neon Board, Tap/Drag Controls,
// Pure Classic FIDE Rules, 4-Tier Worker AI, Local 2P & Live Join-Key Multiplayer.

import { ChessEngine, WHITE, BLACK, P, N, B, R, Q, K, sqToAlg, algToSq } from './engine.js';
import { AI_TIERS, chooseBestMove } from './ai.js';
import { PieceSpriteCache, drawPieceVector } from './pieces.js';
import { ChessAudio } from './audio.js';
import {
  createLiveRoom,
  joinLiveRoom,
  sendLiveMove,
  sendLiveAction,
  RoomPoller,
  saveRoomSeat,
  listSavedRooms,
  removeSavedRoom,
  fetchRoomOnce,
} from './net.js';
import {
  getPlayerName,
  getClaimToken,
  hasClaimToken,
  wireScoreForm,
  submitGameScore,
  clearScoreFeedback,
  fetchWithTimeout,
} from '../../../js/player.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';

initGameTelemetry('cyber-chess');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:cyber-chess';
const TIER_BASE_SCORE = { drone: 500, sentinel: 1200, cybernet: 2500, overlord: 4500 };
const CLOCK_PRESETS = {
  unlimited: { baseMs: 0, incMs: 0 },
  '10+0': { baseMs: 10 * 60 * 1000, incMs: 0 },
  '5+3': { baseMs: 5 * 60 * 1000, incMs: 3000 },
  '3+2': { baseMs: 3 * 60 * 1000, incMs: 2000 },
};
const CAP_GLYPHS = { 1: '♟', 2: '♞', 3: '♝', 4: '♜', 5: '♛' };

class CyberChessGame {
  constructor() {
    this.dom = {
      canvas: document.getElementById('chess-canvas'),
      modePill: document.getElementById('mode-pill'),
      btnNewMatch: document.getElementById('btn-new-match'),
      btnMute: document.getElementById('btn-mute'),
      drawOfferBar: document.getElementById('draw-offer-bar'),
      btnAcceptDrawBanner: document.getElementById('btn-accept-draw-banner'),

      oppStrip: document.getElementById('opp-strip'),
      oppDot: document.getElementById('opp-dot'),
      oppName: document.getElementById('opp-name'),
      oppSeries: document.getElementById('opp-series'),
      oppCaps: document.getElementById('opp-caps'),
      oppClock: document.getElementById('opp-clock'),

      selfStrip: document.getElementById('self-strip'),
      selfDot: document.getElementById('self-dot'),
      selfName: document.getElementById('self-name'),
      selfSeries: document.getElementById('self-series'),
      selfCaps: document.getElementById('self-caps'),
      selfClock: document.getElementById('self-clock'),

      statusToast: document.getElementById('status-toast'),
      moveRibbon: document.getElementById('move-ribbon'),
      btnUndo: document.getElementById('btn-undo'),
      btnHint: document.getElementById('btn-hint'),
      btnRoomKey: document.getElementById('btn-room-key'),
      btnDraw: document.getElementById('btn-draw'),
      btnFlip: document.getElementById('btn-flip'),
      btnResign: document.getElementById('btn-resign'),

      setupModal: document.getElementById('setup-modal'),
      btnCloseSetup: document.getElementById('btn-close-setup'),
      tabAi: document.getElementById('tab-ai'),
      tabLive: document.getElementById('tab-live'),
      tabLocal: document.getElementById('tab-local'),
      panelAi: document.getElementById('panel-ai'),
      panelLive: document.getElementById('panel-live'),
      panelLocal: document.getElementById('panel-local'),
      btnStartAi: document.getElementById('btn-start-ai'),
      btnStartLocal: document.getElementById('btn-start-local'),
      localAutoFlip: document.getElementById('local-auto-flip'),

      liveActiveWrap: document.getElementById('live-active-wrap'),
      liveActiveList: document.getElementById('live-active-list'),
      liveCreateBox: document.getElementById('live-create-box'),
      liveSeatPickBox: document.getElementById('live-seat-pick-box'),
      seatPickCode: document.getElementById('seat-pick-code'),
      btnReclaimWhite: document.getElementById('btn-reclaim-white'),
      btnReclaimBlack: document.getElementById('btn-reclaim-black'),
      btnWatchSpectator: document.getElementById('btn-watch-spectator'),
      btnCancelSeatPick: document.getElementById('btn-cancel-seat-pick'),
      liveWaitingBox: document.getElementById('live-waiting-box'),
      btnCreateRoom: document.getElementById('btn-create-room'),
      liveKeyDisplay: document.getElementById('live-key-display'),
      btnCopyKey: document.getElementById('btn-copy-key'),
      btnCopyLink: document.getElementById('btn-copy-link'),
      liveWaitStatus: document.getElementById('live-wait-status'),
      btnCancelRoom: document.getElementById('btn-cancel-room'),
      liveJoinForm: document.getElementById('live-join-form'),
      liveJoinInput: document.getElementById('live-join-input'),
      btnJoinRoom: document.getElementById('btn-join-room'),
      liveFeedback: document.getElementById('live-feedback'),

      promoModal: document.getElementById('promo-modal'),
      endModal: document.getElementById('end-modal'),
      endTitle: document.getElementById('end-title'),
      endSub: document.getElementById('end-sub'),
      endStats: document.getElementById('end-stats'),
      scoreSection: document.getElementById('score-section'),
      endScoreVal: document.getElementById('end-score-val'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbList: document.getElementById('lb-list'),
      liveEndSection: document.getElementById('live-end-section'),
      liveSeriesSummary: document.getElementById('live-series-summary'),
      btnRematch: document.getElementById('btn-rematch'),
      rematchStatus: document.getElementById('rematch-status'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnOpenLobby: document.getElementById('btn-open-lobby'),
    };

    this.ctx = this.dom.canvas.getContext('2d');
    this.audio = new ChessAudio();
    this.sprites = new PieceSpriteCache();
    this.engine = new ChessEngine();

    // Offscreen static board cache (zero per-frame shadowBlur)
    this.boardCache = document.createElement('canvas');
    this.boardCssSize = 400;
    this.dpr = 1;

    // Match configuration & state
    this.mode = 'ai'; // 'ai' | 'live' | 'local'
    this.aiTier = 'cybernet';
    this.aiSideChoice = 'w';
    this.aiClockChoice = 'unlimited';
    this.liveSideChoice = 'w';
    this.liveClockChoice = 'unlimited';
    this.localClockChoice = 'unlimited';
    this.pendingSeatPickCode = '';
    this.localAutoFlip = true;

    this.humanColor = WHITE;
    this.flipped = false;
    this.matchActive = false;
    this.matchStartedAt = 0;
    this.aiStreak = 0;
    this.aiCumulativeScore = 0;
    this.lastEarnedScore = 0;
    this.scoreSubmitted = false;

    // Clocks (ms)
    this.baseMs = 0;
    this.incMs = 0;
    this.whiteMs = 0;
    this.blackMs = 0;
    this.lastClockTickAt = 0;
    this.lastLowBeepSec = -1;

    // Interaction & animation state
    this.selectedSq = -1;
    this.legalTargets = [];
    this.hintMove = null;
    this.pendingPromo = null;
    this.drag = null; // { sq, piece, x, y, pointerId, isTouch, moved }
    this.moveAnim = null; // { piece, fromSq, toSq, startMs, durMs }
    this.particles = [];
    this.rings = [];
    this.toastTimer = null;

    // AI worker
    this.worker = null;
    this.workerReqId = 0;
    this.aiThinking = false;
    this._initWorker();

    // Live multiplayer state
    this.liveRoom = null; // { code, seatToken, myColor, poller, lastSnap, clockOffsetMs, submitting }

    this._bindUI();
    this._bindBoardInput();
    this._resize();
    if (typeof ResizeObserver !== 'undefined' && this.dom.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.dom.canvas.parentElement);
    }
    window.addEventListener('resize', () => this._resize());
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);

    // Check URL for direct ?join=XXXXXX invite link, else surface any saved multi-day games!
    const params = new URLSearchParams(window.location.search);
    const joinParam = (params.get('join') || '').trim().toUpperCase();
    if (/^[A-Z2-9]{6}$/.test(joinParam)) {
      this._switchSetupTab('live');
      this.dom.liveJoinInput.value = joinParam;
      this._handleJoinRoom(joinParam);
    } else if (listSavedRooms().length > 0) {
      this._switchSetupTab('live');
      this._refreshSavedRoomsUI();
    }

    this._lastFrame = performance.now();
    requestAnimationFrame((t) => this._frame(t));
  }

  _initWorker() {
    try {
      this.worker = new Worker('./js/ai-worker.js', { type: 'module' });
      this.worker.onmessage = (e) => {
        const { id, move } = e.data || {};
        if (id !== this.workerReqId) return;
        this._onWorkerResult(move);
      };
      this.worker.onerror = () => {
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  _bindUI() {
    this.dom.btnMute.addEventListener('click', () => {
      this.audio.muted = !this.audio.muted;
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
      if (!this.audio.muted) this.audio.unlock();
    });

    this.dom.btnNewMatch.addEventListener('click', () => {
      this.audio.unlock();
      this.dom.btnCloseSetup.classList.toggle('hidden', !this.matchActive && !this.liveRoom);
      this.dom.setupModal.classList.remove('hidden');
      this._refreshSavedRoomsUI();
    });

    this.dom.btnCloseSetup.addEventListener('click', () => {
      this.dom.setupModal.classList.add('hidden');
    });

    this.dom.tabAi.addEventListener('click', () => this._switchSetupTab('ai'));
    this.dom.tabLive.addEventListener('click', () => {
      this._switchSetupTab('live');
      this._refreshSavedRoomsUI();
    });
    this.dom.tabLocal.addEventListener('click', () => this._switchSetupTab('local'));

    // Option pills
    document.querySelectorAll('.tier-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tier-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.aiTier = btn.dataset.tier;
      });
    });
    document.querySelectorAll('.side-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.side-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.aiSideChoice = btn.dataset.side;
      });
    });
    document.querySelectorAll('.clock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.clock-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.aiClockChoice = btn.dataset.clock;
      });
    });
    document.querySelectorAll('.live-side-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.live-side-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.liveSideChoice = btn.dataset.side;
      });
    });
    document.querySelectorAll('.live-clock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.live-clock-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.liveClockChoice = btn.dataset.clock;
      });
    });
    document.querySelectorAll('.local-clock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.local-clock-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.localClockChoice = btn.dataset.clock;
      });
    });

    this.dom.btnStartAi.addEventListener('click', () => {
      this.audio.unlock();
      this._leaveLiveRoom();
      this._startAiMatch(false);
    });

    this.dom.btnStartLocal.addEventListener('click', () => {
      this.audio.unlock();
      this._leaveLiveRoom();
      this.localAutoFlip = Boolean(this.dom.localAutoFlip.checked);
      this._startLocalMatch();
    });

    // Live 2P create / join / share
    this.dom.btnCreateRoom.addEventListener('click', () => {
      this.audio.unlock();
      this._handleCreateRoom();
    });
    this.dom.liveJoinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.audio.unlock();
      this._handleJoinRoom(this.dom.liveJoinInput.value);
    });
    this.dom.btnCopyKey.addEventListener('click', () => {
      if (this.liveRoom?.code) this._copyText(this.liveRoom.code, 'Join key copied!');
    });
    this.dom.btnCopyLink.addEventListener('click', () => {
      if (!this.liveRoom?.code) return;
      const url = `${window.location.origin}/games/cyber-chess/?join=${this.liveRoom.code}`;
      this._copyText(url, 'Invite link copied!');
    });
    this.dom.btnCancelRoom.addEventListener('click', () => {
      this.dom.liveWaitingBox.classList.add('hidden');
      this.dom.liveCreateBox.classList.remove('hidden');
      this._setLiveFeedback('');
      this._refreshSavedRoomsUI();
    });
    this.dom.btnReclaimWhite.addEventListener('click', () => {
      if (this.pendingSeatPickCode) this._handleJoinRoom(this.pendingSeatPickCode, 'w');
    });
    this.dom.btnReclaimBlack.addEventListener('click', () => {
      if (this.pendingSeatPickCode) this._handleJoinRoom(this.pendingSeatPickCode, 'b');
    });
    this.dom.btnWatchSpectator.addEventListener('click', () => {
      if (this.pendingSeatPickCode) this._handleJoinRoom(this.pendingSeatPickCode, 'spectator');
    });
    this.dom.btnCancelSeatPick.addEventListener('click', () => {
      this.pendingSeatPickCode = '';
      this.dom.liveSeatPickBox.classList.add('hidden');
      this.dom.liveCreateBox.classList.remove('hidden');
      this._setLiveFeedback('');
    });

    // Action dock
    this.dom.btnUndo.addEventListener('click', () => this._handleUndo());
    this.dom.btnHint.addEventListener('click', () => this._handleHint());
    this.dom.btnFlip.addEventListener('click', () => {
      this.flipped = !this.flipped;
      this._rebuildBoardCache();
      this._updateStrips();
    });
    this.dom.btnRoomKey.addEventListener('click', () => {
      if (!this.liveRoom?.code) return;
      const url = `${window.location.origin}/games/cyber-chess/?join=${this.liveRoom.code}`;
      this._copyText(url, `Key ${this.liveRoom.code} + invite link copied!`);
    });
    this.dom.btnDraw.addEventListener('click', () => this._handleLiveAction('offer_draw'));
    this.dom.btnAcceptDrawBanner.addEventListener('click', () => this._handleLiveAction('accept_draw'));
    this.dom.btnResign.addEventListener('click', () => this._handleResign());

    // Promotion modal
    document.querySelectorAll('.promo-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.pendingPromo) return;
        const { fromSq, toSq } = this.pendingPromo;
        const promo = btn.dataset.promo;
        this.pendingPromo = null;
        this.dom.promoModal.classList.add('hidden');
        this._executeHumanMove(fromSq, toSq, promo);
      });
    });

    // End modal actions
    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });
    this.dom.btnRematch.addEventListener('click', () => this._handleLiveAction('rematch'));
    this.dom.btnPlayAgain.addEventListener('click', () => {
      this.audio.unlock();
      this.dom.endModal.classList.add('hidden');
      if (this.mode === 'ai') this._startAiMatch(true);
      else if (this.mode === 'local') this._startLocalMatch();
      else {
        this.dom.setupModal.classList.remove('hidden');
      }
    });
    this.dom.btnOpenLobby.addEventListener('click', () => {
      this.dom.endModal.classList.add('hidden');
      this.dom.btnCloseSetup.classList.add('hidden');
      this.dom.setupModal.classList.remove('hidden');
    });
  }

  _switchSetupTab(which) {
    const map = [
      ['ai', this.dom.tabAi, this.dom.panelAi],
      ['live', this.dom.tabLive, this.dom.panelLive],
      ['local', this.dom.tabLocal, this.dom.panelLocal],
    ];
    for (const [key, tab, panel] of map) {
      const on = key === which;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', String(on));
      panel.classList.toggle('hidden', !on);
    }
  }

  _setLiveFeedback(msg, ok = false) {
    if (!msg) {
      this.dom.liveFeedback.classList.add('hidden');
      return;
    }
    this.dom.liveFeedback.textContent = msg;
    this.dom.liveFeedback.className = `feedback-pill${ok ? ' ok' : ''}`;
  }

  async _copyText(text, toastMsg) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      this._showToast(toastMsg);
    } catch {
      this._showToast(text);
    }
  }

  _showToast(msg, ms = 2200) {
    this.dom.statusToast.textContent = msg;
    this.dom.statusToast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.statusToast.classList.add('hidden'), ms);
  }

  _startAiMatch(keepStreak = false) {
    this.mode = 'ai';
    if (!keepStreak) {
      this.aiStreak = 0;
      this.aiCumulativeScore = 0;
    }
    let side = this.aiSideChoice;
    if (side === 'r') side = Math.random() < 0.5 ? 'w' : 'b';
    this.humanColor = side === 'w' ? WHITE : BLACK;
    this.flipped = this.humanColor === BLACK;

    const clk = CLOCK_PRESETS[this.aiClockChoice] || CLOCK_PRESETS.unlimited;
    this._resetMatchState(clk.baseMs, clk.incMs);

    const tierInfo = AI_TIERS[this.aiTier] || AI_TIERS.cybernet;
    this.dom.modePill.textContent = `VS AI · ${tierInfo.label} (${tierInfo.elo})${this.aiStreak > 0 ? ` · 🔥${this.aiStreak}` : ''}`;
    this._syncControlVisibility();
    this.dom.setupModal.classList.add('hidden');
    this.dom.endModal.classList.add('hidden');
    trackEvent('cyber-chess', 'start', { view: `ai:${this.aiTier}` });

    if (this.engine.turn !== this.humanColor) {
      this._requestAiMove();
    }
  }

  _startLocalMatch() {
    this.mode = 'local';
    this.humanColor = WHITE;
    this.flipped = false;
    const clk = CLOCK_PRESETS[this.localClockChoice] || CLOCK_PRESETS.unlimited;
    this._resetMatchState(clk.baseMs, clk.incMs);
    this.dom.modePill.textContent = '2P LOCAL · PASS & PLAY';
    this._syncControlVisibility();
    this.dom.setupModal.classList.add('hidden');
    this.dom.endModal.classList.add('hidden');
    trackEvent('cyber-chess', 'start', { view: 'local' });
  }

  _resetMatchState(baseMs, incMs) {
    this.engine = new ChessEngine();
    this.baseMs = baseMs;
    this.incMs = incMs;
    this.whiteMs = baseMs;
    this.blackMs = baseMs;
    this.lastClockTickAt = performance.now();
    this.lastLowBeepSec = -1;
    this.selectedSq = -1;
    this.legalTargets = [];
    this.hintMove = null;
    this.pendingPromo = null;
    this.drag = null;
    this.moveAnim = null;
    this.particles = [];
    this.rings = [];
    this.aiThinking = false;
    this.workerReqId++;
    this.matchActive = true;
    this.matchStartedAt = performance.now();
    this.scoreSubmitted = false;
    this.dom.drawOfferBar.classList.add('hidden');
    this._rebuildBoardCache();
    this._updateStrips();
    this._updateMoveRibbon();
  }

  _syncControlVisibility() {
    const isLive = this.mode === 'live';
    const isSpec = Boolean(isLive && this.liveRoom?.spectator);
    this.dom.btnUndo.classList.toggle('hidden', isLive);
    this.dom.btnHint.classList.toggle('hidden', isLive);
    this.dom.btnRoomKey.classList.toggle('hidden', !isLive);
    this.dom.btnDraw.classList.toggle('hidden', !isLive || isSpec);
    this.dom.btnResign.classList.toggle('hidden', isSpec);
  }

  async _refreshSavedRoomsUI() {
    const saved = listSavedRooms();
    if (!saved.length) {
      this.dom.liveActiveWrap.classList.add('hidden');
      return;
    }
    this.dom.liveActiveWrap.classList.remove('hidden');
    this._renderSavedRoomsList(saved);

    // Fetch live statuses in parallel so "YOUR TURN!" badges stay fresh across days!
    const refreshed = await Promise.all(saved.slice(0, 6).map(async (item) => {
      try {
        const snap = await fetchRoomOnce(item.code, item.seatToken);
        if (!snap) {
          removeSavedRoom(item.code);
          return null;
        }
        const myCol = snap.myColor || item.color;
        const opp = myCol === 'w' ? (snap.black?.name || 'Waiting…') : (snap.white?.name || 'Waiting…');
        saveRoomSeat(item.code, item.seatToken, myCol, {
          opponent: opp,
          status: snap.status,
          turn: snap.turn,
          movesCount: snap.moves?.length || 0,
        });
        return { ...item, color: myCol, opponent: opp, status: snap.status, turn: snap.turn, movesCount: snap.moves?.length || 0 };
      } catch {
        return item;
      }
    }));

    const liveItems = refreshed.filter(Boolean);
    if (!liveItems.length) {
      this.dom.liveActiveWrap.classList.add('hidden');
      return;
    }
    this._renderSavedRoomsList(liveItems);
  }

  _renderSavedRoomsList(items) {
    this.dom.liveActiveList.innerHTML = '';
    for (const item of items) {
      const isMyTurn = item.status === 'playing' && item.turn === item.color;
      const row = document.createElement('div');
      row.className = `active-room-row${isMyTurn ? ' my-turn' : ''}`;

      const info = document.createElement('div');
      info.className = 'active-room-info';
      const title = document.createElement('span');
      title.className = 'active-room-code';
      title.textContent = `${item.code} · vs ${item.opponent || 'Waiting…'}`;
      const sub = document.createElement('span');
      sub.className = 'active-room-sub';
      if (item.status === 'waiting') sub.textContent = 'Waiting for opponent to join';
      else if (item.status === 'finished') sub.textContent = `Finished (${item.movesCount || 0} moves) · Tap to rematch`;
      else sub.textContent = isMyTurn ? `⚡ YOUR TURN! (${item.movesCount || 0} moves)` : `Opponent's turn (${item.movesCount || 0} moves)`;
      info.append(title, sub);

      const btns = document.createElement('div');
      btns.className = 'active-room-btns';
      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'mini-resume-btn';
      goBtn.textContent = 'RESUME';
      goBtn.addEventListener('click', () => {
        this.audio.unlock();
        this._handleJoinRoom(item.code);
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-del-btn';
      delBtn.title = 'Remove from saved list';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        removeSavedRoom(item.code);
        this._refreshSavedRoomsUI();
      });
      btns.append(goBtn, delBtn);

      row.append(info, btns);
      this.dom.liveActiveList.appendChild(row);
    }
  }

  // --- Live 2P Multiplayer Room Flows ---
  async _handleCreateRoom() {
    this._setLiveFeedback('');
    this.dom.btnCreateRoom.disabled = true;
    const name = getPlayerName();
    try {
      const res = await createLiveRoom({
        name,
        claimToken: getClaimToken(name),
        side: this.liveSideChoice,
        timeControl: this.liveClockChoice,
      });
      this._attachLiveRoom(res.room, res.color, res.seatToken, false);
      this.dom.liveCreateBox.classList.add('hidden');
      this.dom.liveSeatPickBox.classList.add('hidden');
      this.dom.liveWaitingBox.classList.remove('hidden');
      this.dom.liveKeyDisplay.textContent = res.room.code;
      this.dom.liveWaitStatus.textContent = 'Room saved for 14 days — share key or close screen anytime.';
      this._updateUrlJoinParam(res.room.code);
      this._refreshSavedRoomsUI();
    } catch (err) {
      this._setLiveFeedback(err.message || 'Could not create room');
    } finally {
      this.dom.btnCreateRoom.disabled = false;
    }
  }

  async _handleJoinRoom(rawCode, reclaimColor = '') {
    const code = String(rawCode || '').trim().toUpperCase();
    if (code.length !== 6) {
      this._setLiveFeedback('Enter the full 6-character join key');
      return;
    }
    this._setLiveFeedback('');
    this.dom.btnJoinRoom.disabled = true;
    const name = getPlayerName();
    try {
      const res = await joinLiveRoom({
        code,
        name,
        claimToken: getClaimToken(name),
        reclaimColor,
      });

      if (res.needsSeatPick) {
        this.pendingSeatPickCode = res.room.code;
        this.dom.seatPickCode.textContent = res.room.code;
        const w = res.room.white;
        const b = res.room.black;
        this.dom.btnReclaimWhite.textContent = `♟ CONTINUE AS CYAN (${w ? `${w.name}${w.verified ? ' ✓' : ''}` : 'White'})`;
        this.dom.btnReclaimBlack.textContent = `♟ CONTINUE AS CRIMSON (${b ? `${b.name}${b.verified ? ' ✓' : ''}` : 'Black'})`;
        this.dom.liveCreateBox.classList.add('hidden');
        this.dom.liveWaitingBox.classList.add('hidden');
        this.dom.liveSeatPickBox.classList.remove('hidden');
        return;
      }

      this.pendingSeatPickCode = '';
      this.dom.liveSeatPickBox.classList.add('hidden');
      this.dom.liveCreateBox.classList.remove('hidden');
      this._attachLiveRoom(res.room, res.color || 'w', res.seatToken || '', Boolean(res.spectator));
      this._updateUrlJoinParam(res.room.code);
      if (res.room.status === 'waiting') {
        this.dom.liveCreateBox.classList.add('hidden');
        this.dom.liveWaitingBox.classList.remove('hidden');
        this.dom.liveKeyDisplay.textContent = res.room.code;
      } else {
        this.dom.setupModal.classList.add('hidden');
      }
      this._showToast(res.spectator ? `Watching Room ${res.room.code}` : `Connected to Room ${res.room.code}!`);
    } catch (err) {
      this._setLiveFeedback(err.message || 'Room not found or expired');
    } finally {
      this.dom.btnJoinRoom.disabled = false;
    }
  }

  _updateUrlJoinParam(code) {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('join', code);
      else url.searchParams.delete('join');
      window.history.replaceState({}, '', url.toString());
    } catch { /* ignore */ }
  }

  _attachLiveRoom(roomSnap, myColorStr, seatToken, spectator = false) {
    this._leaveLiveRoom();
    this.mode = 'live';
    this.humanColor = myColorStr === 'b' ? BLACK : WHITE;
    this.flipped = this.humanColor === BLACK;

    const poller = new RoomPoller(
      roomSnap.code,
      seatToken,
      (snap, clockOnly) => this._syncLiveRoomSnapshot(snap, clockOnly),
      (errMsg) => {
        this._showToast(errMsg, 3500);
        this.matchActive = false;
      },
    );
    this.liveRoom = {
      code: roomSnap.code,
      seatToken,
      myColor: myColorStr,
      spectator,
      poller,
      lastSnap: null,
      submitting: false,
      flaggedSent: false,
    };
    this._syncControlVisibility();
    this._syncLiveRoomSnapshot(roomSnap, false);
    poller.start(roomSnap.seq);
    trackEvent('cyber-chess', 'start', { view: spectator ? 'live-spectator' : 'live' });
  }

  _leaveLiveRoom() {
    if (this.liveRoom?.poller) {
      this.liveRoom.poller.stop();
    }
    this.liveRoom = null;
    this._updateUrlJoinParam('');
  }

  _syncLiveRoomSnapshot(snap, clockOnly = false) {
    if (!this.liveRoom) return;
    const prevSnap = this.liveRoom.lastSnap;
    this.liveRoom.lastSnap = snap;
    this.liveRoom.poller.setSeq(snap.seq);

    // Handle color swap after rematch & persist fresh metadata in localStorage!
    if (!this.liveRoom.spectator && snap.myColor && (snap.myColor === 'w' || snap.myColor === 'b')) {
      if (snap.myColor !== this.liveRoom.myColor) {
        this.liveRoom.myColor = snap.myColor;
        this.humanColor = snap.myColor === 'w' ? WHITE : BLACK;
        this.flipped = this.humanColor === BLACK;
        this._rebuildBoardCache();
      }
      const oppName = snap.myColor === 'w' ? (snap.black?.name || '') : (snap.white?.name || '');
      saveRoomSeat(snap.code, this.liveRoom.seatToken, snap.myColor, {
        opponent: oppName,
        status: snap.status,
        turn: snap.turn,
        movesCount: snap.moves?.length || 0,
      });
    }

    // Sync clocks
    this.baseMs = snap.baseMs || 0;
    this.incMs = snap.incMs || 0;
    this.whiteMs = snap.whiteMs || 0;
    this.blackMs = snap.blackMs || 0;
    this.lastClockTickAt = performance.now();

    if (clockOnly) {
      this._updateClockDisplays();
      return;
    }

    this.dom.modePill.textContent = `🌐 LIVE · KEY ${snap.code}${snap.timeControl !== 'unlimited' ? ` · ${snap.timeControl}` : ''}`;

    // If rematch restarted cleanly (moves dropped to 0 while playing)
    if (snap.status === 'playing' && (snap.moves.length === 0) && (!prevSnap || prevSnap.status !== 'playing' || prevSnap.moves.length > 0)) {
      this.engine = new ChessEngine();
      this.selectedSq = -1;
      this.legalTargets = [];
      this.moveAnim = null;
      this.matchActive = true;
      this.matchStartedAt = performance.now();
      this.liveRoom.flaggedSent = false;
      this.dom.setupModal.classList.add('hidden');
      this.dom.endModal.classList.add('hidden');
      this.dom.liveWaitingBox.classList.add('hidden');
      this.dom.liveCreateBox.classList.remove('hidden');
      this._showToast(this.humanColor === WHITE ? 'Match live — You play Cyan (White)!' : 'Match live — You play Crimson (Black)!');
    }

    // Apply any missing moves from authoritative room log
    const curLen = this.engine.history.length;
    if (snap.moves.length < curLen) {
      this.engine = new ChessEngine();
    }
    for (let i = this.engine.history.length; i < snap.moves.length; i++) {
      const m = snap.moves[i];
      const rec = this.engine.makeAlgMove(m.from, m.to, m.promo || '');
      if (rec && i === snap.moves.length - 1) {
        this._triggerMoveEffects(rec, true);
      }
    }

    // Waiting vs playing vs finished UI
    this.matchActive = snap.status === 'playing';
    const oppOfferedDraw = snap.status === 'playing' && snap.drawOfferBy && snap.drawOfferBy !== this.liveRoom.myColor;
    this.dom.drawOfferBar.classList.toggle('hidden', !oppOfferedDraw);

    if (snap.status === 'waiting') {
      this.dom.btnRoomKey.textContent = `🔑 ${snap.code}`;
    } else {
      this.dom.btnRoomKey.textContent = `🔑 ${snap.code}`;
    }

    this._updateStrips();
    this._updateMoveRibbon();

    if (snap.status === 'finished') {
      this._showLiveEndModal(snap);
    }
  }

  async _handleLiveAction(action) {
    if (!this.liveRoom) return;
    try {
      const snap = await sendLiveAction(this.liveRoom.code, this.liveRoom.seatToken, action);
      if (action === 'offer_draw' && snap.status === 'playing') {
        this._showToast('Draw offer sent to opponent');
      }
      this._syncLiveRoomSnapshot(snap, false);
    } catch (err) {
      this._showToast(err.message || 'Action failed');
    }
  }

  _showLiveEndModal(snap) {
    const mySide = this.liveRoom.myColor;
    let title = 'DRAW';
    if (snap.result === 'white') title = mySide === 'w' ? 'VICTORY!' : 'DEFEAT';
    else if (snap.result === 'black') title = mySide === 'b' ? 'VICTORY!' : 'DEFEAT';

    const reasonText = (snap.reason || 'finished').replace('_', ' ').toUpperCase();
    this.dom.endTitle.textContent = title;
    this.dom.endSub.textContent = `${snap.result === 'draw' ? 'DRAW' : `${snap.result.toUpperCase()} WINS`} · ${reasonText}`;
    this.dom.endStats.textContent = `${snap.moves.length} plies · Room ${snap.code}`;

    this.dom.scoreSection.classList.add('hidden');
    this.dom.liveEndSection.classList.remove('hidden');
    this.dom.btnPlayAgain.classList.add('hidden');

    const wName = snap.white ? `${snap.white.name}${snap.white.verified ? ' ✓' : ''}` : 'White';
    const bName = snap.black ? `${snap.black.name}${snap.black.verified ? ' ✓' : ''}` : 'Black';
    const wSc = snap.white ? snap.white.score : 0;
    const bSc = snap.black ? snap.black.score : 0;
    this.dom.liveSeriesSummary.textContent = `${wName}  ${wSc} – ${bSc}  ${bName}`;

    if (snap.rematchBy === mySide) {
      this.dom.btnRematch.textContent = '⏳ REMATCH REQUESTED…';
      this.dom.btnRematch.disabled = true;
      this.dom.rematchStatus.textContent = 'Waiting for opponent to accept…';
      this.dom.rematchStatus.classList.remove('hidden');
    } else if (snap.rematchBy && snap.rematchBy !== mySide) {
      this.dom.btnRematch.textContent = '⚔ ACCEPT REMATCH (SWAP SIDES)';
      this.dom.btnRematch.disabled = false;
      this.dom.rematchStatus.textContent = 'Opponent wants a rematch!';
      this.dom.rematchStatus.classList.remove('hidden');
    } else {
      this.dom.btnRematch.textContent = '⚔ REQUEST REMATCH';
      this.dom.btnRematch.disabled = false;
      this.dom.rematchStatus.classList.add('hidden');
    }

    if (this.dom.endModal.classList.contains('hidden')) {
      if (title === 'VICTORY!') this.audio.win();
      else if (title === 'DEFEAT') this.audio.lose();
      else this.audio.draw();
      this.dom.endModal.classList.remove('hidden');
    }
  }

  // --- Board Coordinate Helpers & Input (Tap + Offset Drag) ---
  _resize() {
    const rect = this.dom.canvas.getBoundingClientRect();
    const css = Math.max(240, Math.floor(Math.min(rect.width, rect.height)));
    this.boardCssSize = css;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.dom.canvas.width = Math.round(css * this.dpr);
    this.dom.canvas.height = Math.round(css * this.dpr);
    this.sprites.ensureSize((css / 8) * this.dpr);
    this._rebuildBoardCache();
  }

  _rebuildBoardCache() {
    const px = this.dom.canvas.width;
    this.boardCache.width = px;
    this.boardCache.height = px;
    const g = this.boardCache.getContext('2d');
    const sq = px / 8;

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const isLight = ((vr + vc) & 1) === 0;
        g.fillStyle = isLight ? '#15223d' : '#091021';
        g.fillRect(vc * sq, vr * sq, sq + 0.5, sq + 0.5);

        // Subtle cyber grid corner ticks on dark squares
        if (!isLight) {
          g.strokeStyle = 'rgba(56, 189, 248, 0.08)';
          g.lineWidth = Math.max(1, this.dpr);
          g.strokeRect(vc * sq + 1, vr * sq + 1, sq - 2, sq - 2);
        }
      }
    }

    // Crisp rank & file coordinates along edges
    const fontSize = Math.max(10, Math.round(sq * 0.17));
    g.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const files = 'abcdefgh';
    for (let i = 0; i < 8; i++) {
      const rankLabel = this.flipped ? String(i + 1) : String(8 - i);
      const fileLabel = this.flipped ? files[7 - i] : files[i];
      g.fillStyle = (i & 1) === 0 ? 'rgba(148, 163, 184, 0.5)' : 'rgba(56, 189, 248, 0.55)';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillText(rankLabel, 4 * this.dpr, i * sq + 3 * this.dpr);

      g.fillStyle = (i & 1) === 1 ? 'rgba(148, 163, 184, 0.5)' : 'rgba(56, 189, 248, 0.55)';
      g.textAlign = 'right';
      g.textBaseline = 'bottom';
      g.fillText(fileLabel, (i + 1) * sq - 4 * this.dpr, px - 3 * this.dpr);
    }
  }

  _sqToVisual(sq) {
    const r = sq >> 3;
    const c = sq & 7;
    return this.flipped ? { vr: 7 - r, vc: 7 - c } : { vr: r, vc: c };
  }

  _pointToSq(clientX, clientY) {
    const rect = this.dom.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return -1;
    const vc = Math.floor((x / rect.width) * 8);
    const vr = Math.floor((y / rect.height) * 8);
    const r = this.flipped ? 7 - vr : vr;
    const c = this.flipped ? 7 - vc : vc;
    return r * 8 + c;
  }

  _canHumanInteract() {
    if (!this.matchActive || this.pendingPromo) return false;
    if (this.mode === 'ai') return !this.aiThinking && this.engine.turn === this.humanColor;
    if (this.mode === 'live') {
      return Boolean(
        this.liveRoom &&
        !this.liveRoom.spectator &&
        !this.liveRoom.submitting &&
        this.engine.turn === this.humanColor,
      );
    }
    return true; // 2P Local
  }

  _bindBoardInput() {
    const canvas = this.dom.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (!this._canHumanInteract()) return;
      const sq = this._pointToSq(e.clientX, e.clientY);
      if (sq < 0) return;

      // If tapping a legal destination for already-selected piece, move right away!
      if (this.selectedSq >= 0) {
        const destMoves = this.legalTargets.filter((m) => m.to === sq);
        if (destMoves.length > 0) {
          this._attemptHumanMove(this.selectedSq, sq, destMoves);
          return;
        }
      }

      const pc = this.engine.board[sq];
      if (pc !== 0 && Math.sign(pc) === this.engine.turn) {
        this.selectedSq = sq;
        this.legalTargets = this.engine.getLegalMoves(sq);
        this.audio.select();
        const rect = canvas.getBoundingClientRect();
        this.drag = {
          sq,
          piece: pc,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
          startX: e.clientX,
          startY: e.clientY,
          pointerId: e.pointerId,
          isTouch: e.pointerType === 'touch',
          moved: false,
        };
        try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      } else {
        this.selectedSq = -1;
        this.legalTargets = [];
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      this.drag.x = e.clientX - rect.left;
      this.drag.y = e.clientY - rect.top;
      if (Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY) > 6) {
        this.drag.moved = true;
      }
    });

    const endDrag = (e) => {
      if (!this.drag || e.pointerId !== this.drag.pointerId) return;
      const drag = this.drag;
      this.drag = null;
      if (!drag.moved) return; // Was a tap-select, keep selection highlighted
      const offsetY = drag.isTouch ? -28 : 0;
      const targetSq = this._pointToSq(e.clientX, e.clientY + offsetY);
      if (targetSq >= 0 && targetSq !== drag.sq) {
        const destMoves = this.legalTargets.filter((m) => m.to === targetSq);
        if (destMoves.length > 0) {
          this._attemptHumanMove(drag.sq, targetSq, destMoves);
        }
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  _attemptHumanMove(fromSq, toSq, destMoves) {
    this.selectedSq = -1;
    this.legalTargets = [];
    this.hintMove = null;
    if (destMoves.some((m) => m.promo)) {
      this._openPromoPicker(fromSq, toSq, this.engine.turn);
      return;
    }
    this._executeHumanMove(fromSq, toSq, '');
  }

  _openPromoPicker(fromSq, toSq, color) {
    this.pendingPromo = { fromSq, toSq };
    const promoPieces = { q: Q, r: R, b: B, n: N };
    document.querySelectorAll('.promo-btn').forEach((btn) => {
      const c = btn.querySelector('canvas');
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      drawPieceVector(g, color * promoPieces[btn.dataset.promo], c.width);
    });
    this.dom.promoModal.classList.remove('hidden');
  }

  async _executeHumanMove(fromSq, toSq, promoStr) {
    const mover = this.engine.turn;
    const fromAlg = sqToAlg(fromSq);
    const toAlg = sqToAlg(toSq);
    const rec = this.engine.makeAlgMove(fromAlg, toAlg, promoStr);
    if (!rec) return;

    // Apply local clock increment (AI / Local modes)
    if (this.mode !== 'live' && this.baseMs > 0 && this.engine.history.length > 1) {
      if (mover === WHITE) this.whiteMs += this.incMs;
      else this.blackMs += this.incMs;
    }
    this.lastClockTickAt = performance.now();

    this._triggerMoveEffects(rec, true);
    this._updateStrips();
    this._updateMoveRibbon();

    const status = this.engine.getStatus();

    if (this.mode === 'live' && this.liveRoom) {
      this.liveRoom.submitting = true;
      try {
        const snap = await sendLiveMove(this.liveRoom.code, {
          seatToken: this.liveRoom.seatToken,
          from: fromAlg,
          to: toAlg,
          promo: promoStr,
          san: rec.san,
          result: status.over ? status.result : '',
          reason: status.over ? status.reason : '',
        });
        this.liveRoom.submitting = false;
        this._syncLiveRoomSnapshot(snap, false);
      } catch (err) {
        this.liveRoom.submitting = false;
        this.engine.undo();
        this._updateStrips();
        this._updateMoveRibbon();
        this._showToast(err.message || 'Move sync failed');
      }
      return;
    }

    if (status.over) {
      this._finishOfflineMatch(status.result, status.reason);
      return;
    }

    if (this.mode === 'local' && this.localAutoFlip) {
      this.flipped = this.engine.turn === BLACK;
      this._rebuildBoardCache();
      this._updateStrips();
    } else if (this.mode === 'ai' && this.engine.turn !== this.humanColor) {
      this._requestAiMove();
    }
  }

  _triggerMoveEffects(rec, animate = true) {
    if (animate) {
      this.moveAnim = {
        piece: rec.promo ? (Math.sign(rec.piece) * rec.promo) : rec.piece,
        fromSq: rec.from,
        toSq: rec.to,
        startMs: performance.now(),
        durMs: 155,
      };
    }

    if (rec.captured !== 0) {
      this.audio.capture();
      const { vr, vc } = this._sqToVisual(rec.to);
      const sq = this.boardCssSize / 8;
      const cx = (vc + 0.5) * sq;
      const cy = (vr + 0.5) * sq;
      const color = rec.captured > 0 ? '#38bdf8' : '#f43f5e';
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 55 + Math.random() * 145;
        this.particles.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.4, size: 2 + Math.random() * 2.5, color });
      }
      this.rings.push({ x: cx, y: cy, r: 8, maxR: sq * 0.78, life: 1, color });
    } else if (rec.flags === 4 || rec.flags === 8) {
      this.audio.castle();
    } else {
      this.audio.move();
    }

    if (this.engine.inCheck(this.engine.turn)) {
      this.audio.check();
      this._showToast('CHECK!', 1500);
    }
  }

  // --- AI & Hint Execution (Web Worker with fallback) ---
  _requestAiMove() {
    if (!this.matchActive) return;
    this.aiThinking = true;
    this.workerReqId++;
    const reqId = this.workerReqId;
    this._pendingPurpose = 'ai';
    const fen = this.engine.toFEN();
    const uciHistory = this.engine.history.map((h) => h.uci);

    this.dom.statusToast.textContent = `${AI_TIERS[this.aiTier].label} THINKING…`;
    this.dom.statusToast.classList.remove('hidden');

    if (this.worker) {
      this.worker.postMessage({ id: reqId, fen, tier: this.aiTier, uciHistory });
    } else {
      setTimeout(() => {
        if (reqId !== this.workerReqId) return;
        const mv = chooseBestMove(fen, this.aiTier, uciHistory);
        this._onWorkerResult(mv);
      }, 45);
    }
  }

  _handleHint() {
    if (!this._canHumanInteract() || this.mode === 'live') return;
    this.audio.unlock();
    this.workerReqId++;
    const reqId = this.workerReqId;
    this._pendingPurpose = 'hint';
    const fen = this.engine.toFEN();
    const uciHistory = this.engine.history.map((h) => h.uci);
    this._showToast('Analyzing best move…', 2000);
    if (this.worker) {
      this.worker.postMessage({ id: reqId, fen, tier: 'cybernet', uciHistory });
    } else {
      setTimeout(() => {
        if (reqId !== this.workerReqId) return;
        const mv = chooseBestMove(fen, 'cybernet', uciHistory);
        this._onWorkerResult(mv);
      }, 30);
    }
  }

  _onWorkerResult(mv) {
    if (this._pendingPurpose === 'hint') {
      if (mv) {
        this.hintMove = { fromSq: algToSq(mv.from), toSq: algToSq(mv.to) };
        this._showToast(`Hint: ${mv.from} → ${mv.to}`, 2600);
      }
      return;
    }

    this.aiThinking = false;
    this.dom.statusToast.classList.add('hidden');
    if (!this.matchActive || !mv) return;

    const aiColor = this.engine.turn;
    const rec = this.engine.makeAlgMove(mv.from, mv.to, mv.promo || '');
    if (!rec) return;
    if (this.baseMs > 0 && this.engine.history.length > 1) {
      if (aiColor === WHITE) this.whiteMs += this.incMs;
      else this.blackMs += this.incMs;
    }
    this.lastClockTickAt = performance.now();

    this._triggerMoveEffects(rec, true);
    this._updateStrips();
    this._updateMoveRibbon();

    const status = this.engine.getStatus();
    if (status.over) {
      this._finishOfflineMatch(status.result, status.reason);
    }
  }

  _handleUndo() {
    if (this.mode === 'live' || !this.matchActive) return;
    if (this.aiThinking) {
      this.aiThinking = false;
      this.workerReqId++;
      this.dom.statusToast.classList.add('hidden');
    }
    this.selectedSq = -1;
    this.legalTargets = [];
    this.hintMove = null;
    if (this.mode === 'ai') {
      // Undo back to human's turn (usually 2 plies)
      if (this.engine.history.length === 0) return;
      this.engine.undo();
      if (this.engine.turn !== this.humanColor && this.engine.history.length > 0) {
        this.engine.undo();
      }
      if (this.engine.turn !== this.humanColor) {
        this._requestAiMove();
      }
    } else {
      this.engine.undo();
      if (this.localAutoFlip) {
        this.flipped = this.engine.turn === BLACK;
        this._rebuildBoardCache();
      }
    }
    this._updateStrips();
    this._updateMoveRibbon();
  }

  _handleResign() {
    if (!this.matchActive) return;
    if (this.mode === 'live') {
      this._handleLiveAction('resign');
      return;
    }
    const loser = this.mode === 'ai' ? this.humanColor : this.engine.turn;
    const winner = loser === WHITE ? 'black' : 'white';
    this._finishOfflineMatch(winner, 'resign');
  }

  _finishOfflineMatch(result, reason) {
    this.matchActive = false;
    this.aiThinking = false;
    this.workerReqId++;
    this.dom.statusToast.classList.add('hidden');
    clearScoreFeedback(this.dom.scoreForm);

    const durMs = Math.round(performance.now() - this.matchStartedAt);
    const plies = this.engine.history.length;
    const reasonLbl = reason.replace('_', ' ').toUpperCase();

    this.dom.liveEndSection.classList.add('hidden');
    this.dom.btnPlayAgain.classList.remove('hidden');

    if (this.mode === 'ai') {
      const humanWon = (result === 'white' && this.humanColor === WHITE) || (result === 'black' && this.humanColor === BLACK);
      if (humanWon) {
        this.audio.win();
        this.aiStreak++;
        const base = TIER_BASE_SCORE[this.aiTier] || 1500;
        const speedBonus = Math.max(0, 60 - Math.floor(plies / 2)) * 18;
        const capInfo = this.engine.getCapturedAndMaterial();
        const myMat = this.humanColor === WHITE ? capInfo.whiteMaterial : capInfo.blackMaterial;
        const matBonus = myMat * 25;
        const clockMult = this.aiClockChoice === '3+2' ? 1.3 : (this.aiClockChoice === '5+3' ? 1.15 : 1);
        const streakMult = 1 + (this.aiStreak - 1) * 0.25;
        const matchPts = Math.round((base + speedBonus + matBonus) * clockMult * streakMult);
        this.aiCumulativeScore += matchPts;
        this.lastEarnedScore = this.aiCumulativeScore;

        this.dom.endTitle.textContent = 'VICTORY!';
        this.dom.endSub.textContent = `${reasonLbl} · BEAT ${AI_TIERS[this.aiTier].label} (STREAK ×${this.aiStreak})`;
        this.dom.endStats.textContent = `${Math.ceil(plies / 2)} moves · +${matchPts.toLocaleString()} pts`;
        this.dom.endScoreVal.textContent = this.lastEarnedScore.toLocaleString();
        this.dom.scoreSection.classList.remove('hidden');
        this.dom.scoreForm.classList.remove('hidden');
        this.dom.btnPlayAgain.textContent = `🔥 NEXT MATCH (KEEP ×${this.aiStreak} STREAK)`;
        this._refreshLeaderboard();
        trackEvent('cyber-chess', 'victory', { score: this.lastEarnedScore, sector: this.aiStreak, durationMs: durMs });
      } else if (result === 'draw') {
        this.audio.draw();
        this.dom.endTitle.textContent = 'DRAW';
        this.dom.endSub.textContent = reasonLbl;
        this.dom.endStats.textContent = `${Math.ceil(plies / 2)} moves · Streak preserved (×${this.aiStreak})`;
        this.dom.scoreSection.classList.add('hidden');
        this.dom.btnPlayAgain.textContent = '⚡ PLAY AGAIN';
        trackEvent('cyber-chess', 'gameover', { score: this.aiCumulativeScore, sector: this.aiStreak, durationMs: durMs });
      } else {
        this.audio.lose();
        const hadScore = this.aiCumulativeScore > 0;
        const finalScore = this.aiCumulativeScore;
        const finalStreak = this.aiStreak;
        this.lastEarnedScore = finalScore;
        this.dom.endTitle.textContent = 'DEFEAT';
        this.dom.endSub.textContent = `${reasonLbl} · ${AI_TIERS[this.aiTier].label} WINS`;
        this.dom.endStats.textContent = `${Math.ceil(plies / 2)} moves`;
        this.dom.scoreSection.classList.toggle('hidden', !hadScore);
        if (hadScore) {
          this.dom.endScoreVal.textContent = finalScore.toLocaleString();
          this.dom.scoreForm.classList.remove('hidden');
          this._refreshLeaderboard();
        }
        this.aiStreak = 0;
        this.aiCumulativeScore = 0;
        this.dom.btnPlayAgain.textContent = '⚡ REMATCH AI';
        trackEvent('cyber-chess', 'gameover', { score: finalScore, sector: finalStreak, durationMs: durMs });
      }
    } else {
      // 2P Local
      if (result === 'draw') this.audio.draw();
      else this.audio.win();
      this.dom.endTitle.textContent = result === 'draw' ? 'DRAW' : `${result.toUpperCase()} WINS!`;
      this.dom.endSub.textContent = reasonLbl;
      this.dom.endStats.textContent = `${Math.ceil(plies / 2)} moves · Local Pass & Play`;
      this.dom.scoreSection.classList.add('hidden');
      this.dom.btnPlayAgain.textContent = '⚡ PLAY AGAIN';
    }

    this.dom.endModal.classList.remove('hidden');
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/cyber-chess', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No grandmasters ranked yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.lastEarnedScore <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'cyber-chess',
      name,
      score: this.lastEarnedScore,
      sector: Math.max(1, this.aiStreak),
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // --- HUD Strips, Move Ribbon & Clock Ticking ---
  _updateStrips() {
    const topColor = this.flipped ? WHITE : BLACK;
    const botColor = this.flipped ? BLACK : WHITE;

    this.dom.oppDot.className = `side-dot ${topColor === WHITE ? 'white' : 'black'}`;
    this.dom.selfDot.className = `side-dot ${botColor === WHITE ? 'white' : 'black'}`;

    const myTag = getPlayerName();
    const myVerified = hasClaimToken(myTag) ? ' ✓' : '';

    if (this.mode === 'live' && this.liveRoom?.lastSnap) {
      const s = this.liveRoom.lastSnap;
      const topSeat = topColor === WHITE ? s.white : s.black;
      const botSeat = botColor === WHITE ? s.white : s.black;
      this.dom.oppName.textContent = topSeat ? `${topSeat.name}${topSeat.verified ? ' ✓' : ''}` : 'Waiting for opponent…';
      this.dom.selfName.textContent = botSeat ? `${botSeat.name}${botSeat.verified ? ' ✓' : ''}` : `${myTag}${myVerified}`;
      this.dom.oppSeries.textContent = String(topSeat?.score ?? 0);
      this.dom.selfSeries.textContent = String(botSeat?.score ?? 0);
      this.dom.oppSeries.classList.remove('hidden');
      this.dom.selfSeries.classList.remove('hidden');
    } else if (this.mode === 'ai') {
      const aiLabel = `${AI_TIERS[this.aiTier].label} AI`;
      this.dom.oppName.textContent = topColor === this.humanColor ? `${myTag}${myVerified}` : aiLabel;
      this.dom.selfName.textContent = botColor === this.humanColor ? `${myTag}${myVerified}` : aiLabel;
      this.dom.oppSeries.classList.add('hidden');
      this.dom.selfSeries.classList.add('hidden');
    } else {
      this.dom.oppName.textContent = topColor === WHITE ? 'CYAN (WHITE)' : 'CRIMSON (BLACK)';
      this.dom.selfName.textContent = botColor === WHITE ? 'CYAN (WHITE)' : 'CRIMSON (BLACK)';
      this.dom.oppSeries.classList.add('hidden');
      this.dom.selfSeries.classList.add('hidden');
    }

    this.dom.oppStrip.classList.toggle('active-turn', this.matchActive && this.engine.turn === topColor);
    this.dom.selfStrip.classList.toggle('active-turn', this.matchActive && this.engine.turn === botColor);

    const cap = this.engine.getCapturedAndMaterial();
    const renderCaps = (el, color) => {
      const list = color === WHITE ? cap.capturedByWhite : cap.capturedByBlack;
      const adv = color === WHITE ? cap.whiteAdvantage : -cap.whiteAdvantage;
      const txt = list.map((p) => CAP_GLYPHS[Math.abs(p)] || '').join('');
      el.innerHTML = `${txt}${adv > 0 ? `<span class="cap-adv">+${adv}</span>` : ''}`;
    };
    renderCaps(this.dom.oppCaps, topColor);
    renderCaps(this.dom.selfCaps, botColor);
    this._updateClockDisplays();
  }

  _formatClock(ms) {
    if (this.baseMs <= 0) return '∞';
    const clamped = Math.max(0, ms);
    const totalSec = Math.ceil(clamped / 1000);
    if (clamped < 10000) {
      return `${(clamped / 1000).toFixed(1)}s`;
    }
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _updateClockDisplays() {
    const topColor = this.flipped ? WHITE : BLACK;
    const topMs = topColor === WHITE ? this.whiteMs : this.blackMs;
    const botMs = topColor === WHITE ? this.blackMs : this.whiteMs;

    this.dom.oppClock.textContent = this._formatClock(topMs);
    this.dom.selfClock.textContent = this._formatClock(botMs);

    const ticking = this.matchActive && this.baseMs > 0 && this.engine.history.length >= 1;
    this.dom.oppClock.classList.toggle('running', ticking && this.engine.turn === topColor);
    this.dom.selfClock.classList.toggle('running', ticking && this.engine.turn !== topColor);
    this.dom.oppClock.classList.toggle('low', this.baseMs > 0 && topMs <= 15000);
    this.dom.selfClock.classList.toggle('low', this.baseMs > 0 && botMs <= 15000);
  }

  _updateMoveRibbon() {
    const hist = this.engine.history;
    if (hist.length === 0) {
      this.dom.moveRibbon.innerHTML = '<span class="ribbon-empty">White to move · Classic FIDE rules</span>';
      return;
    }
    let html = '';
    for (let i = 0; i < hist.length; i += 2) {
      const moveNum = (i >> 1) + 1;
      const wSan = this._esc(hist[i].san);
      const wCls = i === hist.length - 1 ? ' class="mv-last"' : '';
      const bMove = hist[i + 1];
      const bCls = i + 1 === hist.length - 1 ? ' class="mv-last"' : '';
      html += `<span class="mv-pair"><span class="mv-num">${moveNum}.</span><span${wCls}>${wSan}</span>${bMove ? ` <span${bCls}>${this._esc(bMove.san)}</span>` : ''}</span>`;
    }
    this.dom.moveRibbon.innerHTML = html;
    this.dom.moveRibbon.scrollLeft = this.dom.moveRibbon.scrollWidth;
  }

  // --- 60 FPS Render & Clock Loop ---
  _frame(now) {
    const dt = Math.min(0.05, (now - this._lastFrame) * 0.001);
    this._lastFrame = now;

    // Tick active blitz clock
    if (this.matchActive && this.baseMs > 0 && this.engine.history.length >= 1) {
      const elapsed = now - this.lastClockTickAt;
      this.lastClockTickAt = now;
      if (this.engine.turn === WHITE) this.whiteMs = Math.max(0, this.whiteMs - elapsed);
      else this.blackMs = Math.max(0, this.blackMs - elapsed);

      const activeMs = this.engine.turn === WHITE ? this.whiteMs : this.blackMs;
      if (activeMs > 0 && activeMs < 10000) {
        const sec = Math.ceil(activeMs / 1000);
        if (sec !== this.lastLowBeepSec) {
          this.lastLowBeepSec = sec;
          this.audio.tick();
        }
      }

      if (activeMs <= 0) {
        if (this.mode === 'live' && this.liveRoom && !this.liveRoom.flaggedSent) {
          this.liveRoom.flaggedSent = true;
          this._handleLiveAction('flag');
        } else if (this.mode !== 'live') {
          const winner = this.engine.turn === WHITE ? 'black' : 'white';
          this._finishOfflineMatch(winner, 'timeout');
        }
      }
      this._updateClockDisplays();
    } else {
      this.lastClockTickAt = now;
    }

    // Update particles & shockwave rings
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt * 3.1;
      if (r.life <= 0) this.rings.splice(i, 1);
    }

    this._render(now);
    requestAnimationFrame((t) => this._frame(t));
  }

  _render(now) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    const css = this.boardCssSize;
    const sq = css / 8;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.boardCache, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Last move highlight + circuit connector
    const last = this.engine.history[this.engine.history.length - 1];
    if (last) {
      for (const s of [last.from, last.to]) {
        const { vr, vc } = this._sqToVisual(s);
        ctx.fillStyle = s === last.to ? 'rgba(56, 189, 248, 0.24)' : 'rgba(56, 189, 248, 0.13)';
        ctx.fillRect(vc * sq, vr * sq, sq, sq);
      }
    }

    // 2. Hint move highlight
    if (this.hintMove) {
      const f = this._sqToVisual(this.hintMove.fromSq);
      const t = this._sqToVisual(this.hintMove.toSq);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      ctx.strokeRect(f.vc * sq + 2, f.vr * sq + 2, sq - 4, sq - 4);
      ctx.strokeRect(t.vc * sq + 2, t.vr * sq + 2, sq - 4, sq - 4);
      ctx.beginPath();
      ctx.moveTo((f.vc + 0.5) * sq, (f.vr + 0.5) * sq);
      ctx.lineTo((t.vc + 0.5) * sq, (t.vr + 0.5) * sq);
      ctx.stroke();
    }

    // 3. King in Check pulsing danger halo
    if (this.engine.inCheck(this.engine.turn)) {
      const ksq = this.engine.kingSquare(this.engine.turn);
      const { vr, vc } = this._sqToVisual(ksq);
      const pulse = 0.55 + 0.35 * Math.sin(now * 0.012);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.34 * pulse})`;
      ctx.fillRect(vc * sq, vr * sq, sq, sq);
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.9 * pulse})`;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(vc * sq + 1.5, vr * sq + 1.5, sq - 3, sq - 3);
    }

    // 4. Selected square highlight
    if (this.selectedSq >= 0) {
      const { vr, vc } = this._sqToVisual(this.selectedSq);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.24)';
      ctx.fillRect(vc * sq, vr * sq, sq, sq);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(vc * sq + 1.5, vr * sq + 1.5, sq - 3, sq - 3);
    }

    // 5. Draw all stationary pieces (skipping currently animating or actively dragged piece)
    let animActive = false;
    let animProgress = 1;
    if (this.moveAnim) {
      animProgress = (now - this.moveAnim.startMs) / this.moveAnim.durMs;
      if (animProgress < 1) animActive = true;
      else this.moveAnim = null;
    }

    for (let s = 0; s < 64; s++) {
      const pc = this.engine.board[s];
      if (pc === 0) continue;
      if (this.drag && this.drag.moved && this.drag.sq === s) continue;
      if (animActive && this.moveAnim.toSq === s) continue;
      const sp = this.sprites.get(pc);
      if (!sp) continue;
      const { vr, vc } = this._sqToVisual(s);
      ctx.drawImage(sp, vc * sq, vr * sq, sq, sq);
    }

    // 6. Legal move indicators (clean dots & neon capture brackets)
    for (let i = 0; i < this.legalTargets.length; i++) {
      const m = this.legalTargets[i];
      const { vr, vc } = this._sqToVisual(m.to);
      const cx = (vc + 0.5) * sq;
      const cy = (vr + 0.5) * sq;
      if (m.captured !== 0) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, sq * 0.41, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.65)';
        ctx.beginPath();
        ctx.arc(cx, cy, sq * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Animated sliding piece
    if (animActive && this.moveAnim) {
      const ease = 1 - Math.pow(1 - animProgress, 3);
      const f = this._sqToVisual(this.moveAnim.fromSq);
      const t = this._sqToVisual(this.moveAnim.toSq);
      const x = (f.vc + (t.vc - f.vc) * ease) * sq;
      const y = (f.vr + (t.vr - f.vr) * ease) * sq;
      const sp = this.sprites.get(this.moveAnim.piece);
      if (sp) ctx.drawImage(sp, x, y, sq, sq);
    }

    // 8. Localized capture shockwaves & plasma sparks (zero screen flashes)
    for (const r of this.rings) {
      const rad = r.r + (1 - r.life) * (r.maxR - r.r);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.85);
      ctx.lineWidth = 2.5 * r.life + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 9. Elevated dragged piece under finger/cursor
    if (this.drag && this.drag.moved) {
      const sp = this.sprites.get(this.drag.piece);
      if (sp) {
        const size = sq * 1.15;
        const offsetY = this.drag.isTouch ? -28 : 0;
        ctx.drawImage(sp, this.drag.x - size / 2, this.drag.y + offsetY - size / 2, size, size);
      }
    }
  }
}

new CyberChessGame();
