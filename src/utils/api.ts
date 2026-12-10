import type { AuthUser, GameResult, SavedGame } from '../types/chess';

const USE_PHP_API = import.meta.env.VITE_PHP_API === 'true';

function resolveEndpoint(route: string): string {
  if (USE_PHP_API) {
    return `./api.php?route=${encodeURIComponent(route.replace(/^\/api\//, ''))}`;
  }
  return route;
}

async function apiFetch<T>(
  route: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(resolveEndpoint(route), {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Ошибка сервера (${response.status})`);
  }
  return data as T;
}

export interface RegistrationChallenge {
  challengeToken: string;
  nonce: string;
  difficultyPrefix: string;
  question: string;
  minDelayMs: number;
}

export async function fetchRegistrationChallenge(): Promise<RegistrationChallenge> {
  return apiFetch<RegistrationChallenge>('/api/auth/challenge', {
    method: 'GET',
    cache: 'no-store',
  });
}

export async function registerUser(payload: {
  name: string;
  email: string;
  password: string;
  website: string;
  challengeToken: string;
  captchaAnswer: string;
  powSolution: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginUser(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginDemoUser(): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/demo', {
    method: 'POST',
  });
}

export async function logoutUser(token: string): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' }, token);
}

export async function fetchGames(token: string): Promise<SavedGame[]> {
  const res = await apiFetch<{ games: SavedGame[] }>('/api/games', { method: 'GET' }, token);
  return res.games;
}

export async function createGame(
  token: string,
  payload: {
    title: string;
    whitePlayer: string;
    blackPlayer: string;
    result: GameResult;
    pgn: string;
    finalFen: string;
    movesCount: number;
    durationSec: number;
    sourceMode: 'hardware' | 'simulator';
  }
): Promise<SavedGame> {
  const res = await apiFetch<{ game: SavedGame }>(
    '/api/games',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
  return res.game;
}

export async function deleteGame(token: string, gameId: string): Promise<void> {
  await apiFetch(`/api/games/${encodeURIComponent(gameId)}`, { method: 'DELETE' }, token);
}
