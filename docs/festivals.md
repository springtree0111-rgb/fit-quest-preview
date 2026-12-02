# 季節イベント仕様

`festival.data` に `world`（`real` / `fantasy`）、`startAt`、`endAt`、`participation`、`characters`、`background`、`bgm`、`links`、`stages` を指定します。投稿対象になる公開設定は共通の `visibility` と `reveal` を使います。日時は日本時間で作成し、UTC ISO形式に変換して登録します。開始境界は含み、終了境界は含みません。

各段階には安定した `id`、`label`、`goal`（共通条件）、`prize` を指定します。期間内の件数を比較する条件はクエストの評価処理を共有します。親密度・絆などは累計値を評価します。達成した段階の状態と賞品は保存し、開催終了後に受け取れます。

終了後は `permanent` が既定。恒常条件を追加する場合は `permanent` 条件も指定します。 `annual` は年次再開催、`exchange` は `returnAt` 以後の専用オファー、`ticket` は `ticket` の消費による7日間の再開、`limited` は完全限定です。参加しなかった場合でも既存の所持や成長に影響しません。
