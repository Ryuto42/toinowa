# トイノワ

<p align="center">
  <img src="public/guide/teacher-dashboard.png" alt="先生のダッシュボード。確認を待っている課題、要フォロー、単元別の理解度" width="880">
</p>

ファインマンテクニックに着想を得た、授業後の復習を支えるAIエージェントです。先生が授業記録を渡すと、生徒別の課題と学習計画を準備します。先生の確認・配信後、生徒がAIに概念を説明し、対話の分析から次の学習計画を更新します。

先生が資料を渡す → AIが個別案を準備 → 先生が承認・配信 → 生徒が説明 → AIが分析・次回案を準備、という流れです。クラス単位の授業にも、生徒を直接指定する個別指導にも対応します。

> [AI HACK 2026](https://aihackathon.jp/)（テーマ: 業務を自律化するAIエージェント）への提出作品です。AIの呼び出しには [OrcaRouter](https://www.orcarouter.ai/ja) を使用しています。審査期間後は、無料で運用を続けるため [Groq](https://groq.com/) でも動くようにしました。公開URL：https://toinowa.vercel.app ・ [開発記事](docs/qiita-article.md) ・ [文書の一覧](docs/README.md) ・ スクリーンショットはデモ用のアカウントとデータです。

| 生徒がAIに説明する | 説明の分析 | 生徒の今日の学習 |
|:---:|:---:|:---:|
| <img src="public/guide/student-talk.png" alt="生徒がAIに時制のしくみを説明するチャット" width="280"> | <img src="public/guide/teacher-analysis.png" alt="説明の評価と観点別の内訳、先生による評価の修正" width="280"> | <img src="public/guide/student-home.png" alt="今日やること、期限、次に説明することの一覧" width="280"> |

## 特徴

- 先生は授業メモ・プリント・板書の写真を渡すだけで、生徒ごとの課題案ができる
- 課題は先生が確認・承認してから配信し、AIが勝手に生徒へ届けない
- 生徒はAIに教える側になり、AIは答えを言わずに問い返して説明を引き出す
- 対話から観点別に理解度を分析し、根拠と次の学習計画を先生に示す
- 理解が浅い生徒は「要フォロー」に上がり、先生は評価をいつでも修正できる

モデル選びでは、同じ入力で品質・費用・時間を比較するOrcaReplayを使用しました。模試の疑わしい結果は原資料と照合するまで自動反映せず、保存済みの処理結果を再利用して再生成を減らします。学習効果や業務時間の削減率は未測定です。

生徒は、好きなことを話す練習の会話から使い方に慣れ、キーボードでも声でもAIに説明できます。対話の途中では評価を見せず、終わってから良かった点と次の一歩を返します。ソースはMITライセンスで公開しています。

## 起動

Next.js 16 / React 19 / TypeScript / Tailwind CSS 4 / Supabase / OrcaRouter または Groq を使用しています。

```bash
npm ci
# .env.exampleを参考に.env.localを設定
npm run db:push
npm run db:types
npm run dev
```

http://localhost:3000 を開きます。接続先DBの既存マイグレーション履歴に不一致がある場合は、履歴を上書きせず[setup.md](docs/setup.md)を参照してください。

## ドキュメント

- [先生・生徒・管理者の使い方ガイド](docs/user-guide.md)
- [操作・モデル設定・検証方法](docs/feature-guide.md)
- [Supabase / Vercel / OrcaRouter の構成](docs/setup.md)
- 上記以外の検証記録は [文書の一覧](docs/README.md) から辿れます。

```bash
npm test
npm run lint
npm run build
```

`npm run test:db`で権限とDB処理、起動後の`npm run test:smoke`で実際のAIを含む一連の処理を検証できます。後者はOrcaRouterではAPI費用が発生します。
