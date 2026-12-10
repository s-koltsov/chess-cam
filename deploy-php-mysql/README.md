# Развёртывание «ШахКамера» на виртуальном хостинге (PHP + MySQL)

1. Выполните сборку фронтенда с флагом для PHP API:
   ```bash
   npm run build:php
   ```
   Сборка использует относительные пути (`./assets/...` и `./api.php`), поэтому работает как в корне домена, так и в любой подпапке (например, `https://example.com/chess-cam/`).
2. Импортируйте `deploy-php-mysql/schema.sql` в вашу базу данных MySQL (например, через phpMyAdmin) — файл использует `CREATE TABLE IF NOT EXISTS` и добавляет таблицы защиты от спама (`rate_limits`, `used_challenges`).
3. Скопируйте `deploy-php-mysql/config.example.php` в `config.php` и укажите параметры подключения к MySQL (`db_host`, `db_name`, `db_user`, `db_pass`).
4. Загрузите **всё содержимое** папки `dist/` (`index.html`, `sw.js`, `registerSW.js`, `manifest.webmanifest`, `icon.svg`, `pwa-*.png`, `apple-touch-icon.png` и папку `assets/`) вместе с `api.php`, `config.php` и `.htaccess` в нужную директорию сайта (`public_html/` или подпапку вроде `public_html/chess-cam/`).
5. **Кэширование при обновлениях:** `.htaccess` отключает кэш для `index.html`, `sw.js`, `manifest.webmanifest` и `api.php` и кэширует версионированные файлы `assets/v*` на 1 год. Если перед Apache стоит **Nginx**, добавьте для `/chess-cam/` правило `add_header Cache-Control "no-cache, no-store, must-revalidate";` на `index.html`, `sw.js`, `registerSW.js`, `manifest.webmanifest` и `api.php`.
6. Проверьте работу API, открыв в браузере `https://ваш-домен/chess-cam/api.php?route=health` — должен вернуться ответ `{"ok":true,"version":"1.2.0"}`.
7. Убедитесь, что сайт открывается по протоколу **HTTPS** — браузеры на телефонах разрешают камеру, Screen Wake Lock и установку PWA только в защищённом контексте HTTPS.
