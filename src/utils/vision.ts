import type {
  BoardBounds,
  BoardDetectionResult,
  BoardQuad,
  MoveDetectionCandidate,
  Point2D,
  SquareSignature,
} from '../types/chess';
import { FILES, RANKS, type LegalMoveSignature } from './chessEngine';

export interface HomographyMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  g: number;
  h: number;
}

interface CornerPoint {
  x: number;
  y: number;
  score: number;
}

export function rgbaToGrayscale(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    // Fast integer luminance approximation (saves CPU/battery on mobile)
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return gray;
}

export function rectToQuad(bounds: { x: number; y: number; width: number; height: number }): BoardQuad {
  return {
    tl: { x: bounds.x, y: bounds.y },
    tr: { x: bounds.x + bounds.width, y: bounds.y },
    br: { x: bounds.x + bounds.width, y: bounds.y + bounds.height },
    bl: { x: bounds.x, y: bounds.y + bounds.height },
  };
}

export function quadBoundingBox(quad: BoardQuad): BoardBounds {
  const xs = [quad.tl.x, quad.tr.x, quad.br.x, quad.bl.x];
  const ys = [quad.tl.y, quad.tr.y, quad.br.y, quad.bl.y];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    quad,
  };
}

export function rotateQuad90(quad: BoardQuad, times = 1): BoardQuad {
  const steps = ((times % 4) + 4) % 4;
  let q = {
    tl: { ...quad.tl },
    tr: { ...quad.tr },
    br: { ...quad.br },
    bl: { ...quad.bl },
  };
  for (let i = 0; i < steps; i++) {
    q = {
      tl: q.bl,
      tr: q.tl,
      br: q.tr,
      bl: q.br,
    };
  }
  return q;
}

export function flipQuad180(quad: BoardQuad): BoardQuad {
  return {
    tl: { ...quad.br },
    tr: { ...quad.bl },
    br: { ...quad.tl },
    bl: { ...quad.tr },
  };
}

export function quadArea(quad: BoardQuad): number {
  const pts = [quad.tl, quad.tr, quad.br, quad.bl];
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % 4];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(sum) * 0.5;
}

export function isConvexQuad(quad: BoardQuad, minArea = 1800): boolean {
  const pts = [quad.tl, quad.tr, quad.br, quad.bl];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-3) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  // Ensure side lengths and aspect ratios stay physically plausible for a chessboard
  const edges: number[] = [];
  for (let i = 0; i < 4; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % 4];
    edges.push(Math.hypot(p2.x - p1.x, p2.y - p1.y));
  }
  const minEdge = Math.min(...edges);
  const maxEdge = Math.max(...edges);
  if (minEdge < 36 || maxEdge / minEdge > 3.2) return false;
  return quadArea(quad) >= minArea;
}

/**
 * Closed-form projective homography mapping unit square [0,1]x[0,1] -> [tl, tr, br, bl].
 */
export function computeUnitSquareHomography(quad: BoardQuad): HomographyMatrix | null {
  const x0 = quad.tl.x;
  const y0 = quad.tl.y;
  const x1 = quad.tr.x;
  const y1 = quad.tr.y;
  const x2 = quad.br.x;
  const y2 = quad.br.y;
  const x3 = quad.bl.x;
  const y3 = quad.bl.y;

  const dx1 = x1 - x2;
  const dy1 = y1 - y2;
  const dx2 = x3 - x2;
  const dy2 = y3 - y2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;

  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-6) return null;

  let g = 0;
  let h = 0;
  if (Math.abs(dx3) > 1e-5 || Math.abs(dy3) > 1e-5) {
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
  }

  return {
    a: x1 - x0 + g * x1,
    b: x3 - x0 + h * x3,
    c: x0,
    d: y1 - y0 + g * y1,
    e: y3 - y0 + h * y3,
    f: y0,
    g,
    h,
  };
}

export function projectUnitPoint(hm: HomographyMatrix, u: number, v: number): Point2D {
  const w = hm.g * u + hm.h * v + 1;
  if (Math.abs(w) < 1e-6) {
    return { x: hm.c, y: hm.f };
  }
  return {
    x: (hm.a * u + hm.b * v + hm.c) / w,
    y: (hm.d * u + hm.e * v + hm.f) / w,
  };
}

function solveLinear8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Fits an 8-DOF projective homography from normalized grid coordinates (u,v in 0..8)
 * to pixel coordinates (x,y) using least-squares normal equations.
 */
function fitHomographyFromGridPairs(
  pairs: Array<{ u: number; v: number; x: number; y: number }>,
  frameWidth: number,
  frameHeight: number
): HomographyMatrix | null {
  if (pairs.length < 4) return null;

  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);

  const accumEq = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * rhs;
      for (let j = i; j < 8; j++) {
        AtA[i][j] += row[i] * row[j];
      }
    }
  };

  for (const p of pairs) {
    const u = p.u / 8;
    const v = p.v / 8;
    const x = p.x / frameWidth;
    const y = p.y / frameHeight;
    accumEq([u, v, 1, 0, 0, 0, -u * x, -v * x], x);
    accumEq([0, 0, 0, u, v, 1, -u * y, -v * y], y);
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < i; j++) {
      AtA[i][j] = AtA[j][i];
    }
  }

  const sol = solveLinear8x8(AtA, Atb);
  if (!sol) return null;

  return {
    a: sol[0] * frameWidth,
    b: sol[1] * frameWidth,
    c: sol[2] * frameWidth,
    d: sol[3] * frameHeight,
    e: sol[4] * frameHeight,
    f: sol[5] * frameHeight,
    g: sol[6],
    h: sol[7],
  };
}

