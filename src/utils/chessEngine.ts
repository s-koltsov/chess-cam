import { Chess, type Move } from 'chess.js';
import type { GameResult, MoveRecord } from '../types/chess';

export interface LegalMoveSignature {
  from: string;
  to: string;
  san: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  affectedSquares: string[];
  isCapture: boolean;
  isCastle: boolean;
  isEnPassant: boolean;
}

export interface PgnMetadata {
  event?: string;
  site?: string;
  date?: string;
  white: string;
  black: string;
  result: GameResult;
}

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export function createChessInstance(fen?: string): Chess {
  return fen ? new Chess(fen) : new Chess();
}

export function getLegalMoveSignatures(chess: Chess): LegalMoveSignature[] {
  const verboseMoves = chess.moves({ verbose: true }) as Move[];
  const signatures: LegalMoveSignature[] = [];

  for (const move of verboseMoves) {
    // Default auto-promotion to queen for camera detection unless ambiguous
    const promotion = move.promotion as ('q' | 'r' | 'b' | 'n' | undefined);
    if (promotion && promotion !== 'q') {
      continue;
    }

    const affected: string[] = [move.from, move.to];
    let isCastle = false;
    let isEnPassant = false;

    if (move.flags.includes('k')) {
      isCastle = true;
      const rank = move.color === 'w' ? '1' : '8';
      affected.push(`h${rank}`, `f${rank}`);
    } else if (move.flags.includes('q')) {
      isCastle = true;
      const rank = move.color === 'w' ? '1' : '8';
      affected.push(`a${rank}`, `d${rank}`);
    } else if (move.flags.includes('e')) {
      isEnPassant = true;
      const capturedRank = move.color === 'w' ? '5' : '4';
      affected.push(`${move.to[0]}${capturedRank}`);
    }

    signatures.push({
      from: move.from,
      to: move.to,
      san: move.san,
      promotion,
      affectedSquares: affected,
      isCapture: move.flags.includes('c') || move.flags.includes('e'),
      isCastle,
      isEnPassant,
    });
  }

  return signatures;
}

export function applyChessMove(
  chess: Chess,
  from: string,
  to: string,
  promotion: 'q' | 'r' | 'b' | 'n' = 'q',
  timestampMs = Date.now(),
  confidence?: number
): MoveRecord | null {
  try {
    const plyBefore = chess.history().length;
    const move = chess.move({ from, to, promotion });
    if (!move) return null;

    return {
      ply: plyBefore + 1,
      moveNumber: Math.floor(plyBefore / 2) + 1,
      color: move.color,
      san: move.san,
      from: move.from,
      to: move.to,
      fen: chess.fen(),
      timestampMs,
      confidence,
    };
  } catch {
    return null;
  }
}

export function buildFormattedPgn(moves: MoveRecord[], meta: PgnMetadata): string {
  const dateStr = meta.date || new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const headers = [
    `[Event "${sanitizePgnHeader(meta.event || 'Живая партия · ШахКамера')}"]`,
    `[Site "${sanitizePgnHeader(meta.site || 'ШахКамера Web')}"]`,
    `[Date "${sanitizePgnHeader(dateStr)}"]`,
    `[White "${sanitizePgnHeader(meta.white || 'Белые')}"]`,
    `[Black "${sanitizePgnHeader(meta.black || 'Чёрные')}"]`,
    `[Result "${meta.result}"]`,
  ];

  const moveTokens: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.color === 'w') {
      moveTokens.push(`${m.moveNumber}. ${m.san}`);
    } else if (i === 0) {
      moveTokens.push(`${m.moveNumber}... ${m.san}`);
    } else {
      moveTokens.push(m.san);
    }
  }
  moveTokens.push(meta.result);

  return `${headers.join('\n')}\n\n${moveTokens.join(' ')}`;
}

export function sanitizePgnHeader(value: string): string {
  return value.replace(/[\r\n"\\]/g, ' ').trim().slice(0, 80) || 'Unknown';
}

export function buildLichessImportUrl(pgn: string): string {
  return `https://lichess.org/paste?pgn=${encodeURIComponent(pgn)}`;
}

export function buildLichessAnalysisUrl(fen: string): string {
  const safeFen = fen.trim().replace(/\s+/g, '_');
  return `https://lichess.org/analysis/standard/${encodeURIComponent(safeFen)}`;
}

export function parsePgnMoves(pgn: string): { fens: string[]; sans: string[] } {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    return { fens: [new Chess().fen()], sans: [] };
  }
  const history = chess.history();
  const replay = new Chess();
  const fens: string[] = [replay.fen()];
  const sans: string[] = [];
  for (const san of history) {
    const res = replay.move(san);
    if (res) {
      sans.push(res.san);
      fens.push(replay.fen());
    }
  }
  return { fens, sans };
}

export function getBoardMatrixFromFen(fen: string): Array<Array<{ piece: string; color: 'w' | 'b' } | null>> {
  const chess = new Chess(fen);
  return chess.board().map((row) =>
    row.map((cell) => (cell ? { piece: cell.type, color: cell.color } : null))
  );
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
