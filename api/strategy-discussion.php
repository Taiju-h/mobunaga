<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(int $status, array $data): never {
    http_response_code($status);
    echo json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_UNICODE);
    exit;
}

$room = $_GET['room'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
if (!is_string($room) || !preg_match('/\A[a-f0-9]{32}\z/', $room)) {
    reply(400, ['error' => '招待リンクが無効です']);
}
if (!in_array($method, ['GET', 'POST'], true)) {
    reply(405, ['error' => 'Unsupported method']);
}

$directory = sys_get_temp_dir() . '/mobunaga-strategy-discussions';
$path = $directory . '/' . $room . '.json';
$empty = ['revision' => 0, 'pieces' => [], 'messages' => []];
if ($method === 'GET' && !is_file($path)) {
    reply(200, $empty);
}
if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
    reply(503, ['error' => '作戦ルームに接続できません']);
}

if ($method === 'POST') {
    if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
        reply(415, ['error' => 'JSON required']);
    }
    $raw = file_get_contents('php://input', false, null, 0, 8193);
    $input = is_string($raw) && strlen($raw) <= 8192 ? json_decode($raw, true, 8) : null;
    $id = $input['id'] ?? '';
    $action = $input['action'] ?? '';
    if (!is_string($id) || !preg_match('/\A[a-f0-9-]{36}\z/', $id) ||
        !in_array($action, ['message', 'piece', 'remove'], true)) {
        reply(400, ['error' => '入力を確認してください']);
    }
    $item = ['id' => $id];
    $map = $input['mapId'] ?? null;
    if ($action === 'piece' || $map !== null) {
        $x = $input['x'] ?? null;
        $y = $input['y'] ?? null;
        if (!is_string($map) || !preg_match('/\A[a-z0-9-]{1,48}\z/', $map) ||
            (!is_int($x) && !is_float($x)) || (!is_int($y) && !is_float($y)) ||
            $x < 0 || $x > 1200 || $y < 0 || $y > 800) {
            reply(400, ['error' => '地図上の位置が無効です']);
        }
        $item += ['mapId' => $map, 'x' => round($x, 2), 'y' => round($y, 2)];
    }
    if ($action === 'message') {
        foreach (['name' => 80, 'text' => 2000, 'author' => 36] as $key => $limit) {
            $value = $input[$key] ?? null;
            if (!is_string($value) || trim($value) === '' || strlen($value) > $limit) {
                reply(400, ['error' => '名前または発言の長さを確認してください']);
            }
            $item[$key] = trim($value);
        }
        $icon = $input['icon'] ?? '';
        if (!is_string($icon) || (!preg_match('/\A[a-z0-9][a-z0-9_-]{0,79}\z/', $icon) &&
            !in_array($icon, ['⛩️', '🐦‍⬛', '🐯', '🦊', '🌙', '⚑'], true))) {
            reply(400, ['error' => 'アイコンを選んでください']);
        }
        $item['icon'] = $icon;
    }
    if ($action === 'piece') {
        $label = $input['label'] ?? '';
        $side = $input['side'] ?? '';
        $condition = $input['condition'] ?? '';
        $count = $input['count'] ?? null;
        if (!is_string($label) || strlen($label) > 100 ||
            !in_array($side, ['ally', 'enemy'], true) ||
            !in_array($condition, ['未評価', '優勢', '均衡', '劣勢'], true) ||
            !is_int($count) || $count < 0 || $count > 999999) {
            reply(400, ['error' => '部隊の入力を確認してください']);
        }
        $item += ['label' => trim($label), 'side' => $side, 'condition' => $condition, 'count' => $count];
    }
}

$lock = @fopen($path . '.lock', 'c');
if (!$lock || !flock($lock, $method === 'POST' ? LOCK_EX : LOCK_SH)) {
    reply(503, ['error' => '作戦ルームに接続できません']);
}
$data = $empty;
if (is_file($path)) {
    $data = json_decode((string) file_get_contents($path), true);
    if (!is_array($data)) {
        reply(503, ['error' => '作戦ルームを読み込めません']);
    }
}
if ($method === 'POST') {
    $key = $action === 'message' ? 'messages' : 'pieces';
    $index = array_search($id, array_column($data[$key], 'id'), true);
    if ($action === 'remove' && $index !== false) {
        array_splice($data[$key], $index, 1);
    } elseif ($action === 'piece' && $index !== false) {
        $data[$key][$index] = $item;
    } elseif ($action !== 'remove' && $index === false) {
        if (count($data[$key]) >= ($key === 'messages' ? 1000 : 250)) {
            reply(409, ['error' => 'このルームの登録上限に達しました']);
        }
        $data[$key][] = $item;
    }
    $data['revision']++;
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE);
    $temporary = $path . '.new';
    if ($encoded === false || file_put_contents($temporary, $encoded) !== strlen($encoded) ||
        !rename($temporary, $path)) {
        reply(503, ['error' => '変更を保存できませんでした']);
    }
}
flock($lock, LOCK_UN);
fclose($lock);
reply(200, $data);
