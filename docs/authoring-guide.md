# FIT QUEST コンテンツ制作総合ガイド

正式題材を制作する際は、ChatGPT等にこの文書、[データスキーマ](content-schema.md)、[条件仕様](conditions.md)、[実際に取り込めるサンプル](../content/templates/authoring-sample.json) を渡してください。「既存IDを変更しない。氏名や本文を検証レポートに出さない。明記されていないデータ型を追加しない。素材は非公開として扱う」と指定します。サンプルはダミーのみです。

## 共通仕様

`fitquest-content` の `schemaVersion: 1` を使います。パッケージの必須項目は `id,version,app,entries`。 `app` には `min,max` を指定します。エントリーの必須項目は `id,type,name,enabled,visibility,data`。IDは英小文字から始まる半角英数字・ドット・アンダースコア・ハイフン、最大80文字です。数字から始まるIDも有効です。既存IDの型は変更しません。任意の `unlock,reveal,hint,once` を使い、未知のキャラクターは `visibility: "hidden"`、公開条件を設定する場合は `reveal` を使用します。パッケージ上限24 MiB・2,000件です。

## 制作テンプレート集

全行の実行用サンプルは [authoring-sample.json](../content/templates/authoring-sample.json) にあります。各行のIDで参照してください。

| テンプレート | JSONのID | 必須・任意、参照の要点 |
|---|---|---|
| [キャラクターとプロフィール](characters.md) | `template-char`, `template-profile`, `template-relationship` | `profile.text` は必須。任意の `age` は18以上。体格は `bodyType`、性格 `temperament`、口調 `speechStyle`、恋愛傾向 `romanceStyle`。進行側は `character,bondStep`。遭遇は `encounter.chance,weight,pity,when`、段階は `stages[min,label]`。初期枠は `initial`、RPG職は `job.character` で関連付け |
| [条件付き会話](relationships.md) | `template-talk`, `template-cheer` | `dialogue.character,text` は必須。任意の `contexts,weight,expression,voice,event,once,unlock`。親密度と絆はそれぞれ `characterAffinity` と `characterBond`。フォーム自動読み上げは既存のTTS動作を利用 |
| [シナリオ](visual-novel.md) | `template-story` | `data.scenes` は1〜200件、各シーンの `id,text` は必須。任意の `speaker,cast,portrait,expression,background,illustration,bgm,sound,voice` は対応ID。本文はプレーンテキスト。初回報酬は `data.rewards` |
| [本人アバター](avatar-generation-guide.md) | [アバター生成リクエストJSON](../content/avatar-request-example.json) | 専用の身体とアバター画面で登録。ゲーム・リアルと前回参照画像を分ける。画像をcontentパッケージへ無理に埋め込まない |
| [衣装とイベントイラスト](wardrobe.md) | `template-outfit`, `template-pair`, `template-image` | `wardrobe.target` は `self`、`character`、`pair`。 `character`、`pair` はキャラクター参照必須。画像は `images` に `view,method,asset`、イラストの `asset` は画像media ID |
| [筋トレ種目・フォーム](#筋トレ種目と音声) | `template-form` | `exercise` は既存カタログの数値ID、 `text` が説明本文 |
| [RPG・クエスト](adventure-system.md) | `template-area`, `template-monster`, `template-gear`, `template-quest` | `area` は `mode,duration,recommended,difficulty,monsters`。 `quick` / `choice` / `timed`。クエストは `pace,goal,prize`、報酬IDは既存型と一致 |
| [季節イベント](festivals.md) | `template-festival`, `template-encore` | `world,startAt,endAt,stages`。開催は開始を含み終了を除外。復刻は `original` で指定。専用条件と段階報酬は下記 |
| [ショップと抽選](shop-exchange.md) | `template-offer`, `template-chest`, `template-draw` | 価格はPT整数、商品は賞品ID、抽選は正の相対重み。最低保証判定後に重みを正規化するため合計100は必須ではない |
| [更新パッケージ](content-distribution.md) | [更新サンプルJSON](../content/demo-v08-update.json) | 版を増やし、任意の `manifest.dependencies` に必要なパッケージIDと最小版を指定 |

## 筋トレ種目と音声

既存種目のフォーム説明はパッケージで更新できます。新しい種目とプログラムの構成変更には `js/catalog.mjs` の編集と互換性確認が必要です。現在のテンポ設定は端末の画面で各段階を調整できます。実用移行ファイルに前回重量・回数、セット履歴、固定メモ、テンポ、測定を含めます。マシン設定は固定メモに記録できます。過去ログを純粋な履歴として残すには実用移行チェックを利用します。[正式移行手順](official-migration.md)

## 画像・音声・動画

画像はPNG・JPEG・WebP、コンテンツ素材ではGIFも利用可能です。立ち絵は透過PNG/WebP、目安1080×1440（3:4）。同じ基準で足元と頭の余白を揃え、正面・側面・背面、表情・ポーズ・衣装、ペアイラストを個別IDで管理します。アバターは成人男性のゲイ向け男性漫画調、基本はボクサーブリーフ、自然な細マッチョを上限とし、顔・骨格・身長を維持します。週間依頼の進捗率はゲーム内の値です。取り込み上限はアバター画像1枚8 MiB・各辺4096px・1,200万画素。サムネイルは長辺512pxを目安に原本と別に用意します。ファイル名は `asset-opaque-id-front.png` のように非公開情報を入れません。

音声はMP3・MP4音声・Ogg・WAV。Safari向けの目安は44.1/48 kHzのMP3、声はモノラル64〜96 kbps、BGMは128〜192 kbps。ラウドネスの目安は声−16 LUFS、BGMは会話より控えめに調整し、クリップを避けます。 `voice` は台詞、 `bgm` は場面、 `sound` は効果音のmedia IDです。動画はMP4・WebM。iOS向けはH.264/AACのMP4、720p、1本10 MiB以下を目安とし、ユーザー操作での再生・事前取得を確認します。圧縮前の原本は別途管理します。端末の素材一括登録は最大30件・各8 MiB・合計16 MiB、公開配信は素材1件32 MiBまでです。[Windows制作手順](content-authoring-v09.md)

## 検証

「設定 → コンテンツ管理 → パッケージを選択」で検証し、問題IDと件数を見ます。エラーは適用不可。警告は未同梱または端末限定の素材などで、確認後に適用できます。CLIはNode.js 22以降で動きます。

```sh
node scripts/validate-package.mjs content/templates/authoring-sample.json
```

依存がある場合は検証対象の後へ依存ファイルを依存順に追加します。既存検証は版、必須項目、ID、素材の参照型、開催期間、シーン参照、依存に対応します。補助検証は画像ヘッダーと寸法、必須の `read` / `owned` 条件の循環、抽選重みを確認します。実際の画像デコード、動画・音声コーデックの検証、`any` を含む条件の到達可能性の証明は別工程です。Windowsでも同じ手順を実行できます。
