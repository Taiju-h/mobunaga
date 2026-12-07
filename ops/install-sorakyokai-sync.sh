#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ $EUID -ne 0 ]]; then echo 'sudo bash で実行してください。' >&2; exit 1; fi
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
WORKER="$ROOT/ops/sorakyokai-sync.php"
DB=/var/www/.nobunaga-db.ini
CFG=/var/www/.sorakyokai-github.ini
USER=sora-sync
PHP="$(command -v php || true)"
[[ -n "$PHP" && -r "$WORKER" && -r "$DB" ]] || { echo 'PHP・同期コード・既存DB設定を確認してください。' >&2; exit 1; }
"$PHP" -l "$WORKER"
"$PHP" -r 'exit(extension_loaded("curl")&&extension_loaded("pdo_mysql")?0:1);' || { echo 'PHP CLI に curl と pdo_mysql 拡張が必要です。' >&2; exit 1; }
command -v systemctl >/dev/null || { echo 'systemd が必要です。' >&2; exit 1; }
if ! id "$USER" >/dev/null 2>&1; then useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$USER"; fi
if ! runuser -u "$USER" -- test -r "$DB"; then
 command -v setfacl >/dev/null || { echo 'DB設定の読み取り権限付与に setfacl が必要です（Ubuntu: sudo apt install acl）。' >&2; exit 1; }
 setfacl -m "u:$USER:r" "$DB"
fi
if [[ ! -s "$CFG" ]]; then
 echo '非公開リポジトリ Taiju-h/sorakyokai-reports 専用の fine-grained PAT を入力してください。'
 echo '対象リポジトリはこの1件のみ、Contents: Read and write、Metadata: Read。チャットやGitには貼らないでください。'
 read -r -s -p 'GitHub token: ' token; echo
 [[ "$token" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'トークン形式が不正です。' >&2; exit 1; }
 install -m 0640 -o root -g "$USER" /dev/null "$CFG"
 printf '[github]\ntoken = "%s"\n' "$token" > "$CFG"
 unset token
fi
chown root:"$USER" "$CFG"; chmod 0640 "$CFG"
runuser -u "$USER" -- "$PHP" "$WORKER" --check
cat > /etc/systemd/system/sorakyokai-sync.service <<EOF
[Unit]
Description=Synchronize private Sorakyokai battle report queue
Wants=network-online.target
After=network-online.target
[Service]
Type=oneshot
User=$USER
Group=$USER
ExecStart=$PHP $WORKER
TimeoutStartSec=900
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
UMask=0077
EOF
cat > /etc/systemd/system/sorakyokai-sync.timer <<'EOF'
[Unit]
Description=Sync Sorakyokai screenshots every minute
[Timer]
OnBootSec=30s
OnUnitInactiveSec=60s
AccuracySec=5s
Unit=sorakyokai-sync.service
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl start sorakyokai-sync.service
systemctl enable --now sorakyokai-sync.timer
journalctl -u sorakyokai-sync.service -n 12 --no-pager
systemctl list-timers sorakyokai-sync.timer --no-pager
echo '同期を設定しました。非公開GitHubの queue/index.json を確認してください。'
