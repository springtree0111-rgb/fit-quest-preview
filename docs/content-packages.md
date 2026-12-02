# コンテンツパッケージ作成ガイド

AIや他の作者に依頼するときは、このページと[データスキーマ](content-schema.md)、[条件仕様](conditions.md)、[サンプルJSON](../content/demo-v04.json)を渡してください。完成品はMarkdownのコードフェンスを除いたUTF-8 JSON 1ファイルです。

```json
{
  "format": "fitquest-content",
  "schemaVersion": 1,
  "id": "author-demo",
  "version": "1.0.0",
  "app": { "min": "0.6.0", "max": "0.6.0" },
  "entries": [
    {
      "id": "author-demo-item",
      "type": "item",
      "name": "動作確認用アイテム",
      "enabled": true,
      "visibility": "hidden",
      "unlock": { "op": "visits", "min": 1 },
      "data": { "description": "動作確認のためのサンプルです。" }
    }
  ]
}
```

1. パッケージIDは発行者ごとに衝突しない名前にします。 `version` と対応アプリ範囲は `major.minor.patch` の数値3要素です。アプリ範囲は両端を含みます。
2. 更新には同じパッケージIDで上位バージョンを付けます。同じコンテンツID・同じ種類で差し替えます。今回更新しない項目は省略できます。新しい別項目には新IDを発行してください。
3. 参照先は同じパッケージか取り込み先に必要です。公開パッケージを別の環境で使う場合は、依存する項目・素材を同梱してください。
4. 素材は `media` 項目にMIMEとBase64を含め、他項目からIDで参照します。単一JSONで原子的に更新します。ファイルの上限は24 MiB、1素材のBase64上限は16 MiBです。大きな動画や音声は圧縮・分割を検討してください。素材の選択ダウンロードや端末間同期は今後追加できるよう、参照をIDで管理します。
5. 管理画面でファイルを選び、件数と検証結果を見てから「件数を確認して取り込む」を押します。問題がある場合は保存前に中止されます。
6. 非公開素材には `scope: "local"` を付けて端末内で管理します。公開には「公開用JSONを出力」を使い、本文にも公開できない情報がないか確認します。

## キャラクターを追加する

[0.5のダミー](../content/demo-v05.json)と[キャラクター仕様](characters.md)から始めます。キャラクター・プロフィール・進行設定・台詞・シナリオ・報酬を固有のIDで関連付けます。既存キャラクターの差し替えでは既存のコンテンツIDとシーンIDを維持します。0.4のスキーマ1パッケージも対応範囲が0.4までなら読み込めます。

台詞の `contexts` は `first`、`reunion`、`gymBefore`、`gymAfter`、`muscle`、`best`、`return`、`rest`、`affinity`、`bond`、`partner`、`outfit`、`seasonal`、`adventureBefore`、`adventureAfter` を使います。省略時は `rest` です。自己ベストは `best` を使うと最新記録を検証します。部位に触れるなら `muscle` も指定してください。実測を伴わない体型変化や数値改善を事実として書かず、努力や休養を肯定する文面にしてください。

## 衣装を追加する

公開可能な素材だけを[衣装ダミー](../content/demo-v06.json)と[着せ替え仕様](wardrobe.md)に従って登録します。アバター生成リクエストと身体写真はコンテンツパッケージとは別の端末内管理対象です。[外部生成ガイド](avatar-generation-guide.md)
