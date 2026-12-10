import { useMemo, useState } from 'react';
import { FILES, getBoardMatrixFromFen, RANKS } from '../utils/chessEngine';

interface ChessBoardViewProps {
  fen: string;
  flipped?: boolean;
  lastMove?: { from: string; to: string } | null;
  interactive?: boolean;
  onMoveAttempt?: (from: string, to: string) => boolean;
  darkTheme?: boolean;
  testId?: string;
}

const PIECE_UNICODE: Record<string, string> = {
  wk: '♔',
  wq: '♕',
  wr: '♖',
  wb: '♗',
  wn: '♘',
  wp: '♙',
  bk: '♚',
  bq: '♛',
  br: '♜',
  bb: '♝',
  bn: '♞',
  bp: '♟',
};

const PIECE_RU_NAMES: Record<string, string> = {
  k: 'Король',
  q: 'Ферзь',
  r: 'Ладья',
  b: 'Слон',
  n: 'Конь',
  p: 'Пешка',
};

export function ChessBoardView({
  fen,
  flipped = false,
  lastMove = null,
  interactive = false,
  onMoveAttempt,
  darkTheme = false,
  testId = 'chess-board',
}: ChessBoardViewProps) {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const matrix = useMemo(() => getBoardMatrixFromFen(fen), [fen]);

  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const handleSquareClick = (square: string, hasPiece: boolean) => {
    if (!interactive || !onMoveAttempt) return;

    if (selectedSquare === square) {
      setSelectedSquare(null);
      return;
    }

    if (selectedSquare) {
      const moved = onMoveAttempt(selectedSquare, square);
      if (moved) {
        setSelectedSquare(null);
        return;
      }
      if (hasPiece) {
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
      return;
    }

    if (hasPiece) {
      setSelectedSquare(square);
    }
  };

  return (
    <div
      data-testid={testId}
      className={`aspect-square w-full select-none overflow-hidden rounded-lg border ${
        darkTheme ? 'border-stone-700 bg-stone-900' : 'border-stone-300 bg-stone-100'
      }`}
    >
      <div className="grid h-full w-full grid-cols-8 grid-rows-8">
        {rows.map((r) =>
          cols.map((c) => {
            const square = `${FILES[c]}${RANKS[r]}`;
            const cell = matrix[r]?.[c] ?? null;
            const isLight = (r + c) % 2 === 0;
            const isSelected = selectedSquare === square;
            const isLast = lastMove && (lastMove.from === square || lastMove.to === square);

            let bgClass = isLight ? 'bg-[#EEEBD9]' : 'bg-[#6F8F72]';
            if (isLast) {
              bgClass = isLight ? 'bg-[#F3E299]' : 'bg-[#94A85B]';
            }
            if (isSelected) {
              bgClass = 'bg-amber-300';
            }

            const pieceKey = cell ? `${cell.color}${cell.piece}` : '';
            const symbol = pieceKey ? PIECE_UNICODE[pieceKey] : '';
            const label = cell
              ? `${square}: ${cell.color === 'w' ? 'Белые' : 'Чёрные'} ${PIECE_RU_NAMES[cell.piece] || ''}`
              : `${square}: пусто`;

            const showRankLabel = flipped ? c === 7 : c === 0;
            const showFileLabel = flipped ? r === 0 : r === 7;

            return (
              <button
                key={square}
                type="button"
                disabled={!interactive}
                onClick={() => handleSquareClick(square, Boolean(cell))}
                aria-label={label}
                className={`relative flex items-center justify-center transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-emerald-500 ${bgClass} ${
                  interactive ? 'cursor-pointer hover:brightness-95' : 'cursor-default'
                }`}
              >
                {showRankLabel && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-0.5 left-1 font-mono text-[9px] font-semibold leading-none ${
                      isLight ? 'text-[#557058]' : 'text-[#EEEBD9]'
                    }`}
                  >
                    {RANKS[r]}
                  </span>
                )}
                {showFileLabel && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute right-1 bottom-0.5 font-mono text-[9px] font-semibold leading-none ${
                      isLight ? 'text-[#557058]' : 'text-[#EEEBD9]'
                    }`}
                  >
                    {FILES[c]}
                  </span>
                )}
                {symbol && (
                  <span
                    aria-hidden="true"
                    className={`text-[clamp(1.25rem,3.6vw,2.4rem)] leading-none ${
                      cell?.color === 'w'
                        ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]'
                        : 'text-stone-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.25)]'
                    }`}
                  >
                    {symbol}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
