import { ArrowLeft, Check, Copy, Database, FileCode2, Shield } from 'lucide-react';
import { useState } from 'react';

interface PhpDeployViewProps {
  onBack: () => void;
}

const BUILD_COMMAND = 'npm run build:php';

const SQL_PREVIEW = `CREATE TABLE users (
  id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(140) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE auth_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE games (
  id VARCHAR(32) PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  title VARCHAR(140) NOT NULL,
  white_player VARCHAR(80) NOT NULL,
  black_player VARCHAR(80) NOT NULL,
  result ENUM('1-0','0-1','1/2-1/2','*') NOT NULL,
  pgn MEDIUMTEXT NOT NULL,
  final_fen VARCHAR(120) NOT NULL,
  moves_count INT NOT NULL DEFAULT 0,
  duration_sec INT NOT NULL DEFAULT 0,
  source_mode ENUM('hardware','simulator') NOT NULL DEFAULT 'hardware',
  created_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`;

export function PhpDeployView({ onBack }: PhpDeployViewProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const copyBuild = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_COMMAND);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <header className="border-b border-stone-200 bg-white px-5 py-3">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 text-sm font-medium text-stone-800 hover:bg-stone-50 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Назад в кабинет
          </button>
          <span className="font-display text-base font-bold text-stone-950">
            Развёртывание на PHP + MySQL
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-8 space-y-6">
        <section className="rounded-2xl border border-stone-200 bg-white p-6">
          <h1 className="font-display text-2xl font-bold text-stone-950">
            Перенос на виртуальный хостинг (PHP 7.4+/8.x и MySQL)
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            Распознавание доски и ходов полностью выполняется в браузере пользователя, поэтому на сервере не требуются Node.js или GPU. В папке проекта <span className="font-mono text-stone-900">deploy-php-mysql/</span> уже подготовлены все серверные файлы для классического хостинга.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
              <FileCode2 className="h-5 w-5 text-emerald-800" aria-hidden="true" />
              <h2 className="mt-2 text-sm font-semibold text-stone-950">1. Сборка статики</h2>
              <p className="mt-1 text-xs text-stone-600">
                Выполните команду сборки, чтобы клиент отправлял запросы к <span className="font-mono">api.php</span>, и загрузите содержимое <span className="font-mono">dist/</span> в <span className="font-mono">public_html</span>.
              </p>
              <button
                type="button"
                onClick={copyBuild}
                className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 font-mono text-xs text-stone-800 hover:bg-stone-100 cursor-pointer"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                {BUILD_COMMAND}
              </button>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
              <Database className="h-5 w-5 text-emerald-800" aria-hidden="true" />
              <h2 className="mt-2 text-sm font-semibold text-stone-950">2. База данных MySQL</h2>
              <p className="mt-1 text-xs text-stone-600">
                Импортируйте <span className="font-mono">deploy-php-mysql/schema.sql</span> через phpMyAdmin и скопируйте <span className="font-mono">config.example.php</span> в <span className="font-mono">config.php</span> с вашими данными доступа.
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
              <Shield className="h-5 w-5 text-emerald-800" aria-hidden="true" />
              <h2 className="mt-2 text-sm font-semibold text-stone-950">3. Защита и HTTPS</h2>
              <p className="mt-1 text-xs text-stone-600">
                Камера и Wake Lock работают только по HTTPS. В <span className="font-mono">api.php</span> используются PDO prepared statements, <span className="font-mono">password_hash</span>, SHA-256 токены и проверка владельца партии.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-semibold text-stone-950">Структура таблиц MySQL (schema.sql)</h2>
          <pre className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-stone-950 p-4 font-mono text-xs text-stone-100">
            {SQL_PREVIEW}
          </pre>
        </section>
      </main>
    </div>
  );
}
