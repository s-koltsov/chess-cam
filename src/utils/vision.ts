import type {
  BoardBounds,
  BoardDetectionResult,
  MoveDetectionCandidate,
  SquareSignature,
} from '../types/chess';
import { FILES, RANKS, type LegalMoveSignature } from './chessEngine';

export function rgbaToGrayscale(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    // Fast integer luminance approximation (saves CPU/battery on mobile)
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return gray;
}

/**
 * Evaluates how strongly a candidate square region exhibits an 8x8 alternating
 * checkerboard pattern with crisp inner grid edges.
 */
function scoreCheckerboardRegion(
  gray: Uint8Array,
  frameWidth: number,
  bounds: BoardBounds
): number {
  const cellW = bounds.width / 8;
  const cellH = bounds.height / 8;
  if (cellW < 6 || cellH < 6) return 0;

  // Sample inner 40% of each of the 64 squares (avoids piece borders/edges)
  const means = new Float32Array(64);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sx0 = Math.floor(bounds.x + (c + 0.3) * cellW);
      const sx1 = Math.max(sx0 + 1, Math.floor(bounds.x + (c + 0.7) * cellW));
      const sy0 = Math.floor(bounds.y + (r + 0.3) * cellH);
      const sy1 = Math.max(sy0 + 1, Math.floor(bounds.y + (r + 0.7) * cellH));

      let sum = 0;
      let count = 0;
      for (let y = sy0; y < sy1; y++) {
        const rowOffset = y * frameWidth;
        for (let x = sx0; x < sx1; x++) {
          sum += gray[rowOffset + x];
          count++;
        }
      }
      means[r * 8 + c] = count > 0 ? sum / count : 0;
    }
  }

  // In a real chessboard, empty middle ranks (ranks 3..6, rows 2..5) have crisp alternating parity,
  // and even occupied outer ranks keep strong square contrast on corners/edges.
  let parityMatches = 0;
  let totalPairs = 0;
  let contrastSum = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const idx = r * 8 + c;
      const weight = r >= 2 && r <= 5 ? 1.5 : 0.75;
      if (c < 7) {
        const diff = Math.abs(means[idx] - means[idx + 1]);
        totalPairs += weight;
        if (diff > 14) {
          parityMatches += weight;
          contrastSum += Math.min(diff, 90);
        }
      }
      if (r < 7) {
        const diff = Math.abs(means[idx] - means[idx + 8]);
        totalPairs += weight;
        if (diff > 14) {
          parityMatches += weight;
          contrastSum += Math.min(diff, 90);
        }
      }
    }
  }

  // Also check diagonal same-color consistency on middle ranks (rows 2..5)
  let diagConsistency = 0;
  let diagCount = 0;
  for (let r = 2; r < 5; r++) {
    for (let c = 0; c < 7; c++) {
      const d1 = Math.abs(means[r * 8 + c] - means[(r + 1) * 8 + (c + 1)]);
      diagCount++;
      if (d1 < 35) diagConsistency++;
    }
  }

  if (totalPairs === 0 || diagCount === 0) return 0;

  const edgeRatio = parityMatches / totalPairs;
  const meanContrast = contrastSum / totalPairs;
  const diagRatio = diagConsistency / diagCount;

  const contrastFactor = Math.min(1, meanContrast / 38);
  return Math.max(0, Math.min(1, edgeRatio * 0.55 + diagRatio * 0.25 + contrastFactor * 0.2));
}

/**
 * Automatically detects the 8x8 chessboard position in a downscaled grayscale frame.
 * Returns normalized bounding box and readiness message.
 */
export function detectChessboardGrid(
  gray: Uint8Array,
  width: number,
  height: number
): BoardDetectionResult {
  const minDim = Math.min(width, height);
  const candidates: BoardBounds[] = [];

  // Coarse multi-scale grid search centered around typical handheld framing
  const scales = [0.88, 0.8, 0.72, 0.64, 0.56];
  const offsets = [-0.08, 0, 0.08];

  for (const scale of scales) {
    const size = Math.floor(minDim * scale);
    if (size < 64) continue;
    for (const ox of offsets) {
      for (const oy of offsets) {
        const x = Math.max(0, Math.min(width - size, Math.floor((width - size) / 2 + width * ox)));
        const y = Math.max(0, Math.min(height - size, Math.floor((height - size) / 2 + height * oy)));
        candidates.push({ x, y, width: size, height: size });
      }
    }
  }

  let bestBounds: BoardBounds = {
    x: Math.floor((width - minDim * 0.8) / 2),
    y: Math.floor((height - minDim * 0.8) / 2),
    width: Math.floor(minDim * 0.8),
    height: Math.floor(minDim * 0.8),
  };
  let bestScore = 0;

  for (const candidate of candidates) {
    const score = scoreCheckerboardRegion(gray, width, candidate);
    if (score > bestScore) {
      bestScore = score;
      bestBounds = candidate;
    }
  }

  const detected = bestScore >= 0.56;
  const ready = bestScore >= 0.62;

  return {
    detected,
    ready,
    confidence: Number(bestScore.toFixed(2)),
    bounds: bestBounds,
    message: ready
      ? 'Доска определена · Приложение готово к записи'
      : detected
      ? 'Доска почти в фокусе · Удерживайте камеру ровно'
      : 'Поиск шахматной доски · Наведите камеру сверху',
  };
}

/**
 * Extracts average luma and RGB signatures for all 64 squares inside the detected board bounds.
 */
