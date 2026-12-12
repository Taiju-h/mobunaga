<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(int $status, array $data): never {
    if ($status === 200 && defined('STRATEGY_ADMIN_RETURN')) {
        header('Location: ' . STRATEGY_ADMIN_RETURN, true, 303);
        exit;
    }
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
$empty = ['revision' => 0, 'pieces' => [], 'messages' => [], 'plans' => [], 'drawings' => []];
if ($method === 'GET' && !is_file($path)) {
    reply(200, $empty);
}
if (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) {
    reply(503, ['error' => '作戦ルームに接続できません']);
}

if ($method === 'POST') {
    $fromAdmin = defined('STRATEGY_ADMIN_RETURN');
    if (!$fromAdmin && !str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
        reply(415, ['error' => 'JSON required']);
    }
    $raw = file_get_contents('php://input', false, null, 0, 65537);
    $input = $fromAdmin ? ['action' => 'retract', 'id' => $_POST['message_id'] ?? ''] :
        (is_string($raw) && strlen($raw) <= 65536 ? json_decode($raw, true, 8) : null);
    $id = $input['id'] ?? '';
    $action = $input['action'] ?? '';
    if (!is_string($id) || !preg_match('/\A[a-f0-9-]{36}\z/', $id) ||
        !in_array($action, ['message', 'piece', 'remove', 'plan', 'drawing', 'retract'], true)) {
        reply(400, ['error' => '入力を確認してください']);
    }
    $item = ['id' => $id];
    $planId = $input['planId'] ?? null;
    if ($planId !== null && (!is_string($planId) || !preg_match('/\A[a-f0-9-]{36}\z/', $planId))) {
        reply(400, ['error' => '作戦案を確認してください']);
    }
    if ($action === 'plan') {
        $name = $input['name'] ?? '';
        $baseMap = $input['baseMap'] ?? '';
        if (!is_string($name) || trim($name) === '' || strlen($name) > 120 ||
            !in_array($baseMap, ['kyushu', 'iwao-detail'], true)) {
            reply(400, ['error' => '作戦案名と地図を確認してください']);
        }
        $item += ['name' => trim($name), 'baseMap' => $baseMap];
    }
    if ($action === 'drawing') {
        if ($planId === null) reply(400, ['error' => '作戦案を選んでください']);
        $item = ['planId' => $planId, 'author' => $id];
        foreach (['arrows', 'strokes', 'notes'] as $key) {
            $annotations = $input[$key] ?? null;
            if (!is_array($annotations) || !array_is_list($annotations) || count($annotations) > 100) {
                reply(400, ['error' => '書き込みが多すぎます']);
            }
            $item[$key] = array_map(static function ($mark) use ($key) {
                if (!is_array($mark)) reply(400, ['error' => '書き込みが無効です']);
                $convert = static function ($value, int $limit): float {
                    if ((!is_int($value) && !is_float($value)) || !is_finite((float) $value) ||
                        $value < 0 || $value > $limit) {
                        reply(400, ['error' => '書き込みの座標が無効です']);
                    }
                    return round((float) $value, 2);
                };
                $point = static function ($value) use ($convert): array {
                    if (!is_array($value)) reply(400, ['error' => '書き込みの座標が無効です']);
                    return ['x' => $convert($value['x'] ?? null, 1200), 'y' => $convert($value['y'] ?? null, 800)];
                };
                if ($key === 'arrows') {
                    return ['x1' => $convert($mark['x1'] ?? null, 1200), 'y1' => $convert($mark['y1'] ?? null, 800),
                        'x2' => $convert($mark['x2'] ?? null, 1200), 'y2' => $convert($mark['y2'] ?? null, 800)];
                }
                if ($key === 'strokes') {
                    $points = $mark['points'] ?? null;
                    if (!is_array($points) || !array_is_list($points) || count($points) > 1501) {
                        reply(400, ['error' => '手書きの点が多すぎます']);
                    }
                    return ['points' => array_map($point, $points)];
                }
                $text = $mark['text'] ?? '';
                if (!is_string($text) || strlen($text) > 2000) reply(400, ['error' => 'メモが長すぎます']);
                $noteId = $mark['id'] ?? '';
                if (!is_string($noteId) || strlen($noteId) > 36) reply(400, ['error' => 'メモが無効です']);
                return $point($mark) + ['id' => $noteId, 'text' => $text];
            }, $annotations);
        }
    }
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
    $deleteKey = $input['deleteKey'] ?? null;
    if (($action === 'retract' && !$fromAdmin) || $deleteKey !== null) {
        if (!is_string($deleteKey) || !preg_match('/\A[a-f0-9]{64}\z/', $deleteKey)) {
            reply(400, ['error' => '取り消し情報を確認できません']);
        }
    }
    if ($action === 'message') {
        if ($deleteKey !== null) $item['deleteHash'] = hash('sha256', $deleteKey);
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
        if ($planId !== null) $item['planId'] = $planId;
    }
    if ($action === 'piece') {
        $label = $input['label'] ?? '';
        $side = $input['side'] ?? '';
        $condition = $input['condition'] ?? '';
        $count = $input['count'] ?? null;
        if (!is_string($label) || strlen($label) > 100 ||
            !in_array($side, ['ally', 'enemy', 'friendly'], true) ||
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
$data += $empty;
if ($method === 'POST') {
    if ($planId !== null && !in_array($planId, array_column($data['plans'], 'id'), true)) {
        reply(404, ['error' => '作戦案がありません']);
    }
    if ($action === 'retract') {
        $index = array_search($id, array_column($data['messages'], 'id'), true);
        if ($index === false) reply(404, ['error' => '投稿が見つかりません']);
        $deleteHash = $data['messages'][$index]['deleteHash'] ?? null;
        if (!$fromAdmin && (!is_string($deleteHash) || !hash_equals($deleteHash, hash('sha256', $deleteKey)))) {
            reply(403, ['error' => 'この投稿は取り消せません']);
        }
        $data['messages'][$index]['retracted'] = true;
    } elseif ($action === 'plan') {
        if (!in_array($id, array_column($data['plans'], 'id'), true)) {
            if (count($data['plans']) >= 30) reply(409, ['error' => '作戦案は30件までです']);
            $data['plans'][] = $item;
        }
    } elseif ($action === 'drawing') {
        $index = null;
        foreach ($data['drawings'] as $position => $layer) {
            if ($layer['planId'] === $planId && $layer['author'] === $id) {
                $index = $position;
                break;
            }
        }
        if (!$item['arrows'] && !$item['strokes'] && !$item['notes']) {
            if ($index !== null) array_splice($data['drawings'], $index, 1);
        } elseif ($index !== null) {
            $data['drawings'][$index] = $item;
        } else {
            if (count($data['drawings']) >= 120) reply(409, ['error' => '書き込みの登録上限に達しました']);
            $data['drawings'][] = $item;
        }
    } else {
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
    }
    $data['revision']++;
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE);
    if (is_string($encoded) && strlen($encoded) > 3145728) reply(409, ['error' => '作戦ルームの保存容量に達しました']);
    $temporary = $path . '.new';
    if ($encoded === false || file_put_contents($temporary, $encoded) !== strlen($encoded) ||
        !rename($temporary, $path)) {
        reply(503, ['error' => '変更を保存できませんでした']);
    }
}
flock($lock, LOCK_UN);
fclose($lock);
if ($method === 'GET' && ($_GET['since'] ?? null) === (string) $data['revision']) {
    reply(200, ['revision' => $data['revision']]);
}
$data['messages'] = array_values(array_filter($data['messages'], static fn(array $message): bool => empty($message['retracted'])));
foreach ($data['messages'] as &$message) unset($message['deleteHash']);
unset($message);
reply(200, $data);
