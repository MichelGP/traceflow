// Cyber Chess — Complete Pure Classic FIDE Chess Engine (zero dependencies).
// Board indices 0..63: row 0 = rank 8 (a8..h8), row 7 = rank 1 (a1..h1).
// Pieces: 0 empty, +1..+6 White (P,N,B,R,Q,K), -1..-6 Black (p,n,b,r,q,k).

export const EMPTY = 0;
export const P = 1;
export const N = 2;
export const B = 3;
export const R = 4;
export const Q = 5;
export const K = 6;

export const WHITE = 1;
export const BLACK = -1;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES = 'abcdefgh';
const PIECE_CHARS = {
  1: 'P', 2: 'N', 3: 'B', 4: 'R', 5: 'Q', 6: 'K',
  '-1': 'p', '-2': 'n', '-3': 'b', '-4': 'r', '-5': 'q', '-6': 'k',
};
const CHAR_TO_PIECE = {
  P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
  p: -1, n: -2, b: -3, r: -4, q: -5, k: -6,
};
const PROMO_MAP = { q: Q, r: R, b: B, n: N };
const PROMO_CHAR = { [Q]: 'q', [R]: 'r', [B]: 'b', [N]: 'n' };

const KNIGHT_OFFS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_OFFS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

export function sqToAlg(sq) {
  const r = sq >> 3;
  const c = sq & 7;
  return FILES[c] + (8 - r);
}

export function algToSq(alg) {
  if (!alg || alg.length < 2) return -1;
  const c = FILES.indexOf(alg[0].toLowerCase());
  const rank = Number(alg[1]);
  if (c < 0 || !(rank >= 1 && rank <= 8)) return -1;
  return (8 - rank) * 8 + c;
}

export class ChessEngine {
  constructor(fen = START_FEN) {
    this.board = new Int8Array(64);
    this.turn = WHITE;
    this.castling = 15; // 1=WK, 2=WQ, 4=BK, 8=BQ
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.whiteKing = 60;
    this.blackKing = 4;
    this.history = [];
    this.posCounts = new Map();
    this.loadFEN(fen);
  }

