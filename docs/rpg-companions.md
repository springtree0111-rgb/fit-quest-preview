# 共同冒険仕様

冒険詳細でソロ、選択中のパートナー、条件を満たす他の遭遇済み人物を選びます。現実世界のパートナー設定、親密度、絆、交流履歴を共有します。同伴者選択による現実のパートナー変更はありません。

job.data の character、speciality、stats が基本設定です。skills、gear、衣装ID armor、exploreLine、combatLine、linkSkill、minBond を追加できます。職業とエリアに共通条件を設定でき、エリアの companion で人物条件、companionRequired でソロ不可を設定できます。rpgEvent を人物に紐づけ、scenario や illustration を報酬として解放できます。

同行成功の親密度・絆EXPは、人物ごと・冒険完了日のUTC暦日ごとに既定1回までです。PTなどは個別の受領処理で付与します。未受領結果を後から受け取っても、過去日を繰り返して絆を加算しません。プライバシーモードではソロで開始でき、保存済みの同行結果を保持しつつ人物画像・台詞を隠します。
