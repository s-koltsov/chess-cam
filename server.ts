import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isDemo?: boolean;
  createdAt: string;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

interface StoredGame {
  id: string;
  userId: string;
  title: string;
  whitePlayer: string;
  blackPlayer: string;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  pgn: string;
  finalFen: string;
  movesCount: number;
  durationSec: number;
  sourceMode: 'hardware' | 'simulator';
  createdAt: string;
}

interface StoreData {
  users: StoredUser[];
  sessions: StoredSession[];
  games: StoredGame[];
}

interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
  authTokenHash?: string;
}

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'chess_store.json');
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VALID_RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Simple sliding-window rate limiter for auth endpoints
const authAttempts = new Map<string, number[]>();
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 40;

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (authAttempts.get(ip) || []).filter((ts) => now - ts < AUTH_WINDOW_MS);
  if (recent.length >= AUTH_MAX_ATTEMPTS) {
    authAttempts.set(ip, recent);
    return false;
  }
  recent.push(now);
  authAttempts.set(ip, recent);
  return true;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  const expected = Buffer.from(hexKey, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(STORE_PATH)) {
    const seeded = createSeedStore();
    saveStore(seeded);
    return seeded;
  }

  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    const now = Date.now();
    parsed.sessions = (parsed.sessions || []).filter((s) => s.expiresAt > now);
    if (!parsed.users?.some((u) => u.isDemo)) {
      const seed = createSeedStore();
      parsed.users = [...seed.users, ...(parsed.users || [])];
      parsed.games = [...seed.games, ...(parsed.games || [])];
      saveStore(parsed);
    }
    return parsed;
  } catch {
    const seeded = createSeedStore();
    saveStore(seeded);
    return seeded;
  }
}

function saveStore(store: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function createSeedStore(): StoreData {
  const demoUserId = 'usr_demo_chess_01';
  const now = Date.now();

  const demoUser: StoredUser = {
    id: demoUserId,
    name: 'Сергей Кольцов',
    email: 'demo@chess.local',
    passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
    isDemo: true,
    createdAt: new Date(now - 14 * 86400_000).toISOString(),
  };

  const sampleGames: StoredGame[] = [
    {
      id: 'gm_demo_italian',
      userId: demoUserId,
      title: 'Итальянская партия · Клубный вечер',
      whitePlayer: 'Сергей Кольцов',
      blackPlayer: 'Андрей Волков',
      result: '1-0',
      pgn: `[Event "Клубный турнир"]\n[Site "ШахКамера"]\n[Date "2026.12.06"]\n[White "Сергей Кольцов"]\n[Black "Андрей Волков"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Na5 11. Qa4+ Nc6 12. O-O 1-0`,
      finalFen: 'r1bqk2r/ppp2ppp/2n5/3n4/Q1BP4/5N2/PP1N1PPP/R4RK1 b kq - 1 12',
      movesCount: 23,
      durationSec: 1140,
      sourceMode: 'hardware',
      createdAt: new Date(now - 3 * 86400_000).toISOString(),
    },
    {
      id: 'gm_demo_sicilian',
      userId: demoUserId,
      title: 'Сицилианская защита · Вариант Найдорфа',
      whitePlayer: 'Мария Соколова',
      blackPlayer: 'Сергей Кольцов',
      result: '0-1',
      pgn: `[Event "Блиц-матч"]\n[Site "ШахКамера"]\n[Date "2026.12.08"]\n[White "Мария Соколова"]\n[Black "Сергей Кольцов"]\n[Result "0-1"]\n\n1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6 7. f4 Be7 8. Qf3 Qc7 9. O-O-O Nbd7 10. g4 b5 0-1`,
      finalFen: 'r1b1k2r/2qnbppp/p2ppn2/1p4B1/3NPP2/2N2Q2/PPP4P/2KR1B1R w kq - 0 11',
      movesCount: 20,
      durationSec: 685,
      sourceMode: 'hardware',
      createdAt: new Date(now - 86400_000).toISOString(),
    },
    {
      id: 'gm_demo_queens_gambit',
      userId: demoUserId,
      title: 'Ферзевый гамбит · Тренировочная партия',
      whitePlayer: 'Сергей Кольцов',
      blackPlayer: 'Игорь Петров',
      result: '1/2-1/2',
      pgn: `[Event "Тренировка"]\n[Site "ШахКамера"]\n[Date "2026.12.09"]\n[White "Сергей Кольцов"]\n[Black "Игорь Петров"]\n[Result "1/2-1/2"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2`,
      finalFen: 'rnb2rk1/p1p1qpp1/1p5p/3p4/3P4/4PN2/PP3PPP/R2QKB1R w KQ - 0 11',
      movesCount: 20,
      durationSec: 920,
      sourceMode: 'simulator',
      createdAt: new Date(now - 5 * 3600_000).toISOString(),
    },
  ];

  return {
    users: [demoUser],
    sessions: [],
    games: sampleGames,
  };
}

function publicUser(user: StoredUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
  };
}

