# FIT QUEST v1.0 RC1 Preview

筋トレを記録し、部位別経験値やポイントをためるブラウザアプリです。ビルドや外部APIは不要です。GitHub Pagesではリポジトリのルートを公開元に設定できます。

公開URLは https://springtree0111-rgb.github.io/fit-quest-preview/ です。このリポジトリの `main` のルートをGitHub Pagesの公開元にします。

## 次のバージョンを試す

1. [本番リポジトリ](https://github.com/springtree0111-rgb/fit-quest) の対象ブランチ・コミットを確認します。前回取り込んだコミットは変更履歴にあります。
2. テスト用リポジトリで作業ブランチを作り、前回と今回の本番ソースの差分を確認して取り込みます。保存・復元の変更は、テスト専用キーと明示的なJSON取り込みを維持するよう適用します。
3. 自動テストを実行し、公開差分に個人情報、実データのバックアップ、非公開素材、認証情報が含まれないことを確認します。テスト用リポジトリの `main` に反映すると同じURLに再公開されます。

## ファイル構成

| パス | 役割 |
|---|---|
| `index.html` / `style.css` | 画面の骨組みとスタイル |
| `js/app.mjs` / `js/render.mjs` | 画面操作と描画 |
| `js/catalog.mjs` | 種目、プログラム、フォーム文、テンポの初期値、衣装 |
| `js/workout.mjs` | セット記録、種目の出し入れ、推定1RM |
| `js/audio.mjs` | 音声合成、テンポガイド、休憩タイマー |
| `js/storage.mjs` | 保存、入力検証、移行、競合検知 |
| `js/progression.mjs` / `js/adventure.mjs` | 成長、報酬、交流、冒険 |
| `tests/` | 筋トレと保存の自動テスト |

## 起動方法

Python 3でリポジトリのルートから次を実行し、ブラウザで `http://localhost:8000/` を開きます。公開環境ではHTTPSを使います。

```sh
python3 -m http.server 8000
```

現在のSafari、Chrome、Edgeなど、Web LocksとES Modulesに対応したブラウザを使ってください。Web Locksが利用できない環境では、閲覧とバックアップ出力が可能で、保存操作はエラーになります。音声の可否や声質はOSとブラウザの音声合成に依存します。

## テスト方法

Node.js 20以降で実行します。パッケージのインストールは不要です。

```sh
node --test tests/*.test.mjs
```

## 保存方式

- テスト環境はブラウザの `localStorage` の `fitquest-preview:save` だけを使います。キーはアプリのバージョンを更新しても共通です。
- 本番データを試す場合は、本番の設定でJSONを出力し、テスト環境の設定でファイルを選び、置き換え確認を承認します。0.2と0.3のバックアップを取り込めます。本番の保存キーは読み取り・書き込みの対象外です。
- Web Locksでタブ間の書き込みを直列化し、保存直前に読込時のデータと比較します。競合時は画面の案内に従って再読み込みしてください。
- 読み込めないデータは元の値を保持します。設定で元データの出力や、確認後のバックアップ復元ができます。
- 実施中のセッションも保存します。休憩タイマーは画面切替の間は動き続け、ページの再読み込みで終了します。

## ブラウザの自動テスト

Python 3とPlaywrightを使います。テストはローカルで自動起動するHTTPサーバーと、テストごとに独立したブラウザコンテキストで実行します。保存・復元にはダミーデータを使います。

```sh
python3 -m pip install -r tests/browser/requirements.txt
python3 -m playwright install chromium webkit
python3 -B -m unittest discover -s tests/browser -v
FITQUEST_BROWSER=webkit python3 -B -m unittest discover -s tests/browser -v
```

Linuxでブラウザのシステム依存パッケージが不足する場合は、Playwrightの `install --with-deps chromium webkit` を使います。既存のChromiumを使う場合は `FITQUEST_BROWSER_EXECUTABLE` に実行ファイルのパスを設定できます。

音声テストは発話の依頼順、キューのキャンセル、秒数設定、進捗表示、停止を確認します。iPad固有の音声合成や聞き取りやすさは実機で確認します。

## コンテンツ管理

設定からコンテンツ管理を開けます。交流では、ダミーコンテンツの発見、会話、シナリオ再生を試せます。プレイヤー保存とIndexedDBのコンテンツ保存は独立しています。初期ダミーは空のライブラリで読み込み済みです。更新版を既存端末へ加える場合は管理画面からパッケージを取り込みます。

- [コンテンツ管理仕様](docs/content-management.md)
- [データスキーマ](docs/content-schema.md)
- [作成ガイド](docs/content-packages.md)
- [サンプルJSON](content/demo-v04.json)
- [共通条件判定](docs/conditions.md)

## キャラクターと交流

交流には初期トレーナーが登場します。他の人物とは筋トレ開始時に、条件に応じて出会います。ノベルは途中保存でき、読了した内容はコレクションの「思い出」から再閲覧できます。プライバシーモードは設定から選択できます。

- [キャラクター仕様](docs/characters.md)
- [遭遇仕様](docs/encounters.md)
- [親密度・絆・パートナー仕様](docs/relationships.md)
- [ビジュアルノベル仕様](docs/visual-novel.md)
- [0.5 ダミーパッケージ](content/demo-v05.json)

## 身体・アバター

ホームの「身体とアバター」で週間更新、画像取り込み、成長アルバム、身体測定、写真比較、着せ替えを利用できます。「アバター検証」はレベルや日付、失敗を独立データで再現します。身体写真は端末内に保持します。

- [アバター](docs/avatar.md)
- [部位別成長](docs/avatar-growth.md)
- [週間更新](docs/weekly-avatar.md)
- [画像生成リクエスト](docs/avatar-request.md)
- [外部生成ガイド](docs/avatar-generation-guide.md)
- [身体管理](docs/body-management.md)
- [着せ替え](docs/wardrobe.md)

## 冒険者ギルド

「冒険」からギルドを開き、探索・装備・クエスト・履歴を切り替えます。「設定 → RPG検証」はメモリ上の独立したサンドボックスです。能力、装備、日時、勝敗、イベント、乱数、レアリティ、同行とクエストを試せます。

- [能力値](docs/rpg-stats.md) · [冒険](docs/adventure-system.md) · [戦闘](docs/battle.md)
- [装備・アイテム](docs/rpg-equipment.md) · [クエスト](docs/rpg-quests.md) · [報酬](docs/rpg-rewards.md) · [共同冒険](docs/rpg-companions.md)

## Ver.0.8の運営機能

「コレクション → ショップ・宝箱・イベント」で運営メニューを開きます。検証用のPT、日時、宝箱のレアリティ、更新プレビューを操作する場合は「設定 → 運営検証」を開きます。検証データはメモリ内に保存するため、通常のテスト版の進行に反映されません。手動コンテンツ更新のサンプルは「設定 → コンテンツ管理」で取り込めます。

- [共通報酬](docs/common-rewards.md) / [宝箱と抽選](docs/chests.md) / [PT経済](docs/pt-economy.md)
- [ショップと交換](docs/shop-exchange.md) / [イベント](docs/festivals.md) / [復刻](docs/festival-reruns.md)
- [お知らせ](docs/bulletins.md) / [コンテンツ更新](docs/content-distribution.md) / [日本時間と旧版移行](docs/game-time.md)
- [運営ダミー](content/demo-v08.json) / [手動更新サンプル](content/demo-v08-update.json)

## Ver.0.9の端末移行とPWA

「設定 → 端末移行・バックアップ」でJSONを書き出し、移行先で検証・復元します。身体写真は既定で除外されます。利用端末を切り替える前に最新のファイルを作ってください。実クラウド設定は不要です。オフライン利用は最初にオンラインでシェルを準備します。

- [同期サービス比較](docs/sync-services-v09.md) ・ [同期、アクセス制御、PT整合性](docs/sync-and-consistency.md)
- [オフラインとPWA](docs/offline-pwa.md) ・ [バックアップ・移行・容量管理](docs/backup-migration-v09.md)
- [コンテンツ配信](docs/content-distribution.md) ・ [Windowsでの制作と登録](docs/content-authoring-v09.md)
- [実機確認・リリース前チェック](docs/release-checklist-v09.md)

## Ver.0.9.1 正式リリース準備

- [暗号化・バックアップ・移行](docs/encrypted-backup.md)
- [コンテンツ制作総合ガイドとテンプレート集](docs/authoring-guide.md) ・ [取り込み用JSON](content/templates/authoring-sample.json)
- [正式移行ガイド](docs/official-migration.md) ・ [実機確認とリリース判定](docs/release-checklist-v091.md)

## Ver.1.0a 本人アバター

- [非公開の基準デザイン・素材登録・パッケージ仕様](docs/private-self-avatar.md)
- [週間成長画像の制作手順と生成リクエスト仕様](docs/avatar-weekly-design.md)

## Ver.1.0a.1 ホームと画像素材

[キャラクター・背景の制作仕様、透過素材と個別差し替え、画角設定](docs/avatar-display-and-art.md)

## v1.0b 画像素材の制作

画像素材スタジオの操作、素材仕様、トレーナー用パッケージは [制作ガイド](docs/character-art-v10b.md) を参照してください。

## 固定素材フォルダ

Windowsでは既存の「GPT用フォルダー」の直下にある `FIT_QUEST_ASSETS` を使用します。投入先、台帳、自動仕分け、Previewへの反映と復元の手順は [RC3 素材管理とフォーム](docs/rc3-assets-and-form.md) を参照してください。
