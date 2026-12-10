import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChessMove,
  buildFormattedPgn,
  buildLichessAnalysisUrl,
  buildLichessImportUrl,
  createChessInstance,
  formatDuration,
  getLegalMoveSignatures,
  parsePgnMoves,
} from './chessEngine';

test('applies legal moves and builds formatted PGN and Lichess URLs', () => {
  const chess = createChessInstance();
  const m1 = applyChessMove(chess, 'e2', 'e4');
  const m2 = applyChessMove(chess, 'e7', 'e5');
  const m3 = applyChessMove(chess, 'g1', 'f3');

  assert.ok(m1 && m2 && m3);
  assert.equal(m1.san, 'e4');
  assert.equal(m2.san, 'e5');
  assert.equal(m3.san, 'Nf3');
  assert.equal(m3.moveNumber, 2);
  assert.equal(m3.color, 'w');

  const pgn = buildFormattedPgn([m1, m2, m3], {
    white: 'Алексей',
    black: 'Дмитрий',
    result: '1-0',
    date: '2026.12.09',
  });

  assert.match(pgn, /\[White "Алексей"\]/);
  assert.match(pgn, /\[Result "1-0"\]/);
  assert.match(pgn, /1\. e4 e5 2\. Nf3 1-0/);

  const lichessUrl = buildLichessImportUrl(pgn);
  assert.ok(lichessUrl.startsWith('https://lichess.org/paste?pgn='));
  assert.ok(lichessUrl.includes('e4'));

  const analysisUrl = buildLichessAnalysisUrl(m3.fen);
  assert.ok(analysisUrl.startsWith('https://lichess.org/analysis/standard/'));

  const parsed = parsePgnMoves(pgn);
  assert.deepEqual(parsed.sans, ['e4', 'e5', 'Nf3']);
  assert.equal(parsed.fens.length, 4);
});

test('generates castling 4-square signature when castling is legal', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4';
  const chess = createChessInstance(fen);
  const sigs = getLegalMoveSignatures(chess);
  const castle = sigs.find((s) => s.san === 'O-O');

  assert.ok(castle);
  assert.equal(castle.isCastle, true);
  assert.deepEqual(castle.affectedSquares, ['e1', 'g1', 'h1', 'f1']);
});

test('rejects illegal moves and formats duration properly', () => {
  const chess = createChessInstance();
  const illegal = applyChessMove(chess, 'e2', 'e5');
  assert.equal(illegal, null);
  assert.equal(formatDuration(125), '02:05');
});
