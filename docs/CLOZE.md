# 例文穴埋めのはずれ選択肢（dc）

穴埋め4択だけで使う、正解に似ているがその例文には入らない語。完成分は `data/cloze/NN.json`（01〜08 単語、09〜10 熟語、各1,000語）。
`scripts/cloze_dc.py` が作成・検査・書き込みをする。英→日・日→英は従来の `de` / `dj` のまま。

## 流れ（1,000語＝1区切り）
1. `make NN WORK` → 250語ずつの `.in.txt` ができる
2. 作成役が `.cand.txt` を書く（下記）→ `lint`
3. `blind NN-1 WORK`（NN-1〜NN-4 それぞれ）→ 検査役（正解を知らない別のAI）が `.flag.txt` を書く
4. `pick NN-1 WORK` → 指摘のない候補だけを残し、足りない語を次の回の `.in.txt`（`NN-1r2.in.txt`）に出す
5. 作り直しが0になるまで、2〜4を回の番号（2, 3 …）を付けて繰り返す。最後に `finish NN WORK` で `data/cloze/NN.json` ができる
6. 仕上げ検査：`audit NN WORK 1` → 別の検査役が `NN-A.flag.txt` / `NN-B.flag.txt` を書く → `auditpick NN WORK 1` → `finish NN WORK`。差し替えた語がなくなるまで回の番号を上げて繰り返す
7. `data/cloze/NN.json` をコミット・プッシュ

再開：`status` で未完成の NN を見て、その NN の 1 から始める。全部できたら `apply` で `vocab.json` / `idioms.json` に入れ、`sw.js` の VERSION を上げる。
build_vocab.py / build_idioms.py を実行すると dc も自動で入る。

## 作成役の決まり
高校生向けの穴埋め4択。例文と日本語訳を見て正解を1つ選ぶ。選択肢は原形で表示される。
各語に、はずれ候補を**7個**、良い順に書く。**そのうち4個以上は「意味の近い語」にし、頭に `*` を付ける。** 形式は1行1語：単語 `w0003: *prevent, *avert, *refrain, *shield, hesitate, ...`、熟語 `i0065: *look up to; look back on; ...`（熟語は `;` 区切り）。

目的は「意味の合わない語を消すだけでは解けず、使い方を知っていると解ける」問題。反対語や、ただ別の意味の語ばかりだと、訳を見ただけで消せてしまい失敗。
- **意味の近い語（`*`）** ＝ 正解の訳語と同じ方向の意味で、生徒が「これかな」と迷う語。反対語・同じ分野なだけの語には `*` を付けない。
- **ただし、その例文に入れて正しくなる語は絶対に出さない。** 日本語訳を見ても「これでも正しいのでは」となる類義語（elucidate に対する explain / disclose / uncover、holy に対する sacred）は不可。
- 作り方：まず類義語・訳語が重なる語を思い浮かべ、そのうち**この例文では使えないはっきりした理由**がある語を選ぶ。
  - 自動詞/他動詞：reduce（他）に × decline, fall, dwindle。「気温が plummet」に × lower, reduce, lessen
  - 前置詞・文型：oppose the plan に × object, disagree（to / with が要る）。suggest meeting に × persuade, invite（人が要る）
  - コロケーション・主語や目的語の種類：rapid growth に × hasty, hurried, prompt。shallow water に × low, thin, slight
  - 訳語は似るが中身が違う：stingy（けち）に × greedy, thrifty, selfish。amass a fortune に × assemble, congregate, crowd
- **悪い例**：amass に squander, lose, waste, donate。rapid に gradual, sluggish。stingy に generous, wealthy, forgetful。
- 反対語は1語につき1個まで。名詞などで近い語がどうしてもない場合だけ、同じ分野の語（navy に army, fleet）で埋めてよい。それは迷うほど近ければ `*` を付けてよい。
- 正解と同じ品詞にする。つづりが似ているだけの語は避ける。
- **候補はアプリ収録語から選ぶ。**`.in.txt` の hints は意味の近い収録語（正解になる語も混じるので判断する）。ほかは `python scripts/cloze_dc.py find 日本語か英語 [品詞]` で探せる（品詞は 動 名 形 副 前 接 代 熟）。`lint` で収録外・不足を確認する。
- 似た語がなければ、同じ品詞・同じくらいの難しさで、意味のはっきり違う収録語でよい。無理に似せない。never のような埋め草は不可。
- 空所の前が a / an のときは、できるだけ同じ冠詞に合う語にする。
- 作り直しの回では「合格済み」「不合格」に書かれた語は書かず、新しい候補だけを6個書く（意味の近い語を優先し `*` を付ける）。

## 検査役の決まり
`.blind.txt` だけを見る（正解や候補の作成過程は見ない）。各問に英文・日本語訳・選択肢（原形。空所では活用してよい。one's / oneself も変化する）がある。
全問について1行ずつ書く：`番号 = 一番よい答え | 指摘する語 / 指摘する語`（なければ `番号 = 答え | -`）。
- 指摘する：英文に入れて自然で、日本語訳にも合う、または「訳を見てもこれでも正しいのでは」と生徒や先生が言える語。意味が訳にほぼ合うが少し不自然なだけ、という紛らわしい語も指摘する。
- 訳の日本語をその語の訳としても使えるなら（社会的な偏見に対する discrimination、かなりの増加に対する sufficient など）、英語として少し不自然でも指摘する。不自然さを説明するのに細かいニュアンスの話が要る語は、迷わず指摘する。
- 指摘しない：文法・前置詞・文型・コロケーションではっきり誤りの語。英文としては自然でも、日本語訳と意味がはっきり違う語（海軍に対する army など）。
- 1問ずつ自分で読んで判断する。スクリプトで一括判定しない。
