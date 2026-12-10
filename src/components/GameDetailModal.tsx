import { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  ExternalLink,
  Trash2,
  X,
} from 'lucide-react';
import type { SavedGame } from '../types/chess';
import {
  buildLichessAnalysisUrl,
  buildLichessImportUrl,
  formatDuration,
  parsePgnMoves,
} from '../utils/chessEngine';
import { ChessBoardView } from './ChessBoardView';

interface GameDetailModalProps {
  game: SavedGame;
  onClose: () => void;
  onDelete: (gameId: string) => Promise<void>;
}

export function GameDetailModal({ game, onClose, onDelete }: GameDetailModalProps) {
  const { fens, sans } = useMemo(() => parsePgnMoves(game.pgn), [game.pgn]);
  const [plyIndex, setPlyIndex] = useState(Math.max(0, fens.length - 1));
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const currentFen = fens[plyIndex] || game.finalFen;
  const lichessImportUrl = useMemo(() => buildLichessImportUrl(game.pgn), [game.pgn]);
  const lichessAnalysisUrl = useMemo(() => buildLichessAnalysisUrl(currentFen), [currentFen]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(game.pgn);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDownloadPgn = () => {
    const blob = new Blob([game.pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${game.id}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(game.id);
    } finally {
      setDeleting(false);
    }
  };

  const pairedMoves: Array<{ num: number; white?: string; whitePly?: number; black?: string; blackPly?: number }> = [];
  for (let i = 0; i < sans.length; i += 2) {
    pairedMoves.push({
      num: Math.floor(i / 2) + 1,
      white: sans[i],
      whitePly: i + 1,
      black: sans[i + 1],
      blackPly: sans[i + 1] ? i + 2 : undefined,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-6"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl border border-stone-200 bg-white sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-stone-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 id="game-modal-title" className="truncate font-display text-lg font-bold text-stone-950">
              {game.title}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
              {game.whitePlayer} — {game.blackPlayer} · Результат: {game.result} · {game.movesCount} полуходов ·{' '}
              {formatDuration(game.durationSec)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть просмотр партии"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 hover:text-stone-950 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-6">
            <ChessBoardView fen={currentFen} testId="replay-board" />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPlyIndex(0)}
                disabled={plyIndex === 0}
                aria-label="В начало партии"
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPlyIndex((p) => Math.max(0, p - 1))}
                disabled={plyIndex === 0}
                aria-label="Предыдущий ход"
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 font-mono text-xs text-stone-600 tabular-nums whitespace-nowrap">
                {plyIndex} / {Math.max(0, fens.length - 1)}
              </span>
              <button
                type="button"
                onClick={() => setPlyIndex((p) => Math.min(fens.length - 1, p + 1))}
                disabled={plyIndex >= fens.length - 1}
                aria-label="Следующий ход"
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPlyIndex(Math.max(0, fens.length - 1))}
                disabled={plyIndex >= fens.length - 1}
                aria-label="В конец партии"
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-5 lg:col-span-6">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Нотация ходов</h3>
              <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-3 font-mono text-xs">
                {pairedMoves.length === 0 ? (
                  <p className="text-stone-500">Ходы отсутствуют.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-1">
                    {pairedMoves.map((row) => (
                      <div key={row.num} className="flex items-center gap-2">
                        <span className="w-7 text-stone-400 tabular-nums">{row.num}.</span>
                        {row.white && row.whitePly !== undefined && (
                          <button
                            type="button"
                            onClick={() => setPlyIndex(row.whitePly!)}
                            className={`min-h-[28px] rounded px-2 text-left cursor-pointer ${
                              plyIndex === row.whitePly
                                ? 'bg-[#14532D] font-semibold text-white'
                                : 'text-stone-800 hover:bg-stone-200'
                            }`}
                          >
                            {row.white}
                          </button>
                        )}
                        {row.black && row.blackPly !== undefined && (
                          <button
                            type="button"
                            onClick={() => setPlyIndex(row.blackPly!)}
                            className={`min-h-[28px] rounded px-2 text-left cursor-pointer ${
                              plyIndex === row.blackPly
                                ? 'bg-[#14532D] font-semibold text-white'
                                : 'text-stone-800 hover:bg-stone-200'
                            }`}
                          >
                            {row.black}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <h3 className="mt-4 text-sm font-semibold text-stone-900">Файл PGN</h3>
              <textarea
                readOnly
                aria-label="Текст PGN партии"
                value={game.pgn}
                rows={4}
                className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50 p-3 font-mono text-xs text-stone-700 outline-none"
              />
            </div>

            <div className="space-y-3 border-t border-stone-200 pt-4">
              <div className="flex flex-wrap gap-2">
                <a
                  href={lichessImportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#14532D] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#166534] whitespace-nowrap"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Экспорт в Lichess
                </a>
                <a
                  href={lichessAnalysisUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-50 whitespace-nowrap"
                >
                  Анализ позиции
                </a>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'PGN скопирован' : 'Копировать PGN'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPgn}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-medium text-stone-800 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    Скачать .pgn
                  </button>
                </div>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    Удалить
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleConfirmDelete}
                      className="min-h-[44px] rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      {deleting ? 'Удаление...' : 'Подтвердить'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[44px] rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