function projectGridUnit(hm: HomographyMatrix, gridCol: number, gridRow: number): Point2D {
  return projectUnitPoint(hm, gridCol / 8, gridRow / 8);
}

const CIRCLE_OFFSETS_R4: Array<[number, number]> = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  return [Math.round(Math.cos(a) * 4), Math.round(Math.sin(a) * 4)];
});

const CIRCLE_OFFSETS_R6: Array<[number, number]> = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  return [Math.round(Math.cos(a) * 6), Math.round(Math.sin(a) * 6)];
});

/**
 * Detects rotation- and perspective-invariant checkerboard X-corners (saddle points)
 * using ChESS-style 16-point ring subtraction/summation + non-maxima suppression.
 */
function findCheckerboardCorners(gray: Uint8Array, width: number, height: number): CornerPoint[] {
  const respMap = new Float32Array(width * height);
  const ring = new Int32Array(16);
  const margin = 7;

  const evalCircle = (x: number, y: number, offsets: Array<[number, number]>): number => {
    const center = gray[y * width + x];
    let ringSum = 0;
    for (let i = 0; i < 16; i++) {
      const val = gray[(y + offsets[i][1]) * width + (x + offsets[i][0])];
      ring[i] = val;
      ringSum += val;
    }

    let sr = 0;
    for (let i = 0; i < 4; i++) {
      sr += Math.abs(ring[i] + ring[i + 8] - ring[i + 4] - ring[i + 12]);
    }
    let dr = 0;
    for (let i = 0; i < 8; i++) {
      dr += Math.abs(ring[i] - ring[i + 8]);
    }
    const ringMean = ringSum / 16;
    return sr - dr * 0.85 - Math.abs(ringMean - center) * 6;
  };

  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      const s4 = evalCircle(x, y, CIRCLE_OFFSETS_R4);
      const s6 = evalCircle(x, y, CIRCLE_OFFSETS_R6);
      const best = Math.max(s4, s6);
      if (best > 85) {
        respMap[y * width + x] = best;
      }
    }
  }

  // 7x7 Non-Maximum Suppression with tie-breaking (eliminates plateau duplicates)
  const peaks: CornerPoint[] = [];
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      const val = respMap[y * width + x];
      if (val <= 85) continue;

      let isMax = true;
      for (let dy = -3; dy <= 3 && isMax; dy++) {
        const ro = (y + dy) * width;
        for (let dx = -3; dx <= 3; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nv = respMap[ro + x + dx];
          if (nv > val || (nv === val && (dy < 0 || (dy === 0 && dx < 0)))) {
            isMax = false;
            break;
          }
        }
      }

      if (isMax) {
        peaks.push({ x, y, score: val });
      }
    }
  }

  peaks.sort((a, b) => b.score - a.score);
  return peaks.slice(0, 75);
}

