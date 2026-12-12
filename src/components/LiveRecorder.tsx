import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BatteryCharging,
  Camera,
  Check,
  CheckCircle2,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FlipVertical2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Smartphone,
  Video,
} from 'lucide-react';
import { Chess } from 'chess.js';
import { POWER_PROFILES, useBatterySaver } from '../hooks/useBatterySaver';
import { useWakeLock } from '../hooks/useWakeLock';
import type {
  AuthUser,
  BoardBounds,
  BoardQuad,
  CameraSourceMode,
  GameResult,
  MoveRecord,
  PowerProfile,
  SavedGame,
  SquareSignature,
} from '../types/chess';
import { createGame } from '../utils/api';
import {
  applyChessMove,
  buildFormattedPgn,
  buildLichessImportUrl,
  FILES,
  formatDuration,
  getBoardMatrixFromFen,
  getLegalMoveSignatures,
  RANKS,
} from '../utils/chessEngine';
import {
  computeFrameMotion,
  computeUnitSquareHomography,
  detectChessboardGrid,
  extractSquareSignatures,
  isConvexQuad,
  matchLegalMoveFromChanges,
  projectUnitPoint,
  quadBoundingBox,
  rectToQuad,
  rgbaToGrayscale,
  rotateQuad90,
} from '../utils/vision';
import { ChessBoardView } from './ChessBoardView';

interface LiveRecorderProps {
  token: string;
  user: AuthUser;
  onBack: () => void;
  onSaved: (game: SavedGame) => void;
}

const SIM_PIECE_TEXT: Record<string, string> = {
  k: 'K',
  q: 'Q',
  r: 'R',
  b: 'B',
  n: 'N',
  p: 'P',
};

const ANALYSIS_W = 240;
const ANALYSIS_H = 180;

function drawMediaContain(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  targetW: number,
  targetH: number
) {
  const vw = video.videoWidth || targetW;
  const vh = video.videoHeight || targetH;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);
  const scale = Math.min(targetW / vw, targetH / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (targetW - dw) / 2;
  const dy = (targetH - dh) / 2;
  ctx.drawImage(video, dx, dy, dw, dh);
}

