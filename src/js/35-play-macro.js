// ===== プレイ画面：マクロ（手順を文章で書いて、ボタンや @名前 で動かす） =====
// 保存：端末ごと localStorage の trpg_play_macros_v1 = [{id,name,body}]。覚える変数は、キャラの記録 play.mv。
// 書き方は plMacroHelp() の早見表を参照。解析は plMacroParse、実行は plMacroRun。
var PL_MAC = "trpg_play_macros_v1";
var playMacroDraft = null; // 編集中のマクロ {id,name,body,isNew}

function plMacros() {
  const a = plGet(PL_MAC, []);
  return Array.isArray(a) ? a.filter((m) => m && m.id && typeof m.name === "string") : [];
}
function plMacrosSave(a) {
  plPut(PL_MAC, a);
}
function plMacroKey(s) {
  return plNorm(s).replace(/\s+/g, "");
}

// ---------- 解析 ----------
var PLM_REP = "(?:くり返す|繰り返す|くりかえす|繰りかえす|繰り返し|くり返し|リピート)";
var PLM_END = /^(?:ここまで|おわり|終わり|終り|end|endif)$/i;
var PLM_ELSE = /^(?:それ以外|そうでなければ|でなければ|else)$/i;
var PLM_ELIF = /^(?:それ以外もし|そうでなくもし|でなければもし|elif|else\s*if)\s*(.+?)\s*(?:なら(?:ば)?|then)?$/i;
var PLM_IF = /^(?:もし|if)\s*(.+?)\s*(?:なら(?:ば)?|then)?$/i;
var PLM_ASSIGN = /^(覚える\s+)?([^\s=＝<>!:：#^,"「」{}()（）0-9０-９][^\s=＝<>!:：#^,"「」{}()（）]*)\s*[=＝]\s*([^=＝].*)$/;
function plMacroErr(n, msg) {
  const e = new Error(n + "行目：" + msg);
  e.line = n;
  return e;
}
// opt.comments が真なら、# の行も {t:"comment"} の手順として残す（ブロック編集用）
function plMacroParse(body, opt) {
  const keepC = !!(opt && opt.comments);
  let L = [];
  if (typeof plIsC === "function" && plIsC(body)) L = plCTranspile(body, keepC);
  else
    String(body == null ? "" : body)
      .split(/\r?\n/)
      .forEach((raw, i) => {
        const s = raw.trim();
        if (!s) return;
        if (/^(?:#|＃|\/\/|※)/.test(s)) {
          if (keepC) L.push({ s, n: i + 1, c: true });
          return;
        }
        L.push({ s, n: i + 1 });
      });
  let pos = 0;
  // stop: null（一番外側）／"if"（それ以外・ここまでで返す）／"end"（ここまでだけで返す）
  function block(stop) {
    const out = [];
    while (pos < L.length) {
      const { s, n } = L[pos];
      if (L[pos].c) {
        pos++;
        out.push({ t: "comment", n, text: s.replace(/^(?:#|＃|\/\/|※)\s*/, "") });
        continue;
      }
      if (PLM_END.test(s)) {
        if (!stop) throw plMacroErr(n, "「ここまで」が多すぎます");
        return out;
      }
      if (PLM_ELIF.test(s) || PLM_ELSE.test(s)) {
        if (stop === "if") return out;
        throw plMacroErr(n, "「それ以外」は「もし」の中でだけ使えます");
      }
      pos++;
      let m;
      if ((m = s.match(PLM_IF))) {
        const node = { t: "if", n, br: [], els: null };
        let cond = m[1];
        for (;;) {
          node.br.push({ cond, body: block("if") });
          const nx = L[pos];
          if (!nx) throw plMacroErr(n, "「もし」の「ここまで」がありません");
          pos++;
          if (PLM_END.test(nx.s)) break;
          const ei = nx.s.match(PLM_ELIF);
          if (ei) {
            cond = ei[1];
            continue;
          }
          node.els = block("end");
          const e2 = L[pos];
          if (!e2) throw plMacroErr(n, "「もし」の「ここまで」がありません");
          pos++;
          break;
        }
        out.push(node);
        continue;
      }
      let kind = null;
      if ((m = s.match(new RegExp("^(.+?)\\s*回\\s*" + PLM_REP + "$")))) kind = "times";
      else if ((m = s.match(new RegExp("^(.+?)\\s*の間\\s*" + PLM_REP + "$")))) kind = "while";
      else if ((m = s.match(new RegExp("^(.+?)\\s*まで\\s*" + PLM_REP + "$")))) kind = "until";
      if (kind) {
        const b = block("end");
        if (!L[pos]) throw plMacroErr(n, "「繰り返す」の「ここまで」がありません");
        pos++;
        out.push({ t: "loop", n, kind, expr: m[1], body: b });
        continue;
      }
      if (/^(?:中断|やめる|ストップ|stop)$/i.test(s)) {
        out.push({ t: "stop", n });
        continue;
      }
      if ((m = s.match(/^(表示|メモ|コピー|通知)\s*(.*)$/))) {
        out.push({ t: "show", n, kind: m[1], text: m[2] });
        continue;
      }
      if (/^バイブ$/.test(s)) {
        out.push({ t: "vib", n });
        continue;
      }
      if ((m = s.match(/^待つ\s*(.+?)\s*秒?$/))) {
        out.push({ t: "wait", n, expr: m[1] });
        continue;
      }
      if ((m = s.match(/^呼ぶ\s+(.+)$/))) {
        out.push({ t: "cmd", n, text: "@" + m[1] });
        continue;
      }
      if ((m = s.match(/^確認\s*(.*)$/))) {
        out.push({ t: "confirm", n, rhs: { k: "confirm", rest: m[1] } });
        continue;
      }
      if (/^成長ロール$/.test(s)) {
        out.push({ t: "grow", n, name: null });
        continue;
      }
      if ((m = s.match(/^成長候補(?:に入れる|へ)\s+(.+)$/))) {
        out.push({ t: "grow", n, name: m[1] });
        continue;
      }
      if ((m = s.match(/^(?:振る|ロール)\s+(.+)$/))) {
        out.push({ t: "cmd", n, text: m[1] });
        continue;
      }
      if (/^(?:聞く|選ぶ)(?:\s|$)/.test(s)) throw plMacroErr(n, "「聞く」「選ぶ」は「名前 = 聞く \"質問\"」の形で使います");
      if ((m = s.match(/^(?:覚える\s+)?([^\s=＝<>!:：#^,"「」{}()（）0-9０-９][^\s=＝<>!:：#^,"「」{}()（）?]*)\s*\?=\s*(.+)$/))) {
        out.push({ t: "set", n, persist: true, init: true, name: m[1], rhs: plMacroRhs0(m[2].trim()) });
        continue;
      }
      if ((m = s.match(PLM_ASSIGN))) {
        out.push({ t: "set", n, persist: !!m[1], name: m[2], rhs: plMacroRhs0(m[3].trim()) });
        continue;
      }
      out.push({ t: "cmd", n, text: s });
    }
    if (stop) throw plMacroErr(L.length ? L[L.length - 1].n : 1, "「ここまで」が足りません");
    return out;
  }
  return block(null);
}
// 代入の右側の種類を見分ける
function plMacroRhs0(r) {
  let m;
  if ((m = r.match(/^(?:振る|ロール)\s+(.+)$/))) return { k: "roll", text: m[1] };
  if ((m = r.match(/^聞く(?:\s+(.*))?$/))) return { k: "ask", rest: m[1] || "" };
  if ((m = r.match(/^選ぶ(?:\s+(.*))?$/))) return { k: "choose", rest: m[1] || "" };
  if ((m = r.match(/^確認(?:\s+(.*))?$/))) return { k: "confirm", rest: m[1] || "" };
  if ((m = r.match(/^表\s+(.+)$/))) return { k: "table", text: m[1] };
  return { k: "calc", text: r };
}
function plMacroTokens(s) {
  const out = [],
    re = /"([^"]*)"|“([^”]*)”|「([^」]*)」|([^\s、,，]+)/g;
  let m;
  while ((m = re.exec(String(s || "")))) out.push(m[1] != null ? m[1] : m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]);
  return out;
}
// 先頭が引用符なら、それが質問。残りは初期値・選択肢
function plMacroQ(rest) {
  const m = String(rest || "").match(/^\s*(?:"([^"]*)"|“([^”]*)”|「([^」]*)」)\s*(.*)$/);
  if (m) return { q: m[1] != null ? m[1] : m[2] != null ? m[2] : m[3], rest: m[4].trim() };
  return { q: String(rest || "").trim(), rest: "" };
}

// ---------- 値の読み替え ----------
function plMacroSub(t, env) {
  return String(t).replace(/\{([^{}]+)\}/g, (m0, n) => {
    const k = plMacroKey(n);
    return Object.prototype.hasOwnProperty.call(env.vars, k) ? String(env.vars[k]) : m0;
  });
}
// ステータス・技能の今の値。HP最大・MP最大（シートの値）も使える
function plMacroCtx() {
  const c = plRec(),
    k = plCalc(c),
    ctx = plCtx(c, k),
    b = plBases(k);
  ["HP", "MP"].forEach((n) => {
    if (b[n] != null && ctx[n + "最大"] == null) ctx[n + "最大"] = b[n];
  });
  return ctx;
}
// 表示用の文：{変数}→{ステータス・技能}→{式（ダイスも）} の順に読み替える
async function plMacroText(t, env) {
  const ctx = plMacroCtx();
  const re = /\{([^{}]+)\}/g;
  let out = "",
    last = 0,
    m;
  const s = String(t);
  while ((m = re.exec(s))) {
    out += s.slice(last, m.index);
    last = re.lastIndex;
    const k = plMacroKey(m[1]);
    if (Object.prototype.hasOwnProperty.call(env.vars, k)) {
      out += String(env.vars[k]);
      continue;
    }
    const nm = plFind(ctx, m[1]);
    if (nm) {
      out += String(ctx[nm]);
      continue;
    }
    try {
      const r = await DiceEngine.run(m[1], { ctx });
      out += DiceEngine.valStr(r.rows[0]);
    } catch (e) {
      out += m[0];
    }
  }
  return out + s.slice(last);
}
async function plMacroFuncs(t, ctx) {
  const re = /(半分|5分の1|五分の一)\s*\(([^()]*)\)/i;
  for (let g = 0; g < 60; g++) {
    const m = t.match(re);
    if (!m) break;
    const vals = [];
    for (const a of m[2].split(/[,、，]/).map((x) => x.trim()).filter(Boolean)) {
      const r = await DiceEngine.run(a, { ctx });
      vals.push(BigInt(r.rows[0].total));
    }
    if (!vals.length) throw Error("「" + m[1] + "」の( )の中が空です");
    const f = m[1].toLowerCase();
    const v = f === "半分" ? vals[0] / 2n : vals[0] / 5n;
    t = t.slice(0, m.index) + v.toString() + t.slice(m.index + m[0].length);
  }
  return t;
}
// 計算：数字ならそのまま、式ならエンジンで（ダイスも振る）。式にならない文字は、そのまま文字として扱う
async function plMacroEval(expr, env) {
  const ctx = plMacroCtx();
  let t = plMacroSub(expr, env).trim();
  if (/^-?\d+$/.test(t)) return t;
  // 数字・かっこ・演算子が1つもない文字（技能名や「拳銃」など）は、式ではなく文字として扱う
  if (!/[0-9０-９{}()（）+\-*\/^%#<>=＋－×÷]/.test(t) && !/^(?:pi|π|tau|τ)$/i.test(t)) return t;
  t = await plMacroFuncs(DiceEngine.normalize(t), ctx);
  try {
    const r = await DiceEngine.run(t, { ctx });
    return DiceEngine.valStr(r.rows[0]);
  } catch (e) {
    if (e && e.unknown && /[{]/.test(t)) throw Error("「" + e.unknown + "」が分かりません（変数や技能名の打ち間違いかもしれません）");
    if (/^[0-9dD+\-*\/^().{}\s%#<>=]+$/.test(t) && !(e && e.unknown)) throw e;
    if (/[A-Za-z぀-ヿ㐀-鿿]\s*\(/.test(t) && !(e && e.unknown)) throw e; // sqrt(-1) など、関数の中の間違いは、文字にせず知らせる
    return t;
  }
}
var PLM_FLAGS = ["成功", "失敗", "クリティカル", "ファンブル", "イクストリーム", "ハード", "通常成功"];
function plMacroFlag(env, name) {
  return env.vars[plMacroKey(name)] === "1";
}
async function plMacroCond(src, env) {
  const s = DiceEngine.normalize(src).trim();
  for (const o of s.split(/\s*(?:または|\|\||\bor\b)\s*/i)) {
    let all = true;
    for (const a of o.split(/\s*(?:かつ|&&|\band\b)\s*/i)) {
      if (!(await plMacroAtom(a.trim(), env))) {
        all = false;
        break;
      }
    }
    if (all) return true;
  }
  return false;
}
async function plMacroAtom(a, env) {
  const kw = a.match(/^(成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|通常成功)(?:した|する)?\s*(ではない|でない|じゃない)?$/);
  if (kw) {
    const v = plMacroFlag(env, kw[1]);
    return kw[2] ? !v : v;
  }
  let m = a.match(/^(.+?)\s*(>=|<=|!=|<>|==|=|>|<)\s*(.+)$/);
  let op = null,
    x,
    y;
  if (m) {
    op = m[2];
    x = m[1];
    y = m[3];
  } else if ((m = a.match(/^(.+?)\s*(?:が|は)?\s+(.+?)\s*(以上|以下|未満|より大きい|より小さい|を超える|と同じ|と違う|を含まない|を含む)$/))) {
    x = m[1];
    y = m[2];
    op = { 以上: ">=", 以下: "<=", 未満: "<", より大きい: ">", より小さい: "<", を超える: ">", と同じ: "=", と違う: "!=", を含む: "in", を含まない: "!in" }[m[3]];
  }
  if (op) {
    let va = await plMacroEval(x, env),
      vb = await plMacroEval(y, env);
    // 「SAN > 50」のように名前だけ書いた側は、相手が数のとき、ステータス・技能の今の値として比べる
    const isN = (q) => /^-?\d+(?:\.\d+)?$/.test(q);
    const bareVal = (raw, other) => {
      const nm = String(raw).trim();
      if (!isN(other) || /[{}]/.test(nm) || !nm) return null;
      const ctx = plMacroCtx(),
        key = plFind(ctx, nm);
      return key != null && isN(String(ctx[key])) ? String(ctx[key]) : null;
    };
    if (!isN(va)) va = bareVal(x, vb) != null ? bareVal(x, vb) : va;
    if (!isN(vb)) vb = bareVal(y, va) != null ? bareVal(y, va) : vb;
    if (op === "in") return va.includes(vb);
    if (op === "!in") return !va.includes(vb);
    const num = /^-?\d+(?:\.\d+)?$/.test(va) && /^-?\d+(?:\.\d+)?$/.test(vb);
    const dec = num && /\./.test(va + vb);
    const A = num ? (dec ? Number(va) : BigInt(va)) : plNorm(va),
      B = num ? (dec ? Number(vb) : BigInt(vb)) : plNorm(vb);
    switch (op) {
      case ">=":
        return A >= B;
      case "<=":
        return A <= B;
      case ">":
        return A > B;
      case "<":
        return A < B;
      case "=":
      case "==":
        return A === B;
      default:
        return A !== B;
    }
  }
  const v = await plMacroEval(a, env);
  return v !== "" && v !== "0" && v.toLowerCase() !== "false";
}
// 直前の実行結果を、{前回}{判定}{成功}… に取り込む
function plMacroTake(env) {
  const L = plLast;
  if (!L) return;
  const set = (n, x) => {
    env.vars[plMacroKey(n)] = x == null ? "" : String(x);
  };
  if (L.kind === "roll" || L.kind === "san") {
    set("前回", L.total);
    set("出目", L.total);
    const j = L.judge,
      rk = j ? j.rank : "";
    set("判定", j ? j.label : "");
    set("ランク", rk || "");
    set("成功", j && j.ok ? 1 : 0);
    set("失敗", j && !j.ok ? 1 : 0);
    set("クリティカル", rk === "critical" ? 1 : 0);
    set("ファンブル", rk === "fumble" ? 1 : 0);
    set("イクストリーム", rk === "extreme" ? 1 : 0);
    set("ハード", rk === "hard" ? 1 : 0);
    set("通常成功", rk === "success" ? 1 : 0);
    if (L.okCount != null) set("成功回数", L.okCount);
    if (L.kind === "san") {
      set("増減", L.delta);
      set("ステータス", "SAN");
    }
  } else if (L.kind === "stat") {
    set("前回", L.to);
    set("増減", L.d);
    set("ステータス", L.n);
  } else if (L.kind === "tbl") {
    set("前回", L.text);
    set("表結果", L.text);
    set("表番号", L.idx);
  }
}

// ---------- 実行 ----------
function plMacroStopErr(msg) {
  const e = new Error(msg);
  e.macroStop = true;
  return e;
}
function plMacroTick(nd) {
  const run = plMc;
  if (run.ac.signal.aborted) throw plMacroStopErr("中止しました");
  if (++run.steps > 3000) throw plMacroErr(nd.n, "手順が多すぎます（3000回まで）。終わらない繰り返しかもしれません");
  if (Date.now() - run.t0 > 600000) throw plMacroErr(nd.n, "10分を超えたので止めました");
}
function plMacroSleep(ms) {
  return new Promise((res) => {
    const t0 = Date.now(),
      iv = setInterval(() => {
        if (!plMc || plMc.ac.signal.aborted || Date.now() - t0 >= ms) {
          clearInterval(iv);
          res();
        }
      }, 40);
  });
}
async function plMacroRhs(rhs, env, nd) {
  const title = "マクロ「" + env.name + "」";
  switch (rhs.k) {
    case "roll": {
      plLast = null;
      if (!(await plExec(plMacroSub(rhs.text, env)))) throw plMacroStopErr(nd.n + "行目で止まりました");
      plMacroTake(env);
      return String(env.vars[plMacroKey("前回")] == null ? "" : env.vars[plMacroKey("前回")]);
    }
    case "table": {
      plLast = null;
      if (!(await plExec("表 " + plMacroSub(rhs.text, env)))) throw plMacroStopErr(nd.n + "行目で止まりました");
      plMacroTake(env);
      return String(env.vars[plMacroKey("前回")] == null ? "" : env.vars[plMacroKey("前回")]);
    }
    case "ask": {
      const q = plMacroQ(rhs.rest);
      const v = await askDialog({ title, desc: await plMacroText(q.q, env), value: await plMacroText(q.rest, env), okText: "決定" });
      if (v === null) throw plMacroStopErr("やめました");
      return String(v).trim();
    }
    case "choose": {
      const q = plMacroQ(rhs.rest);
      const opts = plMacroTokens(q.rest).map((tk) => {
        const i = tk.search(/[:：]/);
        return i > 0 ? { label: tk.slice(0, i), value: tk.slice(i + 1) } : { label: tk, value: tk };
      });
      if (!opts.length) throw plMacroErr(nd.n, "「選ぶ」には選択肢を並べてください（例：選ぶ \"どれ？\" A B C）");
      const i = await plChoice(title, await plMacroText(q.q, env), opts.map((o) => ({ label: o.label })));
      if (i == null) throw plMacroStopErr("やめました");
      return opts[i].value;
    }
    case "confirm": {
      const q = plMacroQ(rhs.rest);
      const ok = await askDialog({ title, desc: await plMacroText(q.q || "続けますか？", env), okText: "はい", cancelText: "いいえ" });
      return ok ? "1" : "0";
    }
    default:
      return plMacroEval(rhs.text, env);
  }
}
async function plMacroExec(nodes, env) {
  for (const nd of nodes) {
    plMacroTick(nd);
    try {
      await plMacroOne(nd, env);
    } catch (e) {
      if (e && (e.macroStop || e.line)) throw e;
      e.message = nd.n + "行目：" + (e && e.message ? e.message : e);
      e.line = nd.n;
      throw e;
    }
  }
}
async function plMacroOne(nd, env) {
  const c = plRec();
  switch (nd.t) {
    case "cmd": {
      const text = plMacroSub(nd.text, env).trim();
      if (!text) return;
      plLast = null;
      if (!(await plExec(text))) throw plMacroStopErr(nd.n + "行目で止まりました");
      if (plMc) plMc.did++;
      plMacroTake(env);
      return;
    }
    case "set": {
      if (nd.init && Object.prototype.hasOwnProperty.call(env.vars, plMacroKey(nd.name))) return;
      const v = await plMacroRhs(nd.rhs, env, nd);
      env.vars[plMacroKey(nd.name)] = v;
      if (nd.persist) {
        const p = plData(c);
        if (!p.mv || typeof p.mv !== "object") p.mv = {};
        p.mv[nd.name] = v;
        plSave();
      }
      return;
    }
    case "confirm": {
      const v = await plMacroRhs(nd.rhs, env, nd);
      if (v !== "1") throw plMacroStopErr("やめました");
      return;
    }
    case "if": {
      for (const b of nd.br) {
        if (await plMacroCond(b.cond, env)) return plMacroExec(b.body, env);
      }
      if (nd.els) return plMacroExec(nd.els, env);
      if (plMc) plMc.nomatch++;
      return;
    }
    case "loop": {
      const lk = plMacroKey("回数");
      if (nd.kind === "times") {
        const n = Number(await plMacroEval(nd.expr, env));
        if (!Number.isFinite(n) || n < 0) throw Error("回数が分かりません：" + nd.expr);
        if (n > 1000) throw Error("繰り返しは1000回までです");
        for (let i = 1; i <= n; i++) {
          env.vars[lk] = String(i);
          await plMacroExec(nd.body, env);
        }
      } else if (nd.kind === "while") {
        for (let i = 1; await plMacroCond(nd.expr, env); i++) {
          env.vars[lk] = String(i);
          await plMacroExec(nd.body, env);
          plMacroTick(nd);
        }
      } else {
        for (let i = 1; ; i++) {
          env.vars[lk] = String(i);
          await plMacroExec(nd.body, env);
          plMacroTick(nd);
          if (await plMacroCond(nd.expr, env)) break;
        }
      }
      return;
    }
    case "stop":
      throw plMacroStopErr("中断しました");
    case "show": {
      const text = await plMacroText(nd.text, env);
      if (nd.kind === "表示") {
        const long = text.length > 36 || text.indexOf("\n") >= 0;
        plStrip({ cls: long ? "tbl" : "stat", label: long ? "マクロ「" + env.name + "」" : text, text: long ? text : "" });
      } else if (nd.kind === "メモ") plPush(c, { k: "memo", in: "📝 メモ", text });
      else if (nd.kind === "コピー") plCopy(text, "コピーしました");
      else toast(text);
      return;
    }
    case "vib":
      try {
        if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      } catch (e) {}
      return;
    case "wait": {
      const s = Number(await plMacroEval(nd.expr, env));
      if (!Number.isFinite(s) || s < 0 || s > 60) throw Error("待つ時間は0〜60秒で書いてください");
      await plMacroSleep(s * 1000);
      return;
    }
    case "grow": {
      const sc = plSc(c);
      if (nd.name) {
        const nm = await plMacroText(nd.name, env);
        const k = plCalc(c);
        const sk = k && k.skills.find((r) => r.val != null && plMacroKey(r.name) === plMacroKey(nm));
        if (!sk) throw Error("技能「" + nm + "」が見つかりません");
        if (!sc.grow.includes(sk.name)) sc.grow.push(sk.name);
        plSave();
        renderPlayPal(c, k);
      } else await plGrowthRoll(false);
      return;
    }
  }
}
function plMacroBar(on) {
  const b = plId("plMacroBar");
  if (!b) return;
  b.innerHTML = "";
  b.classList.toggle("hidden", !on);
  if (!on || !plMc) return;
  b.append(plEl("span", null, (plMc.dry ? "テスト中（記録しない）：" : "実行中：") + "マクロ「" + plMc.name + "」"));
  b.append(
    plBtn("中止", "pl-cancel sm", () => {
      if (plMc) plMc.ac.abort();
      if (playBusy) playBusy.abort();
    }),
  );
}
// マクロを動かしたあと、しばらく「取り消す」を出す（ゲームの「ひとつ前に戻す」）
var plUndoTimer = 0;
function plMacroUndoBar(name, c, pre) {
  const b = plId("plMacroBar");
  if (!b) return;
  clearTimeout(plUndoTimer);
  const post = JSON.stringify(c.play);
  const hide = () => {
    clearTimeout(plUndoTimer);
    if (!plMc) plMacroBar(false);
  };
  b.innerHTML = "";
  b.classList.remove("hidden");
  b.append(plEl("span", null, "「" + name + "」を実行しました"));
  b.append(
    plBtn("↶ 取り消す", "pl-cancel sm", () => {
      if (JSON.stringify(c.play) !== post) {
        toast("そのあとに別の操作をしたので、まとめては取り消せません（ログの「取り消し」を使ってください）");
        hide();
        return;
      }
      c.play = JSON.parse(pre);
      plSave();
      plRender();
      toast("「" + name + "」の結果を取り消しました");
      hide();
    }),
    plBtn("×", "pl-cancel sm", hide),
  );
  plUndoTimer = setTimeout(hide, 20000);
}
// 動かす前の点検：{名前} が、キャラ・変数のどれにも無い／表・呼ぶマクロが無い、を先に知らせる
var PLM_BUILTIN = ["前回", "出目", "判定", "ランク", "成功", "失敗", "クリティカル", "ファンブル", "イクストリーム", "ハード", "増減", "表結果", "表番号", "回数", "引数", "引数数"];
function plMacroPreflight(body) {
  let prog;
  try {
    prog = plMacroParse(body);
  } catch (e) {
    return [];
  }
  const c = plRec(),
    ctx = plMacroCtx(),
    p = plData(c);
  const vars = new Set(PLM_BUILTIN.map(plMacroKey));
  Object.keys(p.mv || {}).forEach((n) => vars.add(plMacroKey(n)));
  const miss = [],
    refs = [];
  const add = (kind, name) => {
    if (!miss.some((m) => m.kind === kind && m.name === name)) miss.push({ kind, name });
  };
  (function col(nodes) {
    nodes.forEach((n) => {
      if (n.t === "set" && n.name) vars.add(plMacroKey(n.name));
      if (n.t === "if") {
        n.br.forEach((b) => col(b.body));
        if (n.els) col(n.els);
      }
      if (n.t === "loop") col(n.body);
    });
  })(prog);
  const scan = (s) => String(s || "").replace(/\{([^{}]+)\}/g, (m0, x) => (refs.push(x.trim()), m0));
  const tables = plTables(),
    macs = plMacros();
  const chkTable = (nm) => {
    if (!tables.some((t) => plMacroKey(t.name) === plMacroKey(nm))) add("表", nm);
  };
  let judged = false;
  const FLAG = /成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|判定|ランク/;
  const isJudge = (n) => n.t === "cmd" && /^(?:CCB|CC)\b|<=|SANC|SANチェック|RES\s*\(/i.test(String(n.text || ""));
  const hasJudge = (nodes) => nodes.some((n) => isJudge(n) || (n.t === "if" && (n.br.some((b) => hasJudge(b.body)) || (n.els && hasJudge(n.els)))) || (n.t === "loop" && hasJudge(n.body)));
  const lint = (cond, n) => {
    if (!judged && FLAG.test(String(cond || ""))) add("判定", (n.n || "?") + "行目の「" + String(cond).trim() + "」");
  };
  (function walk(nodes) {
    nodes.forEach((n) => {
      if (isJudge(n)) judged = true;
      if (n.t === "cmd") {
        scan(n.text);
        let m;
        if ((m = n.text.match(/^(?:表|table|tbl)\s+(.+)$/i))) chkTable(m[1].trim());
        else if ((m = n.text.match(/^[@＠]\s*(.+)$/))) {
          const nm = typeof plBlkCallSplit === "function" ? plBlkCallSplit(m[1]).name : m[1].split(/\s+/)[0];
          if (!macs.some((x) => plMacroKey(x.name) === plMacroKey(nm))) add("マクロ", nm);
        }
      } else if (n.t === "set") {
        scan(n.rhs.text);
        scan(n.rhs.rest);
        if (n.rhs.k === "table") chkTable(String(n.rhs.text || "").trim());
      } else if (n.t === "confirm") scan(n.rhs.rest);
      else if (n.t === "show") scan(n.text);
      else if (n.t === "wait") scan(n.expr);
      else if (n.t === "if") {
        const before = judged;
        let any = before;
        n.br.forEach((b) => {
          judged = before;
          scan(b.cond);
          lint(b.cond, n);
          walk(b.body);
          any = any || judged;
        });
        if (n.els) {
          judged = before;
          walk(n.els);
          any = any || judged;
        }
        judged = any;
      } else if (n.t === "loop") {
        scan(n.expr);
        if (n.kind === "while" || n.kind === "until" ? n.kind === "while" : false) lint(n.expr, n);
        const before = judged;
        judged = judged || hasJudge(n.body);
        walk(n.body);
        judged = before || judged;
      }
    });
  })(prog);
  refs.forEach((x) => {
    const k = plMacroKey(x);
    if (vars.has(k) || /^引数\d+$/.test(x) || plFind(ctx, x)) return;
    if (/[0-9０-９+\-*\/^%#<>=()（）]/.test(x)) return; // 式
    add("名前", x);
  });
  return miss;
}
// マクロを動かす。入れ子（別のマクロを呼ぶ）のときは、止める・上限は大本のものを共有する。例外は投げず、true／false を返す
async function plMacroRun(m, argStr, opt) {
  opt = opt || {};
  const nested = !!(plMc && opt.nested);
  if (plMc && !nested) {
    toast("いま別のマクロが動いています。「中止」で止められます");
    return false;
  }
  let prog;
  try {
    prog = plMacroParse(m.body);
  } catch (e) {
    plStrip({ cls: "err", label: "マクロ「" + m.name + "」", text: e.message });
    return false;
  }
  if (opt.check && !nested) {
    const miss = plMacroPreflight(m.body);
    if (miss.length) {
      const ok = await askDialog({
        title: "動かす前に確認してください",
        desc: miss.map((x) => x.kind === "表" ? "・表「" + x.name + "」がありません" : x.kind === "マクロ" ? "・マクロ「" + x.name + "」がありません" : x.kind === "判定" ? "・" + x.name + "：手前に判定のロール（技能判定・SANチェックなど）が無いので、「成功」「失敗」などはいつも当てはまりません" : "・「" + x.name + "」が、このキャラの能力値・技能・追加ステータスにも、マクロの変数にもありません").join("\n") + "\n\nこのままだと、途中でエラーになるか、何も起きません。",
        okText: "それでも動かす",
        cancelText: "やめる",
      });
      if (!ok) return false;
    }
  }
  if (nested && plMc.depth >= 8) {
    plStrip({ cls: "err", label: "マクロ「" + m.name + "」", text: "マクロの呼び出しが深すぎます（8段まで）" });
    return false;
  }
  const c = plRec(),
    p = plData(c);
  const env = { vars: {}, name: m.name };
  Object.keys(p.mv || {}).forEach((n) => {
    env.vars[plMacroKey(n)] = String(p.mv[n]);
  });
  const arg = String(argStr || "").trim();
  const toks = plMacroTokens(arg);
  env.vars[plMacroKey("引数")] = arg;
  env.vars[plMacroKey("引数数")] = String(toks.length);
  toks.forEach((tk, i) => {
    env.vars[plMacroKey("引数" + (i + 1))] = tk;
  });
  let snap = null;
  if (nested) plMc.depth++;
  else {
    plMc = { id: "m" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: m.name, ac: new AbortController(), steps: 0, did: 0, nomatch: 0, t0: Date.now(), depth: 0, dry: !!opt.dry };
    if (plMc.dry) snap = JSON.stringify(c.play);
    else plMc.pre = JSON.stringify(c.play);
    plMacroBar(true);
  }
  let ok = true;
  try {
    await plMacroExec(prog, env);
  } catch (e) {
    ok = false;
    if (plMc) plMc.halt = true;
    if (e && e.macroStop) {
      if (!nested) {
        if (!(e.message || "").includes("行目で止まりました")) plStrip({ cls: "empty", label: "マクロ「" + m.name + "」を" + e.message.replace(/^(中止|中断|やめ)(しま)?した$/, "$1しました") });
        else toast(e.message);
      }
    } else plStrip({ cls: "err", label: "マクロ「" + m.name + "」", text: (e && e.message) || String(e) });
  } finally {
    if (nested) plMc.depth--;
    else {
      const dry = plMc.dry,
        halted = plMc.halt,
        pre = plMc.pre,
        idle = ok && plMc.did === 0 && plMc.nomatch > 0;
      plMc = null;
      plMacroBar(false);
      if (dry && snap != null) {
        c.play = JSON.parse(snap);
        plSave();
        plRender();
        if (idle) plStrip({ cls: "empty", label: "マクロ「" + m.name + "」：何も起きませんでした", text: "「もし」の条件が一度も合いませんでした。「成功」「失敗」などは、手前で判定のロール（CCB<={技能}・SANC など）をしたときだけ当てはまります。" });
        toast("テスト実行：記録は元に戻しました");
      } else {
        plRender();
        if (idle) plStrip({ cls: "empty", label: "マクロ「" + m.name + "」：何も起きませんでした", text: "「もし」の条件が一度も合いませんでした。「成功」「失敗」などは、手前で判定のロール（CCB<={技能}・SANC など）をしたときだけ当てはまります。" });
        else if (ok && !halted) toast("マクロ「" + m.name + "」を実行しました");
        // 動かした結果を、まとめて元に戻せる（そのあと別の操作をするまで）
        if (pre != null && !dry && !idle && pre !== JSON.stringify(c.play)) plMacroUndoBar(m.name, c, pre);
      }
    }
  }
  return ok;
}
// 書き込み欄の「@名前 引数…」
async function plMacroCall(t) {
  const rest = t.replace(/^[@＠]\s*/, "");
  const cuts = [rest.length];
  rest.replace(/\s+/g, (mm, off) => {
    cuts.push(off);
    return mm;
  });
  let best = null;
  plMacros().forEach((mac) => {
    const nk = plMacroKey(mac.name);
    cuts.forEach((i) => {
      if (plMacroKey(rest.slice(0, i)) === nk && (!best || i > best.i)) best = { mac, i };
    });
  });
  if (!best) throw Error("マクロ「" + rest.split(/\s+/)[0] + "」がありません。右のページ（マクロ）で作れます");
  return plMacroRun(best.mac, rest.slice(best.i).trim(), { nested: !!plMc, check: true });
}

// ---------- 見本 ----------
var PLM_SAMPLES = [
  {
    name: "SANチェックと狂気",
    body: `# SANチェックして、1回で5以上減ったらアイデアロールまでやる
成功時 = 聞く "SAN成功時の減少（例 1）" 1
失敗時 = 聞く "SAN失敗時の減少（例 1d6）" 1d6
SANC {成功時}/{失敗時}
もし {増減} <= -5 なら
  振る CCB<={アイデア}
  もし 成功 なら
    表示 一時的狂気！（発狂表を振ってください）
  それ以外
    表示 アイデアに失敗。狂気にはなりません
  ここまで
ここまで
`,
  },
  {
    name: "ダメージ計算",
    body: `# ダメージを振って、防具の分を引いてHPに反映する
式 = 聞く "ダメージの式（例 1d8+1d4）" 1d6
防具 = 聞く "防具の値" 0
ダメージ = 振る {式}
実ダメージ = {ダメージ} - {防具}
もし {実ダメージ} < 0 なら
  実ダメージ = 0
ここまで
:HP-{実ダメージ} 被ダメージ
`,
  },
  {
    name: "出血",
    body: `# 出血：毎ラウンドHPが1減る。CON×5に成功したら止まる
:HP-1 出血
振る CCB<={CON}*5
もし 成功 なら
  表示 止血できた
それ以外
  表示 まだ出血しています
ここまで
`,
  },
  {
    name: "撃つ",
    body: `# 撃つ：追加ステータス「弾数」を1減らして判定、当たったらダメージ
もし {弾数} <= 0 なら
  表示 弾切れです
  中断
ここまで
:弾数-1
技能 = 聞く "技能名" 拳銃
振る CCB<={{技能}}
もし 成功 なら
  ダメージ = 振る 1d10
  表示 命中！ {ダメージ} ダメージ
ここまで
`,
  },
  {
    name: "幸運で調整",
    body: `# 幸運を使って出目を調整する
使う = 聞く "幸運を何点使う？" 5
もし {使う} > {幸運} なら
  表示 幸運が足りません
  中断
ここまで
:幸運-{使う} 幸運で調整
表示 幸運を{使う}点使いました（残り{幸運}）
`,
  },
  {
    name: "成長ロール",
    body: `# このシナリオで成功した技能を、まとめて成長ロールする
成長ロール
表示 成長ロールをしました（結果はログの「成長の候補」にも出ます）
`,
  },
  {
    name: "休憩",
    body: `# 休憩：HPとMPを少し戻す
:HP+1d3 休憩
:MP+1 休憩
メモ 休憩した
`,
  },
];
var PLM_PARTS = [
  ["roll", 'roll("1d100");\n'],
  ["技能判定", 'ccb("目星");\n'],
  ["if", "if (成功) {\n  \n}\n"],
  ["else", "} else {\n  \n}\n"],
  ["repeat", "repeat (3) {\n  \n}\n"],
  ["ask", 'var 値 = ask("質問", 1);\n'],
  ["choose", 'var 選択 = choose("どれ？", "選択肢1", "選択肢2");\n'],
  ["confirm", 'confirm("実行しますか？");\n'],
  ["増減", 'HP -= 1 "理由";\n'],
  ["sanc", "sanc(1, 1d6);\n"],
  ["table", 'table("表の名前");\n'],
  ["show", 'show("メッセージ");\n'],
  ["memo", 'memo("記録したい文");\n'],
  ["var", "var 結果 = 前回 * 2;\n"],
  ["call", 'call("別のマクロ");\n'],
  ["return", "return;\n"],
];
function plMacroHelp() {
  return [
    "【基本】C言語ふうの書き方です。1つの命令は ; で終わり、{ } でひとまとまりにします。// から行末まではメモ（動きません）。",
    "【振る】roll(\"2d6+3\");　／　技能判定 ccb(\"目星\");　ccb(\"目星\", -10);（補正）　cc(\"目星\");（7版）　ccb(\"目星\", 0, 5);（×5）",
    "【増減】HP -= 3;　SAN -= 1d6 \"理由\";　幸運 = 5;　目星 += 5;　（ステータス・技能なら何でも。理由は \" \" で最後に）",
    "【SANチェック・表】sanc(1, 1d6);（成功で1・失敗で1d6）　／　table(\"発狂表\");",
    "【変数】var 名前 = 式;　例：var d = roll(\"1d4\");　HP -= d;　式の中では名前をそのまま書きます。文字列の中では {名前}。",
    "　　技能名を変数に入れたとき：ccb(s);　　覚える変数：remember x = 0;（次も残る）　static x = 0;（最初の1回だけ0にして残す）",
    "【振った後に使える名前】前回（出目・結果）判定 成功 失敗 クリティカル ファンブル イクストリーム ハード 増減 表結果 回数 引数1 引数2…",
    "【if】if (成功) { … } else if (前回 >= 3) { … } else { … }",
    "　条件：成功 失敗 クリティカル ファンブル、HP <= 3、x == 拳銃、&&（かつ）||（または）!成功、a が b を含む",
    "【繰り返し】repeat (3) { … }　／　while (条件) { … }　／　do { … } until (止まる条件);　／　for (int i = 0; i < 3; i++) { … }（i は0から。回数ぶん）",
    "【聞く】var 値 = ask(\"質問\", 初期値);　var 選択 = choose(\"どれ？\", \"A\", \"B:ラベル付きの値\");　confirm(\"質問\");（いいえで止まる）　var ok = confirm(\"質問\");",
    "【出す】show(\"文\");　memo(\"文\");（ログに残る）　copy(\"文\");　notify(\"文\");　vibrate();　wait(2);",
    "【計算】+ - * / ^ ( )、半分(x)、5分の1(x)、最大(a, b)、最小(a, b)。HP などステータス・技能名もそのまま使えます。",
    "【ほか】return;（ここで終わる）　call(\"別のマクロ\", 引数…);　grow();（成長ロール）　growlist(\"技能名\");（成長の候補に入れる）",
    "【呼び方】ボタン、または書き込み欄に @名前 （引数は @名前 5 拳銃 → 引数1 引数2）。",
    "【昔の書き方】「もし 成功 なら … ここまで」「3回 繰り返す」など、1行1手順の書き方も読めます。",
  ].join("\n");
}
function plBlkHelp() {
  return [
    "【ブロックの置き方】いちばん下の「＋ ブロックを追加」で種類を選ぶ。上から順に動きます。",
    "【直す】ブロックを押すと、下から編集シートが開きます。右の ⋮ でメニュー（試す・複製・切る・消すなど）。",
    "【並べ替え】ブロックの ⠿ をつかむか、長押しして動かします。「もし」「繰り返す」の中にも入れられます（少し右へずらす）。",
    "【変数を入れる】入力欄の右の { } を押すと、直前の結果・変数・ステータスを選んで入れられます。",
    "【コード】上の「コード」で、C言語ふうの文章が見られます（コピーして友達に渡せます）。「コードを取り込む」で貼り付けた文章をブロックにできます。",
  ].join("\n");
}

// ---------- 画面：マクロのページ ----------
function plMacroNewId() {
  return "mc" + Date.now().toString(36) + Math.floor(Math.random() * 1e3).toString(36);
}
function plMacroUniqueName(base) {
  const names = plMacros().map((m) => plMacroKey(m.name));
  let n = base,
    i = 2;
  while (names.includes(plMacroKey(n))) n = base + " " + i++;
  return n;
}
function plMacroDesc(body) {
  const m = String(body || "").match(/^\s*(?:#|＃|\/\/|※)\s*(.+)$/m);
  return m ? m[1].trim() : "";
}
function plMacroChips(body) {
  const list = plMacros();
  if (!list.length) return;
  const d = plDet("マクロ（押すと欄に入る→もう1回で実行）", "mc", true);
  const r = plEl("div", "pl-chips");
  list.forEach((m) => r.append(plChip("▶ " + m.name, "@" + m.name)));
  d.append(r);
  body.append(d);
}
function plPalMacro(body, c, k) {
  if (playMacroDraft) {
    plPalMacroEdit(body);
    return;
  }
  const list = plMacros();
  const top = plEl("div", "pl-row");
  top.append(
    plBtn("＋ 新しいマクロ", "pl-chip primary", () => {
      playMacroDraft = { id: plMacroNewId(), name: "", body: "", isNew: true, mode: "block" };
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
    plBtn("コードを取り込む", "pl-chip", () => {
      playMacroDraft = { id: plMacroNewId(), name: "", body: "", isNew: true, mode: "code", paste: true };
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
  );
  body.append(top);
  if (!list.length) body.append(plEl("p", "pl-hint", "マクロは、手順をブロックで組んで、ボタンや「@名前」で一気に動かす機能です。下の見本から作ると、組み方が分かります。"));
  list.forEach((m) => {
    const row = plEl("div", "pl-mrow");
    const go = plBtn("", "pl-mgo", () => plMacroRun(m, "", { check: true }));
    go.append(plEl("b", null, "▶ " + m.name));
    const ds = plMacroDesc(m.body);
    if (ds) go.append(plEl("small", null, ds));
    const ed = plBtn("✎", "pl-chip pl-med", () => {
      playMacroDraft = { id: m.id, name: m.name, body: m.body, isNew: false, mode: "block" };
      renderPlayPal(plRec(), plCalc(plRec()));
    });
    ed.setAttribute("aria-label", m.name + "を編集");
    row.append(go, ed);
    body.append(row);
  });
  const sd = plDet("見本（タップで中身を見てから追加）", "msamp", !list.length);
  const sr = plEl("div", "pl-chips");
  PLM_SAMPLES.forEach((s) => sr.append(plBtn(s.name, "pl-chip sm", () => plMacroSamplePreview(s))));
  sd.append(sr);
  body.append(sd);
  body.append(plBtn("📖 ブロックの仕様（ひとつずつ詳しく）", "pl-chip pl-spec-btn", () => plBlkSpecView()));
  const hb = plDet("ブロックの使い方", "mblkhelp", false);
  hb.append(plEl("p", "pl-hint pl-mhelp", plBlkHelp()));
  body.append(hb);
  const hd = plDet("コードの書き方（早見表）", "mhelp", false);
  hd.append(plEl("p", "pl-hint pl-mhelp", plMacroHelp()));
  body.append(hd);
}
