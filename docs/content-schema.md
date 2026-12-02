# コンテンツデータスキーマ 1

JSONはUTF-8です。[サンプル](../content/demo-v04.json)と検証器 [content-schema.mjs](../js/content-schema.mjs) を参照してください。

| 共通フィールド | 形式 |
|---|---|
| `id` | 小文字のASCII英数字で開始し、続きに小文字ASCII英数字・ハイフン・ピリオド・アンダースコア。全体80文字以下でライブラリ内一意。識別子と種類は更新後も固定 |
| `type` | 下表の値 |
| `name` | 空でない表示名、160文字以下 |
| `enabled` | 真偽値。必須 |
| `visibility` | `public` 常時公開、`existence` 存在のみ、`hint` ヒントのみ、`revealed` 条件達成後に存在のみ、`hidden` 解放まで非表示 |
| `hint` | ヒント文字列。任意 |
| `reveal` / `unlock` | 存在公開条件と解放条件。任意。省略時は真。 `revealed` では `reveal` 必須 |
| `once` / `deleted` | 一度読んだ後の再実行禁止、論理削除。任意の真偽値 |
| `data` | 種類別オブジェクト。任意の `description` は説明文、`rewards` は報酬・アイテム・衣装・アクセサリーのID配列 |

| 種類 | `data` の主な項目 |
|---|---|
| `character` | `profile`、`portrait` のID |
| `profile` | `text` 必須。 `character` を参照可 |
| `portrait`, `illustration`, `background` | `asset` に画像の `media` ID。表情・ポーズは別の `portrait` IDで表現 |
| `dialogue` | `character` と `text` 必須。 `weight` は 0 超〜10000。省略時1。 `portrait`、`expression`、`voice` を参照可 |
| `encouragement` | `text` 必須。条件を満たす公開済みメッセージをホームに表示 |
| `scenario` | `scenes` 必須。1〜200件 |
| `outfit`, `accessory`, `item` | `description`、必要に応じて `asset` |
| `reward` | 任意の非負整数 `points`。受け取りはIDごとに一度 |
| `quest`, `adventure` | 共通の `unlock` と `data.rewards`。実行側の進行は拡張予定 |
| `seasonal` | `start`、`end` は YYYY-MM-DD（両端を含む）。 `participation` は参加条件、`rewards` は報酬ID。 `after` は `archive` / `rerun` / `exchange` / `permanent` / `limited`。 `annual` は翌年復刻フラグ、`exchangePoints` は必要PT。どちらも任意 |
| `form` | `exercise` は既存の数値種目ID（0〜15）、`text` 必須。同じ種目で複数ある場合はライブラリ順の最後の有効・公開・利用可能な項目を使用 |
| `media` | `mime`、`scope`（`public` または `local`）、`base64`（接頭辞なし）必須 |

シーンの必須項目はシナリオ内一意の `id` と `text` です。 `speaker` にキャラクターIDを指定でき、省略すると地の文になります。 `background`、`portrait`、`expression`、`pose`、`illustration`、`bgm`、`sound`、`voice` はそれぞれ対応する素材IDを指定します。 `unlock` はシーン条件です。 `choices` は任意で、各項目は `label`、同じシナリオ内の `next`、任意の `unlock` を持ちます。基本再生はシーン順で、選択肢から指定先へ移動できます。

素材形式は PNG、JPEG、WebP、GIF、MP3、M4A、Ogg、WAV、MP4、WebM です。音声スロットには audio MIME、背景・立ち絵・イラスト用のアセットには image MIME を指定します。外部URL、SVG、HTMLや実行可能なコードを素材として使えません。JSON文字列は画面にテキストとして描画します。

プレイヤーの保存は `fitquest-preview:save` の既存スキーマ1を維持します。必要時に `contentProgress` を追加し、`unlocked`、`read`、`owned`、`tickets`、`lastDialogue`、`partner` を保存します。旧セーブは省略したまま読めます。コンテンツと素材は別のIndexedDB `fitquest-preview:content` に保存します。

## Ver.0.5の追加

[キャラクター](characters.md)、[遭遇](encounters.md)、[進行設定](relationships.md)、[ノベル](visual-novel.md)で拡張項目を定義します。 `relationship` の必須項目は `data.character` と `data.bondStep` です。台詞は任意の `contexts`、`partnerOnly`、`exercise`、`muscle`、`outfit`、`event` を持ちます。 `outfit` と `seasonal` コンテキストにはそれぞれ衣装IDとイベントIDが必須です。

`social` はプレイヤーセーブの任意拡張です。人物別 `people`（遭遇・親密度・絆・履歴・解放）、日付付き `memories`、シーンIDによる `bookmarks`、通知、ホーム、プライバシー、音量と速度を含みます。筋トレセッションの `encounter` は保存済み遭遇結果です。IndexedDBのコンテンツ本体とは分離されています。

## Ver.0.6の追加

衣装の `data.wardrobe` と素材参照は[着せ替え仕様](wardrobe.md)を参照してください。プレイヤーの `avatarGrowth` は任意のゲームXP・日別集計です。画像・測定・写真はプレイヤー保存から分離し、テスト専用IndexedDBの別領域に置きます。[身体管理の保存仕様](body-management.md)

## Ver.0.7の追加

rpgRules、area、monster、job、skill、gear、rpgEvent、dropTable、title を追加します。item の重複設定と quest.data.quest は任意です。報酬は { "pt": 10, "xp": 5, "items": ["item-id"] } で、xp は同行時の絆EXPに使います。参照先の種類、選択肢IDの重複、最低保証が成立することを取り込み時に検証します。[ダミーパッケージ](../content/demo-v07.json)

area.data に mode、duration（秒）、difficulty、recommended、recommendedStats、blockLow、monsters、events、options、base、first、drops、companion、retry、season、scenario 等を設定します。rpgEvent.data に chance、weight、text、success、options、prize、character、scenario、illustration を設定できます。人物・恋愛的な出来事には romantic:true または人物IDを付けてください。

## Ver.0.8の追加定義

`chest`、`rewardRule`、`offer`、`festival`、`bulletin`、`economyRules`、`pose`、`expression`、`theme` を追加しました。 `data.managed: true` を賞品に設定すると、旧版の「新しいコンテンツを探す」による直接解放を避けられます。購入・イベント等から同じIDを付与します。

- [共通報酬](common-rewards.md)
- [宝箱](chests.md)
- [ショップ・交換所](shop-exchange.md)
- [季節イベント](festivals.md)
- [復刻](festival-reruns.md)
- [お知らせ](bulletins.md)
- [更新マニフェスト](content-distribution.md)

## Ver.0.9の配信と移行

公開配信インデックスは [配信仕様](content-distribution.md)、端末移行用の `fitquest-preview-transfer` v1 は [復元ガイド](backup-migration-v09.md) を参照してください。軽量バックアップは素材のIDを `availability: "pending"` として保持します。公開配信は公開スコープの素材だけが対象です。カタログ上限16,000件、通常の単一パッケージ上限2,000件は別の制限です。
