<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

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

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$route = trim((string) ($_GET['route'] ?? ''), '/');
$ttl = (int) ($config['token_ttl_seconds'] ?? 604800);

if ($route === 'health' && $method === 'GET') {
    respond(200, ['ok' => true]);
}

if ($route === 'auth/register' && $method === 'POST') {
    $body = readJsonBody();
    $name = trim((string) ($body['name'] ?? ''));
    $email = strtolower(trim((string) ($body['email'] ?? '')));
    $password = (string) ($body['password'] ?? '');

    if (strLenUtf8($name) < 2 || strLenUtf8($name) > 60) {
        respond(400, ['error' => 'Имя должно содержать от 2 до 60 символов.']);
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 120) {
        respond(400, ['error' => 'Введите корректный адрес электронной почты.']);
    }
    if (strlen($password) < 8 || strlen($password) > 128) {
        respond(400, ['error' => 'Пароль должен содержать от 8 до 128 символов.']);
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

if ($route === 'auth/demo' && $method === 'POST') {
    if (empty($config['enable_demo_login'])) {
        respond(403, ['error' => 'Демо-вход отключён в настройках продакшн-сервера.']);
    }
    $stmt = $pdo->prepare('SELECT id, name, email, created_at FROM users WHERE is_demo = 1 LIMIT 1');
    $stmt->execute();
    $demoUser = $stmt->fetch();
    if (!$demoUser) {
        respond(404, ['error' => 'Демо-пользователь не настроен в базе.']);
    }
    $token = issueToken($pdo, $demoUser['id'], $ttl);
    respond(200, ['token' => $token, 'user' => $demoUser]);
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
