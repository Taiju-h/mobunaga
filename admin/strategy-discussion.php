<?php
declare(strict_types=1);

header('Cache-Control: no-store, private');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
session_name('mobunaga_admin');
session_set_cookie_params([
    'lifetime' => 0, 'path' => '/admin/', 'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'httponly' => true, 'samesite' => 'Strict',
]);
session_start();
if (array_key_exists('session', $_GET)) {
    header('Content-Type: application/json; charset=utf-8');
    if (empty($_SESSION['authorized'])) {
        http_response_code(401);
        echo '{}';
        exit;
    }
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    echo json_encode(['csrf' => $_SESSION['csrf']]);
    exit;
}
if (empty($_SESSION['authorized'])) {
    header('Location: /admin/');
    exit;
}
$_SESSION['csrf'] ??= bin2hex(random_bytes(32));

function strategyEscape(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$room = '';
$input = $_GET['room'] ?? '';
if (is_string($input)) {
    $input = trim($input);
    if (preg_match('/\A[a-f0-9]{32}\z/', $input)) {
        $room = $input;
    } elseif (preg_match('~\Ahttps://nobunaga\.mobs\.tokyo/sorakyokai/r\.php\?([A-Za-z0-9_-]{21}[AQgw])\z~', $input, $match)) {
        $bytes = base64_decode(strtr($match[1], '-_', '+/') . '==', true);
        if ($bytes !== false && strlen($bytes) === 16) $room = bin2hex($bytes);
    } elseif (preg_match('~\Ahttps://nobunaga\.mobs\.tokyo/sorakyokai/strategy-map\.html\?room=([a-f0-9]{32})\z~', $input, $match)) {
        $room = $match[1];
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrf = $_POST['csrf'] ?? '';
    if ($room === '' || !is_string($csrf) || !hash_equals($_SESSION['csrf'], $csrf)) {
        http_response_code(403);
        exit('操作を確認できません。');
    }
    $_GET['room'] = $room;
    define('STRATEGY_ADMIN_RETURN', '/admin/strategy-discussion.php?room=' . $room);
    require __DIR__ . '/../api/strategy-discussion.php';
    exit;
}

$messages = [];
$error = '';
if ($room !== '') {
    $path = sys_get_temp_dir() . '/mobunaga-strategy-discussions/' . $room . '.json';
    if (is_file($path)) {
        $data = json_decode((string) file_get_contents($path), true);
        if (is_array($data['messages'] ?? null)) {
            $messages = array_filter($data['messages'], static fn(array $message): bool => empty($message['retracted']));
        } else {
            $error = '作戦ルームの履歴を読み込めませんでした。';
        }
    }
} elseif ($input !== '') {
    $error = '作戦ルームの招待リンクを確認してください。';
}
?>
<!doctype html>
<html lang="ja">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>作戦チャット管理</title>
<style>
body{color-scheme:dark;background:#111923;color:#eef3f7;font:16px/1.5 system-ui,sans-serif}
main{max-width:740px;margin:auto;padding:16px}article,form{margin:8px 0}article{padding:12px;background:#1c2936;border-radius:8px}
article p{white-space:pre-wrap;overflow-wrap:anywhere}input,button{font:inherit;padding:6px}
input[type=url]{box-sizing:border-box;width:min(100%,510px)}a{color:#aedeff}
</style></head>
<body><main>
<a href="/admin/">管理画面</a>
<h1>作戦チャット管理</h1>
<form method="get">
  <label>作戦ルームの招待リンク <input name="room" type="url" required></label>
  <button>履歴を表示</button>
</form>
<?php if ($error !== ''): ?><p role="alert"><?=strategyEscape($error)?></p><?php endif; ?>
<?php if ($room !== '' && !$messages && $error === ''): ?><p>表示中の投稿はありません。</p><?php endif; ?>
<?php foreach ($messages as $message): ?>
<article id="message-<?=strategyEscape($message['id'])?>">
  <strong><?=strategyEscape($message['name'])?></strong>
  <p><?=strategyEscape($message['text'])?></p>
  <details>
    <summary>取り消し</summary>
    <form method="post" action="?room=<?=strategyEscape($room)?>">
      <input type="hidden" name="csrf" value="<?=strategyEscape($_SESSION['csrf'])?>">
      <input type="hidden" name="message_id" value="<?=strategyEscape($message['id'])?>">
      <button type="submit">この投稿を取り消す</button>
    </form>
  </details>
</article>
<?php endforeach; ?>
</main></body></html>