function sampleGrayBilinear(gray: Uint8Array, width: number, height: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(width - 1.001, x));
  const cy = Math.max(0, Math.min(height - 1.001, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const i00 = y0 * width + x0;
  const v00 = gray[i00];
  const v10 = gray[i00 + 1];
  const v01 = gray[i00 + width];
  const v11 = gray[i00 + width + 1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

/**
 * Checks whether the line segment between two corners lies on a light/dark square boundary
 * (consistent contrast sign on opposite sides), rejecting diagonal cross-square connections.
 */
function hasGridEdgeContrast(
  gray: Uint8Array,
  width: number,
  height: number,
  p1: Point2D,
  p2: Point2D,
  minContrast = 12
): boolean {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 7 || len > 46) return false;

  const nx = -dy / len;
  const ny = dx / len;
  const offset = Math.max(2.2, Math.min(5, len * 0.26));

  let signedSum = 0;
  let consistent = 0;
  for (const t of [0.32, 0.5, 0.68]) {
    const mx = p1.x + dx * t;
    const my = p1.y + dy * t;
    const a = sampleGrayBilinear(gray, width, height, mx + nx * offset, my + ny * offset);
    const b = sampleGrayBilinear(gray, width, height, mx - nx * offset, my - ny * offset);
    const diff = a - b;
    signedSum += diff;
    if (Math.abs(diff) > minContrast) consistent++;
  }

  return consistent >= 2 && Math.abs(signedSum) > minContrast * 2.4;
}

/**
 * Traces connected 2D projective corner lattices from strong ChESS corner pairs and
 * generates full 8x8 perspective quadrilateral candidates.
 */
function generateQuadCandidatesFromCorners(
  gray: Uint8Array,
  width: number,
  height: number,
  corners: CornerPoint[]
): BoardQuad[] {
  if (corners.length < 9) return [];

  const maxInspect = corners.length;
  const edgeNeighbors: Array<Array<{ idx: number; dx: number; dy: number; len: number }>> =
    Array.from({ length: corners.length }, () => []);

  for (let i = 0; i < maxInspect; i++) {
    for (let j = i + 1; j < corners.length; j++) {
      const dx = corners[j].x - corners[i].x;
      const dy = corners[j].y - corners[i].y;
      const len = Math.hypot(dx, dy);
      if (len < 8 || len > 44) continue;
      if (hasGridEdgeContrast(gray, width, height, corners[i], corners[j], 12)) {
        edgeNeighbors[i].push({ idx: j, dx, dy, len });
        edgeNeighbors[j].push({ idx: i, dx: -dx, dy: -dy, len });
      }
    }
    edgeNeighbors[i].sort((a, b) => a.len - b.len);
  }

  // Rank seed corners by X-corner symmetry (collinear opposite edge pairs) so clean
  // interior grid intersections are explored before sharp piece-rim artifacts.
  const seedOrder = Array.from({ length: corners.length }, (_, idx) => {
    const nbrs = edgeNeighbors[idx];
    let oppositePairs = 0;
    const limit = Math.min(8, nbrs.length);
    for (let p = 0; p < limit; p++) {
      for (let q = p + 1; q < limit; q++) {
        const lenRatio = nbrs[p].len / nbrs[q].len;
        if (lenRatio < 0.6 || lenRatio > 1.66) continue;
        const cos =
          (nbrs[p].dx * nbrs[q].dx + nbrs[p].dy * nbrs[q].dy) / (nbrs[p].len * nbrs[q].len);
        if (cos < -0.78) {
          oppositePairs++;
        }
      }
    }
    return {
      idx,
      priority: Math.min(oppositePairs, 3) * 2000 + corners[idx].score,
    };
  });
  seedOrder.sort((a, b) => b.priority - a.priority);

  interface ValidLattice {
    nodes: Array<{ u: number; v: number; cornerIdx: number; pt: Point2D }>;
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    size: number;
    error: number;
  }

  const validLattices: ValidLattice[] = [];
  const coveredByCleanLattice = new Set<number>();
  const triedSeeds = new Set<string>();
  let traceCount = 0;

  for (
    let s = 0;
    s < seedOrder.length && traceCount < 140 && validLattices.length < 18;
    s++
  ) {
    const i = seedOrder[s].idx;
    if (coveredByCleanLattice.has(i)) continue;
    const nbrs = edgeNeighbors[i];
    if (nbrs.length < 2) continue;

    for (
      let a = 0;
      a < Math.min(4, nbrs.length) && traceCount < 140 && validLattices.length < 18;
      a++
    ) {
      for (
        let b = a + 1;
        b < Math.min(5, nbrs.length) && traceCount < 140 && validLattices.length < 18;
        b++
      ) {
        const na = nbrs[a];
        const nb = nbrs[b];
        const ratio = na.len / nb.len;
        if (ratio < 0.45 || ratio > 2.2) continue;

        const cross = na.dx * nb.dy - na.dy * nb.dx;
        const cosAngle = (na.dx * nb.dx + na.dy * nb.dy) / (na.len * nb.len);
        // Require non-collinear perspective grid axes (~40 deg to ~140 deg)
        if (Math.abs(cosAngle) > 0.76 || Math.abs(cross) < 10) continue;

        const uFirst = cross > 0;
        const uVec = uFirst ? { x: na.dx, y: na.dy } : { x: nb.dx, y: nb.dy };
        const vVec = uFirst ? { x: nb.dx, y: nb.dy } : { x: na.dx, y: na.dy };
        const uIdx = uFirst ? na.idx : nb.idx;
        const vIdx = uFirst ? nb.idx : na.idx;

        const seedKey = `${i}:${Math.min(uIdx, vIdx)}:${Math.max(uIdx, vIdx)}`;
        if (triedSeeds.has(seedKey)) continue;
        triedSeeds.add(seedKey);
        traceCount++;

        // BFS trace the local 2D lattice starting at corners[i] = (0,0)
        const gridMap = new Map<string, { u: number; v: number; cornerIdx: number; pt: Point2D }>();
        const usedCorners = new Set<number>([i, uIdx, vIdx]);
        const queue: Array<{ u: number; v: number }> = [];

        gridMap.set('0,0', { u: 0, v: 0, cornerIdx: i, pt: corners[i] });
        gridMap.set('1,0', { u: 1, v: 0, cornerIdx: uIdx, pt: corners[uIdx] });
        gridMap.set('0,1', { u: 0, v: 1, cornerIdx: vIdx, pt: corners[vIdx] });
        queue.push({ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 0, v: 1 });

        const dirs: Array<[number, number]> = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];

        while (queue.length > 0 && gridMap.size < 49) {
          const curr = queue.shift()!;
          const currNode = gridMap.get(`${curr.u},${curr.v}`)!;

          for (const [du, dv] of dirs) {
            const nu = curr.u + du;
            const nv = curr.v + dv;
            if (Math.abs(nu) > 7 || Math.abs(nv) > 7) continue;
            const key = `${nu},${nv}`;
            if (gridMap.has(key)) continue;

            // Predict next corner position using local perspective extrapolation if available
            const prevNode = gridMap.get(`${curr.u - du},${curr.v - dv}`);
            const orthA = gridMap.get(`${curr.u + dv},${curr.v - du}`);
            const orthNeighbor = gridMap.get(`${nu + dv},${nv - du}`);

            let predX: number;
            let predY: number;
            let stepLen: number;

            if (prevNode) {
              const stepX = currNode.pt.x - prevNode.pt.x;
              const stepY = currNode.pt.y - prevNode.pt.y;
              predX = currNode.pt.x + stepX;
              predY = currNode.pt.y + stepY;
              stepLen = Math.hypot(stepX, stepY);
            } else if (orthA && orthNeighbor) {
              const stepX = orthNeighbor.pt.x - orthA.pt.x;
              const stepY = orthNeighbor.pt.y - orthA.pt.y;
              predX = currNode.pt.x + stepX;
              predY = currNode.pt.y + stepY;
              stepLen = Math.hypot(stepX, stepY);
            } else {
              const stepX = du * uVec.x + dv * vVec.x;
              const stepY = du * uVec.y + dv * vVec.y;
              predX = currNode.pt.x + stepX;
              predY = currNode.pt.y + stepY;
              stepLen = Math.hypot(stepX, stepY);
            }

            const snapRadius = Math.max(5, stepLen * 0.36);
            let bestCorner = -1;
            let bestDist = snapRadius;

            for (let k = 0; k < corners.length; k++) {
              if (usedCorners.has(k)) continue;
              const d = Math.hypot(corners[k].x - predX, corners[k].y - predY);
              if (d < bestDist) {
                bestDist = d;
                bestCorner = k;
              }
            }

            if (
              bestCorner >= 0 &&
              hasGridEdgeContrast(gray, width, height, currNode.pt, corners[bestCorner], 10)
            ) {
              usedCorners.add(bestCorner);
              gridMap.set(key, { u: nu, v: nv, cornerIdx: bestCorner, pt: corners[bestCorner] });
              queue.push({ u: nu, v: nv });
            }
          }
        }

        if (gridMap.size < 9) continue;

        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        const nodes = Array.from(gridMap.values());
        for (const n of nodes) {
          if (n.u < minU) minU = n.u;
          if (n.u > maxU) maxU = n.u;
          if (n.v < minV) minV = n.v;
          if (n.v > maxV) maxV = n.v;
        }

        const spanU = maxU - minU;
        const spanV = maxV - minV;
        if (spanU < 2 || spanV < 2 || spanU > 8 || spanV > 8) continue;

        // Verify geometric projectivity via homography reprojection error
        const basePairs = nodes.map((n) => ({
          u: n.u - minU,
          v: n.v - minV,
          x: n.pt.x,
          y: n.pt.y,
        }));
        const baseHm = fitHomographyFromGridPairs(basePairs, width, height);
        if (!baseHm) continue;

        let errSum = 0;
        for (const p of basePairs) {
          const proj = projectGridUnit(baseHm, p.u, p.v);
          errSum += Math.hypot(proj.x - p.x, proj.y - p.y);
        }
        const meanErr = errSum / basePairs.length;
        if (meanErr > 2.8) continue;

        validLattices.push({
          nodes,
          minU,
          maxU,
          minV,
          maxV,
          size: gridMap.size,
          error: meanErr,
        });

        if (gridMap.size >= 16 && meanErr < 2.2) {
          for (const n of nodes) {
            coveredByCleanLattice.add(n.cornerIdx);
          }
        }
      }
    }
  }

  validLattices.sort((a, b) => b.size - a.size || a.error - b.error);

  const quads: BoardQuad[] = [];
  const seenKeys = new Set<string>();

  for (const lat of validLattices.slice(0, 10)) {
    const spanU = lat.maxU - lat.minU;
    const spanV = lat.maxV - lat.minV;

    // Try all plausible shifts so the detected sub-lattice aligns inside the 8x8 board [0..8]x[0..8]
    for (let padLeft = 0; padLeft <= 8 - spanU; padLeft++) {
      for (let padTop = 0; padTop <= 8 - spanV; padTop++) {
        const pairs = lat.nodes.map((n) => ({
          u: n.u - lat.minU + padLeft,
          v: n.v - lat.minV + padTop,
          x: n.pt.x,
          y: n.pt.y,
        }));

        const hm = fitHomographyFromGridPairs(pairs, width, height);
        if (!hm) continue;

        const quad: BoardQuad = {
          tl: projectGridUnit(hm, 0, 0),
          tr: projectGridUnit(hm, 8, 0),
          br: projectGridUnit(hm, 8, 8),
          bl: projectGridUnit(hm, 0, 8),
        };

        const padMargin = 18;
        const pts = [quad.tl, quad.tr, quad.br, quad.bl];
        const insideFrame = pts.every(
          (p) =>
            p.x >= -padMargin &&
            p.x <= width + padMargin &&
            p.y >= -padMargin &&
            p.y <= height + padMargin
        );
        if (!insideFrame || !isConvexQuad(quad, 1800)) continue;

        const dedupeKey = pts.map((p) => `${Math.round(p.x / 3)},${Math.round(p.y / 3)}`).join('|');
        if (!seenKeys.has(dedupeKey)) {
          seenKeys.add(dedupeKey);
          quads.push(quad);
        }
      }
    }
  }

  return quads;
}

/**
 * Generates rotated and axis-aligned coarse fallback proposals for flat, low-contrast,
 * or synthetic camera views where ChESS corners alone are sparse.
 */
function generateCoarseQuadProposals(width: number, height: number): BoardQuad[] {
  const minDim = Math.min(width, height);
  const proposals: BoardQuad[] = [];
  const scales = [0.88, 0.8, 0.72, 0.64];
  const offsets = [-0.06, 0, 0.06];
  const angles = [0, -0.35, 0.35];

  for (const angle of angles) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const activeOffsets = angle === 0 ? offsets : [0];
    const activeScales = angle === 0 ? scales : [0.76, 0.66];

    for (const scale of activeScales) {
      const half = (minDim * scale) / 2;
      for (const ox of activeOffsets) {
        for (const oy of activeOffsets) {
          const cx = width * (0.5 + ox);
          const cy = height * (0.5 + oy);
          const rotatePt = (lx: number, ly: number): Point2D => ({
            x: cx + lx * cos - ly * sin,
            y: cy + lx * sin + ly * cos,
          });
          const quad: BoardQuad = {
            tl: rotatePt(-half, -half),
            tr: rotatePt(half, -half),
            br: rotatePt(half, half),
            bl: rotatePt(-half, half),
          };
          if (isConvexQuad(quad, 1800)) {
            proposals.push(quad);
          }
        }
      }
    }
  }
  return proposals;
}

