import { useMemo, useState } from 'react';
import { ExternalLink, LogOut, Plus, Search, Video } from 'lucide-react';
import type { AuthUser, GameResult, SavedGame } from '../types/chess';
import { buildLichessImportUrl, formatDuration } from '../utils/chessEngine';
import { GameDetailModal } from './GameDetailModal';
import { PWAInstallButton } from './PWAInstallButton';

const IS_HOSTED_PHP = import.meta.env.VITE_PHP_API === 'true';

interface DashboardProps {
  user: AuthUser;
  games: SavedGame[];
  loadingGames: boolean;
  onStartNewGame: () => void;
  onOpenPhpDeploy: () => void;
  onLogout: () => void;
  onDeleteGame: (gameId: string) => Promise<void>;
}

export function Dashboard({
  user,
  games,
  loadingGames,
  onStartNewGame,
  onOpenPhpDeploy,
  onLogout,
  onDeleteGame,
}: DashboardProps) {
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | GameResult>('all');
  const [selectedGame, setSelectedGame] = useState<SavedGame | null>(null);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (resultFilter !== 'all' && g.result !== resultFilter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.whitePlayer.toLowerCase().includes(q) ||
        g.blackPlayer.toLowerCase().includes(q)
      );
    });
  }, [games, search, resultFilter]);

  const stats = useMemo(() => {
    const totalGames = games.length;
    const totalMoves = games.reduce((acc, g) => acc + g.movesCount, 0);
    const totalDuration = games.reduce((acc, g) => acc + g.durationSec, 0);
    const decisiveCount = games.filter((g) => g.result === '1-0' || g.result === '0-1').length;
    return { totalGames, totalMoves, totalDuration, decisiveCount };
  }, [games]);

  const handleDelete = async (gameId: string) => {
    await onDeleteGame(gameId);
    setSelectedGame(null);
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-5 py-3">
          <span className="font-display text-lg font-bold tracking-tight text-stone-950 whitespace-nowrap shrink-0">
            ШахКамера
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
            <button
              type="button"
              className="text-stone-950 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Мои партии
            </button>
            <button
              type="button"
              onClick={onStartNewGame}
              className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Запись с камеры
            </button>
            {!IS_HOSTED_PHP && (
              <button
                type="button"
                onClick={onOpenPhpDeploy}
                className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Хостинг PHP + MySQL
              </button>
            )}
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 hover:text-stone-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Выйти
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 space-y-8">
        {/* Account Header & Dominant Primary Action */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-stone-500">
              Личный кабинет · {user.email}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-stone-950 sm:text-3xl">
              {user.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <PWAInstallButton variant="button" />
            {!IS_HOSTED_PHP && (
              <button
                type="button"
                onClick={onOpenPhpDeploy}
                className="min-h-[44px] rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 md:hidden whitespace-nowrap cursor-pointer"
              >
                PHP + MySQL
              </button>
            )}
            <button
              type="button"
              onClick={onStartNewGame}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Начать новую партию
            </button>
          </div>
        </section>

        {/* 4-Column Summary Strip (tabular-nums, flat hairline borders) */}
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Записано партий</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-stone-950 tabular-nums">
              {stats.totalGames}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Распознано полуходов</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-stone-950 tabular-nums">
              {stats.totalMoves}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Результативных партий</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-stone-950 tabular-nums">
              {stats.decisiveCount}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4">
            <p className="text-xs font-medium text-stone-500">Время за доской</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-stone-950 tabular-nums">
              {formatDuration(stats.totalDuration)}
            </p>
          </div>
        </section>

        {/* History Filter & List */}
        <section className="rounded-2xl border border-stone-200 bg-white">
          <div className="flex flex-col justify-between gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-sm">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Поиск по партиям и игрокам"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по названию или игроку..."
                className="min-h-[42px] w-full rounded-lg border border-stone-200 bg-stone-50 pr-3 pl-9 text-sm text-stone-900 outline-none focus:border-emerald-700 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-stone-100 p-1">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: '1-0', label: '1-0' },
                  { id: '0-1', label: '0-1' },
                  { id: '1/2-1/2', label: '½-½' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setResultFilter(tab.id)}
                  className={`min-h-[36px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    resultFilter === tab.id
                      ? 'bg-white text-stone-950 shadow-sm'
                      : 'text-stone-600 hover:text-stone-950'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingGames ? (
            <div className="space-y-3 p-6">
              <div className="h-12 animate-pulse rounded-lg bg-stone-100" />
              <div className="h-12 animate-pulse rounded-lg bg-stone-100" />
              <div className="h-12 animate-pulse rounded-lg bg-stone-100" />
            </div>
          ) : filteredGames.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Video className="mx-auto h-8 w-8 text-stone-400" aria-hidden="true" />
              <h2 className="mt-3 font-display text-lg font-semibold text-stone-900">
                {games.length === 0 ? 'У вас пока нет записанных партий' : 'Совпадений не найдено'}
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-stone-500">
                {games.length === 0
                  ? 'Запустите камеру перед началом живой партии — приложение само найдёт доску и запишет ходы для экспорта в Lichess.'
                  : 'Попробуйте изменить поисковый запрос или сбросить фильтр результата.'}
              </p>
              {games.length === 0 && (
                <button
                  type="button"
                  onClick={onStartNewGame}
                  className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#166534] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Записать первую партию
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {filteredGames.map((game) => {
                const dateLabel = new Date(game.createdAt).toLocaleDateString('ru-RU', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                });
                const resultDisplay = game.result === '1/2-1/2' ? '½-½' : game.result;

                return (
                  <div
                    key={game.id}
                    className="flex flex-col justify-between gap-3 px-4 py-4 transition-colors hover:bg-stone-50/80 sm:flex-row sm:items-center sm:px-6"
                  >
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => setSelectedGame(game)}
                        className="block max-w-full truncate text-left text-base font-semibold text-stone-950 hover:text-emerald-800 cursor-pointer"
                      >
                        {game.title}
                      </button>
                      <p className="text-xs text-stone-500 tabular-nums">
                        {game.whitePlayer} — {game.blackPlayer} ·{' '}
                        <span className="font-mono font-medium text-stone-700">{resultDisplay}</span> ·{' '}
                        {game.movesCount} полуходов · {formatDuration(game.durationSec)} · {dateLabel}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={buildLichessImportUrl(game.pgn)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 text-xs font-medium text-stone-700 hover:bg-stone-50 whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Lichess
                      </a>
                      <button
                        type="button"
                        onClick={() => setSelectedGame(game)}
                        className="min-h-[44px] rounded-lg bg-stone-900 px-4 text-xs font-medium text-white hover:bg-stone-800 whitespace-nowrap cursor-pointer"
                      >
                        Разбор и PGN
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {selectedGame && (
        <GameDetailModal
          game={selectedGame}
          onClose={() => setSelectedGame(null)}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}
