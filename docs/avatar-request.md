# 画像生成リクエスト仕様

[ダミーJSON](../content/avatar-request-example.json)が出力例です。画像バイナリや身体測定・身体写真はJSONに含めません。

| キー | 意味 |
|---|---|
| `id`, `avatarId`, `mode`, `view`, `date` | リクエストID、アバターID、対象モード、視点、対象日 |
| `reference`, `previous` | 端末内の基準と前回画像のID。未登録はnull |
| `initial`, `before`, `current`, `levelChange`, `cumulative` | 7部位の初期、前回、依頼時、前回比、初期からの累積 |
| `cap`, `maxLevel`, `fixed` | 体型上限、数値上限、固定要素 |
| `outfit`, `pose`, `expression`, `background`, `artStyle` | 衣装IDと描画設定 |
| `growthDirection`, `invariants`, `prompt` | 成長指示、変更禁止事項、統合した自然言語のプロンプト |
| `status`, `asset`, `workout`, `cycle` | 状態、取り込んだ画像ID、依頼時の実績概要、週間枠 |

生成対象の画像に関連付ける値は `current` です。生成システムへ渡す設定と、アプリに戻ってからのプレイヤーの成長は独立しています。