  loadFEN(fen = START_FEN) {
    this.board.fill(0);
    const parts = fen.trim().split(/\s+/);
    const rows = (parts[0] || '').split('/');
    if (rows.length !== 8) throw new Error('Invalid FEN');
    this.whiteKing = -1;
    this.blackKing = -1;

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else {
          const pc = CHAR_TO_PIECE[ch];
          if (!pc) throw new Error(`Unknown FEN piece: ${ch}`);
          const sq = r * 8 + c;
          this.board[sq] = pc;
          if (pc === K) this.whiteKing = sq;
          if (pc === -K) this.blackKing = sq;
          c++;
        }
      }
    }

    this.turn = parts[1] === 'b' ? BLACK : WHITE;
    const cStr = parts[2] || '-';
    this.castling = 0;
    if (cStr.includes('K')) this.castling |= 1;
    if (cStr.includes('Q')) this.castling |= 2;
    if (cStr.includes('k')) this.castling |= 4;
    if (cStr.includes('q')) this.castling |= 8;

    this.ep = parts[3] && parts[3] !== '-' ? algToSq(parts[3]) : -1;
    this.halfmove = Math.max(0, parseInt(parts[4] || '0', 10) || 0);
    this.fullmove = Math.max(1, parseInt(parts[5] || '1', 10) || 1);
    this.history = [];
    this.posCounts = new Map();
    const key = this.positionKey();
    this.posCounts.set(key, 1);
  }

  toFEN() {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const pc = this.board[r * 8 + c];
        if (pc === 0) {
          empty++;
        } else {
          if (empty > 0) { out += empty; empty = 0; }
          out += PIECE_CHARS[pc];
        }
      }
      if (empty > 0) out += empty;
      if (r < 7) out += '/';
    }
    let cast = '';
    if (this.castling & 1) cast += 'K';
    if (this.castling & 2) cast += 'Q';
    if (this.castling & 4) cast += 'k';
    if (this.castling & 8) cast += 'q';
    if (!cast) cast = '-';
    const epStr = this.ep >= 0 ? sqToAlg(this.ep) : '-';
    return `${out} ${this.turn === WHITE ? 'w' : 'b'} ${cast} ${epStr} ${this.halfmove} ${this.fullmove}`;
  }

  positionKey() {
    let s = '';
    for (let i = 0; i < 64; i++) {
      const pc = this.board[i];
      s += pc === 0 ? '.' : PIECE_CHARS[pc];
    }
    return `${s}|${this.turn}|${this.castling}|${this.ep}`;
  }

  clone() {
    const c = new ChessEngine(this.toFEN());
    c.posCounts = new Map(this.posCounts);
    return c;
  }

  kingSquare(color) {
    return color === WHITE ? this.whiteKing : this.blackKing;
  }

  isSquareAttacked(sq, byColor) {
    const r = sq >> 3;
    const c = sq & 7;
    const b = this.board;

    // Pawns
    const pRow = byColor === WHITE ? r + 1 : r - 1;
    if (pRow >= 0 && pRow < 8) {
      const pawn = byColor * P;
      if (c > 0 && b[pRow * 8 + c - 1] === pawn) return true;
      if (c < 7 && b[pRow * 8 + c + 1] === pawn) return true;
    }

    // Knights
    const knight = byColor * N;
    for (let i = 0; i < 8; i++) {
      const nr = r + KNIGHT_OFFS[i][0];
      const nc = c + KNIGHT_OFFS[i][1];
      if ((nr | nc) >= 0 && nr < 8 && nc < 8 && b[nr * 8 + nc] === knight) return true;
    }

    // King
    const king = byColor * K;
    for (let i = 0; i < 8; i++) {
      const kr = r + KING_OFFS[i][0];
      const kc = c + KING_OFFS[i][1];
      if ((kr | kc) >= 0 && kr < 8 && kc < 8 && b[kr * 8 + kc] === king) return true;
    }

    // Bishop / Queen diagonals
    const bishop = byColor * B;
    const queen = byColor * Q;
    for (let d = 0; d < 4; d++) {
      const dr = BISHOP_DIRS[d][0];
      const dc = BISHOP_DIRS[d][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const pc = b[nr * 8 + nc];
        if (pc !== 0) {
          if (pc === bishop || pc === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Rook / Queen orthogonals
    const rook = byColor * R;
    for (let d = 0; d < 4; d++) {
      const dr = ROOK_DIRS[d][0];
      const dc = ROOK_DIRS[d][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const pc = b[nr * 8 + nc];
        if (pc !== 0) {
          if (pc === rook || pc === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return false;
  }

  inCheck(color = this.turn) {
    const ksq = this.kingSquare(color);
    return ksq >= 0 && this.isSquareAttacked(ksq, -color);
  }

  _genPseudoMoves(capturesOnly = false) {
    const moves = [];
    const color = this.turn;
    const enemy = -color;
    const b = this.board;

    for (let sq = 0; sq < 64; sq++) {
      const pc = b[sq];
      if (pc === 0 || (pc > 0 ? WHITE : BLACK) !== color) continue;
      const type = pc > 0 ? pc : -pc;
      const r = sq >> 3;
      const c = sq & 7;

      if (type === P) {
        const dir = color === WHITE ? -1 : 1;
        const startRow = color === WHITE ? 6 : 1;
        const promoRow = color === WHITE ? 0 : 7;
        const nr = r + dir;
        if (nr >= 0 && nr < 8) {
          // Single & double push
          const fwd = nr * 8 + c;
          if (b[fwd] === 0) {
            if (nr === promoRow) {
              moves.push(
                { from: sq, to: fwd, piece: pc, captured: 0, promo: Q, flags: 0 },
                { from: sq, to: fwd, piece: pc, captured: 0, promo: R, flags: 0 },
                { from: sq, to: fwd, piece: pc, captured: 0, promo: B, flags: 0 },
                { from: sq, to: fwd, piece: pc, captured: 0, promo: N, flags: 0 },
              );
            } else if (!capturesOnly) {
              moves.push({ from: sq, to: fwd, piece: pc, captured: 0, promo: 0, flags: 0 });
              if (r === startRow) {
                const fwd2 = (r + dir * 2) * 8 + c;
                if (b[fwd2] === 0) {
                  moves.push({ from: sq, to: fwd2, piece: pc, captured: 0, promo: 0, flags: 1 }); // flags:1 double push
                }
              }
            }
          }
          // Diagonal captures & en passant
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (nc < 0 || nc > 7) continue;
            const target = nr * 8 + nc;
            const cap = b[target];
            if (cap !== 0 && (cap > 0 ? WHITE : BLACK) === enemy) {
              if (nr === promoRow) {
                moves.push(
                  { from: sq, to: target, piece: pc, captured: cap, promo: Q, flags: 0 },
                  { from: sq, to: target, piece: pc, captured: cap, promo: R, flags: 0 },
                  { from: sq, to: target, piece: pc, captured: cap, promo: B, flags: 0 },
                  { from: sq, to: target, piece: pc, captured: cap, promo: N, flags: 0 },
                );
              } else {
                moves.push({ from: sq, to: target, piece: pc, captured: cap, promo: 0, flags: 0 });
              }
            } else if (target === this.ep) {
              moves.push({ from: sq, to: target, piece: pc, captured: enemy * P, promo: 0, flags: 2 }); // flags:2 en passant
            }
          }
        }
      } else if (type === N) {
        for (let i = 0; i < 8; i++) {
          const nr = r + KNIGHT_OFFS[i][0];
          const nc = c + KNIGHT_OFFS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const target = nr * 8 + nc;
          const cap = b[target];
          if (cap === 0) {
            if (!capturesOnly) moves.push({ from: sq, to: target, piece: pc, captured: 0, promo: 0, flags: 0 });
          } else if ((cap > 0 ? WHITE : BLACK) === enemy) {
            moves.push({ from: sq, to: target, piece: pc, captured: cap, promo: 0, flags: 0 });
          }
        }
      } else if (type === K) {
        for (let i = 0; i < 8; i++) {
          const nr = r + KING_OFFS[i][0];
          const nc = c + KING_OFFS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const target = nr * 8 + nc;
          const cap = b[target];
          if (cap === 0) {
            if (!capturesOnly) moves.push({ from: sq, to: target, piece: pc, captured: 0, promo: 0, flags: 0 });
          } else if ((cap > 0 ? WHITE : BLACK) === enemy) {
            moves.push({ from: sq, to: target, piece: pc, captured: cap, promo: 0, flags: 0 });
          }
        }
        // Castling (only when not capturesOnly)
        if (!capturesOnly) {
          if (color === WHITE && sq === 60) {
            if ((this.castling & 1) && b[61] === 0 && b[62] === 0 && b[63] === R &&
              !this.isSquareAttacked(60, BLACK) && !this.isSquareAttacked(61, BLACK) && !this.isSquareAttacked(62, BLACK)) {
              moves.push({ from: 60, to: 62, piece: pc, captured: 0, promo: 0, flags: 4 }); // kingside castle
            }
            if ((this.castling & 2) && b[59] === 0 && b[58] === 0 && b[57] === 0 && b[56] === R &&
              !this.isSquareAttacked(60, BLACK) && !this.isSquareAttacked(59, BLACK) && !this.isSquareAttacked(58, BLACK)) {
              moves.push({ from: 60, to: 58, piece: pc, captured: 0, promo: 0, flags: 8 }); // queenside castle
            }
          } else if (color === BLACK && sq === 4) {
            if ((this.castling & 4) && b[5] === 0 && b[6] === 0 && b[7] === -R &&
              !this.isSquareAttacked(4, WHITE) && !this.isSquareAttacked(5, WHITE) && !this.isSquareAttacked(6, WHITE)) {
              moves.push({ from: 4, to: 6, piece: pc, captured: 0, promo: 0, flags: 4 });
            }
            if ((this.castling & 8) && b[3] === 0 && b[2] === 0 && b[1] === 0 && b[0] === -R &&
              !this.isSquareAttacked(4, WHITE) && !this.isSquareAttacked(3, WHITE) && !this.isSquareAttacked(2, WHITE)) {
              moves.push({ from: 4, to: 2, piece: pc, captured: 0, promo: 0, flags: 8 });
            }
          }
        }
      } else {
        const dirs = type === B ? BISHOP_DIRS : (type === R ? ROOK_DIRS : QUEEN_DIRS);
        for (let d = 0; d < dirs.length; d++) {
          const dr = dirs[d][0];
          const dc = dirs[d][1];
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const target = nr * 8 + nc;
            const cap = b[target];
            if (cap === 0) {
              if (!capturesOnly) moves.push({ from: sq, to: target, piece: pc, captured: 0, promo: 0, flags: 0 });
            } else {
              if ((cap > 0 ? WHITE : BLACK) === enemy) {
                moves.push({ from: sq, to: target, piece: pc, captured: cap, promo: 0, flags: 0 });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }
    return moves;
  }

  _applyFast(m) {
    const b = this.board;
    const prev = {
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      whiteKing: this.whiteKing,
      blackKing: this.blackKing,
    };

    const color = this.turn;
    b[m.from] = 0;
    const placed = m.promo ? color * m.promo : m.piece;
    b[m.to] = placed;

    if (m.flags === 2) {
      // En passant capture removes pawn on mover's starting rank
      const capSq = (m.from & 56) | (m.to & 7);
      b[capSq] = 0;
    } else if (m.flags === 4) {
      // Kingside castle rook hop
      if (color === WHITE) { b[63] = 0; b[61] = R; } else { b[7] = 0; b[5] = -R; }
    } else if (m.flags === 8) {
      // Queenside castle rook hop
      if (color === WHITE) { b[56] = 0; b[59] = R; } else { b[0] = 0; b[3] = -R; }
    }

    if (m.piece === K) this.whiteKing = m.to;
    else if (m.piece === -K) this.blackKing = m.to;

    // Update castling rights
    if (m.from === 60 || m.to === 60) this.castling &= ~3;
    if (m.from === 4 || m.to === 4) this.castling &= ~12;
    if (m.from === 63 || m.to === 63) this.castling &= ~1;
    if (m.from === 56 || m.to === 56) this.castling &= ~2;
    if (m.from === 7 || m.to === 7) this.castling &= ~4;
    if (m.from === 0 || m.to === 0) this.castling &= ~8;

    this.ep = m.flags === 1 ? ((m.from + m.to) >> 1) : -1;
    if (Math.abs(m.piece) === P || m.captured !== 0) this.halfmove = 0;
    else this.halfmove++;

    if (color === BLACK) this.fullmove++;
    this.turn = -color;
    return prev;
  }

  _undoFast(m, prev) {
    const b = this.board;
    this.turn = -this.turn;
    const color = this.turn;
    this.castling = prev.castling;
    this.ep = prev.ep;
    this.halfmove = prev.halfmove;
    this.fullmove = prev.fullmove;
    this.whiteKing = prev.whiteKing;
    this.blackKing = prev.blackKing;

    b[m.from] = m.piece;
    if (m.flags === 2) {
      b[m.to] = 0;
      const capSq = (m.from & 56) | (m.to & 7);
      b[capSq] = m.captured;
    } else {
      b[m.to] = m.captured;
      if (m.flags === 4) {
        if (color === WHITE) { b[61] = 0; b[63] = R; } else { b[5] = 0; b[7] = -R; }
      } else if (m.flags === 8) {
        if (color === WHITE) { b[59] = 0; b[56] = R; } else { b[3] = 0; b[0] = -R; }
      }
    }
  }

  getLegalMoves(fromSq = -1, capturesOnly = false) {
    const pseudo = this._genPseudoMoves(capturesOnly);
    const legal = [];
    const mover = this.turn;
    for (let i = 0; i < pseudo.length; i++) {
      const m = pseudo[i];
      if (fromSq >= 0 && m.from !== fromSq) continue;
      const prev = this._applyFast(m);
      const illegal = this.inCheck(mover);
      this._undoFast(m, prev);
      if (!illegal) legal.push(m);
    }
    return legal;
  }

  formatSAN(move, allLegalMoves = null) {
    if (move.flags === 4) return this._appendCheckSuffix('O-O', move);
    if (move.flags === 8) return this._appendCheckSuffix('O-O-O', move);

    const type = Math.abs(move.piece);
    const letters = ['', '', 'N', 'B', 'R', 'Q', 'K'];
    let san = '';
    if (type === P) {
      if (move.captured !== 0) san += FILES[move.from & 7] + 'x';
      san += sqToAlg(move.to);
      if (move.promo) san += '=' + letters[move.promo];
    } else {
      san += letters[type];
      const peers = (allLegalMoves || this.getLegalMoves()).filter(
        (o) => o !== move && o.piece === move.piece && o.to === move.to && o.from !== move.from,
      );
      if (peers.length > 0) {
        const sameFile = peers.some((o) => (o.from & 7) === (move.from & 7));
        const sameRank = peers.some((o) => (o.from >> 3) === (move.from >> 3));
        if (!sameFile) san += FILES[move.from & 7];
        else if (!sameRank) san += (8 - (move.from >> 3));
        else san += sqToAlg(move.from);
      }
      if (move.captured !== 0) san += 'x';
      san += sqToAlg(move.to);
    }
    return this._appendCheckSuffix(san, move);
  }

  _appendCheckSuffix(base, move) {
    const prev = this._applyFast(move);
    let suffix = '';
    if (this.inCheck(this.turn)) {
      const reply = this.getLegalMoves();
      suffix = reply.length === 0 ? '#' : '+';
    }
    this._undoFast(move, prev);
    return base + suffix;
  }

  makeMove(move) {
    const allLegal = this.getLegalMoves();
    const match = allLegal.find(
      (m) => m.from === move.from && m.to === move.to && (m.promo || 0) === (move.promo || 0),
    );
    if (!match) return null;
    const san = this.formatSAN(match, allLegal);
    const prev = this._applyFast(match);
    const key = this.positionKey();
    this.posCounts.set(key, (this.posCounts.get(key) || 0) + 1);

    const record = {
      ...match,
      san,
      uci: sqToAlg(match.from) + sqToAlg(match.to) + (match.promo ? PROMO_CHAR[match.promo] : ''),
      prev,
      posKey: key,
    };
    this.history.push(record);
    return record;
  }

  makeAlgMove(fromAlg, toAlg, promoStr = '') {
    const from = algToSq(fromAlg);
    const to = algToSq(toAlg);
    if (from < 0 || to < 0) return null;
    const promo = promoStr ? (PROMO_MAP[promoStr.toLowerCase()] || 0) : 0;
    return this.makeMove({ from, to, promo });
  }

  undo() {
    const last = this.history.pop();
    if (!last) return null;
    const cnt = (this.posCounts.get(last.posKey) || 1) - 1;
    if (cnt <= 0) this.posCounts.delete(last.posKey);
    else this.posCounts.set(last.posKey, cnt);
    this._undoFast(last, last.prev);
    return last;
  }

  isInsufficientMaterial() {
    const minors = [];
    for (let sq = 0; sq < 64; sq++) {
      const pc = this.board[sq];
      if (pc === 0) continue;
      const t = Math.abs(pc);
      if (t === P || t === R || t === Q) return false;
      if (t === N || t === B) minors.push({ pc, t, colorSq: ((sq >> 3) + (sq & 7)) & 1 });
    }
    if (minors.length <= 1) return true; // K vs K, K+N vs K, K+B vs K
    if (minors.length === 2 && minors[0].t === B && minors[1].t === B) {
      // K+B vs K+B on same-colored squares
      if (Math.sign(minors[0].pc) !== Math.sign(minors[1].pc) && minors[0].colorSq === minors[1].colorSq) {
        return true;
      }
    }
    return false;
  }

  getStatus() {
    const legal = this.getLegalMoves();
    if (legal.length === 0) {
      if (this.inCheck(this.turn)) {
        return {
          over: true,
          result: this.turn === WHITE ? 'black' : 'white',
          reason: 'checkmate',
        };
      }
      return { over: true, result: 'draw', reason: 'stalemate' };
    }
    if (this.halfmove >= 100) {
      return { over: true, result: 'draw', reason: 'fifty_move' };
    }
    if ((this.posCounts.get(this.positionKey()) || 0) >= 3) {
      return { over: true, result: 'draw', reason: 'threefold' };
    }
    if (this.isInsufficientMaterial()) {
      return { over: true, result: 'draw', reason: 'insufficient' };
    }
    return { over: false, result: '', reason: '', inCheck: this.inCheck(this.turn) };
  }

  getCapturedAndMaterial() {
    // Compare current piece counts against starting army
    const start = { 1: 8, 2: 2, 3: 2, 4: 2, 5: 1 };
    const wCur = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const bCur = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const vals = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9 };
    let wMat = 0;
    let bMat = 0;

    for (let i = 0; i < 64; i++) {
      const pc = this.board[i];
      if (!pc) continue;
      const t = Math.abs(pc);
      if (t === K) continue;
      if (pc > 0) { wCur[t]++; wMat += vals[t]; }
      else { bCur[t]++; bMat += vals[t]; }
    }

    const capturedByWhite = []; // black pieces missing
    const capturedByBlack = []; // white pieces missing
    for (const t of [Q, R, B, N, P]) {
      for (let k = 0; k < Math.max(0, start[t] - bCur[t]); k++) capturedByWhite.push(-t);
      for (let k = 0; k < Math.max(0, start[t] - wCur[t]); k++) capturedByBlack.push(t);
    }
    return {
      capturedByWhite,
      capturedByBlack,
      whiteAdvantage: wMat - bMat,
      whiteMaterial: wMat,
      blackMaterial: bMat,
    };
  }
}