/**
 * Scores how accurately a 4-corner perspective quadrilateral fits an 8x8 chessboard.
 * Works regardless of rotation, side-angle perspective foreshortening, or piece placement.
 */
export function scoreCheckerboardQuad(
  gray: Uint8Array,
  frameWidth: number,
  frameHeight: number,
  quad: BoardQuad
): number {
  if (!isConvexQuad(quad, 1800)) return 0;

  // Keep corners inside reasonable bounds of the frame
  for (const p of [quad.tl, quad.tr, quad.br, quad.bl]) {
    if (p.x < -16 || p.x > frameWidth + 16 || p.y < -16 || p.y > frameHeight + 16) {
      return 0;
    }
  }

  const hm = computeUnitSquareHomography(quad);
  if (!hm) return 0;

  const means = new Float32Array(64);
  const squareMads: number[] = [];

  // 1. Sample 4 inner corners (unobstructed by centered pieces) for square color parity,
  // plus 3x3 center samples for empty-square uniformity.
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cornerSamples: number[] = [];
      for (const vo of [0.18, 0.82]) {
        const v = (r + vo) / 8;
        for (const uo of [0.18, 0.82]) {
          const u = (c + uo) / 8;
          const pt = projectUnitPoint(hm, u, v);
          if (pt.x < 0 || pt.x >= frameWidth - 1 || pt.y < 0 || pt.y >= frameHeight - 1) {
            return 0;
          }
          cornerSamples.push(sampleGrayBilinear(gray, frameWidth, frameHeight, pt.x, pt.y));
        }
      }
      cornerSamples.sort((a, b) => a - b);
      // Average middle two corners (trimmed mean rejects any partial piece shadow on one corner)
      means[r * 8 + c] = (cornerSamples[1] + cornerSamples[2]) * 0.5;

      let sum = 0;
      const samples: number[] = [];
      for (const vo of [0.32, 0.5, 0.68]) {
        const v = (r + vo) / 8;
        for (const uo of [0.32, 0.5, 0.68]) {
          const u = (c + uo) / 8;
          const pt = projectUnitPoint(hm, u, v);
          if (pt.x < 0 || pt.x >= frameWidth - 1 || pt.y < 0 || pt.y >= frameHeight - 1) {
            return 0;
          }
          const lum = sampleGrayBilinear(gray, frameWidth, frameHeight, pt.x, pt.y);
          samples.push(lum);
          sum += lum;
        }
      }
      const mean = sum / samples.length;
      let mad = 0;
      for (let k = 0; k < samples.length; k++) {
        mad += Math.abs(samples[k] - mean);
      }
      squareMads.push(mad / samples.length);
    }
  }

  // Cleanest 32 squares (typically empty middle squares regardless of camera orientation!)
  const sortedMads = [...squareMads].sort((a, b) => a - b);
  let cleanMadSum = 0;
  for (let i = 0; i < 32; i++) cleanMadSum += sortedMads[i];
  const avgCleanMad = cleanMadSum / 32;
  const uniformityScore = Math.max(0, Math.min(1, 1 - avgCleanMad / 32));

  // 2. Signed alternating square parity & 4-edge integrity
  let evenSum = 0;
  let oddSum = 0;
  const evenLumas: number[] = [];
  const oddLumas: number[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const val = means[r * 8 + c];
      if ((r + c) % 2 === 0) {
        evenSum += val;
        evenLumas.push(val);
      } else {
        oddSum += val;
        oddLumas.push(val);
      }
    }
  }
  const paritySign = evenSum >= oddSum ? 1 : -1;

  let parityMatches = 0;
  let totalPairs = 0;
  let contrastSum = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const idx = r * 8 + c;
      const expectedDir = paritySign * ((r + c) % 2 === 0 ? 1 : -1);
      const wSelf = Math.max(0.6, 1.35 - squareMads[idx] / 30);

      if (c < 7) {
        const sdiff = expectedDir * (means[idx] - means[idx + 1]);
        totalPairs += wSelf;
        if (sdiff > 12) {
          parityMatches += wSelf;
          contrastSum += Math.min(sdiff, 95) * wSelf;
        }
      }
      if (r < 7) {
        const sdiff = expectedDir * (means[idx] - means[idx + 8]);
        totalPairs += wSelf;
        if (sdiff > 12) {
          parityMatches += wSelf;
          contrastSum += Math.min(sdiff, 95) * wSelf;
        }
      }
    }
  }

  evenLumas.sort((a, b) => a - b);
  oddLumas.sort((a, b) => a - b);
  const parityGap = Math.abs(evenLumas[16] - oddLumas[16]);
  const parityGapScore = Math.min(1, parityGap / 55);

  // 3. Perspective-warped seam-to-center gradient contrast
  const segmentRatios: number[] = [];
  const sampleEdgeGrad = (u: number, v: number, du: number, dv: number): number => {
    const pPlus = projectUnitPoint(hm, u + du, v + dv);
    const pMinus = projectUnitPoint(hm, u - du, v - dv);
    const lPlus = sampleGrayBilinear(gray, frameWidth, frameHeight, pPlus.x, pPlus.y);
    const lMinus = sampleGrayBilinear(gray, frameWidth, frameHeight, pMinus.x, pMinus.y);
    return Math.abs(lPlus - lMinus);
  };

  for (let k = 1; k <= 7; k++) {
    const uSeam = k / 8;
    const uCenter = (k - 0.5) / 8;
    for (let r = 0; r < 8; r++) {
      let seamG = 0;
      let centerG = 0;
      for (const vo of [0.3, 0.5, 0.7]) {
        const v = (r + vo) / 8;
        seamG += sampleEdgeGrad(uSeam, v, 0.014, 0);
        centerG += sampleEdgeGrad(uCenter, v, 0.014, 0);
      }
      segmentRatios.push((seamG - centerG) / (seamG + centerG + 14));
    }

    const vSeam = k / 8;
    const vCenter = (k - 0.5) / 8;
    for (let c = 0; c < 8; c++) {
      let seamG = 0;
      let centerG = 0;
      for (const uo of [0.3, 0.5, 0.7]) {
        const u = (c + uo) / 8;
        seamG += sampleEdgeGrad(u, vSeam, 0, 0.014);
        centerG += sampleEdgeGrad(u, vCenter, 0, 0.014);
      }
      segmentRatios.push((seamG - centerG) / (seamG + centerG + 14));
    }
  }

  // Keep top 90% of internal seam segments so isolated piece shadows don't dilute alignment while penalizing edge drift
  segmentRatios.sort((a, b) => b - a);
  const topSegCount = Math.floor(segmentRatios.length * 0.9);
  let seamSum = 0;
  for (let i = 0; i < topSegCount; i++) {
    seamSum += Math.max(0, segmentRatios[i]);
  }
  const gridAlignmentScore = topSegCount > 0 ? seamSum / topSegCount : 0;

  // 4. Outer boundary framing along all 4 warped edges of the quad (with signed parity inside)
  const edgeInsideMatch = [0, 0, 0, 0];
  const edgeInsideTotal = [0, 0, 0, 0];
  let outsideNonAltMatch = 0;
  let outsideChecks = 0;

  const samplePointSafe = (u: number, v: number): number | null => {
    const p = projectUnitPoint(hm, u, v);
    if (p.x < 1 || p.x >= frameWidth - 2 || p.y < 1 || p.y >= frameHeight - 2) return null;
    return sampleGrayBilinear(gray, frameWidth, frameHeight, p.x, p.y);
  };

  for (let k = 0; k < 7; k++) {
    const s1 = (k + 0.28) / 8;
    const s2 = (k + 1.28) / 8;

    // Edge 0: Left (c=0, r=k vs k+1)
    const lInA = samplePointSafe(0.014, s1);
    const lInB = samplePointSafe(0.014, s2);
    if (lInA !== null && lInB !== null) {
      edgeInsideTotal[0]++;
      const dir = paritySign * (k % 2 === 0 ? 1 : -1);
      if (dir * (lInA - lInB) > 12) edgeInsideMatch[0]++;
    }
    // Edge 1: Right (c=7, r=k vs k+1)
    const rInA = samplePointSafe(0.986, s1);
    const rInB = samplePointSafe(0.986, s2);
    if (rInA !== null && rInB !== null) {
      edgeInsideTotal[1]++;
      const dir = paritySign * ((k + 7) % 2 === 0 ? 1 : -1);
      if (dir * (rInA - rInB) > 12) edgeInsideMatch[1]++;
    }
    // Edge 2: Top (r=0, c=k vs k+1)
    const tInA = samplePointSafe(s1, 0.014);
    const tInB = samplePointSafe(s2, 0.014);
    if (tInA !== null && tInB !== null) {
      edgeInsideTotal[2]++;
      const dir = paritySign * (k % 2 === 0 ? 1 : -1);
      if (dir * (tInA - tInB) > 12) edgeInsideMatch[2]++;
    }
    // Edge 3: Bottom (r=7, c=k vs k+1)
    const bInA = samplePointSafe(s1, 0.986);
    const bInB = samplePointSafe(s2, 0.986);
    if (bInA !== null && bInB !== null) {
      edgeInsideTotal[3]++;
      const dir = paritySign * ((k + 7) % 2 === 0 ? 1 : -1);
      if (dir * (bInA - bInB) > 12) edgeInsideMatch[3]++;
    }

    for (const [uA, vA, uB, vB] of [
      [-0.022, s1, -0.022, s2],
      [1.022, s1, 1.022, s2],
      [s1, -0.022, s2, -0.022],
      [s1, 1.022, s2, 1.022],
    ]) {
      const oA = samplePointSafe(uA, vA);
      const oB = samplePointSafe(uB, vB);
      if (oA !== null && oB !== null) {
        outsideChecks++;
        if (Math.abs(oA - oB) < 16) outsideNonAltMatch++;
      }
    }
  }

  let insideMatches = 0;
  let insideChecks = 0;
  let minSideRatio = 1;
  for (let i = 0; i < 4; i++) {
    insideMatches += edgeInsideMatch[i];
    insideChecks += edgeInsideTotal[i];
    if (edgeInsideTotal[i] > 0) {
      minSideRatio = Math.min(minSideRatio, edgeInsideMatch[i] / edgeInsideTotal[i]);
    }
  }

  if (totalPairs === 0) return 0;

  const edgeRatio = parityMatches / totalPairs;
  const meanContrast = contrastSum / totalPairs;
  const contrastFactor = Math.min(1, meanContrast / 36);
  const insideBorderRatio = insideChecks > 0 ? insideMatches / insideChecks : 0.5;
  const outsideBorderRatio = outsideChecks > 0 ? outsideNonAltMatch / outsideChecks : 0.5;
  const framingRatio = insideBorderRatio * 0.45 + minSideRatio * 0.3 + outsideBorderRatio * 0.25;

  return Math.max(
    0,
    Math.min(
      1,
      edgeRatio * 0.22 +
        parityGapScore * 0.12 +
        gridAlignmentScore * 0.3 +
        uniformityScore * 0.14 +
        framingRatio * 0.16 +
        contrastFactor * 0.06
    )
  );
}

