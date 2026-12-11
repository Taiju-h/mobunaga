<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function respond(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_UNICODE);
    exit;
}

$room = $_GET['room'] ?? '';
if (!is_string($room) || !preg_match('/\A[a-f0-9]{32}\z/', $room)) {
    respond(400, ['error' => 'Invalid room']);
}
$method = $_SERVER['REQUEST_METHOD'];
if ($method !== 'GET' && $method !== 'POST') {
    respond(405, ['error' => 'Unsupported method']);
}

$request = null;
if ($method === 'POST') {
    if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
        respond(415, ['error' => 'JSON required']);
    }
    $json = file_get_contents('php://input', false, null, 0, 262145);
    if ($json === false || strlen($json) > 262144) {
        respond(413, ['error' => 'Board is too large']);
    }
    $request = json_decode($json, true, 24);
    $author = $request['author'] ?? '';
    $action = $request['action'] ?? '';
    $board = $request['data'] ?? null;
    if (!is_string($author) || !preg_match('/\A[0-9a-f-]{36}\z/', $author) ||
        !in_array($action, ['start', 'update', 'stop'], true)) {
        respond(400, ['error' => 'Invalid presentation']);
    }
    if ($action !== 'stop') {
        if (!is_array($board) || ($board['presenter'] ?? null) !== $author ||
            !is_string($board['mapId'] ?? null)) {
            respond(400, ['error' => 'Invalid board']);
        }
        foreach (['arrows', 'strokes', 'notes'] as $key) {
            if (!is_array($board[$key] ?? null) || !array_is_list($board[$key])) {
                respond(400, ['error' => 'Invalid annotations']);
            }
        }
    }
}

$directory = sys_get_temp_dir() . '/mobunaga-strategy-rooms';
$path = $directory . '/' . $room . '.json';
$empty = ['revision' => 0, 'updated' => 0, 'board' => null];
if ($method === 'GET' && !is_file($path)) {
    respond(200, $empty);
}
if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
    respond(503, ['error' => 'Room storage is unavailable']);
}
$handle = @fopen($path, $method === 'POST' ? 'c+' : 'r');
if (!$handle || !flock($handle, $method === 'POST' ? LOCK_EX : LOCK_SH)) {
    respond(503, ['error' => 'Room storage is unavailable']);
}
$current = json_decode(stream_get_contents($handle), true) ?: $empty;
if ($current['updated'] < time() - 3600) {
    $current['board'] = null;
}
if ($method === 'POST') {
    if ($action === 'start' || ($current['board']['presenter'] ?? null) === $author) {
        $current = [
            'revision' => max($current['revision'] + 1, (int) (microtime(true) * 1000)),
            'updated' => time(),
            'board' => $action === 'stop' ? null : $board,
        ];
        rewind($handle);
        if (!ftruncate($handle, 0) || fwrite($handle, json_encode($current)) === false || !fflush($handle)) {
            respond(503, ['error' => 'Could not save the board']);
        }
    }
}
flock($handle, LOCK_UN);
fclose($handle);

if ($method === 'POST' && random_int(1, 100) === 1) {
    foreach (new DirectoryIterator($directory) as $file) {
        if ($file->isFile() && $file->getMTime() < time() - 7200) {
            @unlink($file->getPathname());
        }
    }
}
respond(200, $current);
