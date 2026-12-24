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
      if (/\d/.test(c) || (c === "." && /\d/.test(src[i + 1] || ""))) {
        let j = i;
        while (j < src.length && /\d/.test(src[j])) j++;
        if (src[j] === "." && /\d/.test(src[j + 1] || "")) {
          j++;
          while (j < src.length && /\d/.test(src[j])) j++;
          push({ t: "num", v: norm(Number(src.slice(i, j))) });
        } else push({ t: "num", v: BigInt(src.slice(i, j)) });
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
      if ("+-*/^(),!°".includes(c)) {
        push({ t: "op", v: c });
        i++;
        continue;
      }
      if (c === "·" || c === "⋅") {
        push({ t: "op", v: "*" });
        i++;
        continue;
      }
      if (c === "√") {
        push({ t: "fn", name: "sqrt", prefix: true });
        i++;
        continue;
      }
      if (c === "π" || c === "τ") {
        push({ t: "num", v: c === "π" ? Math.PI : 2 * Math.PI, c: true });
        i++;
        continue;
      }
      const m = src.slice(i).match(IDENT_RE);
      if (m) {
        let w = m[0];
        const ext = src.slice(i).match(/^[A-Za-z]+\d+/); // atan2・log2 のように、数字で終わる関数名
        if (ext && FN_ALIAS[ext[0].toLowerCase()]) w = ext[0];
        i += w.length;
        const known = (n) => findKey(ctx, n);
        const wl = w.toLowerCase();
        const k = known(w);
        let rest = i;
        while (rest < src.length && /\s/.test(src[rest])) rest++;
        if (FN_ALIAS[wl] && src[rest] === "(") {
          push({ t: "fn", name: FN_ALIAS[wl] });
          continue;
        }
        if (k !== undefined) push({ t: "var", name: k });
        else if (wl === "pi" || wl === "tau" || wl === "e") push({ t: "num", v: wl === "pi" ? Math.PI : wl === "tau" ? 2 * Math.PI : Math.E, c: true });
        else if (/^[xX]$/.test(w)) {
          // 「3 x 4」の x は掛け算、「x^2」「(x+1)」のように式の中の x は変数
          const pv = toks[toks.length - 1];
          const after = src[rest] || "";
          const prevOperand = pv && (pv.t === "num" || pv.t === "var" || pv.t === "bvar" || (pv.t === "op" && (pv.v === ")" || pv.v === "!" || pv.v === "°")));
          if (prevOperand && /[0-9.({A-Za-zπ√_぀-ヿ㐀-鿿々]/.test(after)) push({ t: "op", v: "*" });
          else push({ t: "bvar", name: "x" });
        } else if (/^[dD]$/.test(w)) push({ t: "dice" });
        else if (/^[A-Za-z]$/.test(w)) push({ t: "bvar", name: wl });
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
    function postfix(a) {
      while (isOp("!") || isOp("°")) {
        const o = toks[p++].v;
        a = o === "!" ? { n: "fact", e: a } : { n: "deg", e: a };
      }
      return a;
    }
    function atom() {
      return postfix(atom0());
    }
    function atom0() {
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
      if (t.t === "bvar") {
        p++;
        return { n: "bvar", name: t.name };
      }
      if (t.t === "fn") {
        p++;
        if (t.prefix) return { n: "fn", name: t.name, args: [atom()] };
        if (!isOp("(")) throw err("「" + t.name + "」のあとに ( ) が必要です");
        p++;
        const args = [];
        if (!isOp(")")) {
          args.push(expr());
          while (isOp(",")) {
            p++;
            args.push(expr());
          }
        }
        if (!isOp(")")) throw err("閉じかっこ「)」がありません");
        p++;
        return { n: "fn", name: t.name, args };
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
    // 2π、2(3+4)、3sqrt(4)、(1+2)(3) のような、掛け算の記号の省略
    function implicit() {
      const t = peek();
      return !!t && (t.t === "fn" || t.t === "bvar" || t.t === "var" || (t.t === "num" && t.c) || (t.t === "op" && t.v === "("));
    }
    function term() {
      let l = unary();
      while (isOp("*") || isOp("/") || implicit()) {
        const o = isOp("*") || isOp("/") ? toks[p++].v : "*";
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

  // ---------------- 小数・関数 ----------------
  // 値は、整数なら BigInt（正確）、小数なら number（倍精度）。計算のあとで 14 桁に丸め、整数になるものは BigInt に戻す
  function norm(x) {
    if (typeof x === "bigint") return x;
    if (!Number.isFinite(x)) throw err("計算できません（結果が数にならない、または大きすぎます）");
    x = Number(x.toPrecision(14));
    if (Number.isInteger(x) && Math.abs(x) <= MAXSAFE) return BigInt(x);
    return x;
  }
  function toF(v) {
    const x = Number(v);
    if (!Number.isFinite(x)) throw err("数が大きすぎて、小数の計算ができません");
    return x;
  }
  function toBig(v) {
    return typeof v === "bigint" ? v : BigInt(Math.trunc(v));
  }
  function fmtNum(x) {
    if (typeof x === "bigint") return x.toString();
    return String(Number(x.toPrecision(12))).replace("e+", "e");
  }
  const vs = (v) => (typeof v === "bigint" ? v.toString() : fmtNum(v));
  function needInt(v, what) {
    if (typeof v === "bigint") return v;
    if (Number.isInteger(v)) return BigInt(v);
    throw err(what + "は整数にしてください（いまは " + fmtNum(v) + "）");
  }
  // 関数の名前（別名 → 正式名）
  const FN_ALIAS = {};
  [
    ["abs", "abs 絶対値"],
    ["sign", "sign signum 符号"],
    ["sqrt", "sqrt 平方根"],
    ["cbrt", "cbrt 立方根"],
    ["nthroot", "nthroot root"],
    ["exp", "exp"],
    ["ln", "ln"],
    ["log", "log log10"],
    ["log2", "log2"],
    ["sin", "sin"],
    ["cos", "cos"],
    ["tan", "tan"],
    ["sec", "sec"],
    ["csc", "csc cosec"],
    ["cot", "cot"],
    ["asin", "asin arcsin"],
    ["acos", "acos arccos"],
    ["atan", "atan arctan"],
    ["atan2", "atan2"],
    ["sinh", "sinh"],
    ["cosh", "cosh"],
    ["tanh", "tanh"],
    ["floor", "floor 切り捨て"],
    ["ceil", "ceil ceiling 切り上げ"],
    ["trunc", "trunc truncate"],
    ["round", "round 四捨五入"],
    ["min", "min 最小"],
    ["max", "max 最大"],
    ["mean", "mean avg average 平均"],
    ["median", "median 中央値"],
    ["total", "total 総和"],
    ["mod", "mod 剰余"],
    ["gcd", "gcd 最大公約数"],
    ["lcm", "lcm 最小公倍数"],
    ["factorial", "factorial 階乗"],
    ["ncr", "ncr combination 組み合わせ"],
    ["npr", "npr permutation 順列"],
    ["integral", "integral int 積分"],
    ["derivative", "derivative diff d_dx 微分"],
    ["sum", "sum sigma"],
    ["prod", "prod product 総積"],
  ].forEach(([n, al]) => al.split(" ").forEach((a) => (FN_ALIAS[a.toLowerCase()] = n)));
  const CALC = { integral: 1, derivative: 1, sum: 1, prod: 1 };
  const snap = (r) => (Math.abs(r) < 1e-13 ? 0 : r);
  function factBig(n, cap) {
    if (n < 0n) throw err("階乗は0以上の整数だけです");
    if (n > BigInt(cap || 20000)) throw err("階乗は " + (cap || 20000) + " までです");
    let r = 1n;
    for (let i = 2n; i <= n; i++) r *= i;
    return r;
  }
  function gcdB(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b) [a, b] = [b, a % b];
    return a;
  }
  function modV(a, b) {
    if (typeof a === "bigint" && typeof b === "bigint") {
      if (b === 0n) throw err("mod の割る数が0です");
      let r = a % b;
      if (r !== 0n && r < 0n !== b < 0n) r += b;
      return r;
    }
    const x = toF(a),
      y = toF(b);
    if (y === 0) throw err("mod の割る数が0です");
    return norm(x - y * Math.floor(x / y));
  }
  const cmpV = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  // 関数をひとつ計算する（args は値の配列）
  function callFn(name, args, st) {
    const n = args.length;
    const need = (lo, hi) => {
      if (n < lo || n > hi) throw err("「" + name + "」の( )の中は " + (lo === hi ? lo + " 個" : lo + "〜" + (hi > 99 ? "" : hi) + " 個") + "にしてください");
    };
    const F = (i) => toF(args[i]);
    const one = (f) => {
      need(1, 1);
      return norm(f(F(0)));
    };
    switch (name) {
      case "abs":
        need(1, 1);
        return typeof args[0] === "bigint" ? (args[0] < 0n ? -args[0] : args[0]) : Math.abs(args[0]);
      case "sign":
        need(1, 1);
        return BigInt(Math.sign(Number(args[0])));
      case "sqrt": {
        need(1, 1);
        const a = args[0];
        if (a < 0) throw err("負の数の平方根は使えません");
        if (typeof a === "bigint") {
          const r = isqrt(a);
          if (r * r === a) return r;
          if (bitLen(a) > 1000) return r;
        }
        return norm(Math.sqrt(toF(a)));
      }
      case "cbrt":
        return one(Math.cbrt);
      case "nthroot": {
        need(2, 2);
        const x = F(0),
          k = F(1);
        if (k === 0) throw err("nthroot の n は0にできません");
        if (x < 0 && !(Number.isInteger(k) && Math.abs(k) % 2 === 1)) throw err("負の数の偶数乗根は使えません");
        return norm(x < 0 ? -Math.pow(-x, 1 / k) : Math.pow(x, 1 / k));
      }
      case "exp":
        return one(Math.exp);
      case "ln":
      case "log2":
      case "log": {
        need(1, name === "log" ? 2 : 1);
        const x = F(0);
        if (x <= 0) throw err("対数の中は0より大きい数にしてください");
        if (name === "ln") return norm(Math.log(x));
        if (name === "log2") return norm(Math.log2(x));
        if (n === 2) {
          const b = F(1);
          if (b <= 0 || b === 1) throw err("対数の底は、0より大きく1でない数にしてください");
          return norm(Math.log(x) / Math.log(b));
        }
        return norm(Math.log10(x));
      }
      case "sin":
        return one((x) => snap(Math.sin(x)));
      case "cos":
        return one((x) => snap(Math.cos(x)));
      case "tan":
        return one((x) => {
          if (Math.abs(Math.cos(x)) < 1e-14) throw err("tan がその角度では決まりません");
          return snap(Math.tan(x));
        });
      case "sec":
      case "csc":
      case "cot":
        return one((x) => {
          const d = name === "sec" ? Math.cos(x) : name === "csc" ? Math.sin(x) : Math.tan(x);
          if (Math.abs(d) < 1e-14) throw err(name + " がその角度では決まりません");
          return name === "cot" ? 1 / d : 1 / d;
        });
      case "asin":
      case "acos":
        return one((x) => {
          if (x < -1 || x > 1) throw err(name + " の中は -1 から 1 にしてください");
          return snap(name === "asin" ? Math.asin(x) : Math.acos(x));
        });
      case "atan":
        return one((x) => snap(Math.atan(x)));
      case "atan2":
        need(2, 2);
        return norm(snap(Math.atan2(F(0), F(1))));
      case "sinh":
        return one(Math.sinh);
      case "cosh":
        return one(Math.cosh);
      case "tanh":
        return one(Math.tanh);
      case "floor":
      case "ceil":
      case "trunc":
        need(1, 1);
        if (typeof args[0] === "bigint") return args[0];
        return norm(name === "floor" ? Math.floor(args[0]) : name === "ceil" ? Math.ceil(args[0]) : Math.trunc(args[0]));
      case "round": {
        need(1, 2);
        if (typeof args[0] === "bigint" && n === 1) return args[0];
        const d = n === 2 ? Number(needInt(args[1], "round の桁数")) : 0;
        if (d > 15 || d < -15) throw err("round の桁数は -15〜15 にしてください");
        const m = Math.pow(10, d);
        return norm(Math.floor(F(0) * m + 0.5) / m);
      }
      case "min":
      case "max": {
        need(1, 9999);
        let b = args[0];
        for (const a of args) if (name === "min" ? cmpV(a, b) < 0 : cmpV(a, b) > 0) b = a;
        return b;
      }
      case "total":
      case "mean": {
        need(1, 9999);
        let t = 0n;
        for (const a of args) t = arith("+", t, a);
        return name === "total" ? t : arith("/", t, BigInt(n));
      }
      case "median": {
        need(1, 9999);
        const a = args.slice().sort(cmpV);
        const h = a.length >> 1;
        return a.length % 2 ? a[h] : arith("/", arith("+", a[h - 1], a[h]), 2n);
      }
      case "mod":
        need(2, 2);
        return modV(args[0], args[1]);
      case "gcd":
      case "lcm": {
        need(2, 9999);
        let g = needInt(args[0], name + " の中");
        for (let i = 1; i < n; i++) {
          const b = needInt(args[i], name + " の中");
          if (name === "gcd") g = gcdB(g, b);
          else {
            const d = gcdB(g, b);
            g = d === 0n ? 0n : (g / d) * b;
            if (g < 0n) g = -g;
          }
        }
        return g;
      }
      case "factorial":
        need(1, 1);
        return factBig(needInt(args[0], "階乗の中"));
      case "ncr":
      case "npr": {
        need(2, 2);
        const N = needInt(args[0], name + " の n"),
          R = needInt(args[1], name + " の r");
        if (N < 0n || R < 0n) throw err(name + " は0以上の整数だけです");
        if (R > N) return 0n;
        if (N > 100000n) throw err(name + " の n は 100000 までです");
        const r = name === "ncr" ? (R > N - R ? N - R : R) : R;
        let v = 1n;
        for (let i = 0n; i < r; i++) {
          v = name === "ncr" ? (v * (N - i)) / (i + 1n) : v * (N - i);
          if (bitLen(v) > st.opts.bitLimit) throw err("結果が大きすぎます");
        }
        return v;
      }
    }
    throw err("「" + name + "」という関数はありません");
  }
  // 四則・べき乗（BigIntどうしは正確。小数が混ざったら倍精度）
  function arith(o, a, b, st) {
    const big = typeof a === "bigint" && typeof b === "bigint";
    switch (o) {
      case "+":
        return big ? a + b : norm(toF(a) + toF(b));
      case "-":
        return big ? a - b : norm(toF(a) - toF(b));
      case "*": {
        if (!big) return norm(toF(a) * toF(b));
        const v = a * b;
        if (st && bitLen(v) > st.opts.bitLimit) throw err("結果が大きすぎます");
        return v;
      }
      case "/": {
        if (big) {
          if (b === 0n) throw err("0で割ることはできません");
          if (a % b === 0n) return a / b;
          if (bitLen(a) > 1000 || bitLen(b) > 1000) return a / b; // 桁が大きすぎるときだけ、0に向かって切り捨て
          return norm(Number(a) / Number(b));
        }
        const d = toF(b);
        if (d === 0) throw err("0で割ることはできません");
        return norm(toF(a) / d);
      }
    }
    // べき乗
    if (big && b >= 0n) {
      if (a === 0n || a === 1n) return b === 0n ? 1n : a;
      if (a === -1n) return b % 2n === 0n ? 1n : -1n;
      if (b > 10000000n || bitLen(a) * Number(b) > (st ? st.opts.bitLimit : 4000000)) throw err("結果が大きすぎます（べき乗）");
      return a ** b;
    }
    const v = Math.pow(toF(a), toF(b));
    if (!Number.isFinite(v)) throw err("計算できません（実数にならない、または大きすぎます）");
    return norm(v);
  }
  // ダイスを使わない式の値（微分・積分・総和の中、見積もり用）。bvars は {名前: 値}
  function evSync(n, st) {
    switch (n.n) {
      case "num":
        return n.v;
      case "var": {
        const key = findKey(st.ctx, n.name);
        const raw = key === undefined ? undefined : st.ctx[key];
        if (typeof raw === "string" && !/^\s*-?\d+\s*$/.test(raw)) throw err("「" + n.name + "」はダイスの式なので、ここでは使えません");
        return lookup(n.name, st.ctx);
      }
      case "bvar": {
        if (st.scope && Object.prototype.hasOwnProperty.call(st.scope, n.name)) return st.scope[n.name];
        const ex = err("「" + n.name + "」の値が分かりません");
        ex.unknown = n.name;
        throw ex;
      }
      case "paren":
        return evSync(n.e, st);
      case "neg":
        return -evSync(n.e, st);
      case "pos":
        return evSync(n.e, st);
      case "fact":
        return factBig(needInt(evSync(n.e, st), "階乗の中"));
      case "deg":
        return norm((toF(evSync(n.e, st)) * Math.PI) / 180);
      case "bin":
        return arith(n.o, evSync(n.l, st), evSync(n.r, st), st);
      case "fn": {
        if (CALC[n.name]) throw err("微分・積分・総和の中に、さらに微分・積分・総和は入れられません");
        return callFn(n.name, n.args.map((a) => evSync(a, st)), st);
      }
      case "dice":
        throw err("微分・積分・総和の中では、ダイスは使えません");
    }
    throw err("式を評価できません");
  }
  // 微分・積分・総和・総積。式は、変数の文字（x や n）を2番目に書く：integral(x^2, x, 0, 1)
  async function calc(n, st, ev) {
    const A = n.args,
      nm = n.name;
    const want = nm === "derivative" ? 3 : 4;
    const form = { integral: "integral(式, x, 下端, 上端)", derivative: "derivative(式, x, 点)", sum: "sum(式, n, 最初, 最後)", prod: "prod(式, n, 最初, 最後)" }[nm];
    if (A.length !== want) throw err("「" + nm + "」は " + form + " の形で書いてください（例：" + { integral: "integral(x^2, x, 0, 1)", derivative: "derivative(x^2, x, 3)", sum: "sum(n^2, n, 1, 10)", prod: "prod(n, n, 1, 5)" }[nm] + "）");
    if (A[1].n !== "bvar") throw err("「" + nm + "」の2番目には、変数の文字を書いてください（" + form + "）");
    const vn = A[1].name;
    const scopeOf = (x) => {
      const sc = Object.assign({}, st.scope || {});
      sc[vn] = x;
      return { ctx: st.ctx, scope: sc, opts: st.opts };
    };
    const a = (await ev(A[2], st)).v;
    if (nm === "derivative") {
      const x0 = toF(a),
        h = 1e-3 * Math.max(1, Math.abs(x0));
      const f = (x) => toF(evSync(A[0], scopeOf(x)));
      const d = (f(x0 - 2 * h) - 8 * f(x0 - h) + 8 * f(x0 + h) - f(x0 + 2 * h)) / (12 * h);
      if (!Number.isFinite(d)) throw err("その点では微分できません");
      st.numeric = true;
      return norm(Number(d.toPrecision(10)));
    }
    const b = (await ev(A[3], st)).v;
    if (nm === "integral") {
      const lo = toF(a),
        hi = toF(b);
      if (lo === hi) return 0n;
      const f = (x) => toF(evSync(A[0], scopeOf(x)));
      let cnt = 0;
      const F = (x) => {
        if (++cnt > 400000) throw err("積分が収束しません（式が複雑すぎる、または発散しています）");
        const y = f(x);
        if (!Number.isFinite(y)) throw err("積分の範囲で、式の値が決まらない所があります");
        return y;
      };
      const simpson = (x0, x1, f0, f1, fm) => ((x1 - x0) / 6) * (f0 + 4 * fm + f1);
      const rec = (x0, x1, f0, f1, fm, whole, eps, depth) => {
        const m = (x0 + x1) / 2,
          lm = F((x0 + m) / 2),
          rm = F((m + x1) / 2);
        const L = simpson(x0, m, f0, fm, lm),
          R = simpson(m, x1, fm, f1, rm);
        if (depth <= 0 || Math.abs(L + R - whole) <= 15 * eps) return L + R + (L + R - whole) / 15;
        return rec(x0, m, f0, fm, lm, L, eps / 2, depth - 1) + rec(m, x1, fm, f1, rm, R, eps / 2, depth - 1);
      };
      const N = 64;
      let tot = 0;
      const w = (hi - lo) / N;
      let fl = F(lo);
      for (let i = 0; i < N; i++) {
        const x0 = lo + i * w,
          x1 = i === N - 1 ? hi : lo + (i + 1) * w;
        const f1 = F(x1),
          fm = F((x0 + x1) / 2);
        tot += rec(x0, x1, fl, f1, fm, simpson(x0, x1, fl, f1, fm), 1e-11 * Math.max(1, Math.abs(w)), 24);
        fl = f1;
      }
      st.numeric = true;
      return norm(Number(tot.toPrecision(10)));
    }
    // 総和・総積
    const lo = needInt(a, nm + " の最初"),
      hi = needInt(b, nm + " の最後");
    if (hi - lo > 1000000n) throw err(nm + " の項数は 100万 までです");
    let acc = nm === "sum" ? 0n : 1n;
    for (let i = lo; i <= hi; i++) acc = arith(nm === "sum" ? "+" : "*", acc, evSync(A[0], scopeOf(i)), st);
    return acc;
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
        return vs(n.v);
      case "bvar":
        return n.name;
      case "fn":
        return n.name + "(" + n.args.map((a) => show(a, ctx)).join(",") + ")";
      case "fact":
        return show(n.e, ctx) + "!";
      case "deg":
        return show(n.e, ctx) + "°";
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
        return { v: n.v, s: vs(n.v) };
      case "bvar": {
        if (st.scope && Object.prototype.hasOwnProperty.call(st.scope, n.name)) return { v: st.scope[n.name], s: vs(st.scope[n.name]) };
        const ex = err("「" + n.name + "」の値が分かりません");
        ex.unknown = n.name;
        throw ex;
      }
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
      case "fact": {
        const r = await ev(n.e, st);
        return { v: factBig(needInt(r.v, "階乗の中")), s: r.s + "!" };
      }
      case "deg": {
        const r = await ev(n.e, st);
        return { v: norm((toF(r.v) * Math.PI) / 180), s: r.s + "°" };
      }
      case "fn": {
        if (CALC[n.name]) {
          const v = await calc(n, st, ev);
          return { v, s: n.name + "(" + n.args.map((a) => show(a, st.ctx)).join(",") + ")" };
        }
        const as = [];
        for (const a of n.args) as.push(await ev(a, st));
        const v = callFn(n.name, as.map((x) => x.v), st);
        return { v, s: n.name + "(" + as.map((x) => x.s).join(",") + ")" };
      }
      case "bin": {
        const l = await ev(n.l, st),
          r = await ev(n.r, st);
        return { v: arith(n.o, l.v, r.v, st), s: l.s + n.o + r.s };
      }
      case "dice": {
        const c = n.c ? await ev(n.c, st) : { v: 1n };
        const m = await ev(n.m, st);
        const cv = needInt(c.v, "ダイスの個数"),
          mv = needInt(m.v, "ダイスの面数");
        if (cv < 0n) throw err("ダイスの個数は0以上にしてください");
        if (mv < 1n) throw err("ダイスの面数は1以上にしてください");
        const r = await rollDice(cv, mv, st);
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
      return toBig(evSync(n, { ctx, scope: null, opts: DEFAULTS }));
    } catch (e) {}
    return null;
  }
  const d100 = (rand) => Math.floor(rand() * 100) + 1;

  async function runBody(body, st) {
    const ctx = st.ctx;
    st.approx = false;
    if (body.k === "expr") {
      st.numeric = false;
      const l = await ev(body.e, st);
      const lv = vs(l.v);
      let expr = show(body.e, ctx),
        text = l.s === lv ? lv : l.s + " ＞ " + lv;
      let judge = null,
        total = toBig(l.v);
      if (body.cmp) {
        const r = await ev(body.r, st);
        const a = l.v,
          b = r.v;
        const ok = { "<=": a <= b, ">=": a >= b, "<": a < b, ">": a > b, "=": a == b, "!=": a != b }[body.cmp];
        expr += body.cmp + show(body.r, ctx);
        text = (l.s === lv ? lv : l.s + " ＞ " + lv) + (r.s === vs(r.v) ? "" : " 対 " + vs(r.v)) + " ＞ " + (ok ? "成功" : "失敗");
        judge = { rank: ok ? "success" : "fail", label: ok ? "成功" : "失敗", ok, flash: null };
      }
      // 小数が出たときは、表示は小数のまま、使う値（total）は小数点以下を切り捨てる
      const frac = typeof l.v === "number";
      if (frac && !body.cmp) text += "（使う値は切り捨てて " + total + "）";
      return { kind: "expr", expr, text, total, value: l.v, fdisp: frac ? fmtNum(l.v) : null, judge, approx: st.approx, numeric: st.numeric };
    }
    if (body.k === "res") {
      const a = await ev(body.a, st),
        b = await ev(body.b, st);
      const rate = resistRate(toBig(a.v), toBig(b.v));
      const roll = d100(st.rand);
      const judge = judge6(roll, rate);
      return {
        kind: "res",
        expr: "RES(" + vs(a.v) + "-" + vs(b.v) + ")",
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
    const tv = toBig(t.v);
    const judge = body.k === "ccb" ? judge6(roll, tv) : judge7(roll, tv);
    return {
      kind: body.k,
      expr: "1D100<=" + tv,
      text: roll + " ＞ " + judge.label,
      total: BigInt(roll),
      target: tv,
      roll,
      judge,
      approx: st.approx,
    };
  }

  // ココフォリアのチャパレにある見出し（末尾の【目星】や、式のあとに空白で書いた言葉）は、計算に入れない。
  // 入れると「CCB<=70 目星」が 70×目星 になってしまう
  function stripLabel(src) {
    const s = src.replace(/(\s*【[^【】]*】)+\s*$/, "").trim();
    const cmp = /[<>=≦≧]/.test(s.replace(/\{[^}]*\}/g, ""));
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "{") depth++;
      else if (s[i] === "}") depth--;
      if (depth || !/\s/.test(s[i])) continue;
      const before = s.slice(0, i).trimEnd(),
        after = s.slice(i).trimStart();
      if (!before || /[+\-*\/^×÷<>=≦≧(,#·⋅√]$/.test(before)) continue;
      // 日本語で始まれば見出し。判定式では、英字で始まる言葉（DEXなど）も見出し（x と d は式の記号）
      if (/^[ぁ-ゖァ-ヺ㐀-鿿々]/.test(after) || (cmp && /^[A-Za-z]/.test(after) && !/^[xXdD](\s|\d|\(|\{|$)/.test(after) && /[\d})]$/.test(before))) return before;
    }
    return s;
  }

  // 式（コマンド）をまとめて実行する。戻り値の rows が各回の結果、bcdice がチャット貼り付け用の文
  async function run(text, o) {
    const opts = Object.assign({}, DEFAULTS, o || {});
    const rand = opts.rand || Math.random;
    const ctx = opts.ctx || {};
    const src = stripLabel(normalize(text).trim());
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
        min = rows[0].total,
        fsum = 0n;
      rows.forEach((r) => {
        sum += r.total;
        fsum = arith("+", fsum, r.value != null ? r.value : r.total);
        if (r.total > max) max = r.total;
        if (r.total < min) min = r.total;
      });
      const ok = rows.filter((r) => r.judge && r.judge.ok).length;
      summary = { sum, max, min, ok: rows.some((r) => r.judge) ? ok : null, n: rows.length, fdisp: typeof fsum === "number" ? fmtNum(fsum) : null };
    }
    const lines = rows.map((r, i) => {
      const head = rows.length > 1 ? "#" + (i + 1) + " " : "";
      const body2 = r.text;
      return head + "(" + r.expr + ") ＞ " + body2 + (r.approx ? "（近似）" : "") + (r.numeric ? "（数値計算）" : "");
    });
    let bc = lines.join("\n");
    if (summary) bc += "\n合計 " + (summary.fdisp != null ? summary.fdisp : summary.sum) + " / 最大 " + summary.max + " / 最小 " + summary.min + (summary.ok != null ? " / 成功 " + summary.ok + "回" : "");
    return { input: src, rows, summary, approx, bcdice: bc };
  }

  // 実行前の見積もり：正確に振る個数と近似になる個数
  function estimate(text, o) {
    const opts = Object.assign({}, DEFAULTS, o || {});
    const ctx = opts.ctx || {};
    const src = stripLabel(normalize(text).trim());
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
        (n.args || []).forEach(walk);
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

  // 結果の行を、文字にする（小数ならそのまま、整数なら整数）
  const valStr = (row) => (row.fdisp != null ? row.fdisp : row.total.toString());
  return { run, estimate, speedTest, judge6, judge7, resistRate, fmtBig, normalize, parseExpr, valStr, fmtNum, DEFAULTS, EXACT_CAP };
})();
if (typeof module !== "undefined" && module.exports) module.exports = DiceEngine;