/**
 * Keeps legacy axis-aligned test callers working while delegating to quad scoring.
 */
export function scoreCheckerboardRegion(
  gray: Uint8Array,
  frameWidth: number,
  frameHeight: number,
  bounds: BoardBounds
): number {
  return scoreCheckerboardQuad(
    gray,
    frameWidth,
    frameHeight,
    bounds.quad ?? rectToQuad(bounds)
  );
}

/**
 * Automatically rotates a detected 4-corner quad into canonical orientation:
 * Black back-rank along top (tl -> tr), White back-rank along bottom (bl -> br).
 */
export function autoOrientQuad(
  gray: Uint8Array,
  frameWidth: number,
  frameHeight: number,
  quad: BoardQuad,
  rgba?: Uint8ClampedArray
): BoardQuad {
  const hm = computeUnitSquareHomography(quad);
  if (!hm) return quad;

  const sideStats = (rows: number[], cols: number[]) => {
    let stdSum = 0;
    let lumaSum = 0;
    let warmSum = 0;
    let count = 0;
    for (const r of rows) {
      for (const c of cols) {
        let sum = 0;
        let sum2 = 0;
        let wSum = 0;
        let n = 0;
        for (const vo of [0.28, 0.5, 0.72]) {
          for (const uo of [0.28, 0.5, 0.72]) {
            const pt = projectUnitPoint(hm, (c + uo) / 8, (r + vo) / 8);
            if (pt.x >= 0 && pt.x < frameWidth - 1 && pt.y >= 0 && pt.y < frameHeight - 1) {
              const lum = sampleGrayBilinear(gray, frameWidth, frameHeight, pt.x, pt.y);
              sum += lum;
              sum2 += lum * lum;
              if (rgba) {
                const ix = Math.round(pt.x);
                const iy = Math.round(pt.y);
                const idx = (iy * frameWidth + ix) * 4;
                wSum += rgba[idx] - rgba[idx + 2];
              }
              n++;
            }
          }
        }
        if (n > 0) {
          const mean = sum / n;
          stdSum += Math.sqrt(Math.max(0, sum2 / n - mean * mean));
          lumaSum += mean;
          warmSum += wSum / n;
          count++;
        }
      }
    }
    const avgLuma = count > 0 ? lumaSum / count : 0;
    const avgWarm = count > 0 ? warmSum / count : 0;
    return {
      avgStd: count > 0 ? stdSum / count : 0,
      avgLuma,
      // Combines brightness with warm-wood tone (distinguishes tan White pieces from dark Black pieces under side shadows)
      whiteScore: avgLuma + (rgba ? avgWarm * 1.5 : 0),
    };
  };

  const topStats = sideStats([0, 1], [0, 1, 2, 3, 4, 5, 6, 7]);
  const botStats = sideStats([6, 7], [0, 1, 2, 3, 4, 5, 6, 7]);
  const leftStats = sideStats([0, 1, 2, 3, 4, 5, 6, 7], [0, 1]);
  const rightStats = sideStats([0, 1, 2, 3, 4, 5, 6, 7], [6, 7]);
  const midRowStats = sideStats([3, 4], [2, 3, 4, 5]);

  const rowPieceDensity = topStats.avgStd + botStats.avgStd - 2 * midRowStats.avgStd;
  const colPieceDensity = leftStats.avgStd + rightStats.avgStd - 2 * midRowStats.avgStd;

  // If pieces clearly sit on left/right rather than top/bottom, rotate 90 degrees first
  if (colPieceDensity > rowPieceDensity + 4) {
    if (leftStats.whiteScore > rightStats.whiteScore + 6) {
      return rotateQuad90(quad, 3);
    }
    return rotateQuad90(quad, 1);
  }

  // Pieces are already on top/bottom; ensure White side sits at bottom (bl -> br)
  if (rowPieceDensity > 4 && topStats.whiteScore > botStats.whiteScore + 8) {
    return flipQuad180(quad);
  }

  return quad;
}

