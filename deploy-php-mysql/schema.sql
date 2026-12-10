-- Схема базы данных MySQL для приложения ШахКамера
-- Кодировка: utf8mb4

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(32) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(140) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  is_demo TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX idx_auth_tokens_user (user_id),
  INDEX idx_auth_tokens_exp (expires_at),
  CONSTRAINT fk_auth_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS games (
  id VARCHAR(32) NOT NULL PRIMARY KEY,
  user_id VARCHAR(32) NOT NULL,
  title VARCHAR(140) NOT NULL,
  white_player VARCHAR(80) NOT NULL,
  black_player VARCHAR(80) NOT NULL,
  result ENUM('1-0', '0-1', '1/2-1/2', '*') NOT NULL DEFAULT '*',
  pgn MEDIUMTEXT NOT NULL,
  final_fen VARCHAR(120) NOT NULL,
  moves_count INT UNSIGNED NOT NULL DEFAULT 0,
  duration_sec INT UNSIGNED NOT NULL DEFAULT 0,
  source_mode ENUM('hardware', 'simulator') NOT NULL DEFAULT 'hardware',
  created_at DATETIME NOT NULL,
  INDEX idx_games_user_created (user_id, created_at DESC),
  CONSTRAINT fk_games_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_limits (
  rate_key VARCHAR(96) NOT NULL PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  window_start DATETIME NOT NULL,
  blocked_until DATETIME NULL,
  INDEX idx_rate_limits_window (window_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS used_challenges (
  challenge_id CHAR(32) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  INDEX idx_used_challenges_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

