// 【プレイ補助：ダイス処理】画面に依存しない計算部品（BigIntで桁数ほぼ無制限・CCB/CC/RES・近似・小分け実行）
// node でもそのまま読み込める（末尾の module.exports）。ブラウザでは全体が1つのスクリプトに連結される
const DiceEngine = (function () {
  "use strict";
  const MAXSAFE = 9007199254740991;
  const EXACT_CAP = 100000000; // 「どうしても」でなければ、正確に振るのはここまで（1億個）
  const DEFAULTS = {
    ctx: {}, // {名前: 数値}。式の中で {MP} や MPd6 のように使える
    approxAt: EXACT_CAP, // これを超える個数は近似で振る（既定は1億個。Infinity＝上限の1億個まで正確）
    hardExact: false, // true：個数が何個でも正確に振る（とても時間がかかる）
    detailMax: 10, // 出目を [1,2,3] と並べる上限個数
    chunk: 250000, // 小分けの大きさ（この個数ごとに画面へ処理を返す）
    maxRepeat: 100000, // 「回数#式」の回数の上限
    bitLimit: 4000000, // 数の大きさの上限（ビット）。およそ120万桁
    rand: null, // 0以上1未満の乱数（試験用に差し替え可）
    onProgress: null, // ({done,total}) 小分けの進み具合
    signal: null, // AbortSignal（中止用）
  };
  const err = (m) => new Error(m);

  // ---------------- 字句解析 ----------------
  const IDENT_RE = /^[A-Za-z_぀-ヿ㐀-鿿々]+/;
  const CMP_RE = /^(<=|>=|==|!=|<>|<|>|=)/;
  function normalize(s) {
    return String(s == null ? "" : s)
      .normalize("NFKC")
      .replace(/[\u2212\u2010\u2011\u2012\u2013]/g, "-");
  }
  // 名前の比べ方：全角・半角、大文字・小文字、空白の違いは同じとみなす（「こぶし（パンチ）」と「こぶし(パンチ)」など）
  function nameKey(s) {
    return normalize(s).toLowerCase().replace(/\s+/g, "");
  }
  function findKey(ctx, name) {
    const low = String(name).toLowerCase();
    const exact = Object.keys(ctx).find((k) => k.toLowerCase() === low);
    if (exact !== undefined) return exact;
    const nk = nameKey(name);
    return Object.keys(ctx).find((k) => nameKey(k) === nk);
  }
  function tokenize(src, ctx) {
    const toks = [];
    let i = 0;
    const push = (t) => toks.push(t);
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) {
        i++;
        continue;
      }
      if (/\d/.test(c)) {
        let j = i;
        while (j < src.length && /\d/.test(src[j])) j++;
        if (src[j] === "." && /\d/.test(src[j + 1] || "")) throw err("小数は使えません（整数だけです）");
        push({ t: "num", v: BigInt(src.slice(i, j)) });
        i = j;
        continue;
      }
      if (c === "{") {
        const j = src.indexOf("}", i);
        if (j < 0) throw err("「{」に対応する「}」がありません");
        const name = src.slice(i + 1, j).trim();
        if (!name) throw err("「{ }」の中に名前を書いてください（例：{MP}）");
        push({ t: "var", name });
        i = j + 1;
        continue;
      }
      if (c === "%") {
        const p = toks[toks.length - 1];
        if (p && p.t === "dice") {
          push({ t: "num", v: 100n });
          i++;
          continue;
        }
        throw err("「%」は d% の形でだけ使えます");
      }
      const cm = src.slice(i).match(CMP_RE);
      if (cm) {
        push({ t: "cmp", v: cm[1] === "==" ? "=" : cm[1] === "<>" ? "!=" : cm[1] });
        i += cm[1].length;
        continue;
      }
      if (c === "×") {
        push({ t: "op", v: "*" });
        i++;
        continue;
      }
      if (c === "÷") {
        push({ t: "op", v: "/" });
        i++;
        continue;
      }
      if ("+-*/^()".includes(c)) {
        push({ t: "op", v: c });
        i++;
        continue;
      }
      const m = src.slice(i).match(IDENT_RE);
      if (m) {
        const w = m[0];
        i += w.length;
        const known = (n) => findKey(ctx, n);
        const k = known(w);
        if (k !== undefined) push({ t: "var", name: k });
        else if (/^[xX]$/.test(w)) push({ t: "op", v: "*" });
        else if (/^[dD]$/.test(w)) push({ t: "dice" });
        else {
          let done = false;
          if (/[dD]$/.test(w)) {
            const k1 = known(w.slice(0, -1)); // MPd6 → MP + d
            if (k1 !== undefined) {
              push({ t: "var", name: k1 });
              push({ t: "dice" });
              done = true;
            }
          }
          if (!done && /^[dD]/.test(w)) {
            const k2 = known(w.slice(1)); // 1dMP → d + MP
            if (k2 !== undefined) {
              push({ t: "dice" });
              push({ t: "var", name: k2 });
              done = true;
            }
          }
          if (!done) throw err("「" + w + "」の値が分かりません。ステータス名などは {名前} の形でも書けます");
        }
        continue;
      }
      throw err("使えない文字「" + c + "」があります");
    }
    return toks;
  }

  // ---------------- 構文解析 ----------------
  // expr := term (+|- term)* / term := unary (*|/ unary)* / unary := +|- unary | power
  // power := dice (^ unary)? / dice := atom (d atom)* | d atom / atom := 数 | 名前 | ( expr )
  function parser(toks) {
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v) => peek() && peek().t === "op" && peek().v === v;
    function atom() {
      const t = peek();
      if (!t) throw err("式が途中で終わっています");
      if (t.t === "num") {
        p++;
        return { n: "num", v: t.v };
      }
      if (t.t === "var") {
        p++;
        return { n: "var", name: t.name };
      }
      if (isOp("(")) {
        p++;
        const e = expr();
        if (!isOp(")")) throw err("閉じかっこ「)」がありません");
        p++;
        return { n: "paren", e };
      }
      throw err("式の形が正しくありません");
    }
    function dice() {
      let l = null;
      if (!(peek() && peek().t === "dice")) l = atom();
      while (peek() && peek().t === "dice") {
        p++;
        const m = atom();
        l = { n: "dice", c: l, m };
      }
      return l;
    }
    function power() {
      const b = dice();
      if (isOp("^")) {
        p++;
        return { n: "bin", o: "^", l: b, r: unary() };
      }
      return b;
    }
    function unary() {
      if (isOp("-")) {
        p++;
        return { n: "neg", e: unary() };
      }
      if (isOp("+")) {
        p++;
        return { n: "pos", e: unary() };
      }
      return power();
    }
    function term() {
      let l = unary();
      while (isOp("*") || isOp("/")) {
        const o = toks[p++].v;
        l = { n: "bin", o, l, r: unary() };
      }
      return l;
    }
    function expr() {
      let l = term();
      while (isOp("+") || isOp("-")) {
        const o = toks[p++].v;
        l = { n: "bin", o, l, r: term() };
      }
      return l;
    }
    return {
      expr,
      done: () => p >= toks.length,
      peek,
      next: () => toks[p++],
      rest: () => toks.slice(p),
    };
  }
  function parseExpr(src, ctx) {
    const ps = parser(tokenize(src, ctx));
    const e = ps.expr();
    if (!ps.done()) throw err("式のあとに余分な文字があります");
    return e;
  }
  // 式 ＋ 比較（<= など）＋ 式。比較がなければ cmp は null
  function parseWithCmp(src, ctx) {
    const ps = parser(tokenize(src, ctx));
    const e = ps.expr();
    if (ps.done()) return { e, cmp: null, r: null };
    const t = ps.peek();
    if (t.t !== "cmp") throw err("式のあとに余分な文字があります");
    ps.next();
    const r = ps.expr();
    if (!ps.done()) throw err("式のあとに余分な文字があります");
    return { e, cmp: t.v, r };
  }
  // 先頭の「回数#式」を分ける（かっこ・{ }の中の # は無視）
  function splitRepeat(src) {
    let d = 0,
      br = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === "{") br = true;
      else if (c === "}") br = false;
      else if (br) continue;
      else if (c === "(") d++;
      else if (c === ")") d--;
      else if (c === "#" && d === 0) return [src.slice(0, i), src.slice(i + 1)];
    }
    return null;
  }
  function compileBody(src, ctx) {
    let m = src.match(/^\s*RESB?\s*\(([\s\S]*)\)\s*$/i);
    if (m) {
      const ast = parseExpr(m[1], ctx);
      if (ast.n !== "bin" || ast.o !== "-") throw err("RES(能動-受動) の形で入力してください（例：RES(15-10)）");
      return { k: "res", a: ast.l, b: ast.r };
    }
    m = src.match(/^\s*(CCB|CC)\s*(?:<=|<|=)?\s*([\s\S]+)$/i);
    if (m) return { k: m[1].toUpperCase() === "CCB" ? "ccb" : "cc", t: parseExpr(m[2], ctx) };
    const w = parseWithCmp(src, ctx);
    return { k: "expr", e: w.e, cmp: w.cmp, r: w.r };
  }

  // ---------------- 数の補助 ----------------
  function bitLen(x) {
    if (x < 0n) x = -x;
    if (x < 9007199254740992n) return x === 0n ? 0 : Math.floor(Math.log2(Number(x))) + 1;
    return x.toString(16).length * 4;
  }
  function isqrt(x) {
    if (x < 2n) return x;
    let r = 1n << BigInt((bitLen(x) + 1) >> 1);
    for (;;) {
      const y = (r + x / r) >> 1n;
      if (y >= r) return r;
      r = y;
    }
  }
  function fmtBig(v, max) {
    const s = v.toString();
    max = max || 300;
    if (s.length <= max) return s;
    const neg = s[0] === "-" ? "-" : "";
    const d = neg ? s.slice(1) : s;
    return neg + d.slice(0, 20) + "…" + d.slice(-20) + "（全" + d.length + "桁）";
  }
  function lookup(name, ctx) {
    const k = findKey(ctx, name);
    if (k === undefined) {
      const ex = err("「" + name + "」の値が分かりません");
      ex.unknown = name;
      throw ex;
    }
    const v = ctx[k];
    if (typeof v === "bigint") return v;
    const n = Number(v);
    if (!Number.isFinite(n)) throw err("「" + name + "」の値が数ではありません");
    return BigInt(Math.floor(n));
  }

  // ---------------- 判定（CCB＝6版 / CC＝7版 / 抵抗表） ----------------
  function clampT(t) {
    return Number(t > 1000000n ? 1000000n : t < -1000000n ? -1000000n : t);
  }
  const L6 = { critical: "クリティカル", success: "成功", fail: "失敗", fumble: "ファンブル" };
  const L7 = {
    critical: "クリティカル",
    extreme: "イクストリーム成功",
    hard: "ハード成功",
    success: "成功",
    fail: "失敗",
    fumble: "ファンブル",
  };
  // 6版（ルルブ通り）：1〜5は常に成功、96〜100は常に失敗
  function judge6(roll, target) {
    const t = clampT(BigInt(target));
    const rank = roll <= 5 ? "critical" : roll >= 96 ? "fumble" : roll <= t ? "success" : "fail";
    return { rank, label: L6[rank], ok: rank === "critical" || rank === "success", flash: roll === 1 ? "one" : roll === 100 ? "hundred" : null };
  }
  // 7版：1＝クリティカル、技能値の1/5以下＝イクストリーム、1/2以下＝ハード、100または（技能値50未満で96以上）＝ファンブル
  function judge7(roll, target) {
    const t = clampT(BigInt(target));
    let rank;
    if (roll === 1) rank = "critical";
    else if (roll === 100 || (t < 50 && roll >= 96)) rank = "fumble";
    else if (roll <= Math.floor(t / 5)) rank = "extreme";
    else if (roll <= Math.floor(t / 2)) rank = "hard";
    else if (roll <= t) rank = "success";
    else rank = "fail";
    return { rank, label: L7[rank], ok: ["critical", "extreme", "hard", "success"].includes(rank), flash: roll === 1 ? "one" : roll === 100 ? "hundred" : null };
  }
  const resistRate = (a, b) => 50n + 5n * (BigInt(a) - BigInt(b));

  // ---------------- 乱数・ダイス ----------------
  const yieldTick = () => new Promise((r) => setTimeout(r, 0));
  function cancelled() {
    const e = err("中止しました");
    e.name = "Cancelled";
    return e;
  }
  function randBig(m, rand) {
    // 1以上 m 以下の一様な整数（m が 2^53 を超えるとき用）
    const bits = bitLen(m - 1n) || 1;
    for (;;) {
      let x = 0n,
        got = 0;
      while (got < bits) {
        x = (x << 32n) | BigInt(Math.floor(rand() * 4294967296));
        got += 32;
      }
      x >>= BigInt(got - bits);
      if (x < m) return x + 1n;
    }
  }
  function gauss(rand) {
    let u = 0;
    while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  }
  function exactLimit(o) {
    return o.hardExact ? MAXSAFE : Math.min(o.approxAt, EXACT_CAP);
  }
  async function rollDice(n, m, st) {
    if (n === 0n) return { sum: 0n, list: [], approx: false };
    const o = st.opts,
      rand = st.rand;
    const canLoop = n <= BigInt(MAXSAFE) && n <= BigInt(Math.floor(exactLimit(o)));
    if (!canLoop) {
      // 近似：合計は正規分布（平均 n(m+1)/2、分散 n(m²−1)/12）で振る
      const sigma = isqrt((n * (m * m - 1n)) / 12n);
      const zf = BigInt(Math.round(gauss(rand) * 1048576));
      let sum = (n * (m + 1n)) / 2n + (zf * sigma) / 1048576n;
      if (sum < n) sum = n;
      if (sum > n * m) sum = n * m;
      return { sum, list: null, approx: true };
    }
    const N = Number(n);
    const small = m <= BigInt(MAXSAFE);
    const M = small ? Number(m) : 0;
    const die = small ? () => Math.floor(rand() * M) + 1 : () => randBig(m, rand);
    if (N <= o.detailMax) {
      const list = [];
      let sum = 0n;
      for (let i = 0; i < N; i++) {
        const d = die();
        list.push(d);
        sum += BigInt(d);
      }
      return { sum, list, approx: false };
    }
    let total = 0n,
      done = 0;
    const fast = small && M <= 1000000000;
    while (done < N) {
      const k = Math.min(o.chunk, N - done);
      if (fast) {
        let s = 0;
        for (let i = 0; i < k; i++) s += Math.floor(rand() * M) + 1;
        total += BigInt(s);
      } else {
        for (let i = 0; i < k; i++) total += BigInt(die());
      }
      done += k;
      if (N > o.chunk) {
        if (o.onProgress) o.onProgress({ done, total: N });
        if (o.signal && o.signal.aborted) throw cancelled();
        await yieldTick();
      }
    }
    return { sum: total, list: null, approx: false };
  }

  // ---------------- 評価 ----------------
  function show(n, ctx) {
    switch (n.n) {
      case "num":
        return n.v.toString();
      case "var":
        try {
          return lookup(n.name, ctx).toString();
        } catch (e) {
          return "{" + n.name + "}";
        }
      case "paren":
        return "(" + show(n.e, ctx) + ")";
      case "neg":
        return "-" + show(n.e, ctx);
      case "pos":
        return "+" + show(n.e, ctx);
      case "bin":
        return show(n.l, ctx) + n.o + show(n.r, ctx);
      case "dice":
        return (n.c ? show(n.c, ctx) : "1") + "D" + show(n.m, ctx);
    }
    return "";
  }
  async function ev(n, st) {
    switch (n.n) {
      case "num":
        return { v: n.v, s: n.v.toString() };
      case "var": {
        const key = findKey(st.ctx, n.name);
        const raw = key === undefined ? undefined : st.ctx[key];
        if (typeof raw === "string" && !/^\s*-?\d+\s*$/.test(raw)) {
          // 値が式（例：DB＝1D4）のときは、その式を振る
          st.depth = (st.depth || 0) + 1;
          if (st.depth > 4) throw err("「" + n.name + "」の式が入れ子になりすぎです");
          const sub = parseExpr(normalize(raw), st.ctx);
          const r = await ev(sub, st);
          st.depth--;
          return { v: r.v, s: n.name + "(" + r.s + ")" };
        }
        const v = lookup(n.name, st.ctx);
        return { v, s: v.toString() };
      }
      case "paren": {
        const r = await ev(n.e, st);
        return { v: r.v, s: "(" + r.s + ")" };
      }
      case "neg": {
        const r = await ev(n.e, st);
        return { v: -r.v, s: "-" + r.s };
      }
      case "pos": {
        const r = await ev(n.e, st);
        return { v: r.v, s: "+" + r.s };
      }
      case "bin": {
        const l = await ev(n.l, st),
          r = await ev(n.r, st);
        let v;
        if (n.o === "+") v = l.v + r.v;
        else if (n.o === "-") v = l.v - r.v;
        else if (n.o === "*") {
          v = l.v * r.v;
          if (bitLen(v) > st.opts.bitLimit) throw err("結果が大きすぎます");
        } else if (n.o === "/") {
          if (r.v === 0n) throw err("0で割ることはできません");
          v = l.v / r.v; // 0に向かって切り捨て（Cの整数の割り算と同じ）
        } else {
          if (r.v < 0n) {
            if (l.v === 1n) v = 1n;
            else if (l.v === -1n) v = r.v % 2n === 0n ? 1n : -1n;
            else throw err("べき乗の指数は0以上にしてください");
          } else if (l.v === 0n || l.v === 1n) v = r.v === 0n ? 1n : l.v;
          else if (l.v === -1n) v = r.v % 2n === 0n ? 1n : -1n;
          else {
            if (r.v > 10000000n || bitLen(l.v) * Number(r.v) > st.opts.bitLimit) throw err("結果が大きすぎます（べき乗）");
            v = l.v ** r.v;
          }
        }
        return { v, s: l.s + n.o + r.s };
      }
      case "dice": {
        const c = n.c ? await ev(n.c, st) : { v: 1n };
        const m = await ev(n.m, st);
        if (c.v < 0n) throw err("ダイスの個数は0以上にしてください");
        if (m.v < 1n) throw err("ダイスの面数は1以上にしてください");
        const r = await rollDice(c.v, m.v, st);
        if (r.approx) st.approx = true;
        let s;
        if (r.list) s = r.list.length === 1 ? String(r.list[0]) : r.sum + "[" + r.list.join(",") + "]";
        else s = r.sum + (r.approx ? "(近似)" : "");
        return { v: r.sum, s };
      }
    }
    throw err("式を評価できません");
  }
  // ダイスを含まない式の値（見積もり用）。ダイスがあれば null
  function constEval(n, ctx) {
    try {
      switch (n.n) {
        case "num":
          return n.v;
        case "var":
          return lookup(n.name, ctx);
        case "paren":
          return constEval(n.e, ctx);
        case "neg": {
          const v = constEval(n.e, ctx);
          return v == null ? null : -v;
        }
        case "pos":
          return constEval(n.e, ctx);
        case "bin": {
          const l = constEval(n.l, ctx),
            r = constEval(n.r, ctx);
          if (l == null || r == null) return null;
          if (n.o === "+") return l + r;
          if (n.o === "-") return l - r;
          if (n.o === "*") return l * r;
          if (n.o === "/") return r === 0n ? null : l / r;
          return r < 0n || r > 1000n ? null : l ** r;
        }
      }
    } catch (e) {}
    return null;
  }
  const d100 = (rand) => Math.floor(rand() * 100) + 1;

  async function runBody(body, st) {
    const ctx = st.ctx;
    st.approx = false;
    if (body.k === "expr") {
      const l = await ev(body.e, st);
      let expr = show(body.e, ctx),
        text = l.s === l.v.toString() ? l.v.toString() : l.s + " ＞ " + l.v;
      let judge = null,
        total = l.v;
      if (body.cmp) {
        const r = await ev(body.r, st);
        const a = l.v,
          b = r.v;
        const ok = { "<=": a <= b, ">=": a >= b, "<": a < b, ">": a > b, "=": a === b, "!=": a !== b }[body.cmp];
        expr += body.cmp + show(body.r, ctx);
        text = (l.s === l.v.toString() ? l.v.toString() : l.s + " ＞ " + l.v) + " ＞ " + (ok ? "成功" : "失敗");
        judge = { rank: ok ? "success" : "fail", label: ok ? "成功" : "失敗", ok, flash: null };
      }
      return { kind: "expr", expr, text, total, judge, approx: st.approx };
    }
    if (body.k === "res") {
      const a = await ev(body.a, st),
        b = await ev(body.b, st);
      const rate = resistRate(a.v, b.v);
      const roll = d100(st.rand);
      const judge = judge6(roll, rate);
      return {
        kind: "res",
        expr: "RES(" + a.v + "-" + b.v + ")",
        text: "成功率 " + rate + "% ＞ " + roll + " ＞ " + judge.label,
        note: "50+5×(" + a.v + "−" + b.v + ")=" + rate + "%",
        total: BigInt(roll),
        target: rate,
        roll,
        judge,
        approx: false,
      };
    }
    const t = await ev(body.t, st);
    const roll = d100(st.rand);
    const judge = body.k === "ccb" ? judge6(roll, t.v) : judge7(roll, t.v);
    return {
      kind: body.k,
      expr: "1D100<=" + t.v,
      text: roll + " ＞ " + judge.label,
      total: BigInt(roll),
      target: t.v,
      roll,
      judge,
      approx: st.approx,
    };
  }

  // 式（コマンド）をまとめて実行する。戻り値の rows が各回の結果、bcdice がチャット貼り付け用の文
  async function run(text, o) {
    const opts = Object.assign({}, DEFAULTS, o || {});
    const rand = opts.rand || Math.random;
    const ctx = opts.ctx || {};
    const src = normalize(text).trim();
    if (!src) throw err("式を入力してください（例：1d100、2d6+3、CCB<=70）");
    const st = { opts, ctx, rand, approx: false };
    let count = 1n,
      bodySrc = src;
    const rep = splitRepeat(src);
    if (rep) {
      const cv = await ev(parseExpr(rep[0], ctx), st);
      count = cv.v;
      if (count < 1n) throw err("繰り返しの回数は1以上にしてください");
      if (count > BigInt(opts.maxRepeat)) throw err("繰り返しは " + opts.maxRepeat + " 回までです");
      bodySrc = rep[1];
    }
    const body = compileBody(bodySrc, ctx);
    const rows = [];
    for (let i = 0n; i < count; i++) {
      rows.push(await runBody(body, st));
      if (count > 1n && Number(i) % 2000 === 1999) {
        if (opts.signal && opts.signal.aborted) throw cancelled();
        await yieldTick();
      }
    }
    const approx = rows.some((r) => r.approx);
    let summary = null;
    if (rows.length > 1 && rows.every((r) => r.kind === "expr" || r.kind === "res" || r.total != null)) {
      let sum = 0n,
        max = rows[0].total,
        min = rows[0].total;
      rows.forEach((r) => {
        sum += r.total;
        if (r.total > max) max = r.total;
        if (r.total < min) min = r.total;
      });
      const ok = rows.filter((r) => r.judge && r.judge.ok).length;
      summary = { sum, max, min, ok: rows.some((r) => r.judge) ? ok : null, n: rows.length };
    }
    const lines = rows.map((r, i) => {
      const head = rows.length > 1 ? "#" + (i + 1) + " " : "";
      const total = r.total == null ? "" : r.total.toString();
      const body2 = r.kind === "expr" ? r.text : r.text;
      return head + "(" + r.expr + ") ＞ " + (r.kind === "expr" ? body2 : body2) + (r.approx ? "（近似）" : "");
    });
    let bc = lines.join("\n");
    if (summary) bc += "\n合計 " + summary.sum + " / 最大 " + summary.max + " / 最小 " + summary.min + (summary.ok != null ? " / 成功 " + summary.ok + "回" : "");
    return { input: src, rows, summary, approx, bcdice: bc };
  }

  // 実行前の見積もり：正確に振る個数と近似になる個数
  function estimate(text, o) {
    const opts = Object.assign({}, DEFAULTS, o || {});
    const ctx = opts.ctx || {};
    const src = normalize(text).trim();
    let mult = 1n,
      bodySrc = src,
      uncertain = false;
    const rep = splitRepeat(src);
    if (rep) {
      const c = constEval(parseExpr(rep[0], ctx), ctx);
      if (c == null) uncertain = true;
      else mult = c > 0n ? c : 1n;
      bodySrc = rep[1];
    }
    const body = compileBody(bodySrc, ctx);
    const limit = BigInt(Math.floor(exactLimit(opts)));
    let exact = 0n,
      approx = 0n;
    const walk = (n) => {
      if (!n) return;
      if (n.n === "dice") {
        const c = n.c ? constEval(n.c, ctx) : 1n;
        if (c == null) uncertain = true;
        else if (c <= limit && c <= BigInt(MAXSAFE)) exact += c * mult;
        else approx += c;
        walk(n.c);
        walk(n.m);
      } else {
        walk(n.e);
        walk(n.l);
        walk(n.r);
      }
    };
    [body.e, body.r, body.t, body.a, body.b].forEach(walk);
    return { exact, approx, uncertain, limit };
  }
  // 端末の速さ（1秒あたりに振れる個数の目安）
  function speedTest(ms) {
    const rand = Math.random;
    const end = Date.now() + (ms || 30);
    let n = 0,
      s = 0;
    while (Date.now() < end) {
      for (let i = 0; i < 20000; i++) s += Math.floor(rand() * 6) + 1;
      n += 20000;
    }
    return { perSec: (n / Math.max(1, ms || 30)) * 1000, sink: s };
  }

  return { run, estimate, speedTest, judge6, judge7, resistRate, fmtBig, normalize, parseExpr, DEFAULTS, EXACT_CAP };
})();
if (typeof module !== "undefined" && module.exports) module.exports = DiceEngine;
