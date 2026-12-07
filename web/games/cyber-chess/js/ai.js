// Cyber Chess — Zero-Dependency Tapered PeSTO Alpha-Beta + Quiescence AI Engine.
// Supports 4 calibrated arcade skill tiers: drone, sentinel, cybernet, overlord.

import { ChessEngine, P, N, B, R, Q, K, WHITE, sqToAlg } from './engine.js';

const MG_VAL = [0, 82, 337, 365, 477, 1025, 20000];
const EG_VAL = [0, 94, 281, 297, 512, 936, 20000];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];

// Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
const MG_PST = {
  [P]: [
      0,   0,   0,   0,   0,   0,   0,   0,
     98, 134,  61,  95,  68, 126,  34, -11,
     -6,   7,  26,  31,  65,  56,  25, -20,
    -14,  13,   6,  21,  23,  12,  17, -23,
    -27,  -2,  -5,  12,  17,   6,  10, -25,
    -26,  -4,  -4, -10,   3,   3,  33, -12,
    -35,  -1, -20, -23, -15,  24,  38, -22,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  [N]: [
   -167, -89, -34, -49,  61, -97, -15,-107,
    -73, -41,  72,  36,  23,  62,   7, -17,
    -47,  60,  37,  65,  84, 129,  73,  44,
     -9,  17,  19,  53,  37,  69,  18,  22,
    -13,   4,  16,  13,  28,  19,  21,  -8,
    -23,  -9,  12,  10,  19,  17,  25, -16,
    -29, -53, -12,  -3,  -1,  18, -14, -19,
   -105, -21, -58, -33, -17, -28, -19, -23,
  ],
  [B]: [
    -29,   4, -82, -37, -25, -42,   7,  -8,
    -26,  16, -18, -13,  30,  59,  18, -47,
    -16,  37,  43,  40,  35,  50,  37,  -2,
     -4,   5,  19,  50,  37,  37,   7,  -2,
     -6,  13,  13,  26,  34,  12,  10,   4,
      0,  15,  15,  15,  14,  27,  18,  10,
      4,  15,  16,   0,   7,  21,  33,   1,
    -33,  -3, -14, -21, -13, -12, -39, -21,
  ],
  [R]: [
     32,  42,  32,  51,  63,   9,  31,  43,
     27,  32,  58,  62,  80,  67,  26,  44,
     -5,  19,  26,  36,  17,  45,  61,  16,
    -24, -11,   7,  26,  24,  35,  -8, -20,
    -36, -26, -12,  -1,   9,  -7,   6, -23,
    -45, -25, -16, -17,   3,   0,  -5, -33,
    -44, -16, -20,  -9,  -1,  11,  -6, -71,
    -19, -13,   1,  17,  16,   7, -37, -26,
  ],
  [Q]: [
    -28,   0,  29,  12,  59,  44,  43,  45,
    -24, -39,  -5,   1, -16,  57,  28,  54,
    -13, -17,   7,   8,  29,  56,  47,  57,
    -27, -27, -16, -16,  -1,  17,  -2,   1,
     -9, -26,  -9, -10,  -2,  -4,   3,  -3,
    -14,   2, -11,  -2,  -5,   2,  14,   5,
    -35,  -8,  11,   2,   8,  15,  -3,   1,
     -1, -18,  -9,  10, -15, -25, -31, -50,
  ],
  [K]: [
    -65,  23,  16, -15, -56, -34,   2,  13,
     29,  -1, -20,  -7,  -8,  -4, -38, -29,
     -9,  24,   2, -16, -20,   6,  22, -22,
    -17, -20, -12, -27, -30, -25, -14, -36,
    -49,  -1, -27, -39, -46, -44, -33, -51,
    -14, -14, -22, -46, -44, -30, -15, -27,
      1,   7,  -8, -64, -43, -16,   9,   8,
    -15,  36,  12, -54,   8, -28,  24,  14,
  ],
};

const EG_PST = {
  [P]: [
      0,   0,   0,   0,   0,   0,   0,   0,
    178, 173, 158, 134, 147, 132, 165, 187,
     94, 100,  85,  67,  56,  53,  82,  84,
     32,  24,  13,   5,  -2,   4,  17,  17,
     13,   9,  -3,  -7,  -7,  -8,   3,  -1,
      4,   7,  -6,   1,   0,  -5,  -1,  -8,
     13,   8,   8,  10,  13,   0,   2,  -7,
      0,   0,   0,   0,   0,   0,   0,   0,
  ],
  [N]: [
    -58, -38, -13, -28, -31, -27, -63, -99,
    -25,  -8, -25,  -2,  -9, -25, -24, -52,
    -24, -20,  10,   9,  -1,  -9, -19, -41,
    -17,   3,  22,  22,  22,  11,   8, -18,
    -18,  -6,  16,  25,  16,  17,   4, -18,
    -23,  -3,  -1,  15,  10,  -3, -20, -22,
    -42, -20, -10,  -5,  -2, -20, -23, -44,
    -29, -51, -23, -15, -22, -18, -50, -64,
  ],
  [B]: [
    -14, -21, -11,  -8,  -7,  -9, -17, -24,
     -8,  -4,   7, -12,  -3, -13,  -4, -14,
      2,  -8,   0,  -1,  -2,   6,   0,   4,
     -3,   9,  12,   9,  14,  10,   3,   2,
     -6,   3,  13,  19,   7,  10,  -3,  -9,
    -12,  -3,   8,  10,  13,   3,  -7, -15,
    -14, -18,  -7,  -1,   4,  -9, -15, -27,
    -23,  -9, -23,  -5,  -9, -16,  -5, -17,
  ],
  [R]: [
     13,  10,  18,  15,  12,  12,   8,   5,
     11,  13,  13,  11,  -3,   3,   8,   3,
      7,   7,   7,   5,   4,  -3,  -5,  -3,
      4,   3,  13,   1,   2,   1,  -1,   2,
      3,   5,   8,   4,  -5,  -6,  -8, -11,
     -4,   0,  -5,  -1,  -7, -12,  -8, -16,
     -6,  -6,   0,   2,  -9,  -9, -11,  -3,
     -9,   2,   3,  -1,  -5, -13,   4, -20,
  ],
  [Q]: [
     -9,  22,  22,  27,  27,  19,  10,  20,
    -17,  20,  32,  41,  58,  25,  30,   0,
    -20,   6,   9,  49,  47,  35,  19,   9,
      3,  22,  24,  45,  57,  40,  57,  36,
    -18,  28,  19,  47,  31,  34,  39,  23,
    -16, -27,  15,   6,   9,  17,  10,   5,
    -22, -23, -30, -16, -16, -23, -36, -32,
    -33, -28, -22, -43,  -5, -32, -20, -41,
  ],
  [K]: [
    -74, -35, -18, -18, -11,  15,   4, -17,
    -12,  17,  14,  17,  17,  38,  23,  11,
     10,  17,  23,  15,  20,  45,  44,  13,
     -8,  22,  24,  27,  26,  33,  26,   3,
    -18,  -4,  21,  24,  27,  23,   9, -11,
    -19,  -3,  11,  21,  23,  16,   7,  -9,
    -27, -11,   4,  13,  14,   4,  -5, -17,
    -53, -34, -21, -11, -28, -14, -24, -43,
  ],
};

// Compact classic opening book keyed by space-separated UCI history
const OPENING_BOOK = {
  '': ['e2e4', 'd2d4', 'c2c4', 'g1f3'],
  'e2e4': ['e7e5', 'c7c5', 'e7e6', 'c7c6'],
  'd2d4': ['d7d5', 'g8f6', 'e7e6'],
  'c2c4': ['e7e5', 'g8f6', 'c7c5'],
  'g1f3': ['d7d5', 'g8f6', 'c7c5'],
  'e2e4 e7e5': ['g1f3', 'f1c4', 'b1c3'],
  'e2e4 e7e5 g1f3': ['b8c6', 'g8f6'],
  'e2e4 e7e5 g1f3 b8c6': ['f1b5', 'f1c4', 'd2d4'],
  'e2e4 e7e5 g1f3 b8c6 f1c4': ['f8c5', 'g8f6'],
  'e2e4 e7e5 g1f3 b8c6 f1b5': ['a7a6', 'g8f6'],
  'e2e4 c7c5': ['g1f3', 'b1c3', 'c2c3'],
  'e2e4 c7c5 g1f3': ['d7d6', 'b8c6', 'e7e6'],
  'e2e4 c7c5 g1f3 d7d6': ['d2d4', 'f1b5'],
  'e2e4 e7e6': ['d2d4'],
  'e2e4 e7e6 d2d4': ['d7d5'],
  'e2e4 c7c6': ['d2d4'],
  'e2e4 c7c6 d2d4': ['d7d5'],
  'd2d4 d7d5': ['c2c4', 'g1f3', 'c1f4'],
  'd2d4 d7d5 c2c4': ['e7e6', 'c7c6', 'd5c4'],
  'd2d4 g8f6': ['c2c4', 'g1f3', 'c1f4'],
  'd2d4 g8f6 c2c4': ['e7e6', 'g7g6'],
};

export const AI_TIERS = {
  drone:    { label: 'DRONE',    elo: '~800',  maxDepth: 2, timeMs: 140, noise: 165, useBook: false, useQuiesce: false },
  sentinel: { label: 'SENTINEL', elo: '~1200', maxDepth: 2, timeMs: 240, noise: 45,  useBook: true,  useQuiesce: true  },
  cybernet: { label: 'CYBERNET', elo: '~1550', maxDepth: 3, timeMs: 480, noise: 12,  useBook: true,  useQuiesce: true  },
  overlord: { label: 'OVERLORD', elo: '~1850', maxDepth: 4, timeMs: 900, noise: 0,   useBook: true,  useQuiesce: true  },
};

export function evaluate(engine) {
  const b = engine.board;
  let mgW = 0; let mgB = 0;
  let egW = 0; let egB = 0;
  let phase = 0;
  let wBishops = 0; let bBishops = 0;

  for (let sq = 0; sq < 64; sq++) {
    const pc = b[sq];
    if (pc === 0) continue;
    if (pc > 0) {
      mgW += MG_VAL[pc] + MG_PST[pc][sq];
      egW += EG_VAL[pc] + EG_PST[pc][sq];
      phase += PHASE_W[pc];
      if (pc === B) wBishops++;
    } else {
      const t = -pc;
      const mirror = sq ^ 56; // vertical flip for Black
      mgB += MG_VAL[t] + MG_PST[t][mirror];
      egB += EG_VAL[t] + EG_PST[t][mirror];
      phase += PHASE_W[t];
      if (t === B) bBishops++;
    }
  }

  // Bishop pair bonus
  if (wBishops >= 2) { mgW += 28; egW += 40; }
  if (bBishops >= 2) { mgB += 28; egB += 40; }

  const mgPhase = Math.min(24, phase);
  const egPhase = 24 - mgPhase;
  const mgScore = mgW - mgB;
  const egScore = egW - egB;
  const scoreWhite = ((mgScore * mgPhase) + (egScore * egPhase)) / 24;
  return engine.turn === WHITE ? scoreWhite : -scoreWhite;
}

function scoreMove(m, pvUci) {
  const uci = sqToAlg(m.from) + sqToAlg(m.to);
  if (pvUci && uci === pvUci) return 100000;
  let s = 0;
  if (m.captured !== 0) {
    s += 10000 + MG_VAL[Math.abs(m.captured)] * 10 - MG_VAL[Math.abs(m.piece)];
  }
  if (m.promo) {
    s += 9000 + MG_VAL[m.promo];
  }
  if (m.flags === 4 || m.flags === 8) s += 400; // castling bonus in ordering
  return s;
}

function sortMoves(moves, pvUci = '') {
  moves.sort((a, b) => scoreMove(b, pvUci) - scoreMove(a, pvUci));
  return moves;
}

export function chooseBestMove(fen, tierKey = 'cybernet', uciHistory = []) {
  const cfg = AI_TIERS[tierKey] || AI_TIERS.cybernet;
  const engine = new ChessEngine(fen);
  const legal = engine.getLegalMoves();
  if (legal.length === 0) return null;
  if (legal.length === 1) {
    const m = legal[0];
    return { from: sqToAlg(m.from), to: sqToAlg(m.to), promo: m.promo ? ['', '', 'n', 'b', 'r', 'q'][m.promo] : '' };
  }

  // Opening book lookup for lively classical openings
  if (cfg.useBook && uciHistory.length <= 6) {
    const bookOpts = OPENING_BOOK[uciHistory.join(' ')];
    if (bookOpts && bookOpts.length) {
      const pick = bookOpts[Math.floor(Math.random() * bookOpts.length)];
      const match = legal.find((m) => (sqToAlg(m.from) + sqToAlg(m.to)) === pick);
      if (match) {
        return { from: sqToAlg(match.from), to: sqToAlg(match.to), promo: '' };
      }
    }
  }

  const deadline = performance.now() + cfg.timeMs;
  let nodes = 0;
  let aborted = false;

  const quiesce = (alpha, beta, qDepth) => {
    nodes++;
    if ((nodes & 2047) === 0 && performance.now() > deadline) {
      aborted = true;
      return 0;
    }
    const standPat = evaluate(engine);
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (qDepth <= 0) return alpha;

    const caps = sortMoves(engine.getLegalMoves(-1, true));
    for (let i = 0; i < caps.length; i++) {
      const m = caps[i];
      const prev = engine._applyFast(m);
      const val = -quiesce(-beta, -alpha, qDepth - 1);
      engine._undoFast(m, prev);
      if (aborted) return 0;
      if (val >= beta) return beta;
      if (val > alpha) alpha = val;
    }
    return alpha;
  };

  const negamax = (depth, alpha, beta, ply) => {
    nodes++;
    if ((nodes & 2047) === 0 && performance.now() > deadline) {
      aborted = true;
      return 0;
    }
    if (depth <= 0) {
      return cfg.useQuiesce ? quiesce(alpha, beta, 5) : evaluate(engine);
    }

    const moves = sortMoves(engine.getLegalMoves());
    if (moves.length === 0) {
      return engine.inCheck(engine.turn) ? (-30000 + ply) : 0;
    }

    let best = -Infinity;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const prev = engine._applyFast(m);
      const val = -negamax(depth - 1, -beta, -alpha, ply + 1);
      engine._undoFast(m, prev);
      if (aborted) return 0;
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    return best;
  };

  let bestMove = legal[0];
  let bestScore = -Infinity;
  let pvUci = '';

  // Iterative deepening so time budget is always respected cleanly
  for (let depth = 1; depth <= cfg.maxDepth; depth++) {
    aborted = false;
    const ordered = sortMoves([...legal], pvUci);
    let iterBest = ordered[0];
    let iterBestScore = -Infinity;
    let alpha = -40000;
    const beta = 40000;
    const rootScored = [];

    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      const prev = engine._applyFast(m);
      const val = -negamax(depth - 1, -beta, -alpha, 1);
      engine._undoFast(m, prev);
      if (aborted) break;

      rootScored.push({ m, val });
      if (val > iterBestScore) {
        iterBestScore = val;
        iterBest = m;
      }
      if (val > alpha) alpha = val;
      if (iterBestScore > 29000) break; // Forced mate found!
    }

    if (!aborted) {
      bestMove = iterBest;
      bestScore = iterBestScore;
      pvUci = sqToAlg(bestMove.from) + sqToAlg(bestMove.to);

      // Apply calibrated noise on lower skill tiers (never throwing away forced mate-in-1 on Sentinel+)
      if (cfg.noise > 0 && depth === cfg.maxDepth && rootScored.length > 1 && bestScore < 28000) {
        let noisyBest = rootScored[0];
        let noisyBestVal = -Infinity;
        for (const item of rootScored) {
          const jitter = (Math.random() - 0.5) * 2 * cfg.noise;
          if (item.val + jitter > noisyBestVal) {
            noisyBestVal = item.val + jitter;
            noisyBest = item;
          }
        }
        bestMove = noisyBest.m;
        bestScore = noisyBest.val;
      }
      if (bestScore > 29000) break;
    } else {
      break;
    }
  }

  return {
    from: sqToAlg(bestMove.from),
    to: sqToAlg(bestMove.to),
    promo: bestMove.promo ? ['', '', 'n', 'b', 'r', 'q'][bestMove.promo] : '',
    score: Math.round(bestScore),
  };
}
