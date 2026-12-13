# 陸上練習 グループ分け

中距離／長距離のタブ、共通名簿、日付ごとの保存、端末間のリアルタイム共有。
構成：GitHub（コード）＋ Vercel（公開）＋ Supabase（データ保存・共有・ログイン）。ビルドは不要です。

## 1. GitHub に置く
1. ZIP を展開する
2. GitHub で New repository（例：`track-group-app`）を作る
3. 「uploading an existing file」を開き、展開したフォルダの**中身**（`public`、`supabase`、`vercel.json`、`README.md`）をドラッグして Commit

## 2. Vercel で公開する
1. https://vercel.com に GitHub アカウントでログイン
2. Add New → Project → 上のリポジトリを Import
3. 設定は変えずに Deploy（Framework は Other。Root Directory は `vercel.json` がある場所）

この時点では「お試しモード」です。データはその端末だけに保存され、見本の名前が表示されます。

## 3. Supabase を設定する（共有を有効にする）
1. https://supabase.com で New project（地域は Tokyo がおすすめ）
2. SQL Editor に `supabase/schema.sql` の全文を貼り付けて Run
3. Authentication → Users → Add user で部の共有アカウントを作る（Auto Confirm をオン）。
   - メール：部で管理するアドレス
   - パスワード：これがアプリの「合言葉」。推測されにくい長めのものにする
4. `supabase/add-team-user.sql` の `manager@example.com` を3のメールに置き換えて SQL Editor で Run（結果が1以上ならOK）
5. Authentication の設定で、新規ユーザー登録（Allow new users to sign up）をオフにする
6. プロジェクトの Connect または Settings → API Keys で、Project URL と **Publishable key** を確認する

## 4. アプリと接続する
GitHub で `public/config.js` を編集して Commit します。Vercel が自動で再公開します。

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://xxxx.supabase.co",
  SUPABASE_KEY: "sb_publishable_xxxx",
  TEAM_EMAIL: "3で作ったメール"
};
```

- Publishable key は公開される前提のキーです。データは `schema.sql` のアクセス制限で守ります。
- **secret key（`sb_secret_...`）、service_role key、パスワードは絶対に書かないでください。**
- お試しモードで入力した内容は、共有モードに引き継がれません。名簿は「名簿編集」で入れ直します。

## 5. 部で使う前の確認
2台で開いて合言葉でログインし、次を確認します。
- 画面上部に「✓ 保存済み・リアルタイム共有中」と出る
- 片方で札を動かすと、もう片方にも反映される
- 再読み込みしても残る
- 機内モードで札を動かし、解除すると相手に届く

## 使い方
- 上のタブで中距離／長距離を切り替えます。場所・メニュー・組分け・ペース枠はタブごとに別、名簿は共通です。
- 中距離の選手が長距離メニューをやる日は、長距離タブでその選手を配置します。
- もう一方のタブで配置済みの選手には「長 72」「中 別」などの印が付きます。二重配置は禁止していません。
- 日付を変えると、その日の記録を表示・編集できます。同じ日・同じタブの記録は1つです（午前・午後は分けられません）。
- ペースの初期値（中距離 56〜78秒、長距離 68〜98秒）は仮の値です。「ペース設定」で変更してください。

## 注意
- 圏外で使うには、事前に電波のある場所で一度開いてログインし、使う日の表を表示しておきます。上部に「未送信」がある間は他の端末に届いていません。ブラウザのデータを消すと未送信分は失われます。
- 同じ選手や同じ入力欄を複数人が変更した場合は、**後から送信された内容**が残ります（圏外だった端末が後で送ると、そちらが残ります）。
- Supabase の無料プランは、1週間ほど利用が少ないと一時停止されることがあります。データは残り、管理画面から再開できます。長期休み明けは練習前に確認してください。
  https://supabase.com/docs/guides/platform/free-project-pausing
- 合言葉を知っている人は全員が編集できます。部員が入れ替わったらパスワードを変え、必要に応じて古い端末のログインも無効化してください。

## 日付ごとの選手メモ
既存のSupabase環境では、SQL Editorで `add-daily-member-notes.sql` を1回実行してください。選手名のクリックで選択し、移動先をクリックすると配置できます。メモは長押しまたはダブルタップで編集でき、その日だけ保存されます。メモがある名前札はオレンジ色で表示されます。
