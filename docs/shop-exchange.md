# ショップ・交換所仕様

`offer.data` に `product`（賞品ID）、`price`（PT）、`category`、`rarity`、`channel`（`shop` / `exchange`）、`limit`、`purchase` 条件、`startAt` / `endAt`、`releaseAt`、`festival`、`character` とプレビュー用の `asset` を設定できます。価格や回数は整数です。交換商品がイベントに紐付く場合、イベントの `returnAt` 以降に利用できます。

商品と対象賞品の双方の公開状態を確認し、購入確定時にPT・期間・条件・所持状態を再検証します。消費、付与、購入履歴を一緒に保存します。 `stack` の商品と宝箱だけが購入回数の範囲内で購入を繰り返せます。経由先に応じて装備、運営テーマの適用、アバター設定での着用、シナリオ閲覧を利用できます。プレビュー画像は商品で指定したものを優先します。
