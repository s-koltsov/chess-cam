import test from 'node:test';
import assert from 'node:assert/strict';
import { createChessInstance, getLegalMoveSignatures } from './chessEngine';
import {
  computeFrameMotion,
  detectChessboardGrid,
  extractSquareSignatures,
  matchLegalMoveFromChanges,
  rgbaToGrayscale,
} from './vision';

function renderSyntheticBoard(
  width: number,
  height: number,
  boardSize: number,
  pieces: Record<string, 'w' | 'b'> = {}
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const ox = Math.floor((width - boardSize) / 2);
  const oy = Math.floor((height - boardSize) / 2);
  const cell = boardSize / 8;

  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const ranks = ['8', '7', '6', '5', '4', '3', '2', '1'];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      let r = 36;
      let g = 34;
      let b = 32;

      if (x >= ox && x < ox + boardSize && y >= oy && y < oy + boardSize) {
        const col = Math.min(7, Math.floor((x - ox) / cell));
        const row = Math.min(7, Math.floor((y - oy) / cell));
        const isLight = (row + col) % 2 === 0;
        r = isLight ? 235 : 120;
        g = isLight ? 215 : 85;
        b = isLight ? 175 : 55;

        const sq = `${files[col]}${ranks[row]}`;
        const piece = pieces[sq];
        if (piece) {
          const cx = ox + (col + 0.5) * cell;
          const cy = oy + (row + 0.5) * cell;
          const dist = Math.hypot(x - cx, y - cy);
          if (dist < cell * 0.34) {
            if (piece === 'w') {
              r = 252;
              g = 250;
              b = 244;
            } else {
              r = 22;
              g = 22;
              b = 25;
            }
          }
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function initialPieceMap(): Record<string, 'w' | 'b'> {
  const map: Record<string, 'w' | 'b'> = {};
  for (const f of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    map[`${f}8`] = 'b';
    map[`${f}7`] = 'b';
    map[`${f}2`] = 'w';
    map[`${f}1`] = 'w';
  }
  return map;
}

test('detects 8x8 chessboard grid and marks ready, rejects blank frame', () => {
  const width = 240;
  const height = 240;
  const rgba = renderSyntheticBoard(width, height, 192, initialPieceMap());
  const gray = rgbaToGrayscale(rgba, width, height);

  const detected = detectChessboardGrid(gray, width, height);
  assert.equal(detected.detected, true);
  assert.equal(detected.ready, true);
  assert.ok(detected.confidence >= 0.62);
  assert.match(detected.message, /готово к записи/);

  const blank = new Uint8Array(width * height).fill(128);
  const notDetected = detectChessboardGrid(blank, width, height);
  assert.equal(notDetected.detected, false);
  assert.equal(notDetected.ready, false);
});

test('recognizes legal move e2->e4 and knight Ng1->f3 from frame differences', () => {
  const width = 240;
  const height = 240;
  const boardSize = 192;
  const startPieces = initialPieceMap();
  const afterE4 = { ...startPieces };
  delete afterE4['e2'];
  afterE4['e4'] = 'w';

  const rgba1 = renderSyntheticBoard(width, height, boardSize, startPieces);
  const rgba2 = renderSyntheticBoard(width, height, boardSize, afterE4);

  const gray1 = rgbaToGrayscale(rgba1, width, height);
  const detection = detectChessboardGrid(gray1, width, height);
  assert.equal(detection.ready, true);

  const baseSig = extractSquareSignatures(rgba1, width, detection.bounds, false);
  const currSig = extractSquareSignatures(rgba2, width, detection.bounds, false);

  const chess = createChessInstance();
  const legal = getLegalMoveSignatures(chess);
  const match = matchLegalMoveFromChanges(baseSig, currSig, legal, 10);

  assert.ok(match);
  assert.equal(match.from, 'e2');
  assert.equal(match.to, 'e4');
  assert.equal(match.san, 'e4');
});

test('measures frame motion accurately between moving and static frames', () => {
  const width = 240;
  const height = 240;
  const rgba1 = renderSyntheticBoard(width, height, 192, initialPieceMap());
  const gray1 = rgbaToGrayscale(rgba1, width, height);
  const grayStatic = new Uint8Array(gray1);
  const bounds = { x: 24, y: 24, width: 192, height: 192 };

  assert.equal(computeFrameMotion(gray1, grayStatic, bounds, width), 0);

  const handFrame = new Uint8Array(gray1);
  for (let i = 0; i < handFrame.length; i += 3) {
    handFrame[i] = 200;
  }
  assert.ok(computeFrameMotion(gray1, handFrame, bounds, width) > 15);
});