/**
 * Automatically detects the 8x8 chessboard perspective trapezoid (4 corners)
 * in a downscaled grayscale frame — supporting overhead, rotated, side, and diagonal views.
 */
export function detectChessboardGrid(
  gray: Uint8Array,
  width: number,
  height: number,
  rgba?: Uint8ClampedArray
): BoardDetectionResult {
  const corners = findCheckerboardCorners(gray, width, height);
  const latticeQuads = generateQuadCandidatesFromCorners(gray, width, height, corners);
  const coarseQuads = generateCoarseQuadProposals(width, height);
  const allCandidates = [...latticeQuads, ...coarseQuads];

  let bestQuad: BoardQuad = rectToQuad({
    x: Math.floor((width - Math.min(width, height) * 0.8) / 2),
    y: Math.floor((height - Math.min(width, height) * 0.8) / 2),
    width: Math.floor(Math.min(width, height) * 0.8),
    height: Math.floor(Math.min(width, height) * 0.8),
  });
  let bestScore = 0;

  for (const cand of allCandidates) {
    const score = scoreCheckerboardQuad(gray, width, height, cand);
    if (score > bestScore) {
      bestScore = score;
      bestQuad = cand;
    }
  }

  // Independent 4-corner hill-climbing refinement to lock cleanly onto perspective edges
  if (bestScore > 0.3) {
    const cornerKeys: Array<keyof BoardQuad> = ['tl', 'tr', 'br', 'bl'];
    for (const step of [4, 2, 1]) {
      let improved = true;
      let iter = 0;
      while (improved && iter < 12) {
        improved = false;
        iter++;
        for (const ck of cornerKeys) {
          for (const [dx, dy] of [
            [-step, 0],
            [step, 0],
            [0, -step],
            [0, step],
          ]) {
            const cand: BoardQuad = {
              tl: { ...bestQuad.tl },
              tr: { ...bestQuad.tr },
              br: { ...bestQuad.br },
              bl: { ...bestQuad.bl },
            };
            cand[ck] = {
              x: bestQuad[ck].x + dx,
              y: bestQuad[ck].y + dy,
            };
            const score = scoreCheckerboardQuad(gray, width, height, cand);
            if (score > bestScore + 0.002) {
              bestScore = score;
              bestQuad = cand;
              improved = true;
            }
          }
        }
      }
    }
  }

  const detected = bestScore >= 0.52;
  const ready = bestScore >= 0.6;
  const orientedQuad = ready ? autoOrientQuad(gray, width, height, bestQuad, rgba) : bestQuad;
  const bounds = quadBoundingBox(orientedQuad);

  return {
    detected,
    ready,
    confidence: Number(bestScore.toFixed(2)),
    bounds,
    quad: orientedQuad,
    message: ready
      ? 'Трапеция доски определена · Приложение готово к записи'
      : detected
      ? 'Доска почти в фокусе · Удерживайте камеру или уточните углы'
      : 'Поиск трапеции доски (4 угла) · Поместите всю доску в кадр',
  };
}

