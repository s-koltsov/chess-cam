# Развёртывание «ШахКамера» на виртуальном хостинге (PHP + MySQL)

1. Выполните сборку фронтенда с флагом для PHP API:
   ```bash
   npm run build:php
   ```
   Сборка использует относительные пути (`./assets/...` и `./api.php`), поэтому работает как в корне домена, так и в любой подпапке (например, `https://example.com/chess-cam/`).
2. Импортируйте `deploy-php-mysql/schema.sql` в вашу базу данных MySQL (например, через phpMyAdmin).
3. Скопируйте `deploy-php-mysql/config.example.php` в `config.php` и укажите параметры подключения к MySQL (`db_host`, `db_name`, `db_user`, `db_pass`).
4. Загрузите **содержимое** папки `dist/` (`index.html` и папку `assets/`) вместе с `api.php`, `config.php` и `.htaccess` в нужную директорию сайта (`public_html/` или подпапку вроде `public_html/chess-cam/`).
5. Проверьте работу API, открыв в браузере `https://ваш-домен/chess-cam/api.php?route=health` — должен вернуться ответ `{"ok":true}`.
6. Убедитесь, что сайт открывается по протоколу **HTTPS** — браузеры на телефонах разрешают доступ к камере и Screen Wake Lock API только в защищённом контексте HTTPS.
