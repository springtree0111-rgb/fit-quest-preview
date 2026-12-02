# クエスト仕様

quest.data.quest に pace（permanent、daily、weekly、monthly、long、first、seasonal、character）、goal（共通条件）、prize を指定します。任意の start・end はUTC暦日の両端を含みます。季節クエストでは両方必須、人物専用では character が必須です。

期間のキーはUTC日、月曜日始まりの週、暦月、シーズン開始日です。恒常・長期・初回・人物専用はIDごとの1回です。筋トレ回数・エリアクリア・イベント発生などの履歴条件は該当期間に絞ります。レベル、親密度、所持など現在状態の条件は期間で初期化しません。

追加条件は rpgStat（stat と min）、avatarLevel（muscle と min）、programVisits（program と min）、avatarUpdates、bodyReadings、restPlan、partnerRuns、weeklyPlan、longPlan です。areaClear、areaFound、eventSeen、resource、companion はIDを指定します。週の運動日数は本人設定の目標に対する完了日数、長期は本人設定の完了回数です。休養は本人が予定に追加し、当日以降に自己申告した日だけを数えます。

達成を確認した時点でクエストID＋期間キーと報酬内容を保存します。期限や定義変更の後でも達成済み報酬を受け取れます。期限時点で達成が記録されていない場合は受領対象になりません。未達成によるペナルティはありません。身体管理の記録を用いるときも、身体写真・測定値をクエスト保存にコピーしません。