/**
 * Extracts average luma, stdDev, and RGB signatures for all 64 squares using projective
 * homography inside the detected 4-corner trapezoid.
 */
export function extractSquareSignatures(
  rgba: Uint8ClampedArray,
  frameWidth: number,
  bounds: BoardBounds,
  flipped = false
): SquareSignature[] {
  const quad = bounds.quad ?? rectToQuad(bounds);
  const hm = computeUnitSquareHomography(quad);
  const frameHeight = Math.floor(rgba.length / (4 * frameWidth));
  const signatures: SquareSignature[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const fileIdx = flipped ? 7 - col : col;
      const rankIdx = flipped ? 7 - row : row;
      const square = `${FILES[fileIdx]}${RANKS[rankIdx]}`;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;
      let sumL2 = 0;
      let count = 0;

      if (hm) {
        for (const vo of [0.22, 0.4, 0.6, 0.78]) {
          const v = (row + vo) / 8;
          for (const uo of [0.22, 0.4, 0.6, 0.78]) {
            const u = (col + uo) / 8;
            const pt = projectUnitPoint(hm, u, v);
            const ix = Math.max(0, Math.min(frameWidth - 1, Math.round(pt.x)));
            const iy = Math.max(0, Math.min(frameHeight - 1, Math.round(pt.y)));
            const idx = (iy * frameWidth + ix) * 4;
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
 * Detects whether a hand or rapid camera shake is occurring inside the detected trapezoid.
 */
export function computeFrameMotion(
  prevGray: Uint8Array,
  currGray: Uint8Array,
  bounds: BoardBounds,
  frameWidth: number
): number {
  const quad = bounds.quad ?? rectToQuad(bounds);
  const hm = computeUnitSquareHomography(quad);
  const frameHeight = Math.floor(currGray.length / frameWidth);
  let diffSum = 0;
  let samples = 0;

  if (hm) {
    // Uniform grid sampling strictly inside the warped board quad (ignores background motion)
    for (let j = 0; j < 24; j++) {
      const v = (j + 0.5) / 24;
      for (let i = 0; i < 24; i++) {
        const u = (i + 0.5) / 24;
        const pt = projectUnitPoint(hm, u, v);
        const ix = Math.round(pt.x);
        const iy = Math.round(pt.y);
        if (ix >= 0 && ix < frameWidth && iy >= 0 && iy < frameHeight) {
          const idx = iy * frameWidth + ix;
          diffSum += Math.abs(prevGray[idx] - currGray[idx]);
          samples++;
        }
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
