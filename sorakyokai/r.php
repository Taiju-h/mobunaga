<?php
declare(strict_types=1);

header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

$code = $_SERVER['QUERY_STRING'] ?? '';
if (!preg_match('/\A[A-Za-z0-9_-]{21}[AQgw]\z/', $code)) {
    http_response_code(400);
    header('Content-Type: text/plain; charset=utf-8');
    echo '招待リンクを確認してください。';
    exit;
}

$room = base64_decode(strtr($code, '-_', '+/') . '==', true);
if ($room === false || strlen($room) !== 16) {
    http_response_code(400);
    exit;
}

header('Location: strategy-map.html?room=' . bin2hex($room), true, 302);
exit;
