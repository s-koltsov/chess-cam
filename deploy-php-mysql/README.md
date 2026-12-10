# Развёртывание «ШахКамера» на виртуальном хостинге (PHP + MySQL)

1. Выполните сборку фронтенда с флагом для PHP API:
   ```bash
   npm run build:php
   ```
2. Импортируйте `schema.sql` в вашу базу данных MySQL (например, через phpMyAdmin).
3. Скопируйте `config.example.php` в `config.php` и укажите параметры подключения к MySQL (`db_host`, `db_name`, `db_user`, `db_pass`).
4. Загрузите содержимое папки `dist/` вместе с `api.php`, `config.php` и `.htaccess` в корневую директорию сайта (`public_html` или `www`).
5. Убедитесь, что сайт открывается по протоколу **HTTPS** — браузеры на телефонах разрешают доступ к камере и Screen Wake Lock API только в защищённом контексте HTTPS.
