#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $EUID -eq 0 ]] || { echo 'sudo bash で実行してください。' >&2; exit 1; }
WEB_USER="${1:-www-data}"
id "$WEB_USER" >/dev/null || { echo 'PHP-FPM の実行ユーザーを指定してください。' >&2; exit 1; }
WEB_GROUP="$(id -gn "$WEB_USER")"
systemctl cat sorakyokai-sync.service >/dev/null
SECRET=/var/www/.sorakyokai-webhook.secret
if [[ ! -s "$SECRET" ]]; then
  install -m 0640 -o root -g "$WEB_GROUP" /dev/null "$SECRET"
  openssl rand -hex 32 > "$SECRET"
fi
chown root:"$WEB_GROUP" "$SECRET"
chmod 0640 "$SECRET"
grep -Eq '^[a-f0-9]{64}$' "$SECRET" || { echo 'Webhook secret format is invalid' >&2; exit 1; }
cat > /etc/tmpfiles.d/sorakyokai-sync.conf <<EOF
d /run/sorakyokai-sync 0755 root root -
f /run/sorakyokai-sync/trigger 0600 $WEB_USER $WEB_GROUP -
EOF
systemd-tmpfiles --create /etc/tmpfiles.d/sorakyokai-sync.conf
runuser -u "$WEB_USER" -- test -r "$SECRET"
runuser -u "$WEB_USER" -- test -w /run/sorakyokai-sync/trigger
cat > /etc/systemd/system/sorakyokai-kick.path <<'EOF'
[Unit]
Description=Start Sorakyokai sync on upload or GitHub result notification
[Path]
PathChanged=/run/sorakyokai-sync/trigger
Unit=sorakyokai-sync.service
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now sorakyokai-kick.path
echo 'Webhook受信・即時同期を設置しました。既存の1分タイマーは保持しています。'
echo 'GitHub Webhook URL: https://nobunaga.mobs.tokyo/api/sorakyokai-webhook.php'
echo 'Secret は sudo cat /var/www/.sorakyokai-webhook.secret で確認し、GitHub の Secret 欄にだけ入力してください。'
