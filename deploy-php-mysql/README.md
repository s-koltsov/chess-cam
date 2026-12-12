# Развёртывание «ШахКамера» на виртуальном хостинге (PHP + MySQL)

1. Выполните сборку фронтенда с флагом для PHP API:
   ```bash
   npm run build:php
   ```
   Сборка использует относительные пути (`./assets/...` и `./api.php`), поэтому работает как в корне домена, так и в любой подпапке (например, `https://example.com/chess-cam/`).
2. Импортируйте `deploy-php-mysql/schema.sql` в вашу базу данных MySQL (например, через phpMyAdmin) — файл использует `CREATE TABLE IF NOT EXISTS` и добавляет таблицы защиты от спама (`rate_limits`, `used_challenges`).
3. Скопируйте `deploy-php-mysql/config.example.php` в `config.php` и укажите параметры подключения к MySQL (`db_host`, `db_name`, `db_user`, `db_pass`).
4. Загрузите **всё содержимое** папки `dist/` (`index.html`, `sw-v*.js`, `workbox-*.js`, `manifest.webmanifest`, `icon.svg`, `pwa-*.png`, `apple-touch-icon.png` и папку `assets/`) вместе с актуальными файлами из `deploy-php-mysql/` (`api.php`, `config.php`, `.htaccess`) в нужную директорию сайта (`public_html/` или подпапку вроде `public_html/chess-cam/`).
5. **Кэширование при обновлениях:** `.htaccess` отключает кэш для `index.html`, `sw-v*.js`, `manifest.webmanifest` и `api.php` и кэширует версионированные файлы `assets/v*` на 1 год. Service Worker также имеет версионное имя файла (`sw-v1.2.2.js`) и параметр `updateViaCache: 'none'`, чтобы обновления не блокировались кэшем Nginx на `.js`. Если ранее уже был установлен старый `sw.js`, после первой заливки удалите старый `sw.js` на сервере и один раз обновите страницу со сбросом кэша (`Ctrl+Shift+R` или очистка кэша сайта).
6. Проверьте работу API, открыв в браузере `https://ваш-домен/chess-cam/api.php?route=health` — должен вернуться ответ `{"ok":true,"version":"1.2.2"}`.
7. Убедитесь, что сайт открывается по протоколу **HTTPS** — браузеры на телефонах разрешают камеру, Screen Wake Lock и установку PWA только в защищённом контексте HTTPS.
