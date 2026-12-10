import { useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { Dashboard } from './components/Dashboard';
import { LiveRecorder } from './components/LiveRecorder';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PhpDeployView } from './components/PhpDeployView';
import type { AuthUser, SavedGame } from './types/chess';
import { deleteGame, fetchGames, logoutUser } from './utils/api';

const IS_HOSTED_PHP = import.meta.env.VITE_PHP_API === 'true';

type AppView = 'dashboard' | 'record' | 'deploy';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [view, setView] = useState<AppView>('dashboard');
  const [games, setGames] = useState<SavedGame[]>([]);
  const [loadingGames, setLoadingGames] = useState(false);

  const loadUserGames = useCallback(async (activeToken: string) => {
    setLoadingGames(true);
    try {
      const list = await fetchGames(activeToken);
      setGames(list);
    } catch {
      // If session became invalid, reset to auth screen
      setToken(null);
      setUser(null);
    } finally {
      setLoadingGames(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      loadUserGames(token);
    }
  }, [token, loadUserGames]);

  const handleAuthenticated = (newToken: string, authUser: AuthUser) => {
    setToken(newToken);
    setUser(authUser);
    setView('dashboard');
  };

  const handleLogout = async () => {
    if (token) {
      await logoutUser(token).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setGames([]);
    setView('dashboard');
  };

  const handleGameSaved = (saved: SavedGame) => {
    setGames((prev) => [saved, ...prev]);
    setView('dashboard');
  };

  const handleDeleteGame = async (gameId: string) => {
    if (!token) return;
    await deleteGame(token, gameId);
    setGames((prev) => prev.filter((g) => g.id !== gameId));
  };

  return (
    <>
      <OfflineIndicator />
      {!token || !user ? (
        <AuthScreen onAuthenticated={handleAuthenticated} />
      ) : view === 'record' ? (
        <LiveRecorder
          token={token}
          user={user}
          onBack={() => setView('dashboard')}
          onSaved={handleGameSaved}
        />
      ) : !IS_HOSTED_PHP && view === 'deploy' ? (
        <PhpDeployView onBack={() => setView('dashboard')} />
      ) : (
        <Dashboard
          user={user}
          games={games}
          loadingGames={loadingGames}
          onStartNewGame={() => setView('record')}
          onOpenPhpDeploy={() => setView('deploy')}
          onLogout={handleLogout}
          onDeleteGame={handleDeleteGame}
        />
      )}
    </>
  );
}