function issueSession(store: StoreData, userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  store.sessions = store.sessions.filter((s) => s.expiresAt > now);
  store.sessions.push({
    tokenHash: hashToken(token),
    userId,
    expiresAt: now + TOKEN_TTL_MS,
  });
  saveStore(store);
  return token;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.header('authorization') || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется авторизация.' });
    return;
  }

  const token = header.slice(7).trim();
  if (!token || token.length < 32 || token.length > 256) {
    res.status(401).json({ error: 'Недействительный токен сессии.' });
    return;
  }

  const tokenHash = hashToken(token);
  const store = ensureStore();
  const session = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > Date.now());

  if (!session) {
    res.status(401).json({ error: 'Сессия истекла или не найдена. Войдите снова.' });
    return;
  }

  const user = store.users.find((u) => u.id === session.userId);
  if (!user) {
    res.status(401).json({ error: 'Пользователь не найден.' });
    return;
  }

  req.authUser = user;
  req.authTokenHash = tokenHash;
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/register', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip)) {
      res.status(429).json({ error: 'Слишком много попыток. Повторите через несколько минут.' });
      return;
    }

    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Некорректные данные формы.' });
      return;
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 60) {
      res.status(400).json({ error: 'Имя должно содержать от 2 до 60 символов.' });
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 120) {
      res.status(400).json({ error: 'Введите корректный адрес электронной почты.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Пароль должен содержать от 8 до 128 символов.' });
      return;
    }

    const store = ensureStore();
    if (store.users.some((u) => u.email === cleanEmail)) {
      res.status(409).json({ error: 'Пользователь с таким email уже зарегистрирован.' });
      return;
    }

    const user: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    store.users.push(user);
    const token = issueSession(store, user.id);

    res.status(201).json({ token, user: publicUser(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip)) {
      res.status(429).json({ error: 'Слишком много попыток входа. Подождите немного.' });
      return;
    }

    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Введите email и пароль.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const store = ensureStore();
    const user = store.users.find((u) => u.email === cleanEmail && !u.isDemo);

    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Неверный email или пароль.' });
      return;
    }

    const token = issueSession(store, user.id);
    res.json({ token, user: publicUser(user) });
  });

  app.post('/api/auth/demo', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip)) {
      res.status(429).json({ error: 'Слишком много запросов.' });
      return;
    }

    const store = ensureStore();
    const demoUser = store.users.find((u) => u.isDemo);
    if (!demoUser) {
      res.status(500).json({ error: 'Демо-аккаунт временно недоступен.' });
      return;
    }

    const token = issueSession(store, demoUser.id);
    res.json({ token, user: publicUser(demoUser) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: publicUser(req.authUser!) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    const store = ensureStore();
    store.sessions = store.sessions.filter((s) => s.tokenHash !== req.authTokenHash);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/games', requireAuth, (req: AuthenticatedRequest, res) => {
    const store = ensureStore();
    const userGames = store.games
      .filter((g) => g.userId === req.authUser!.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({ games: userGames });
  });

  app.get('/api/games/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const gameId = String(req.params.id || '');
    const store = ensureStore();
    const game = store.games.find((g) => g.id === gameId && g.userId === req.authUser!.id);
    if (!game) {
      res.status(404).json({ error: 'Партия не найдена.' });
      return;
    }
    res.json({ game });
  });

  app.post('/api/games', requireAuth, (req: AuthenticatedRequest, res) => {
    const {
      title,
      whitePlayer,
      blackPlayer,
      result,
      pgn,
      finalFen,
      movesCount,
      durationSec,
      sourceMode,
    } = req.body ?? {};

    if (
      typeof title !== 'string' ||
      typeof whitePlayer !== 'string' ||
      typeof blackPlayer !== 'string' ||
      typeof result !== 'string' ||
      typeof pgn !== 'string' ||
      typeof finalFen !== 'string'
    ) {
      res.status(400).json({ error: 'Неполные данные партии.' });
      return;
    }

    if (!VALID_RESULTS.has(result)) {
      res.status(400).json({ error: 'Недопустимый результат партии.' });
      return;
    }

    const cleanTitle = title.trim().slice(0, 120);
    const cleanWhite = whitePlayer.trim().slice(0, 60) || 'Белые';
    const cleanBlack = blackPlayer.trim().slice(0, 60) || 'Чёрные';
    const cleanPgn = pgn.trim().slice(0, 32768);
    const cleanFen = finalFen.trim().slice(0, 120);

    if (!cleanTitle || !cleanPgn) {
      res.status(400).json({ error: 'Укажите название партии и нотацию PGN.' });
      return;
    }

    const safeMovesCount =
      typeof movesCount === 'number' && Number.isFinite(movesCount)
        ? Math.max(0, Math.min(1000, Math.floor(movesCount)))
        : 0;
    const safeDurationSec =
      typeof durationSec === 'number' && Number.isFinite(durationSec)
        ? Math.max(0, Math.min(86400, Math.floor(durationSec)))
        : 0;
    const safeSource: 'hardware' | 'simulator' =
      sourceMode === 'simulator' ? 'simulator' : 'hardware';

    const newGame: StoredGame = {
      id: `gm_${crypto.randomBytes(8).toString('hex')}`,
      userId: req.authUser!.id,
      title: cleanTitle,
      whitePlayer: cleanWhite,
      blackPlayer: cleanBlack,
      result: result as StoredGame['result'],
      pgn: cleanPgn,
      finalFen: cleanFen,
      movesCount: safeMovesCount,
      durationSec: safeDurationSec,
      sourceMode: safeSource,
      createdAt: new Date().toISOString(),
    };

    const store = ensureStore();
    store.games.unshift(newGame);
    saveStore(store);

    res.status(201).json({ game: newGame });
  });

  app.delete('/api/games/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const gameId = String(req.params.id || '');
    const store = ensureStore();
    const index = store.games.findIndex((g) => g.id === gameId && g.userId === req.authUser!.id);
    if (index === -1) {
      res.status(404).json({ error: 'Партия не найдена.' });
      return;
    }

    store.games.splice(index, 1);
    saveStore(store);
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chess server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
