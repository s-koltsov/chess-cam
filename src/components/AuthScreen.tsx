import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, BatteryCharging, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import authChessHero from '../assets/images/auth_chess_hero_1796884668202.jpg';
import type { AuthUser } from '../types/chess';
import {
  fetchRegistrationChallenge,
  loginDemoUser,
  loginUser,
  registerUser,
  type RegistrationChallenge,
} from '../utils/api';
import {
  containsSuspiciousUrlOrSpam,
  isDisposableEmailDomain,
  isWeakCommonPassword,
  solveProofOfWork,
} from '../utils/antispam';
import { PWAInstallButton } from './PWAInstallButton';

const IS_HOSTED_PHP = import.meta.env.VITE_PHP_API === 'true';

interface AuthScreenProps {
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [challenge, setChallenge] = useState<RegistrationChallenge | null>(null);
  const [loadingChallenge, setLoadingChallenge] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formCardRef = useRef<HTMLDivElement | null>(null);
  const challengeLoadedAtRef = useRef<number>(0);

  const loadChallenge = useCallback(async () => {
    setLoadingChallenge(true);
    try {
      const next = await fetchRegistrationChallenge();
      setChallenge(next);
      setCaptchaAnswer('');
      challengeLoadedAtRef.current = Date.now();
    } catch (err) {
      setChallenge(null);
      setError(err instanceof Error ? err.message : 'Не удалось загрузить защиту от спама.');
    } finally {
      setLoadingChallenge(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'register') {
      loadChallenge();
    }
  }, [mode, loadChallenge]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    if (!trimmedEmail || !password) {
      setError('Заполните адрес электронной почты и пароль.');
      return;
    }

    if (mode === 'register') {
      if (trimmedName.length < 2) {
        setError('Укажите имя (минимум 2 символа).');
        return;
      }
      if (containsSuspiciousUrlOrSpam(trimmedName)) {
        setError('Имя не должно содержать ссылки, символы @ или повторяющийся набор букв.');
        return;
      }
      if (isDisposableEmailDomain(trimmedEmail)) {
        setError('Временные и одноразовые email-адреса не допускаются.');
        return;
      }
      if (password.length < 8) {
        setError('Пароль должен содержать не менее 8 символов.');
        return;
      }
      if (isWeakCommonPassword(password)) {
        setError('Этот пароль слишком распространён. Придумайте более надёжный пароль.');
        return;
      }
      if (!challenge) {
        setError('Загружается проверочный вопрос. Повторите через секунду.');
        loadChallenge();
        return;
      }
      if (!captchaAnswer.trim()) {
        setError('Ответьте на контрольный вопрос для защиты от спама.');
        return;
      }
    } else if (password.length < 8) {
      setError('Пароль должен содержать не менее 8 символов.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register' && challenge) {
        const minWait = challenge.minDelayMs ?? 2500;
        const elapsed = Date.now() - challengeLoadedAtRef.current;
        if (elapsed < minWait) {
          await new Promise((resolve) => window.setTimeout(resolve, minWait - elapsed));
        }

        const powSolution = await solveProofOfWork(challenge.nonce, challenge.difficultyPrefix);
        const res = await registerUser({
          name: trimmedName,
          email: trimmedEmail,
          password,
          website: honeypot,
          challengeToken: challenge.challengeToken,
          captchaAnswer: captchaAnswer.trim(),
          powSolution,
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await loginUser({ email: trimmedEmail, password });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить вход.');
      if (mode === 'register') {
        loadChallenge();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await loginDemoUser();
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа в демо-аккаунт.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-8 border-b border-stone-200 px-6 py-4">
        <span className="font-display text-xl font-bold tracking-tight text-stone-950 whitespace-nowrap shrink-0">
          ШахКамера
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
          <a href="#capabilities" className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0">
            Возможности
          </a>
          <a href="#power" className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0">
            Энергосбережение
          </a>
          {IS_HOSTED_PHP ? (
            <a href="#export" className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0">
              Экспорт в Lichess
            </a>
          ) : (
            <a href="#hosting" className="hover:text-stone-950 transition-colors whitespace-nowrap shrink-0">
              PHP и MySQL
            </a>
          )}
        </nav>
        {IS_HOSTED_PHP ? (
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
              formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            className="min-h-[44px] rounded-lg bg-[#14532D] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#166534] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Регистрация
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDemoLogin}
            disabled={submitting}
            className="min-h-[44px] rounded-lg bg-[#14532D] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Демо-вход
          </button>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10 lg:py-16">
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
          <section className="flex flex-col justify-between lg:col-span-6">
            <div>
              <p className="text-xs font-medium tracking-wide text-emerald-800">
                Компьютерное зрение · Запись PGN · Экспорт в Lichess
              </p>
              <h1 className="mt-3 max-w-xl font-display text-3xl font-bold tracking-tight text-stone-950 sm:text-4xl [text-wrap:balance]">
                Запись живых шахматных партий через камеру телефона
              </h1>
              <p className="mt-4 max-w-lg text-base leading-relaxed text-stone-600">
                Наведите камеру на доску — приложение автоматически определит границы 8×8, сообщит о готовности и переведёт каждый ход в нотацию PGN для анализа на Lichess.
              </p>
            </div>

            <div ref={formCardRef} className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
              <div className="flex items-center gap-1 rounded-lg bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`min-h-[40px] flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-stone-950 shadow-sm'
                      : 'text-stone-600 hover:text-stone-950'
                  }`}
                >
                  Вход в кабинет
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`min-h-[40px] flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-stone-950 shadow-sm'
                      : 'text-stone-600 hover:text-stone-950'
                  }`}
                >
                  Регистрация
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-sm font-medium text-stone-800">
                      Имя игрока
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Например, Михаил Ботвинник"
                      required
                      className="mt-1.5 min-h-[44px] w-full rounded-lg border border-stone-300 bg-white px-3.5 text-sm text-stone-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-sm font-medium text-stone-800">
                    Электронная почта
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="player@example.com"
                    required
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-stone-300 bg-white px-3.5 text-sm text-stone-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-sm font-medium text-stone-800">
                    Пароль
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Минимум 8 символов"
                    required
                    className="mt-1.5 min-h-[44px] w-full rounded-lg border border-stone-300 bg-white px-3.5 text-sm text-stone-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                  />
                </div>

                {mode === 'register' && (
                  <>
                    {/* Honeypot field hidden from human users & screen readers */}
                    <div aria-hidden="true" className="sr-only">
                      <label htmlFor="auth-website">Website</label>
                      <input
                        id="auth-website"
                        name="website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={honeypot}
                        onChange={(e) => setHoneypot(e.target.value)}
                      />
                    </div>

                    <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="auth-captcha" className="text-sm font-medium text-stone-800">
                          {loadingChallenge
                            ? 'Загрузка проверки...'
                            : challenge?.question || 'Защита от спама'}
                        </label>
                        <button
                          type="button"
                          onClick={loadChallenge}
                          disabled={loadingChallenge || submitting}
                          aria-label="Обновить контрольный вопрос"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-stone-200 bg-white text-stone-600 transition-colors hover:text-stone-950 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${loadingChallenge ? 'animate-spin' : ''}`} aria-hidden="true" />
                        </button>
                      </div>
                      <input
                        id="auth-captcha"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={captchaAnswer}
                        onChange={(e) => setCaptchaAnswer(e.target.value)}
                        placeholder="Введите число"
                        required
                        className="mt-2 min-h-[44px] w-full rounded-lg border border-stone-300 bg-white px-3.5 font-mono text-sm text-stone-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20"
                      />
                      <p className="mt-1.5 text-xs text-stone-500">
                        Защита от ботов, одноразовых почт и повторной отправки.
                      </p>
                    </div>
                  </>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    {error}
                  </div>
                )}

                <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                  <button
                    type="submit"
                    disabled={submitting || (mode === 'register' && loadingChallenge)}
                    className="min-h-[44px] flex-1 rounded-lg bg-[#14532D] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {submitting
                      ? 'Проверка...'
                      : mode === 'login'
                      ? 'Войти в личный кабинет'
                      : 'Создать аккаунт'}
                  </button>
                  {!IS_HOSTED_PHP && (
                    <button
                      type="button"
                      onClick={handleDemoLogin}
                      disabled={submitting}
                      className="min-h-[44px] rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      Открыть демо-кабинет
                    </button>
                  )}
                </div>
              </form>
            </div>

            <div className="mt-4">
              <PWAInstallButton variant="card" />
            </div>
          </section>

          <section className="lg:col-span-6">
            <div className="relative h-72 overflow-hidden rounded-2xl border border-stone-200 bg-stone-900 sm:h-96 lg:h-full lg:min-h-[540px]">
              <img
                src={authChessHero}
                alt="Турнирная деревянная шахматная доска с часами и бланком записи"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 text-white">
                <p className="text-xs font-medium text-emerald-300">
                  Автоматическая калибровка 8×8
                </p>
                <p className="mt-1.5 text-lg font-semibold leading-snug">
                  Живая фиксация ходов без ручного бланка и переключения вкладок
                </p>
                <p className="mt-2 text-sm text-stone-200">
                  Обработка кадров работает локально в браузере телефона, снижает нагрузку на процессор и удерживает экран от засыпания.
                </p>
              </div>
            </div>
          </section>
        </div>

        <section
          id="capabilities"
          className="mt-14 grid grid-cols-1 gap-6 border-t border-stone-200 pt-10 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div id="vision" className="space-y-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-emerald-800">
              <Camera className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-stone-950">Машинное зрение доски</h2>
            <p className="text-sm leading-relaxed text-stone-600">
              Определение сетки 8×8 перед началом партии и фильтрация движения руки игрока до стабилизации позиции.
            </p>
          </div>

          <div id="power" className="space-y-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-emerald-800">
              <BatteryCharging className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-stone-950">Экономия заряда и Wake Lock</h2>
            <p className="text-sm leading-relaxed text-stone-600">
              Профиль Эко 1.5 Гц, разрешение 480p, затемнение OLED-фона и удержание экрана телефона активным.
            </p>
          </div>

          <div id="export" className="space-y-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-emerald-800">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-stone-950">Экспорт в Lichess</h2>
            <p className="text-sm leading-relaxed text-stone-600">
              Проверка легальности ходов по правилам ФИДЕ, стандартный PGN и открытие партии в Lichess в один клик.
            </p>
          </div>

          {IS_HOSTED_PHP ? (
            <div className="space-y-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-emerald-800">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-stone-950">Личный архив партий</h2>
              <p className="text-sm leading-relaxed text-stone-600">
                Надёжное хранение сыгранных партий в личном кабинете с поиском, пошаговым разбором и выгрузкой PGN.
              </p>
            </div>
          ) : (
            <div id="hosting" className="space-y-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-emerald-800">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-stone-950">Готово для PHP и MySQL</h2>
              <p className="text-sm leading-relaxed text-stone-600">
                Защищённый серверный API с хешированием паролей, подготовленными SQL-запросами и готовой схемой базы.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
