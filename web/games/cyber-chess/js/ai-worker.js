// Same-origin module Web Worker for Cyber Chess AI so 60 FPS board animations never stutter.
import { chooseBestMove } from './ai.js';

self.onmessage = (e) => {
  const { id, fen, tier, uciHistory } = e.data || {};
  try {
    const move = chooseBestMove(fen, tier, uciHistory || []);
    self.postMessage({ id, move });
  } catch (err) {
    self.postMessage({ id, move: null, error: String(err?.message || err) });
  }
};
