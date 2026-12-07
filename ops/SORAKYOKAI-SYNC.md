# 空の境界線 — スクショ同期・一括反映

## 構成

公開サイト → MySQL の `sora_submissions`（元画像）→ 非公開 GitHub の `queue/index.json` と画像 → 解析済み `results/index.json` → MySQL の公開情報 → 既存の公開ページ。

文字投稿は従来どおり即時公開され、画像同期対象にはならない。スクショは管理者確認前に公開しない。既存のMySQL写真は削除せず、未処理分を初回同期で取り込む。

## 初回設定（サーバー管理者のみ）

1. GitHubで **Taiju-h/sorakyokai-reports** を Private、READMEで初期化、mainブランチとして作成する。ChatGPTのGitHub接続にもこのリポジトリを許可する。
2. Fine-grained PATを作成する。対象はこのリポジトリのみ、Contents: Read and write、Metadata: Read。公開mobunagaの書き込み権限は不要。トークンはチャット・公開Git・URLに貼らない。
3. 本番サーバーで以下を実行する（PHP CLI 8.1以上、curl、pdo_mysql、systemdが必要）。

```sh
sudo /usr/local/bin/uzero-deploy mobunaga normal
cd /var/www/uzero.style/nobunaga
sudo bash ops/install-sorakyokai-sync.sh
```

画面に求められたPATを入力する。専用サービスユーザー sora-sync によって実行する。設定は /var/www/.sorakyokai-github.ini に権限0640で保管する。既存DB設定に必要な読み取りACLを付与する。DB権限・PHP・GitHubアクセスをチェック後、初回同期してタイマーを有効にする。

```sh
sudo systemctl start sorakyokai-sync.service
sudo journalctl -u sorakyokai-sync.service -n 30 --no-pager
sudo systemctl list-timers sorakyokai-sync.timer
```

自動同期は1分ごと（前回完了後）。失敗してもDBの元画像と未処理状態は残る。

## 画像の確認と一括公開

保管リポジトリの queue/index.json を読む。items の各要素には id、created_at、sha256、mime、bytes、encoding、parts、hint がある。parts は実在する保管リポジトリ内のパス。binary の場合は画像ファイルをbase64で取得し表示する。base64-chunks の場合は各 .b64 のテキストを順序通り取得し連結して画像に復元する（各チャンクは3で割り切れるバイト数、最後だけパディングされる）。SHA-256は元画像に対応する。hintは投稿時の任意入力であり、画像から確認する。

ユーザーの公開指示を受けたら、確認した項目だけを保管リポジトリの results/index.json に書く。既存の未適用結果を消さないよう、前の内容を読み込んでから更新する。

例（構造のみ、実データは画像に従う）:

```json
{
  "schema": 1,
  "items": [
    {
      "id": 123,
      "sha256": "<queue/index.json の実際の64桁の値>",
      "decision": "publish",
      "data": {
        "kind": "add",
        "player": "確認したプレイヤー名",
        "reading": "確認した読み、または未確認",
        "author": "投稿者名",
        "note": "",
        "troop": "弓",
        "units": [
          {"name": "武将1", "level": null, "rank": null, "role": "", "tactics": ["", "", ""]},
          {"name": "武将2", "level": null, "rank": null, "role": "", "tactics": ["", "", ""]},
          {"name": "武将3", "level": null, "rank": null, "role": "", "tactics": ["", "", ""]}
        ]
      }
    }
  ]
}
```

kind=add は既存プレイヤーの同一3武将編成なら更新、異なる3武将編成なら追加。kind=edit は既存編成の補完。未確認の値は null または空文字。武将不足や紫以下のみなど、掲載対象外と確定した画像は decision=skip と reason を指定して処理する。判読が難しいだけなら未処理のまま保留し、推測しない。

同期サービスは、受付番号・元写真SHA・現在の pending 状態を確認してからDBを更新する。結果適用後は queue/index.json から対象が外れる。すでに処理した結果を再適用しない。元画像のGit履歴とMySQL原本は保持する。公開データの削除は既存の管理画面で可能。

## 注意

- 保管リポジトリを公開に変更しない。Gitの履歴にも写真が残る。
- 認証情報はサーバー外・Git外に保管し、期限切れ時に更新する。
- GitHubのアクセス権や同期が失われた場合は、ログにエラーが出る。未処理写真のDB原本は維持される。
- GitHub接続から queue/index.json と画像が実際に取得でき、results/index.json の更新がDBへ反映されることを初回に確認する。未確認段階では本番動作完了とみなさない。
