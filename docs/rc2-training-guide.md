# RC2 トレーニングガイドと素材

種目IDはRC1と共通です。前回の重量・回数、固定メモ、記録済みセット、実施中セッションは同じ保存を使います。重量・回数の入力途中の値は、RC1と同じく開いているタブ内で保持します。「詳細・フォーム」を往復しても入力と休憩タイマーが続きます。

## 機種とフォームの参照資料

| 掲載種目 | 照合した資料 |
| --- | --- |
| チェストプレス、ラットプルダウン、シーテッドロウ、バイセップスカール、アブドミナル、レッグカール、レッグエクステンション | [Life Fitness Circuit Series](https://support.lifefitness.com/hc/en-us/articles/360036936034) |
| ヒップスラストの専用機、レッグプレス、アウターサイ、カーフエクステンション | [Life Fitness Insignia Series](https://support.lifefitness.com/hc/en-us/articles/360043013933) |
| ケーブルフライ、フェイスプル、トライセプスエクステンションのプレスダウン | [Life Fitness Axiom DAP](https://support.lifefitness.com/hc/en-us/articles/360038611793) |
| ブルガリアンスクワット、ダンベルサイドレイズ | [ACE Bulgarian Split Squat](https://www.acefitness.org/resources/everyone/exercise-library/366/bulgarian-split-squat/)、[ACE Exercise Library](https://www.acefitness.org/resources/everyone/exercise-library/) |
| 呼吸、重量調整、痛いときの中止 | [Mayo Clinic Weight training technique](https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/weight-training/art-20045842)、[Mayo Clinic Interval Training](https://cancereducation.mayoclinic.org/wp-content/uploads/2019/10/mc7511.pdf#page=3) |

メーカー資料は機種の例です。作業環境で現物写真と型式を確認できなかったため、機種ごとの調整機構は画像に描いていません。今後の照合対象は、胸プレス、ケーブル台とハンドル・ロープ、プルダウン、ロウ、カール、腹筋機、ヒップスラスト、レッグプレス、レッグカール、アウターサイ、カーフ、レッグエクステンションです。機種名または型式ラベル、マシン全景、支持パッド・座面・足台・操作部の見える側面写真があれば照合できます。人物や会員情報の写り込みを避けてください。

## 解説画像の制作台帳

| 素材ID | 用途 | 確認点 |
| --- | --- | --- |
| lateral-start | サイドレイズの開始姿勢 | 膝、ダンベルの握り、手首、接地 |
| lateral-top | サイドレイズを上げた姿勢 | 肘が先行し手首が中立、肩の位置 |
| split-start | ブルガリアンスクワットの開始姿勢 | 前足裏と床、後ろ足の甲と台の接触 |
| split-low | ブルガリアンスクワットを下げた姿勢 | 前足の踵が接地し、後ろ膝が床より上 |

Codex内蔵のImageGenで4枚を個別生成し、`content/forms/` にWebPで収録しました。参照にはRC1で公開済みの主人公の正面イラストを使用しました。共通の生成指示は「顔、髪、体格、画風を維持し、灰色のタンクトップと紺のショートパンツ、靴を着用。全身と器具の接点が見え、文字と矢印のない単一姿勢」としました。サイドレイズでは軽い同型ダンベルで開始と肩の高さ手前まで、ブルガリアンスクワットでは横から台と両足、前足を支持した開始姿勢と下げた姿勢を指定しました。公開画像は一般的な器具の姿勢例です。

## 音声の方式と条件

RC1はWeb Speech APIに日本語を指定し、音声の選択は端末の既定に委ねていました。RC2では、Windowsに既設のVOICEVOX Engine 0.26.2をCPUで動かし、玄野武宏の「ノーマル」で一般公開用のテキストだけを事前合成しました。生成ファイルは17本のMP3、計130区間です。初回オンライン準備後は端末でオフライン再生します。RTX 3070で利用できるGPU環境も選択肢ですが、今回の素材はCPUで生成できました。

| 比較した方式 | RC2での扱い |
| --- | --- |
| 端末の男性音声 | ローカルの日本語男性音声として識別できる音声だけを設定に表示。機種、言語パック、ブラウザで利用状況が異なる |
| ローカル合成した同梱音声 | 標準方式。端末に別アプリの導入が不要で、同じ声をオフライン再生できる |
| 既存の収録音素材 | 全16種目の読み上げと再配布条件を満たす収録セットが確認できなかった |

「設定 → トレーナー音声 → 試聴」で確認できます。同じ画面で速度を変更し、速度を保存できます。音声をオフにしても計時と文字表示は続きます。端末で選んだ男性音声が使えなくなった場合は、その状態を表示します。標準の同梱音声は設定で選び直せます。出力音声の二次利用には `content/voice/NOTICE.md` のクレジット条件が適用されます。

[VOICEVOX:玄野武宏](https://voicevox.hiroshiba.jp/product/kurono_takehiro/) ／ [音源の利用規約](https://virvoxproject.wixsite.com/official/voicevox%E3%81%AE%E5%88%A9%E7%94%A8%E8%A6%8F%E7%B4%84) ／ [Microsoftの音声一覧](https://support.microsoft.com/ja-jp/accessibility/windows/narrator/appendix-a-supported-languages-and-voices) ／ [Appleの読み上げ設定](https://support.apple.com/guide/iphone/iph96b214f0/ios)

## 現実型アバター

RC1の公式正面・側面・背面のWebPにはアルファチャンネルがありませんでした。RC2では公開元と照合した同じイラストから、ローカルの人物領域推定で透明マスクを作り、可視部のRGBを完全一致で維持した3方向のWebPを別IDで登録しました。ゲーム型表示と原本の参照は従来の画像を使用します。

端末内の現実型画像は「身体とアバター → 成長・画像更新 → リアル → 方向 → 現実型の透過差分」で同じ寸法の透過PNG・WebPを確認して登録できます。元画像のIDに対応するので、新しい成長画像を承認すると、その画像に以前の透過差分が誤って適用されることはありません。原本に戻す操作はその方向の表示だけを変更します。
