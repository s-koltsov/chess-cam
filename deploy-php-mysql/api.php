<?php
declare(strict_types=1);

const APP_VERSION = '1.2.2';
const POW_PREFIX = '000';
const CHALLENGE_TTL_SECONDS = 900;
const MIN_FORM_FILL_MS = 2500;

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('X-App-Version: ' . APP_VERSION);
header('Cache-Control: no-store, max-age=0');

$configPath = __DIR__ . '/config.php';
if (!file_exists($configPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Файл config.php не найден на сервере.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$config = require $configPath;

try {
    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $config['db_host'],
        (int) ($config['db_port'] ?? 3306),
        $config['db_name']
    );
    $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Ошибка подключения к базе данных MySQL.'], JSON_UNESCAPED_UNICODE);
    exit;
}

function strLenUtf8(string $s): int {
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

function subStrUtf8(string $s, int $start, int $len): string {
    return function_exists('mb_substr') ? mb_substr($s, $start, $len, 'UTF-8') : substr($s, $start, $len);
}

function respond(int $status, array $payload): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function readJsonBody(): array {
    $raw = file_get_contents('php://input', false, null, 0, 262144);
    if ($raw === false || $raw === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function getBearerToken(): ?string {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (strpos($header, 'Bearer ') !== 0) {
        return null;
    }
    $token = trim(substr($header, 7));
    if (strlen($token) < 32 || strlen($token) > 256) {
        return null;
    }
    return $token;
}

function requireAuth(PDO $pdo): array {
    $token = getBearerToken();
    if ($token === null) {
        respond(401, ['error' => 'Требуется авторизация.']);
    }

    $tokenHash = hash('sha256', $token);
    $stmt = $pdo->prepare(
        'SELECT u.id, u.name, u.email, u.created_at
         FROM auth_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.expires_at > UTC_TIMESTAMP()
         LIMIT 1'
    );
    $stmt->execute([$tokenHash]);
    $user = $stmt->fetch();

    if (!$user) {
        respond(401, ['error' => 'Сессия истекла или недействительна.']);
    }

    return ['user' => $user, 'token_hash' => $tokenHash];
}

function issueToken(PDO $pdo, string $userId, int $ttlSeconds): string {
    $token = bin2hex(random_bytes(32));
    $tokenHash = hash('sha256', $token);
    $expiresAt = gmdate('Y-m-d H:i:s', time() + $ttlSeconds);

    // Очищаем просроченные токены пользователя
    $cleanup = $pdo->prepare('DELETE FROM auth_tokens WHERE user_id = ? AND expires_at <= UTC_TIMESTAMP()');
    $cleanup->execute([$userId]);

    $insert = $pdo->prepare('INSERT INTO auth_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)');
    $insert->execute([$tokenHash, $userId, $expiresAt]);

    return $token;
}

function getChallengeSecret(array $config): string {
    $custom = trim((string) ($config['challenge_secret'] ?? ''));
    if ($custom !== '') {
        return $custom;
    }
    return hash('sha256', (string) ($config['db_name'] ?? '') . '|' . (string) ($config['db_pass'] ?? '') . '|shahkamera_challenge_v1');
}

function getClientIpHash(): string {
    $ip = (string) ($_SERVER['HTTP_X_REAL_IP'] ?? '');
    if ($ip === '' && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', (string) $_SERVER['HTTP_X_FORWARDED_FOR']);
        $ip = trim($parts[0]);
    }
    if ($ip === '') {
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    }
    return hash('sha256', $ip);
}

function ensureSecurityTables(PDO $pdo): bool {
    static $ready = null;
    if ($ready !== null) {
        return $ready;
    }
    try {
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS rate_limits (
              rate_key VARCHAR(96) NOT NULL PRIMARY KEY,
              attempts INT UNSIGNED NOT NULL DEFAULT 0,
              window_start DATETIME NOT NULL,
              blocked_until DATETIME NULL,
              INDEX idx_rate_limits_window (window_start)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $pdo->exec(
            "CREATE TABLE IF NOT EXISTS used_challenges (
              challenge_id CHAR(32) NOT NULL PRIMARY KEY,
              expires_at DATETIME NOT NULL,
              INDEX idx_used_challenges_exp (expires_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        $ready = true;
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

function checkRateLimitDb(PDO $pdo, string $rateKey, int $windowSeconds, int $maxHits, bool $record = true): bool {
    if (!ensureSecurityTables($pdo)) {
        return true;
    }
    try {
        $now = time();
        $nowSql = gmdate('Y-m-d H:i:s', $now);

        $stmt = $pdo->prepare('SELECT attempts, window_start, blocked_until FROM rate_limits WHERE rate_key = ? LIMIT 1');
        $stmt->execute([$rateKey]);
        $row = $stmt->fetch();

        if (!$row) {
            if ($record) {
                $ins = $pdo->prepare(
                    'INSERT INTO rate_limits (rate_key, attempts, window_start, blocked_until) VALUES (?, 1, ?, NULL)
                     ON DUPLICATE KEY UPDATE attempts = attempts + 1'
                );
                $ins->execute([$rateKey, $nowSql]);
            }
            return true;
        }

        if (!empty($row['blocked_until']) && strtotime((string) $row['blocked_until'] . ' UTC') > $now) {
            return false;
        }

        $windowStartTs = strtotime((string) $row['window_start'] . ' UTC');
        if ($windowStartTs === false || ($now - $windowStartTs) >= $windowSeconds) {
            if ($record) {
                $upd = $pdo->prepare('UPDATE rate_limits SET attempts = 1, window_start = ?, blocked_until = NULL WHERE rate_key = ?');
                $upd->execute([$nowSql, $rateKey]);
            }
            return true;
        }

        $attempts = (int) $row['attempts'];
        if ($attempts >= $maxHits) {
            return false;
        }

        if ($record) {
            $upd = $pdo->prepare('UPDATE rate_limits SET attempts = attempts + 1 WHERE rate_key = ?');
            $upd->execute([$rateKey]);
        }
        return true;
    } catch (Throwable $e) {
        return true;
    }
}

function base64UrlEncode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): ?string {
    $pad = strlen($data) % 4;
    if ($pad > 0) {
        $data .= str_repeat('=', 4 - $pad);
    }
    $decoded = base64_decode(strtr($data, '-_', '+/'), true);
    return $decoded === false ? null : $decoded;
}

function signChallengePayload(array $payload, string $secret): string {
    $encoded = base64UrlEncode((string) json_encode($payload, JSON_UNESCAPED_UNICODE));
    $sig = hash_hmac('sha256', $encoded, $secret);
    return $encoded . '.' . $sig;
}

function verifyChallengeToken(string $token, string $secret): ?array {
    $dot = strpos($token, '.');
    if ($dot === false || $dot === 0) {
        return null;
    }
    $encoded = substr($token, 0, $dot);
    $sigHex = substr($token, $dot + 1);
    if (!preg_match('/^[a-f0-9]{64}$/i', $sigHex)) {
        return null;
    }
    $expected = hash_hmac('sha256', $encoded, $secret);
    if (!hash_equals($expected, strtolower($sigHex))) {
        return null;
    }
    $json = base64UrlDecode($encoded);
    if ($json === null) {
        return null;
    }
    $data = json_decode($json, true);
    if (
        !is_array($data) ||
        !isset($data['id'], $data['nonce'], $data['a'], $data['b'], $data['issuedAt'], $data['exp']) ||
        !preg_match('/^[a-f0-9]{32}$/i', (string) $data['id'])
    ) {
        return null;
    }
    return $data;
}

function markChallengeUsed(PDO $pdo, string $challengeId, int $expMs): bool {
    if (!ensureSecurityTables($pdo)) {
        return true;
    }
    try {
        $pdo->exec('DELETE FROM used_challenges WHERE expires_at <= UTC_TIMESTAMP()');
        $expSql = gmdate('Y-m-d H:i:s', (int) ceil($expMs / 1000));
        $stmt = $pdo->prepare('INSERT INTO used_challenges (challenge_id, expires_at) VALUES (?, ?)');
        $stmt->execute([$challengeId, $expSql]);
        return true;
    } catch (PDOException $e) {
        // Duplicate primary key => already used
        if (($e->errorInfo[1] ?? null) === 1062 || $e->getCode() === '23000') {
            return false;
        }
        return true;
    } catch (Throwable $e) {
        return true;
    }
}

function isDisposableEmail(string $email): bool {
    static $domains = [
        '10minutemail.com', '10minutemail.net', '10minutemail.org', '20minutemail.com',
        'burnermail.io', 'crazymailing.com', 'discard.email', 'dispostable.com',
        'dropmail.me', 'emailondeck.com', 'fakeinbox.com', 'getairmail.com',
        'getnada.com', 'grr.la', 'guerrillamail.biz', 'guerrillamail.com',
        'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net', 'guerrillamail.org',
        'harakirimail.com', 'inboxkitten.com', 'mailcatch.com', 'maildrop.cc',
        'mailinator.com', 'mailinator.net', 'mailnesia.com', 'mintemail.com',
        'moakt.com', 'mohmal.com', 'mytemp.email', 'sharklasers.com',
        'spam4.me', 'spamgourmet.com', 'temp-mail.io', 'temp-mail.org',
        'temp-mail.ru', 'tempail.com', 'tempmail.com', 'tempmail.net',
        'tempmailo.com', 'throwawaymail.com', 'trash-mail.com', 'trashmail.com',
        'trashmail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
    ];
    $email = strtolower(trim($email));
    $at = strrpos($email, '@');
    if ($at === false || $at <= 0) {
        return true;
    }
    $local = substr($email, 0, $at);
    $domain = substr($email, $at + 1);
    if ($domain === '' || strpos($local, '..') !== false) {
        return true;
    }
    if (substr_count($local, '+') > 1 || strlen($local) > 52) {
        return true;
    }
    foreach ($domains as $blocked) {
        if ($domain === $blocked || substr($domain, -strlen('.' . $blocked)) === '.' . $blocked) {
            return true;
        }
    }
    return false;
}

function containsSuspiciousSpamName(string $name): bool {
    if ($name === '') {
        return true;
    }
    if (preg_match('/[<>@]/u', $name)) {
        return true;
    }
    if (preg_match('/(https?:\/\/|ftp:\/\/|www\.|t\.me\/|bit\.ly\/)/i', $name)) {
        return true;
    }
    if (preg_match('/[a-z0-9-]{2,}\.(com|ru|net|org|xyz|info|biz|top|click|site|online|club|me|io|su)\b/i', $name)) {
        return true;
    }
    if (preg_match('/(.)\1{5,}/u', $name)) {
        return true;
    }
    return false;
}

function isWeakPassword(string $password): bool {
    static $common = [
        '12345678', '123456789', '1234567890', '87654321', '00000000',
        '11111111', '22222222', 'password', 'password1', 'password123',
        'qwerty123', 'qwertyui', 'qwertyuiop', 'admin123', 'letmein1',
        'welcome1', 'iloveyou', 'abc12345', 'chess123', 'qazwsxed',
    ];
    if (in_array(strtolower($password), $common, true)) {
        return true;
    }
    if (preg_match('/^(.)\1+$/u', $password)) {
        return true;
    }
    return false;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$route = trim((string) ($_GET['route'] ?? ''), '/');
$ttl = (int) ($config['token_ttl_seconds'] ?? 604800);
$challengeSecret = getChallengeSecret($config);

if ($route === 'health' && $method === 'GET') {
    respond(200, ['ok' => true, 'version' => APP_VERSION]);
}

if ($route === 'auth/challenge' && $method === 'GET') {
    $ipHash = getClientIpHash();
    if (!checkRateLimitDb($pdo, 'chg_' . substr($ipHash, 0, 48), 300, 30, true)) {
        respond(429, ['error' => 'Слишком много запросов проверки. Подождите немного.']);
    }

    $a = random_int(2, 18);
    $b = random_int(2, 18);
    $nowMs = (int) round(microtime(true) * 1000);
    $nonce = bin2hex(random_bytes(12));
    $payload = [
        'id' => bin2hex(random_bytes(16)),
        'nonce' => $nonce,
        'a' => $a,
        'b' => $b,
        'issuedAt' => $nowMs,
        'exp' => $nowMs + (CHALLENGE_TTL_SECONDS * 1000),
    ];

    respond(200, [
        'challengeToken' => signChallengePayload($payload, $challengeSecret),
        'nonce' => $nonce,
        'difficultyPrefix' => POW_PREFIX,
        'question' => sprintf('Сколько будет %d + %d?', $a, $b),
        'minDelayMs' => MIN_FORM_FILL_MS,
    ]);
}

if ($route === 'auth/register' && $method === 'POST') {
    $ipHash = getClientIpHash();
    if (!checkRateLimitDb($pdo, 'reg15_' . substr($ipHash, 0, 48), 900, 6, true)) {
        respond(429, ['error' => 'Превышен лимит попыток регистрации. Повторите через 15 минут.']);
    }
    if (!checkRateLimitDb($pdo, 'reg24_' . substr($ipHash, 0, 48), 86400, 4, false)) {
        respond(429, ['error' => 'Достигнут суточный лимит регистраций с вашего IP-адреса.']);
    }

    $body = readJsonBody();

    // 1. Honeypot trap
    if (isset($body['website']) && trim((string) $body['website']) !== '') {
        respond(400, ['error' => 'Регистрация отклонена системой защиты от спама.']);
    }

    // 2. Signed single-use challenge + timing verification
    $challengeToken = (string) ($body['challengeToken'] ?? '');
    $challenge = $challengeToken !== '' ? verifyChallengeToken($challengeToken, $challengeSecret) : null;
    $nowMs = (int) round(microtime(true) * 1000);
    if ($challenge === null || $nowMs > (int) $challenge['exp']) {
        respond(400, ['error' => 'Срок действия проверочного кода истёк. Обновите вопрос.']);
    }
    if (($nowMs - (int) $challenge['issuedAt']) < MIN_FORM_FILL_MS) {
        respond(400, ['error' => 'Форма отправлена слишком быстро. Подождите пару секунд и повторите попытку.']);
    }
    if (!markChallengeUsed($pdo, (string) $challenge['id'], (int) $challenge['exp'])) {
        respond(400, ['error' => 'Проверочный код уже использован. Обновите вопрос.']);
    }

    // 3. Human arithmetic verification
    $answerRaw = trim((string) ($body['captchaAnswer'] ?? ''));
    if (!preg_match('/^\d{1,3}$/', $answerRaw) || (int) $answerRaw !== ((int) $challenge['a'] + (int) $challenge['b'])) {
        respond(400, ['error' => 'Неверный ответ на контрольный вопрос.']);
    }

    // 4. Proof-of-Work verification
    $powSolution = (string) ($body['powSolution'] ?? '');
    if (!preg_match('/^[a-z0-9]{1,32}$/i', $powSolution)) {
        respond(400, ['error' => 'Не пройдена криптографическая проверка браузера. Повторите попытку.']);
    }
    $powHash = hash('sha256', (string) $challenge['nonce'] . ':' . $powSolution);
    if (strpos($powHash, POW_PREFIX) !== 0) {
        respond(400, ['error' => 'Не пройдена криптографическая проверка браузера. Повторите попытку.']);
    }

    // 5. Payload validation & spam filtering
    $name = trim((string) ($body['name'] ?? ''));
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $password = (string) ($body['password'] ?? '');

    if (strLenUtf8($name) < 2 || strLenUtf8($name) > 60) {
        respond(400, ['error' => 'Имя должно содержать от 2 до 60 символов.']);
    }
    if (containsSuspiciousSpamName($name)) {
        respond(400, ['error' => 'Имя не должно содержать ссылки, HTML-теги или рекламный спам.']);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 120) {
        respond(400, ['error' => 'Введите корректный адрес электронной почты.']);
    }
    if (isDisposableEmail($email)) {
        respond(400, ['error' => 'Временные и одноразовые email-адреса запрещены для регистрации.']);
    }
    if (strlen($password) < 8 || strlen($password) > 128) {
        respond(400, ['error' => 'Пароль должен содержать от 8 до 128 символов.']);
    }
    if (isWeakPassword($password)) {
        respond(400, ['error' => 'Выбран слишком простой пароль. Используйте более надёжную комбинацию.']);
    }

    $check = $pdo->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
    $check->execute([$email]);
    if ($check->fetch()) {
        respond(409, ['error' => 'Пользователь с таким email уже зарегистрирован.']);
    }

    $userId = 'usr_' . bin2hex(random_bytes(8));
    $createdAt = gmdate('Y-m-d H:i:s');
    $passwordHash = password_hash($password, PASSWORD_DEFAULT);

    $insert = $pdo->prepare(
        'INSERT INTO users (id, name, email, password_hash, is_demo, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    );
    $insert->execute([$userId, $name, $email, $passwordHash, $createdAt]);
    checkRateLimitDb($pdo, 'reg24_' . substr($ipHash, 0, 48), 86400, 4, true);

    $token = issueToken($pdo, $userId, $ttl);
    respond(201, [
        'token' => $token,
        'user' => [
            'id' => $userId,
            'name' => $name,
            'email' => $email,
            'createdAt' => gmdate('c'),
        ],
    ]);
}

if ($route === 'auth/login' && $method === 'POST') {
    $ipHash = getClientIpHash();
    if (!checkRateLimitDb($pdo, 'login10_' . substr($ipHash, 0, 48), 600, 20, true)) {
        respond(429, ['error' => 'Слишком много попыток входа. Подождите немного.']);
    }

    $body = readJsonBody();
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $password = (string) ($body['password'] ?? '');

    $stmt = $pdo->prepare(
        'SELECT id, name, email, password_hash, created_at FROM users WHERE email = ? AND is_demo = 0 LIMIT 1'
    );
    $stmt->execute([$email]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        respond(401, ['error' => 'Неверный email или пароль.']);
    }

    $token = issueToken($pdo, $user['id'], $ttl);
    respond(200, [
        'token' => $token,
        'user' => [
            'id' => $user['id'],
            'name' => $user['name'],
            'email' => $user['email'],
            'createdAt' => $user['created_at'],
        ],
    ]);
}

if ($route === 'auth/logout' && $method === 'POST') {
    $auth = requireAuth($pdo);
    $del = $pdo->prepare('DELETE FROM auth_tokens WHERE token_hash = ?');
    $del->execute([$auth['token_hash']]);
    respond(200, ['ok' => true]);
}

if ($route === 'auth/me' && $method === 'GET') {
    $auth = requireAuth($pdo);
    respond(200, ['user' => $auth['user']]);
}

if ($route === 'games' && $method === 'GET') {
    $auth = requireAuth($pdo);
    $stmt = $pdo->prepare(
        'SELECT id, user_id AS userId, title, white_player AS whitePlayer, black_player AS blackPlayer,
                result, pgn, final_fen AS finalFen, moves_count AS movesCount, duration_sec AS durationSec,
                source_mode AS sourceMode, created_at AS createdAt
         FROM games
         WHERE user_id = ?
         ORDER BY created_at DESC'
    );
    $stmt->execute([$auth['user']['id']]);
    $games = $stmt->fetchAll();
    foreach ($games as &$g) {
        $g['movesCount'] = (int) $g['movesCount'];
        $g['durationSec'] = (int) $g['durationSec'];
    }
    respond(200, ['games' => $games]);
}

if ($route === 'games' && $method === 'POST') {
    $auth = requireAuth($pdo);
    $body = readJsonBody();

    $title = trim((string) ($body['title'] ?? ''));
    $white = trim((string) ($body['whitePlayer'] ?? 'Белые')) ?: 'Белые';
    $black = trim((string) ($body['blackPlayer'] ?? 'Чёрные')) ?: 'Чёрные';
    $result = (string) ($body['result'] ?? '*');
    $pgn = trim((string) ($body['pgn'] ?? ''));
    $finalFen = trim((string) ($body['finalFen'] ?? ''));
    $movesCount = max(0, min(1000, (int) ($body['movesCount'] ?? 0)));
    $durationSec = max(0, min(86400, (int) ($body['durationSec'] ?? 0)));
    $sourceMode = ($body['sourceMode'] ?? 'hardware') === 'simulator' ? 'simulator' : 'hardware';

    $validResults = ['1-0', '0-1', '1/2-1/2', '*'];
    if (!in_array($result, $validResults, true) || $title === '' || $pgn === '' || $finalFen === '') {
        respond(400, ['error' => 'Некорректные данные партии.']);
    }

    $gameId = 'gm_' . bin2hex(random_bytes(8));
    $createdAt = gmdate('Y-m-d H:i:s');

    $stmt = $pdo->prepare(
        'INSERT INTO games (id, user_id, title, white_player, black_player, result, pgn, final_fen, moves_count, duration_sec, source_mode, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([
        $gameId,
        $auth['user']['id'],
        subStrUtf8($title, 0, 140),
        subStrUtf8($white, 0, 80),
        subStrUtf8($black, 0, 80),
        $result,
        substr($pgn, 0, 32768),
        substr($finalFen, 0, 120),
        $movesCount,
        $durationSec,
        $sourceMode,
        $createdAt,
    ]);

    respond(201, [
        'game' => [
            'id' => $gameId,
            'userId' => $auth['user']['id'],
            'title' => subStrUtf8($title, 0, 140),
            'whitePlayer' => subStrUtf8($white, 0, 80),
            'blackPlayer' => subStrUtf8($black, 0, 80),
            'result' => $result,
            'pgn' => substr($pgn, 0, 32768),
            'finalFen' => substr($finalFen, 0, 120),
            'movesCount' => $movesCount,
            'durationSec' => $durationSec,
            'sourceMode' => $sourceMode,
            'createdAt' => gmdate('c'),
        ],
    ]);
}

if (preg_match('#^games/([a-zA-Z0-9_]+)$#', $route, $m) && $method === 'DELETE') {
    $auth = requireAuth($pdo);
    $stmt = $pdo->prepare('DELETE FROM games WHERE id = ? AND user_id = ?');
    $stmt->execute([$m[1], $auth['user']['id']]);
    if ($stmt->rowCount() === 0) {
        respond(404, ['error' => 'Партия не найдена.']);
    }
    respond(200, ['ok' => true]);
}

respond(404, ['error' => 'Маршрут API не найден.']);
