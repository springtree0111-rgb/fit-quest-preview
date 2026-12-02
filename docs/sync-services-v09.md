# 同期サービスの比較と選定

公式公開情報の確認日 2026-12-02。採用方式はユーザーが選択した手動ファイル転送です。この版のアプリはアカウント登録やクラウドの利用契約を必要としません。同じファイルをiPhone・iPadの「ファイル」やWindowsのエクスプローラーで扱えます。

| 候補 | 無料枠、超過、停止 | 認証と非公開データ | 競合、移行、導入 |
|---|---|---|---|
| 手動ファイル転送 | 端末・媒体の保存容量。アプリのファイル上限170 MiB。アプリからの課金・通信・サービス停止はありません | 端末と転送先のアクセス制御に依存。写真は明示選択。JSONが暗号化されていない点に注意 | 一度に1端末で編集。複数端末の編集は両方を保存してから手動選択。標準JSONで移行できます |
| Supabase Free | PostgreSQL 500 MB/プロジェクト、Storage 1 GB、転送5 GBとキャッシュ転送5 GB、ファイル最大50 MB、認証50,000 MAU、REST APIリクエスト数は料金表上無制限。約1週間の非活動で停止。Freeのまま運用し、有料プランや支払い方法を設定しない。超過時は機能制限やDB読み取り専用化の対象 | メール認証等。認証を有効にした上で、DBはRLS、ファイルはprivate bucketとStorage RLSを設定。公開キーは秘密鍵と区別 | GitHub Pagesのクライアントから利用可能な候補。実機Safariは要検証。PostgreSQLのトランザクションで競合処理を実装でき、SQL・ファイルの書き出し可。アプリ自身のローカルキューが必要。今回のユーザー選択により接続なし |
| Firebase Spark | Firestore 1 GiB、読み取り5万/日・書き込み2万/日・削除2万/日、転送10 GiB/月。Sparkでは対象サービスのクォータ超過が制限され、Cloud Storage利用には従量課金のBlazeが必要。Firebase Authはメール・パスワード等を利用でき、電話やIdentity Platformの認証枠は個別条件 | Firestore Security Rulesで所有者を制限。画像用Storageを含めた運用は課金リスクがあるため候補外 | FirestoreはWeb向け永続化を提供するが、トランザクションはオフラインで失敗する。端末差をテストする必要あり。FireStore管理エクスポートは課金の有効化が必要なのでアプリ自身のJSON出力を前提とする |
| Google Drive API | 個人GoogleアカウントはDrive・Gmail・Photos合計15 GB。専用DBなし。Standard枠は無償。公式表では毎分100万クォータ単位/プロジェクト、32.5万/ユーザー・プロジェクト、日次転送1 TiBの上限は確認時点で未施行。超過は抑制。ファイルの容量や通信はDriveの制限にも依存。長期非活動についてGoogle個人アカウントのポリシーを確認する | OAuthの `drive.appdata` で他アプリから不可視な専用領域を利用可能。GitHub PagesのHTTPSオリジンの登録が必要。GISのブラウザトークンモデルは期限切れにユーザー操作で再認可。外部Testingの更新トークンは通常7日で期限切れ。In productionへの公開状態変更には同意画面とスコープに応じた要件がある | ファイル版は保存できるが、複数ファイルをまたぐ通貨のトランザクションがない。カタログやシステム全体の競合処理を別途実装する必要がある。アプリ専用領域は通常のDrive画面から出力しにくいため、アプリでエクスポートを用意する |

任意のクラウドサービスを後から利用する場合、無料プランが今後も続く保証はありません。実プロジェクトを立ち上げる前に、支払い方法不要、従量課金への移行なし、上限超過時の停止、退会時のデータ取得を再確認します。認証やトークンの漏えい試験、未認証と別ユーザーに対する拒否は実プロジェクトで改めて確認します。

- [Supabase Freeの項目別料金](https://supabase.com/pricing) · [請求と無料枠](https://supabase.com/docs/guides/platform/billing-on-supabase) · [停止と再開](https://supabase.com/docs/guides/platform/free-project-pausing) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Storageアクセス制御](https://supabase.com/docs/guides/storage/security/access-control)
- [Firebase認証・DBの料金](https://firebase.google.com/pricing) · [Firestoreクォータ](https://firebase.google.com/docs/firestore/quotas) · [ファイル保存の課金要件](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) · [Webのオフライン永続化](https://firebase.google.com/docs/firestore/manage-data/enable-offline) · [エクスポート要件](https://firebase.google.com/docs/firestore/manage-data/export-import)
- [Googleの無料保存領域](https://blog.google/products-and-platforms/products/google-one/free-features/) · [Drive APIのStandard枠](https://developers.google.com/workspace/drive/api/guides/quotas) · [専用保存領域](https://developers.google.com/workspace/drive/api/guides/appdata) · [ブラウザトークンモデル](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [OAuthの公開状態と期限](https://developers.google.com/identity/protocols/oauth2#expiration) · [個人アカウント非アクティブポリシー](https://support.google.com/accounts/answer/12418290)
