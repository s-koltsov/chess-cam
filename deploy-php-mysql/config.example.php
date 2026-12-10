<?php
// Скопируйте этот файл в config.php и заполните реквизиты вашей базы MySQL

return [
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => 'YOUR_MYSQL_DB_NAME',
    'db_user' => 'YOUR_MYSQL_USER',
    'db_pass' => 'YOUR_MYSQL_PASSWORD',
    'token_ttl_seconds' => 604800, // 7 дней
    // Необязательно: задайте случайную строку для подписи anti-spam задач
    'challenge_secret' => '',
];