export function extractSquareSignatures(
  rgba: Uint8ClampedArray,
  frameWidth: number,
  bounds: BoardBounds,
  flipped = false
): SquareSignature[] {
  const cellW = bounds.width / 8;
  const cellH = bounds.height / 8;
  const signatures: SquareSignature[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const fileIdx = flipped ? 7 - col : col;
      const rankIdx = flipped ? 7 - row : row;
      const square = `${FILES[fileIdx]}${RANKS[rankIdx]}`;

      const x0 = Math.floor(bounds.x + (col + 0.18) * cellW);
      const x1 = Math.max(x0 + 1, Math.floor(bounds.x + (col + 0.82) * cellW));
      const y0 = Math.floor(bounds.y + (row + 0.18) * cellH);
      const y1 = Math.max(y0 + 1, Math.floor(bounds.y + (row + 0.82) * cellH));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      let sumL2 = 0;
      let count = 0;

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * frameWidth + x) * 4;
          const pr = rgba[idx];
          const pg = rgba[idx + 1];
          const pb = rgba[idx + 2];
          const pl = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          sumR += pr;
          sumG += pg;
          sumB += pb;
          sumL += pl;
          sumL2 += pl * pl;
          count++;
        }
      }

      const r = count > 0 ? sumR / count : 0;
      const g = count > 0 ? sumG / count : 0;
      const b = count > 0 ? sumB / count : 0;
      const luma = count > 0 ? sumL / count : 0;
      const variance = count > 0 ? Math.max(0, sumL2 / count - luma * luma) : 0;
      const stdDev = Math.sqrt(variance);

      signatures.push({ square, luma, stdDev, r, g, b });
    }
  }

  return signatures;
}

/**
 * Detects whether a hand or rapid camera shake is occurring over the board.
 */
export function computeFrameMotion(
  prevGray: Uint8Array,
  currGray: Uint8Array,
  bounds: BoardBounds,
  frameWidth: number
): number {
  let diffSum = 0;
  let samples = 0;
  const xEnd = Math.min(frameWidth, Math.floor(bounds.x + bounds.width));
  const yEnd = Math.floor(bounds.y + bounds.height);

  // Stride by 2 pixels to cut CPU load by 75% on phones
  for (let y = Math.max(0, Math.floor(bounds.y)); y < yEnd; y += 2) {
    const rowOffset = y * frameWidth;
    for (let x = Math.max(0, Math.floor(bounds.x)); x < xEnd; x += 2) {
      const idx = rowOffset + x;
      if (idx < prevGray.length && idx < currGray.length) {
        diffSum += Math.abs(prevGray[idx] - currGray[idx]);
        samples++;
      }
    }
  }

  return samples > 0 ? diffSum / samples : 0;
}

export function computeSquareDiffMap(
  baseline: SquareSignature[],
  current: SquareSignature[]
): Map<string, number> {
  const diffMap = new Map<string, number>();
  const baseBySq = new Map(baseline.map((s) => [s.square, s]));

  for (const curr of current) {
    const base = baseBySq.get(curr.square);
    if (!base) continue;
    // Combine luma delta, chromatic distance, and inner-square texture stdDev delta
    // (critical for white pieces on light squares or dark pieces on dark squares)
    const dL = Math.abs(curr.luma - base.luma);
    const dStd = Math.abs(curr.stdDev - base.stdDev);
    const dRgb =
      (Math.abs(curr.r - base.r) + Math.abs(curr.g - base.g) + Math.abs(curr.b - base.b)) / 3;
    diffMap.set(curr.square, dL * 0.45 + dRgb * 0.25 + dStd * 0.9);
  }
  return diffMap;
}

/**
 * Matches visual differences across the 64 squares against all legal chess moves.
 * Returns the highest-confidence legal move if the signal clearly exceeds background noise.
 */
export function matchLegalMoveFromChanges(
  baseline: SquareSignature[],
  current: SquareSignature[],
  legalMoves: LegalMoveSignature[],
  minSquareDelta = 15
): MoveDetectionCandidate | null {
  if (legalMoves.length === 0) return null;

  const diffMap = computeSquareDiffMap(baseline, current);
  const allDeltas = Array.from(diffMap.values());
  const maxDelta = Math.max(0, ...allDeltas);

  if (maxDelta < minSquareDelta) {
    return null;
  }

  const totalBoardChange = allDeltas.reduce((acc, v) => acc + v, 0);

  let best: MoveDetectionCandidate | null = null;
  let secondBestScore = 0;

  for (const move of legalMoves) {
    let affectedSum = 0;
    let minAffected = Infinity;

    for (const sq of move.affectedSquares) {
      const d = diffMap.get(sq) ?? 0;
      affectedSum += d;
      if (d < minAffected) minAffected = d;
    }

    // Both/all affected squares must exhibit real visual change
    if (minAffected < minSquareDelta * 0.65) {
      continue;
    }

    const avgAffected = affectedSum / move.affectedSquares.length;
    const backgroundNoise = Math.max(1, totalBoardChange - affectedSum);
    // Higher score when affected squares carry most of the board's visual delta
    const concentration = affectedSum / (affectedSum + backgroundNoise * 0.85);
    const score = avgAffected * concentration;

    if (!best || score > best.score) {
      if (best) secondBestScore = best.score;
      best = {
        from: move.from,
        to: move.to,
        san: move.san,
        promotion: move.promotion,
        score,
      };
    } else if (score > secondBestScore) {
      secondBestScore = score;
    }
  }

  if (!best) return null;
  // Ensure clear margin over noise / ambiguous alternative moves
  if (best.score < minSquareDelta * 0.75) return null;
  if (secondBestScore > 0 && best.score < secondBestScore * 1.08) {
    return null;
  }

  return best;
}