export function LiveRecorder({ token, user, onBack, onSaved }: LiveRecorderProps) {
  const [sourceMode, setSourceMode] = useState<CameraSourceMode>('hardware');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const [flipped, setFlipped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [dimmedOled, setDimmedOled] = useState(false);

  const [boardReady, setBoardReady] = useState(false);
  const [boardConfidence, setBoardConfidence] = useState(0);
  const [statusMessage, setStatusMessage] = useState('Поиск трапеции доски (4 угла) · Держите всю доску в кадре');
  const [handMoving, setHandMoving] = useState(false);
  const [detectedBounds, setDetectedBounds] = useState<BoardBounds | null>(null);
  const [editingCorners, setEditingCorners] = useState(false);
  const [manualQuad, setManualQuad] = useState<BoardQuad | null>(null);

  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [currentFen, setCurrentFen] = useState(() => new Chess().fen());
  const [simFen, setSimFen] = useState(() => new Chess().fen());
  const [simSelectedSquare, setSimSelectedSquare] = useState<string | null>(null);

  const [title, setTitle] = useState('Живая партия');
  const [whitePlayer, setWhitePlayer] = useState(user.name);
  const [blackPlayer, setBlackPlayer] = useState('Соперник');
  const [result, setResult] = useState<GameResult>('*');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const draggingCornerRef = useRef<keyof BoardQuad | null>(null);

  const chessRef = useRef<Chess>(new Chess());
  const simChessRef = useRef<Chess>(new Chess());
  const baselineRef = useRef<SquareSignature[] | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const lockedBoundsRef = useRef<BoardBounds | null>(null);
  const lockStreakRef = useRef(0);

  const wakeLock = useWakeLock(true);
  const { profile, setProfile, config: powerConfig, batteryLevel, isCharging, isPageHidden } =
    useBatterySaver('eco');

  // Recording elapsed timer
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  // Initialize hardware camera or fallback to interactive simulator
  useEffect(() => {
    if (sourceMode !== 'hardware') {
      stopCameraStream();
      setCameraError(null);
      return;
    }

    let cancelled = false;

    async function initCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraError('Камера недоступна в этом браузере. Включён режим тестовой камеры.');
          setSourceMode('simulator');
        }
        return;
      }

      try {
        stopCameraStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: powerConfig.videoWidth },
            height: { ideal: powerConfig.videoHeight },
            frameRate: { ideal: powerConfig.targetFps, max: powerConfig.targetFps },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Нет доступа к аппаратной камере. Автоматически активирована тестовая камера для проверки распознавания.'
          );
          setSourceMode('simulator');
        }
      }
    }

    initCamera();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [sourceMode, powerConfig.videoWidth, powerConfig.videoHeight, powerConfig.targetFps, stopCameraStream]);

  // Draw the realistic top-down wooden board into the Simulator Camera Canvas
  useEffect(() => {
    if (sourceMode !== 'simulator') return;
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    // Dark walnut tabletop backdrop
    ctx.fillStyle = '#251D17';
    ctx.fillRect(0, 0, w, h);

    // Subtle desk grain & lighting vignette
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, w * 0.65);
    grad.addColorStop(0, 'rgba(255, 240, 215, 0.08)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const boardSize = Math.floor(Math.min(w, h) * 0.8);
    const ox = Math.floor((w - boardSize) / 2);
    const oy = Math.floor((h - boardSize) / 2);
    const cell = boardSize / 8;

    // Wooden frame
    ctx.fillStyle = '#4A3423';
    ctx.fillRect(ox - 10, oy - 10, boardSize + 20, boardSize + 20);

    const matrix = getBoardMatrixFromFen(simFen);

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const boardR = flipped ? 7 - r : r;
        const boardC = flipped ? 7 - c : c;
        const sq = `${FILES[boardC]}${RANKS[boardR]}`;
        const isLight = (boardR + boardC) % 2 === 0;

        ctx.fillStyle = isLight ? '#E7D5B3' : '#7D5333';
        ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);

        if (simSelectedSquare === sq) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
          ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
        }

        const cellPiece = matrix[boardR]?.[boardC];
        if (cellPiece) {
          const cx = ox + (c + 0.5) * cell;
          const cy = oy + (r + 0.5) * cell;

          // Drop shadow under physical piece
          ctx.beginPath();
          ctx.arc(cx + 1.5, cy + 2, cell * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
          ctx.fill();

          // Piece body
          ctx.beginPath();
          ctx.arc(cx, cy, cell * 0.34, 0, Math.PI * 2);
          ctx.fillStyle = cellPiece.color === 'w' ? '#FAF6EE' : '#1E1B18';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = cellPiece.color === 'w' ? '#8C7A5B' : '#57534E';
          ctx.stroke();

          ctx.fillStyle = cellPiece.color === 'w' ? '#292524' : '#F5F5F4';
          ctx.font = `bold ${Math.floor(cell * 0.38)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(SIM_PIECE_TEXT[cellPiece.piece] || '', cx, cy + 1);
        }
      }
    }
  }, [sourceMode, simFen, flipped, simSelectedSquare]);

  // Draw CV perspective trapezoid overlay on top of camera/simulator
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, overlay.width, overlay.height);
    const activeQuad = editingCorners
      ? manualQuad
      : detectedBounds?.quad ?? (detectedBounds ? rectToQuad(detectedBounds) : null);
    if (!activeQuad) return;

    const sx = overlay.width / ANALYSIS_W;
    const sy = overlay.height / ANALYSIS_H;
    const quadPx: BoardQuad = {
      tl: { x: activeQuad.tl.x * sx, y: activeQuad.tl.y * sy },
      tr: { x: activeQuad.tr.x * sx, y: activeQuad.tr.y * sy },
      br: { x: activeQuad.br.x * sx, y: activeQuad.br.y * sy },
      bl: { x: activeQuad.bl.x * sx, y: activeQuad.bl.y * sy },
    };

    const strokeColor = editingCorners ? '#38BDF8' : boardReady ? '#22C55E' : '#F59E0B';
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(quadPx.tl.x, quadPx.tl.y);
    ctx.lineTo(quadPx.tr.x, quadPx.tr.y);
    ctx.lineTo(quadPx.br.x, quadPx.br.y);
    ctx.lineTo(quadPx.bl.x, quadPx.bl.y);
    ctx.closePath();
    ctx.stroke();

    // Warped 8x8 projective perspective grid lines inside the trapezoid
    const hm = computeUnitSquareHomography(quadPx);
    if (hm && (boardReady || editingCorners)) {
      ctx.strokeStyle = editingCorners
        ? 'rgba(56, 189, 248, 0.42)'
        : 'rgba(34, 197, 94, 0.35)';
      ctx.lineWidth = 1.25;
      for (let i = 1; i < 8; i++) {
        const u = i / 8;
        const tPt = projectUnitPoint(hm, u, 0);
        const bPt = projectUnitPoint(hm, u, 1);
        ctx.beginPath();
        ctx.moveTo(tPt.x, tPt.y);
        ctx.lineTo(bPt.x, bPt.y);
        ctx.stroke();

        const lPt = projectUnitPoint(hm, 0, u);
        const rPt = projectUnitPoint(hm, 1, u);
        ctx.beginPath();
        ctx.moveTo(lPt.x, lPt.y);
        ctx.lineTo(rPt.x, rPt.y);
        ctx.stroke();
      }
    }

    // Subtle side indicators (White vs Black ranks) when locked or calibrating corners
    if (boardReady || editingCorners) {
      const topMid = {
        x: (quadPx.tl.x + quadPx.tr.x) / 2,
        y: (quadPx.tl.y + quadPx.tr.y) / 2,
      };
      const botMid = {
        x: (quadPx.bl.x + quadPx.br.x) / 2,
        y: (quadPx.bl.y + quadPx.br.y) / 2,
      };
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const drawBadge = (pt: { x: number; y: number }, text: string, bg: string, fg: string) => {
        const tw = ctx.measureText(text).width + 10;
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(pt.x - tw / 2, pt.y - 9, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.fillText(text, pt.x, pt.y + 0.5);
      };
      drawBadge(
        topMid,
        flipped ? 'Белые (1)' : 'Чёрные (8)',
        'rgba(15, 23, 42, 0.86)',
        '#E2E8F0'
      );
      drawBadge(
        botMid,
        flipped ? 'Чёрные (8)' : 'Белые (1)',
        'rgba(20, 83, 45, 0.9)',
        '#ECFDF5'
      );
    }

    // Draggable 4-corner handles when editing trapezoid manually
    if (editingCorners) {
      const corners: Array<{ key: keyof BoardQuad; label: string }> = [
        { key: 'tl', label: flipped ? 'h1' : 'a8' },
        { key: 'tr', label: flipped ? 'a1' : 'h8' },
        { key: 'br', label: flipped ? 'a8' : 'h1' },
        { key: 'bl', label: flipped ? 'h8' : 'a1' },
      ];
      for (const item of corners) {
        const pt = quadPx[item.key];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = '#0EA5E9';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.label, pt.x, pt.y + 0.5);
      }
    }
  }, [detectedBounds, boardReady, editingCorners, manualQuad, flipped]);

  const recalibrateBoard = useCallback(() => {
    lockedBoundsRef.current = null;
    baselineRef.current = null;
    prevGrayRef.current = null;
    lockStreakRef.current = 0;
    setEditingCorners(false);
    setManualQuad(null);
    setBoardReady(false);
    setBoardConfidence(0);
    setDetectedBounds(null);
    setStatusMessage('Калибровка сброшена · Поиск трапеции доски (4 угла)...');
  }, []);

  const handleToggleCornerEditor = () => {
    if (!editingCorners) {
      const seedQuad: BoardQuad =
        lockedBoundsRef.current?.quad ??
        detectedBounds?.quad ??
        rectToQuad({
          x: Math.floor(ANALYSIS_W * 0.18),
          y: Math.floor(ANALYSIS_H * 0.1),
          width: Math.floor(ANALYSIS_W * 0.64),
          height: Math.floor(ANALYSIS_H * 0.8),
        });
      setManualQuad({
        tl: { ...seedQuad.tl },
        tr: { ...seedQuad.tr },
        br: { ...seedQuad.br },
        bl: { ...seedQuad.bl },
      });
      setEditingCorners(true);
      setStatusMessage('Перетащите 4 угла на углы игрового поля доски');
      return;
    }

    if (manualQuad && isConvexQuad(manualQuad, 900)) {
      const nextBounds = quadBoundingBox(manualQuad);
      lockedBoundsRef.current = nextBounds;
      setDetectedBounds(nextBounds);
      baselineRef.current = null;
      prevGrayRef.current = null;
      setBoardReady(true);
      setBoardConfidence(100);
      setEditingCorners(false);
      setStatusMessage('Трапеция зафиксирована вручную · Приложение готово к записи');
    } else {
      setStatusMessage('Углы должны образовывать выпуклую трапецию без пересечений');
    }
  };

  const handleRotateQuad90 = () => {
    const baseQuad =
      manualQuad ??
      lockedBoundsRef.current?.quad ??
      detectedBounds?.quad ??
      (detectedBounds ? rectToQuad(detectedBounds) : null);
    if (!baseQuad) return;
    const rotated = rotateQuad90(baseQuad, 1);
    const nextBounds = quadBoundingBox(rotated);
    if (editingCorners) {
      setManualQuad(rotated);
    }
    if (lockedBoundsRef.current) {
      lockedBoundsRef.current = nextBounds;
    }
    setDetectedBounds(nextBounds);
    baselineRef.current = null;
    setStatusMessage('Ориентация доски повёрнута на 90°');
  };

  const clientToAnalysisCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return null;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scale = Math.min(rect.width / overlay.width, rect.height / overlay.height);
    const drawnW = overlay.width * scale;
    const drawnH = overlay.height * scale;
    const offX = rect.left + (rect.width - drawnW) / 2;
    const offY = rect.top + (rect.height - drawnH) / 2;
    const ax = ((clientX - offX) / drawnW) * ANALYSIS_W;
    const ay = ((clientY - offY) / drawnH) * ANALYSIS_H;
    return {
      x: Math.max(0, Math.min(ANALYSIS_W, ax)),
      y: Math.max(0, Math.min(ANALYSIS_H, ay)),
    };
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editingCorners || !manualQuad) return;
    const pt = clientToAnalysisCoords(e.clientX, e.clientY);
    if (!pt) return;
    const keys: Array<keyof BoardQuad> = ['tl', 'tr', 'br', 'bl'];
    let bestKey: keyof BoardQuad | null = null;
    let bestDist = 26;
    for (const k of keys) {
      const d = Math.hypot(manualQuad[k].x - pt.x, manualQuad[k].y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        bestKey = k;
      }
    }
    if (bestKey) {
      draggingCornerRef.current = bestKey;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const activeKey = draggingCornerRef.current;
    if (!editingCorners || !activeKey || !manualQuad) return;
    const pt = clientToAnalysisCoords(e.clientX, e.clientY);
    if (!pt) return;
    setManualQuad((prev) =>
      prev
        ? {
            ...prev,
            [activeKey]: pt,
          }
        : prev
    );
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingCornerRef.current) {
      draggingCornerRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  // Main throttled Computer Vision pipeline (battery-optimized!)
  useEffect(() => {
    if (paused || isPageHidden || editingCorners) return;

    if (!analysisCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = ANALYSIS_W;
      c.height = ANALYSIS_H;
      analysisCanvasRef.current = c;
    }

    const analyzeFrame = () => {
      const analysisCanvas = analysisCanvasRef.current;
      if (!analysisCanvas) return;
      const ctx = analysisCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      if (sourceMode === 'hardware') {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        drawMediaContain(ctx, video, ANALYSIS_W, ANALYSIS_H);
      } else {
        const simCanvas = simCanvasRef.current;
        if (!simCanvas) return;
        ctx.drawImage(simCanvas, 0, 0, ANALYSIS_W, ANALYSIS_H);
      }

      const imageData = ctx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H);
      const gray = rgbaToGrayscale(imageData.data, ANALYSIS_W, ANALYSIS_H);

      if (!lockedBoundsRef.current) {
        const detection = detectChessboardGrid(gray, ANALYSIS_W, ANALYSIS_H, imageData.data);
        setDetectedBounds(detection.bounds);
        setBoardConfidence(Math.round(detection.confidence * 100));

        if (detection.ready) {
          lockStreakRef.current += 1;
          if (lockStreakRef.current >= 2) {
            lockedBoundsRef.current = detection.bounds;
            baselineRef.current = extractSquareSignatures(
              imageData.data,
              ANALYSIS_W,
              detection.bounds,
              flipped
            );
            prevGrayRef.current = gray;
            setBoardReady(true);
            setStatusMessage('Трапеция доски определена · Приложение готово к записи');
          } else {
            setStatusMessage('Проверка трапеции доски...');
          }
        } else {
          lockStreakRef.current = 0;
          setBoardReady(false);
          setStatusMessage(detection.message);
        }
        return;
      }

      const bounds = lockedBoundsRef.current;
      const prevGray = prevGrayRef.current;
      if (prevGray) {
        const motion = computeFrameMotion(prevGray, gray, bounds, ANALYSIS_W);
        if (motion > 7.5) {
          setHandMoving(true);
          setStatusMessage('Движение над доской · Ожидание завершения хода...');
          prevGrayRef.current = gray;
          return;
        }
      }
      setHandMoving(false);
      prevGrayRef.current = gray;

      const baseline = baselineRef.current;
      if (!baseline) {
        baselineRef.current = extractSquareSignatures(imageData.data, ANALYSIS_W, bounds, flipped);
        return;
      }

      const currentSignatures = extractSquareSignatures(imageData.data, ANALYSIS_W, bounds, flipped);
      const legalMoves = getLegalMoveSignatures(chessRef.current);
      const candidate = matchLegalMoveFromChanges(baseline, currentSignatures, legalMoves, 11);

      if (candidate) {
        const recorded = applyChessMove(
          chessRef.current,
          candidate.from,
          candidate.to,
          candidate.promotion || 'q',
          Date.now(),
          Math.min(0.99, Number((candidate.score / 32).toFixed(2)))
        );

        if (recorded) {
          baselineRef.current = currentSignatures;
          setMoves((prev) => [...prev, recorded]);
          setCurrentFen(recorded.fen);
          setStatusMessage(`Распознан ход: ${recorded.moveNumber}.${recorded.color === 'b' ? '..' : ''} ${recorded.san}`);
        }
      } else {
        setStatusMessage('Трапеция доски определена · Приложение готово к записи');
      }
    };

    // Run once quickly, then on low-power interval
    const initialTimer = window.setTimeout(analyzeFrame, 120);
    const interval = window.setInterval(analyzeFrame, powerConfig.analysisIntervalMs);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [sourceMode, paused, isPageHidden, flipped, editingCorners, powerConfig.analysisIntervalMs]);

  // Interactive Simulator click handler (plays physical move on the virtual camera feed)
  const handleSimulatorCanvasClick = (clientX: number, clientY: number) => {
    if (sourceMode !== 'simulator') return;
    const canvas = simCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;

    const boardSize = Math.floor(Math.min(canvas.width, canvas.height) * 0.8);
    const ox = Math.floor((canvas.width - boardSize) / 2);
    const oy = Math.floor((canvas.height - boardSize) / 2);
    const cell = boardSize / 8;

    if (x < ox || x >= ox + boardSize || y < oy || y >= oy + boardSize) {
      setSimSelectedSquare(null);
      return;
    }

    const col = Math.floor((x - ox) / cell);
    const row = Math.floor((y - oy) / cell);
    const boardC = flipped ? 7 - col : col;
    const boardR = flipped ? 7 - row : row;
    const square = `${FILES[boardC]}${RANKS[boardR]}`;

    if (!simSelectedSquare) {
      const piece = simChessRef.current.get(square as never);
      if (piece) {
        setSimSelectedSquare(square);
      }
      return;
    }

    if (simSelectedSquare === square) {
      setSimSelectedSquare(null);
      return;
    }

    try {
      const move = simChessRef.current.move({
        from: simSelectedSquare,
        to: square,
        promotion: 'q',
      });
      if (move) {
        setSimFen(simChessRef.current.fen());
        setSimSelectedSquare(null);
      } else {
        const piece = simChessRef.current.get(square as never);
        setSimSelectedSquare(piece ? square : null);
      }
    } catch {
      const piece = simChessRef.current.get(square as never);
      setSimSelectedSquare(piece ? square : null);
    }
  };

  // Manual digital board move (allows quick correction or manual play)
  const handleManualBoardMove = (from: string, to: string): boolean => {
    const recorded = applyChessMove(chessRef.current, from, to, 'q', Date.now(), 1);
    if (!recorded) return false;

    setMoves((prev) => [...prev, recorded]);
    setCurrentFen(recorded.fen);

    // Sync simulator board too so camera baseline stays aligned
    try {
      simChessRef.current.load(recorded.fen);
      setSimFen(recorded.fen);
    } catch {
      // Ignore
    }
    baselineRef.current = null;
    setStatusMessage(`Записан ход: ${recorded.san}`);
    return true;
  };

  const handleUndoMove = () => {
    const undone = chessRef.current.undo();
    if (!undone) return;
    const nextFen = chessRef.current.fen();
    setMoves((prev) => prev.slice(0, -1));
    setCurrentFen(nextFen);
    simChessRef.current.load(nextFen);
    setSimFen(nextFen);
    baselineRef.current = null;
    setStatusMessage('Последний ход отменён');
  };

  const handleFlipBoard = () => {
    setFlipped((f) => !f);
    baselineRef.current = null;
  };

  const pgn = useMemo(
    () =>
      buildFormattedPgn(moves, {
        event: title,
        white: whitePlayer,
        black: blackPlayer,
        result,
      }),
    [moves, title, whitePlayer, blackPlayer, result]
  );

  const lichessUrl = useMemo(() => buildLichessImportUrl(pgn), [pgn]);

  const handleDownloadPgn = () => {
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-camera-${new Date().toISOString().slice(0, 10)}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSaveGame = async () => {
    setSaveError(null);
    if (moves.length === 0) {
      setSaveError('Сделайте хотя бы один ход перед сохранением партии.');
      return;
    }

    setSaving(true);
    try {
      const saved = await createGame(token, {
        title: title.trim() || 'Живая партия',
        whitePlayer: whitePlayer.trim() || 'Белые',
        blackPlayer: blackPlayer.trim() || 'Чёрные',
        result,
        pgn,
        finalFen: currentFen,
        movesCount: moves.length,
        durationSec: elapsedSec,
        sourceMode,
      });
      onSaved(saved);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Не удалось сохранить партию.');
    } finally {
      setSaving(false);
    }
  };

  const lastMove = moves.length > 0 ? { from: moves[moves.length - 1].from, to: moves[moves.length - 1].to } : null;

  const pairedMoves: Array<{ num: number; white?: string; black?: string }> = [];
  for (let i = 0; i < moves.length; i += 2) {
    pairedMoves.push({
      num: Math.floor(i / 2) + 1,
      white: moves[i]?.san,
      black: moves[i + 1]?.san,
    });
  }

  return (
    <div className="min-h-screen bg-[#090B0E] text-stone-100">
      {/* Compact Top Recording Header */}
      <header className="sticky top-0 z-30 border-b border-stone-800 bg-[#0D1014]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              В кабинет
            </button>
            <h1 className="sr-only sm:not-sr-only truncate font-display text-base font-semibold text-white">
              Запись партии
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => (wakeLock.active ? wakeLock.release() : wakeLock.request())}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap cursor-pointer ${
                wakeLock.active
                  ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300'
                  : 'border-stone-700 bg-stone-900 text-stone-300'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {wakeLock.active ? 'Экран не засыпает' : 'Включить Wake Lock'}
              </span>
              <span className="sm:hidden">{wakeLock.active ? 'Активен' : 'Wake Lock'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDimmedOled(true)}
              title="Приглушить экран для экономии батареи OLED"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Эконом-экран</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {/* Readiness Status Banner */}
        <div
          data-testid="vision-status-banner"
          data-board-ready={boardReady ? 'true' : 'false'}
          className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
            boardReady
              ? 'border-emerald-800/80 bg-emerald-950/40 text-emerald-200'
              : 'border-amber-800/70 bg-amber-950/30 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {boardReady ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <Camera className="h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-semibold">{statusMessage}</p>
              <p className="text-xs text-stone-400 tabular-nums">
                Уверенность сетки 8×8: {boardConfidence}% · Длительность: {formatDuration(elapsedSec)} ·{' '}
                {handMoving ? 'Фиксация движения' : `Частота: ${powerConfig.label}`}
                {batteryLevel !== null ? ` · Батарея: ${batteryLevel}%${isCharging ? ' (зарядка)' : ''}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg bg-stone-900 p-1">
            <button
              type="button"
              onClick={() => {
                setSourceMode('hardware');
                recalibrateBoard();
              }}
              className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                sourceMode === 'hardware'
                  ? 'bg-stone-700 text-white'
                  : 'text-stone-400 hover:text-white'
              }`}
            >
              Камера
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('simulator');
                recalibrateBoard();
              }}
              className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                sourceMode === 'simulator'
                  ? 'bg-stone-700 text-white'
                  : 'text-stone-400 hover:text-white'
              }`}
            >
              Тестовая камера
            </button>
          </div>
        </div>

        {cameraError && (
          <div className="mb-5 rounded-xl border border-stone-700 bg-stone-900/80 px-4 py-3 text-xs text-stone-300">
            {cameraError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Camera Viewfinder & Power Controls */}
          <section className="space-y-4 lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-stone-800 bg-[#12161C]">
              <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-medium text-stone-200">
                  <Video className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span>
                    {sourceMode === 'hardware'
                      ? cameraActive
                        ? 'Объектив камеры (в реальном времени)'
                        : 'Подключение камеры...'
                      : 'Тестовая камера (нажмите на фигуры в кадре для имитации хода)'}
                  </span>
                </div>
              </div>

              <div className="relative aspect-[4/3] w-full bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full object-contain ${sourceMode === 'hardware' ? 'block' : 'hidden'}`}
                />
                <canvas
                  ref={simCanvasRef}
                  width={480}
                  height={360}
                  data-testid="simulator-camera-canvas"
                  onClick={(e) => handleSimulatorCanvasClick(e.clientX, e.clientY)}
                  className={`h-full w-full cursor-pointer object-contain ${
                    sourceMode === 'simulator' ? 'block' : 'hidden'
                  }`}
                />
                <canvas
                  ref={overlayCanvasRef}
                  width={480}
                  height={360}
                  onPointerDown={handleOverlayPointerDown}
                  onPointerMove={handleOverlayPointerMove}
                  onPointerUp={handleOverlayPointerUp}
                  onPointerCancel={handleOverlayPointerUp}
                  className={`absolute inset-0 h-full w-full object-contain ${
                    editingCorners ? 'pointer-events-auto cursor-grab touch-none' : 'pointer-events-none'
                  }`}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 p-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3.5 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                  >
                    {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                    {paused ? 'Продолжить' : 'Пауза'}
                  </button>
                  <button
                    type="button"
                    onClick={recalibrateBoard}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3.5 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Перекалибровать
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCornerEditor}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                      editingCorners
                        ? 'border-sky-500 bg-sky-950/70 text-sky-200 hover:bg-sky-900/70'
                        : 'border-stone-700 bg-stone-900 text-stone-200 hover:bg-stone-800'
                    }`}
                  >
                    {editingCorners ? <Check className="h-4 w-4" /> : <Crosshair className="h-4 w-4" />}
                    {editingCorners ? 'Применить 4 угла' : 'Настроить углы'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRotateQuad90}
                    title="Повернуть трапецию доски на 90 градусов"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCw className="h-4 w-4" />
                    90°
                  </button>
                  <button
                    type="button"
                    onClick={handleFlipBoard}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3.5 text-xs font-medium text-stone-200 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                  >
                    <FlipVertical2 className="h-4 w-4" />
                    {flipped ? 'Чёрные снизу' : 'Белые снизу'}
                  </button>
                </div>
              </div>
            </div>

            {/* Power Optimization & Battery Saving Card */}
            <div className="rounded-2xl border border-stone-800 bg-[#12161C] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BatteryCharging className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-white">Режим энергосбережения телефона</h2>
                </div>
                <span className="text-xs text-stone-400 tabular-nums">
                  {powerConfig.videoWidth}×{powerConfig.videoHeight}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {(['eco', 'balanced', 'precision'] as PowerProfile[]).map((key) => {
                  const item = POWER_PROFILES[key];
                  const active = profile === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setProfile(key)}
                      className={`min-h-[44px] rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-emerald-600 bg-emerald-950/60 text-emerald-300'
                          : 'border-stone-800 bg-stone-900 text-stone-300 hover:bg-stone-800'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2.5 text-xs text-stone-400">{powerConfig.description}</p>
            </div>
          </section>

          {/* Right Column: Digital Board, Moves List, Save & Lichess Export */}
          <section className="space-y-4 lg:col-span-6">
            <div className="grid grid-cols-1 gap-4 rounded-2xl border border-stone-800 bg-[#12161C] p-4 sm:grid-cols-12">
              <div className="sm:col-span-7">
                <ChessBoardView
                  fen={currentFen}
                  flipped={flipped}
                  lastMove={lastMove}
                  interactive
                  onMoveAttempt={handleManualBoardMove}
                  darkTheme
                  testId="live-digital-board"
                />
                <p className="mt-2 text-xs text-stone-400">
                  Доска синхронизирована с камерой. При необходимости можно поправить ход вручную нажатием на клетки.
                </p>
              </div>

              <div className="flex flex-col justify-between sm:col-span-5">
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Запись ходов</h2>
                    <span className="font-mono text-xs text-stone-400 tabular-nums">
                      {moves.length} полуходов
                    </span>
                  </div>

                  <div
                    data-testid="live-moves-list"
                    className="mt-2.5 h-60 overflow-y-auto rounded-xl border border-stone-800 bg-[#0A0D10] p-3 font-mono text-xs"
                  >
                    {pairedMoves.length === 0 ? (
                      <p className="text-stone-500">
                        Ожидание первого хода... Сделайте ход на реальной доске или нажмите e2 → e4 в тестовой камере.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {pairedMoves.map((row) => (
                          <div key={row.num} className="grid grid-cols-12 items-center gap-1 py-0.5">
                            <span className="col-span-3 text-stone-500 tabular-nums">{row.num}.</span>
                            <span className="col-span-4 text-stone-100">{row.white || ''}</span>
                            <span className="col-span-5 text-stone-300">{row.black || ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleUndoMove}
                  disabled={moves.length === 0}
                  className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 text-xs font-medium text-stone-200 hover:bg-stone-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Отменить последний ход
                </button>
              </div>
            </div>

            {/* Game Metadata, Save & Lichess Export */}
            <div className="rounded-2xl border border-stone-800 bg-[#12161C] p-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="game-title" className="block text-xs font-medium text-stone-400">
                    Название партии или турнира
                  </label>
                  <input
                    id="game-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-stone-700 bg-[#0A0D10] px-3 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label htmlFor="white-player" className="block text-xs font-medium text-stone-400">
                    Белые
                  </label>
                  <input
                    id="white-player"
                    type="text"
                    value={whitePlayer}
                    onChange={(e) => setWhitePlayer(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-stone-700 bg-[#0A0D10] px-3 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label htmlFor="black-player" className="block text-xs font-medium text-stone-400">
                    Чёрные
                  </label>
                  <input
                    id="black-player"
                    type="text"
                    value={blackPlayer}
                    onChange={(e) => setBlackPlayer(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-stone-700 bg-[#0A0D10] px-3 text-sm text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-stone-400">Результат партии</span>
                <div className="mt-1.5 grid grid-cols-4 gap-2">
                  {(['1-0', '0-1', '1/2-1/2', '*'] as GameResult[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setResult(r)}
                      className={`min-h-[40px] rounded-lg border font-mono text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        result === r
                          ? 'border-emerald-600 bg-emerald-950/60 text-emerald-300'
                          : 'border-stone-800 bg-stone-900 text-stone-300 hover:bg-stone-800'
                      }`}
                    >
                      {r === '1/2-1/2' ? '½-½' : r === '*' ? 'Идёт' : r}
                    </button>
                  ))}
                </div>
              </div>

              {saveError && (
                <div role="alert" className="rounded-lg border border-red-800 bg-red-950/60 px-3 py-2 text-xs text-red-200">
                  {saveError}
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveGame}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#16A34A] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Сохранение...' : 'Сохранить партию'}
                </button>
                <a
                  href={lichessUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 px-4 py-2 text-sm font-medium text-stone-100 hover:bg-stone-800 whitespace-nowrap"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  В Lichess
                </a>
                <button
                  type="button"
                  onClick={handleDownloadPgn}
                  aria-label="Скачать файл PGN"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-sm font-medium text-stone-100 hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  PGN
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* OLED Battery Dimmer Overlay */}
      {dimmedOled && (
        <button
          type="button"
          onClick={() => setDimmedOled(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/95 p-6 text-center text-stone-400 cursor-pointer"
        >
          <Eye className="h-7 w-7 text-stone-500" aria-hidden="true" />
          <p className="mt-3 text-base font-medium text-stone-300">
            Режим экономии OLED-экрана активен
          </p>
          <p className="mt-1 font-mono text-xs text-stone-500 tabular-nums">
            Записано полуходов: {moves.length} · {statusMessage}
          </p>
          <span className="mt-6 rounded-lg border border-stone-800 px-4 py-2 text-xs text-stone-400">
            Коснитесь экрана, чтобы вернуть интерфейс
          </span>
        </button>
      )}
    </div>
  );
}
