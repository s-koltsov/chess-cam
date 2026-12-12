export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type PowerProfile = 'eco' | 'balanced' | 'precision';

export type CameraSourceMode = 'hardware' | 'simulator';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface MoveRecord {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  from: string;
  to: string;
  fen: string;
  timestampMs: number;
  confidence?: number;
}

export interface SavedGame {
  id: string;
  userId: string;
  title: string;
  whitePlayer: string;
  blackPlayer: string;
  result: GameResult;
  pgn: string;
  finalFen: string;
  movesCount: number;
  durationSec: number;
  sourceMode: CameraSourceMode;
  createdAt: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface BoardQuad {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
}

export interface BoardBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  quad?: BoardQuad;
}

export interface BoardDetectionResult {
  detected: boolean;
  ready: boolean;
  confidence: number;
  bounds: BoardBounds;
  quad: BoardQuad;
  message: string;
}

export interface SquareSignature {
  square: string;
  luma: number;
  stdDev: number;
  r: number;
  g: number;
  b: number;
}

export interface MoveDetectionCandidate {
  from: string;
  to: string;
  san: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  score: number;
}
