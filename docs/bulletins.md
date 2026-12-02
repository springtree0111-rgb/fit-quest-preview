# お知らせ仕様

`bulletin.data` の `category` は `new-content`、`outfit`、`event`、`ending`、`rerun`、`adventure`、`system`、`fix`。エントリ名称がタイトル、`text` が本文です。 `asset` はバナー用素材、`links` は関連ID、`startAt` / `endAt` は公開期間、`important` は優先表示、`summaryOnly` は伏字表示です。

非公開判定された告知は一覧とホームの未読数から除外します。関連IDを詳細表示できない場合もタイトルと本文を省略します。既読はお知らせID単位で保存します。別の告知として通知する更新には別IDを割り当てます。
