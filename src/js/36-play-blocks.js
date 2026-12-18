// ===== プレイ画面：マクロのブロック編集 =====
// マクロの正体は文章（body）のまま。ブロックは、文章を木にして（plMacroParse の comments:true）画面に出し、
// 直したら文章に戻す（plBlkUnparse＝C言語ふうの文章。37-play-clang.js）。だから、文章のコードの取り込み・書き出しもそのまま使える。
var plBlkClip = null; // 切った（消した）ブロック
var plBlkUid = 0;
var PLB_FLAGS = ["成功", "失敗", "クリティカル", "ファンブル", "イクストリーム", "ハード", "通常成功"];
var PLB_JP = { 以上: ">=", 以下: "<=", 未満: "<", より大きい: ">", より小さい: "<", を超える: ">", と同じ: "=", と違う: "!=", を含む: "含む", を含まない: "含まない" };
var PLB_OPS = [
  ["=", "＝"],
  ["!=", "≠"],
  [">=", "≧"],
  ["<=", "≦"],
  [">", "＞"],
  ["<", "＜"],
  ["含む", "を含む"],
  ["含まない", "を含まない"],
];

// ---------- 条件の文章 ⇄ 行 ----------
function plCondParse(s) {
  s = String(s == null ? "" : s).trim();
  const raw = () => ({ join: "かつ", rows: [{ t: "raw", text: s }] });
  if (!s) return { join: "かつ", rows: [{ t: "flag", v: "成功", neg: false }] };
  const hasOr = /(?:または|\|\|)/.test(s),
    hasAnd = /(?:かつ|&&)/.test(s);
  if (hasOr && hasAnd) return raw();
  const join = hasOr ? "または" : "かつ";
  const rows = [];
  for (const a0 of s.split(hasOr ? /\s*(?:または|\|\|)\s*/ : /\s*(?:かつ|&&)\s*/)) {
    const a = a0.trim();
    let m;
    if ((m = a.match(/^(成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|通常成功)(?:した|する)?\s*(ではない|でない|じゃない)?$/))) rows.push({ t: "flag", v: m[1], neg: !!m[2] });
    else if ((m = a.match(/^(.+?)\s*(>=|<=|!=|<>|==|=|>|<)\s*(.+)$/))) rows.push({ t: "cmp", a: m[1], op: m[2] === "==" ? "=" : m[2] === "<>" ? "!=" : m[2], b: m[3] });
    else if ((m = a.match(/^(.+?)\s*(?:が|は)?\s+(.+?)\s*(以上|以下|未満|より大きい|より小さい|を超える|と同じ|と違う|を含まない|を含む)$/))) rows.push({ t: "cmp", a: m[1], op: PLB_JP[m[3]], b: m[2] });
    else return raw();
  }
  return { join, rows };
}
function plCondText(st) {
  const parts = st.rows.map((r) => {
    if (r.t === "raw") return r.text;
    if (r.t === "flag") return r.v + (r.neg ? "ではない" : "");
    const a = r.a === "" ? "0" : r.a,
      b = r.b === "" ? "0" : r.b;
    if (r.op === "含む") return a + " が " + b + " を含む";
    if (r.op === "含まない") return a + " が " + b + " を含まない";
    return a + " " + r.op + " " + b;
  });
  return parts.join(" " + st.join + " ") || "成功";
}

// ---------- 木の用意（番号・種類） ----------
function plBlkClassify(nd) {
  const t = String(nd.text || "").trim();
  let m;
  if ((m = t.match(/^:\s*([^\s+\-=]+)\s*([+\-=])\s*(\S+)\s*(.*)$/))) {
    nd._k = "stat";
    nd._f = { name: m[1], op: m[2], amt: m[3], why: m[4] };
  } else if ((m = t.match(/^(?:SANC|SANチェック|SAN\s*チェック)\s*(.+?)\s*\/\s*(.+)$/i))) {
    nd._k = "sanc";
    nd._f = { a: m[1], b: m[2] };
  } else if ((m = t.match(/^(?:表|table|tbl)\s+(.+)$/i))) {
    nd._k = "table";
    nd._f = { name: m[1] };
  } else if ((m = t.match(/^(CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}\s*(?:\*\s*(\d+))?\s*([+\-]\s*\d+)?$/i))) {
    nd._k = "skill";
    nd._f = { mode: m[1].toUpperCase(), name: m[2].trim(), mul: m[3] || "", mod: m[4] ? m[4].replace(/\s/g, "") : "" };
  } else if ((m = t.match(/^[@＠]\s*(.+)$/))) {
    const sp = plBlkCallSplit(m[1]);
    nd._k = "call";
    nd._f = { name: sp.name, args: sp.args };
  } else {
    nd._k = "cmd";
    nd._f = { text: t };
  }
}
function plBlkCallSplit(raw) {
  const cuts = [raw.length];
  raw.replace(/\s+/g, (mm, off) => {
    cuts.push(off);
    return mm;
  });
  let best = null;
  plMacros().forEach((mac) => {
    const nk = plMacroKey(mac.name);
    cuts.forEach((i) => {
      if (plMacroKey(raw.slice(0, i)) === nk && (!best || i > best.i)) best = { i };
    });
  });
  if (best) return { name: raw.slice(0, best.i).trim(), args: raw.slice(best.i).trim() };
  const m = raw.match(/^(\S+)\s*(.*)$/);
  return { name: m ? m[1] : raw, args: m ? m[2] : "" };
}
function plBlkCompose(nd) {
  const f = nd._f;
  switch (nd._k) {
    case "stat":
      nd.text = ":" + f.name + f.op + f.amt + (f.why ? " " + f.why : "");
      break;
    case "sanc":
      nd.text = "SANC " + f.a + "/" + f.b;
      break;
    case "table":
      nd.text = "表 " + f.name;
      break;
    case "skill": {
      const mod = f.mod === "" || f.mod === "0" ? "" : /^[+-]/.test(f.mod) ? f.mod : "+" + f.mod;
      nd.text = f.mode + "<={" + f.name + "}" + (f.mul ? "*" + f.mul : "") + mod;
      break;
    }
    case "call":
      nd.text = "@" + f.name + (f.args ? " " + f.args : "");
      break;
    default:
      nd.text = f.text;
  }
}
function plBlkPrep(nodes) {
  nodes.forEach((nd) => {
    nd._id = ++plBlkUid;
    if (nd.t === "cmd") plBlkClassify(nd);
    if (nd.t === "set" || nd.t === "confirm") {
      const r = nd.rhs;
      if (r.k === "ask" || r.k === "choose" || r.k === "confirm") {
        const q = plMacroQ(r.rest);
        r._q = q.q;
        r._r = q.rest;
      }
    }
    if (nd.t === "if") {
      nd.br.forEach((b) => plBlkPrep(b.body));
      if (nd.els) plBlkPrep(nd.els);
    }
    if (nd.t === "loop") plBlkPrep(nd.body);
  });
  return nodes;
}
function plBlkQuote(q) {
  return q.indexOf('"') >= 0 ? "「" + q + "」" : '"' + q + '"';
}
function plBlkRestOf(r) {
  r.rest = (r._q || r._r ? plBlkQuote(r._q || "") : "") + (r._r ? " " + r._r : "");
}
// 木 → 文章
function plBlkLinesDsl(nodes, ind) {
  const pad = "  ".repeat(ind);
  const out = [];
  nodes.forEach((nd) => {
    switch (nd.t) {
      case "comment":
        out.push(pad + "# " + nd.text);
        break;
      case "cmd": {
        const t = String(nd.text || "").trim();
        if (!t) break;
        if (t[0] === "@") out.push(pad + "呼ぶ " + t.slice(1).trim());
        else if (/^(?::|SANC|SANチェック|表\s|table\s|tbl\s)/i.test(t)) out.push(pad + t);
        else out.push(pad + "振る " + t);
        break;
      }
      case "set": {
        if (!nd.name) break;
        const r = nd.rhs;
        let rh;
        if (r.k === "roll") rh = "振る " + (r.text || "1d100");
        else if (r.k === "table") rh = "表 " + (r.text || "表名");
        else if (r.k === "ask") rh = ("聞く " + (r.rest || "")).trim();
        else if (r.k === "choose") rh = ("選ぶ " + (r.rest || "")).trim();
        else if (r.k === "confirm") rh = ("確認 " + (r.rest || "")).trim();
        else rh = r.text === "" || r.text == null ? "0" : r.text;
        out.push(pad + (nd.persist ? "覚える " : "") + nd.name + " = " + rh);
        break;
      }
      case "confirm":
        out.push(pad + ("確認 " + (nd.rhs.rest || "")).trim());
        break;
      case "if":
        nd.br.forEach((b, i) => {
          out.push(pad + (i === 0 ? "もし " : "それ以外もし ") + (b.cond || "成功") + " なら");
          out.push(...plBlkLinesDsl(b.body, ind + 1));
        });
        if (nd.els) {
          out.push(pad + "それ以外");
          out.push(...plBlkLinesDsl(nd.els, ind + 1));
        }
        out.push(pad + "ここまで");
        break;
      case "loop": {
        const e = nd.expr === "" || nd.expr == null ? (nd.kind === "times" ? "1" : "成功") : nd.expr;
        out.push(pad + (nd.kind === "times" ? e + "回 繰り返す" : nd.kind === "while" ? e + " の間 繰り返す" : e + " まで 繰り返す"));
        out.push(...plBlkLinesDsl(nd.body, ind + 1));
        out.push(pad + "ここまで");
        break;
      }
      case "show":
        out.push(pad + (nd.kind + (nd.text ? " " + nd.text : "")));
        break;
      case "vib":
        out.push(pad + "バイブ");
        break;
      case "wait":
        out.push(pad + "待つ " + (nd.expr === "" ? "1" : nd.expr) + "秒");
        break;
      case "stop":
        out.push(pad + "中断");
        break;
      case "grow":
        out.push(pad + (nd.name ? "成長候補に入れる " + nd.name : "成長ロール"));
        break;
    }
  });
  return out;
}
function plBlkUnparseDsl(nodes) {
  const s = plBlkLinesDsl(nodes, 0).join("\n");
  return s ? s + "\n" : "";
}
function plBlkStrip(o) {
  // 複製・保存用に、画面用の印（_で始まる）を除いた複製
  return JSON.parse(JSON.stringify(o, (k, v) => (k[0] === "_" ? undefined : v)));
}

// ---------- ブロックの種類（追加のメニュー） ----------
function plBlkTypes(ctx) {
  const k = ctx.k;
  const sk = k && k.skills.find((r) => r.val != null);
  const tb = plTables()[0];
  const mc = plMacros().find((m) => m.id !== ctx.dr.id);
  const cmd = (text) => () => ({ t: "cmd", text });
  return [
    { label: "技能判定", hint: "技能で振る（補正つき）", make: cmd("CCB<={" + (sk ? sk.name : "目星") + "}") },
    { label: "ダイスを振る", hint: "ダイス式・対抗など、式を書いて振る", make: cmd("1d100") },
    { label: "ステータスを増減", hint: "HP・MP・SAN・技能の成功値など", make: cmd(":HP-1") },
    { label: "SANチェック", hint: "成功で減る量／失敗で減る量を書くだけ。SANは自動で減ります", make: cmd("SANC 1/1d6") },
    {
      label: "判定して、成功／失敗で分ける",
      hint: "技能判定＋「もし成功なら…それ以外」をまとめて追加",
      make: () => [{ t: "cmd", text: "CCB<={" + (sk ? sk.name : "目星") + "}" }, { t: "if", br: [{ cond: "成功", body: [] }], els: [] }],
    },
    {
      label: "SANチェックして、成功／失敗で分ける",
      hint: "SANチェック＋「もし成功なら…それ以外」をまとめて追加",
      make: () => [{ t: "cmd", text: "SANC 1/1d6" }, { t: "if", br: [{ cond: "成功", body: [] }], els: [] }],
    },
    { label: "表を振る", hint: "登録したランダム表（発狂表など）", make: cmd("表 " + (tb ? tb.name : "表の名前")) },
    { label: "変数に入れる", hint: "計算・振った結果・表の結果を、名前を付けて覚える", make: () => ({ t: "set", name: "結果", persist: false, rhs: { k: "calc", text: "0" } }) },
    { label: "聞く（入力）", hint: "数字や文字を入力してもらう", make: () => ({ t: "set", name: "値", persist: false, rhs: { k: "ask", rest: '"質問" 1' } }) },
    { label: "選ぶ（選択肢）", hint: "ボタンから選んでもらう", make: () => ({ t: "set", name: "選択", persist: false, rhs: { k: "choose", rest: '"どれ？" 選択肢1 選択肢2' } }) },
    { label: "確認（いいえで止める）", hint: "はい／いいえを聞いて、いいえなら終わる", make: () => ({ t: "confirm", rhs: { k: "confirm", rest: '"続けますか？"' } }) },
    { label: "もし…なら", hint: "条件で分ける（それ以外も足せる）", make: () => ({ t: "if", br: [{ cond: "成功", body: [] }], els: null }) },
    { label: "繰り返す", hint: "N回／条件の間／条件まで", make: () => ({ t: "loop", kind: "times", expr: "3", body: [] }) },
    { label: "表示する", hint: "結果の欄に一言出す", make: () => ({ t: "show", kind: "表示", text: "" }) },
    { label: "ログにメモ", hint: "ログに残る一言", make: () => ({ t: "show", kind: "メモ", text: "" }) },
    { label: "コピー・通知", hint: "文をコピー／画面の下に通知", make: () => ({ t: "show", kind: "通知", text: "" }) },
    { label: "別のマクロを呼ぶ", hint: "ほかのマクロを部品として使う", make: cmd("@" + (mc ? mc.name : "マクロ名")) },
    { label: "成長", hint: "成長ロール／成長の候補に入れる", make: () => ({ t: "grow", name: null }) },
    { label: "待つ", hint: "数秒待つ", make: () => ({ t: "wait", expr: "1" }) },
    { label: "バイブ", hint: "スマホを震わせる", make: () => ({ t: "vib" }) },
    { label: "中断", hint: "ここでマクロを終える", make: () => ({ t: "stop" }) },
    { label: "メモ書き", hint: "動かない説明。一覧に出る説明にもなる", make: () => ({ t: "comment", text: "" }) },
  ];
}

// ---------- 部品（入力欄など） ----------
function plBlkIn(value, ph, onInput, cls) {
  const i = plEl("input", "blk-in" + (cls ? " " + cls : ""));
  i.type = "text";
  i.value = value == null ? "" : value;
  i.placeholder = ph || "";
  i.autocomplete = "off";
  i.autocapitalize = "off";
  i.spellcheck = false;
  i.oninput = () => onInput(i.value);
  return i;
}
// 入力欄＋「{ }」（変数・ステータス・技能を選んで差し込む）
function plBlkVarIn(value, ph, onInput, ctx, cls) {
  const w = plEl("span", "blk-vw" + (cls ? " " + cls : ""));
  const i = plBlkIn(value, ph, onInput);
  const b = plBtn("{ }", "blk-var", () => plBlkPickVar(i, ctx));
  b.setAttribute("aria-label", "変数やステータスを入れる");
  w.append(i, b);
  return w;
}
function plBlkVarNames(nodes, acc) {
  nodes.forEach((n) => {
    if (n.t === "set" && n.name && !acc.includes(n.name)) acc.push(n.name);
    if (n.t === "if") {
      n.br.forEach((b) => plBlkVarNames(b.body, acc));
      if (n.els) plBlkVarNames(n.els, acc);
    }
    if (n.t === "loop") plBlkVarNames(n.body, acc);
  });
  return acc;
}
async function plBlkPickVar(input, ctx) {
  const opts = [];
  const put = (label, hint, tok) => opts.push({ label, hint, ins: tok });
  put("直前の結果（出目・値）", "すぐ前のダイスや判定の数字  {前回}", "{前回}");
  put("直前の増減", "すぐ前のSANチェック・増減で変わった量  {増減}", "{増減}");
  put("直前の判定", "成功／失敗などの名前  {判定}", "{判定}");
  put("繰り返しの何回目", "{回数}", "{回数}");
  put("表の結果", "直前に振った表の項目  {表結果}", "{表結果}");
  plBlkVarNames(ctx.dr.tree, []).forEach((n) => put("変数「" + n + "」", "このマクロで覚えた値  {" + n + "}", "{" + n + "}"));
  const b = ctx.k ? plBases(ctx.k) : {};
  Object.keys(b).forEach((n) => put(n + " の今の値", "現在 " + (plCur(plRec(), ctx.k, n) == null ? b[n] : plCur(plRec(), ctx.k, n)) + "  {" + n + "}", "{" + n + "}"));
  const i = await plChoice("入れるものを選ぶ", "選ぶと、入力欄のカーソルの位置に入ります。", opts);
  if (i == null) return;
  const s = input.selectionStart == null ? input.value.length : input.selectionStart,
    e = input.selectionEnd == null ? s : input.selectionEnd;
  input.setRangeText(opts[i].ins, s, e, "end");
  input.dispatchEvent(new Event("input"));
}
function plBlkSel(opts, value, onChange, cls) {
  const s = plEl("select", cls || "");
  const list = opts.map((o) => (Array.isArray(o) ? o : [o, o]));
  if (!list.some((o) => o[0] === value)) list.unshift([value, value === "" ? "（選ぶ）" : value]);
  list.forEach(([v, t]) => {
    const o = plEl("option", null, t);
    o.value = v;
    if (v === value) o.selected = true;
    s.append(o);
  });
  s.onchange = () => onChange(s.value);
  return s;
}
function plBlkNames(ctx) {
  const k = ctx.k;
  const sk = k ? k.skills.filter((r) => r.val != null).map((r) => r.name) : [];
  const other = Object.keys(k ? plBases(k) : {}).filter((n) => !sk.includes(n));
  return sk.concat(other);
}

// ---------- 条件の編集 ----------
function plBlkCond(str, onChange, ctx) {
  const wrap = plEl("div", "blk-cond");
  const st = plCondParse(str);
  const emit = () => onChange(plCondText(st));
  const draw = () => {
    wrap.innerHTML = "";
    if (st.rows.length === 1 && st.rows[0].t === "raw") {
      const r = plEl("div", "blk-crow");
      r.append(
        plBlkVarIn(st.rows[0].text, "条件を文章で（例：{HP} <= 3 かつ 成功）", (v) => {
          st.rows[0].text = v;
          emit();
        }, ctx, "grow"),
      );
      wrap.append(r);
      return;
    }
    st.rows.forEach((r, i) => {
      const row = plEl("div", "blk-crow");
      if (i > 0)
        row.append(
          plBtn(st.join, "blk-join", () => {
            st.join = st.join === "かつ" ? "または" : "かつ";
            emit();
            draw();
          }),
        );
      row.append(
        plBlkSel(
          [
            ["flag", "判定"],
            ["cmp", "比べる"],
          ],
          r.t,
          (v) => {
            st.rows[i] = v === "flag" ? { t: "flag", v: "成功", neg: false } : { t: "cmp", a: "HP", op: "<=", b: "3" };
            emit();
            draw();
          },
          "blk-sel-s",
        ),
      );
      if (r.t === "flag") {
        row.append(
          plBlkSel(PLB_FLAGS, r.v, (v) => {
            r.v = v;
            emit();
          }),
          plBlkSel(
            [
              ["0", "である"],
              ["1", "ではない"],
            ],
            r.neg ? "1" : "0",
            (v) => {
              r.neg = v === "1";
              emit();
            },
            "blk-sel-s",
          ),
        );
      } else {
        row.append(
          plBlkVarIn(r.a, "左（HP など）", (v) => {
            r.a = v;
            emit();
          }, ctx, "w1"),
          plBlkSel(PLB_OPS, r.op, (v) => {
            r.op = v;
            emit();
          }, "blk-sel-s"),
          plBlkVarIn(r.b, "右（3 など）", (v) => {
            r.b = v;
            emit();
          }, ctx, "w1"),
        );
      }
      if (st.rows.length > 1)
        row.append(
          plBtn("✕", "blk-x", () => {
            st.rows.splice(i, 1);
            emit();
            draw();
          }),
        );
      wrap.append(row);
    });
    wrap.append(
      plBtn("＋ 条件を足す", "blk-mini", () => {
        st.rows.push({ t: "flag", v: "成功", neg: false });
        emit();
        draw();
      }),
    );
  };
  draw();
  return wrap;
}

// ---------- ブロックの表示（マクロドロイド風：一覧は1行カード、押すと下から編集シート） ----------
function plBlkColor(nd) {
  if (nd.t === "cmd") return nd._k === "stat" || nd._k === "sanc" ? "stat" : "roll";
  return { set: "var", confirm: "io", if: "ctl", loop: "ctl", show: "io", wait: "etc", vib: "etc", stop: "etc", grow: "stat", comment: "etc" }[nd.t] || "etc";
}
function plBlkQ(r) {
  return r._q ? "「" + r._q + "」" : "";
}
var PLB_FRIEND = { 前回: "直前の結果", 判定: "直前の判定", 成功: "成功したか", 失敗: "失敗したか", 増減: "直前の増減", 表結果: "表の結果", 表番号: "表の番号", 回数: "何回目", 引数: "渡された値", 引数数: "渡された数" };
function plBlkFriendly(s) {
  return String(s).replace(/\{([^{}]+)\}/g, (m, x) => (PLB_FRIEND[x.trim()] ? "「" + PLB_FRIEND[x.trim()] + "」" : /^引数\d+$/.test(x.trim()) ? "「渡された値" + x.trim().slice(2) + "」" : m));
}
function plBlkInfo(nd) {
  const f = nd._f || {};
  const e = (s) => (s === "" || s == null ? "（未入力）" : plBlkFriendly(s));
  const sgn = { "+": "＋", "-": "−", "=": "＝" };
  switch (nd.t) {
    case "cmd":
      if (nd._k === "skill") return ["🎲", "技能判定", f.mode + "　" + e(f.name) + (f.mul ? " ×" + f.mul : "") + (f.mod ? "　補正 " + f.mod : "")];
      if (nd._k === "stat") return ["❤", "ステータス増減", e(f.name) + " " + sgn[f.op] + " " + e(f.amt) + (f.why ? "　" + f.why : "")];
      if (nd._k === "sanc") return ["😱", "SANチェック", "成功 " + e(f.a) + "／失敗 " + e(f.b)];
      if (nd._k === "table") return ["📜", "表を振る", e(f.name)];
      if (nd._k === "call") return ["▶", "マクロを呼ぶ", e(f.name) + (f.args ? "　" + f.args : "")];
      return ["🎲", "ダイスを振る", e(f.text)];
    case "set": {
      const r = nd.rhs;
      const rh = r.k === "roll" ? "振る " + e(r.text) : r.k === "table" ? "表 " + e(r.text) : r.k === "ask" ? "聞く" + plBlkQ(r) : r.k === "choose" ? "選ぶ" + plBlkQ(r) : r.k === "confirm" ? "確認" + plBlkQ(r) : e(r.text);
      return ["📦", nd.persist ? "変数（覚える）" : "変数", e(nd.name) + " ＝ " + rh];
    }
    case "confirm":
      return ["❓", "確認（いいえなら止める）", e(nd.rhs._q)];
    case "show":
      return [{ 表示: "💬", メモ: "📝", コピー: "📋", 通知: "🔔" }[nd.kind] || "💬", { 表示: "結果に表示", メモ: "ログにメモ", コピー: "コピー", 通知: "通知" }[nd.kind] || nd.kind, e(nd.text)];
    case "wait":
      return ["⏱", "待つ", e(nd.expr) + "秒"];
    case "vib":
      return ["📳", "バイブ", "スマホを震わせる"];
    case "stop":
      return ["⏹", "中断", "ここでマクロを終える"];
    case "grow":
      return ["🌱", nd.name ? "成長の候補に入れる" : "成長ロール", nd.name ? nd.name : "候補の技能をまとめて振る"];
    case "comment":
      return ["🗒", "メモ書き", e(nd.text)];
    case "loop":
      return ["🔁", "繰り返す", nd.kind === "times" ? e(nd.expr) + "回" : e(nd.expr) + (nd.kind === "while" ? " の間" : " になるまで")];
  }
  return ["", "", ""];
}
// ---- 追加のメニュー（種類ごとに分けて、2段で選ぶ） ----
var PLB_CATS = [
  ["⭐ よく使う", "いちばん使うもの", ["技能判定", "SANチェック", "ステータスを増減", "判定して、成功／失敗で分ける", "繰り返す", "もし…なら", "変数に入れる"], "#e0b341"],
  ["🎲 判定・ダイス", "技能判定・ダイス・表", ["技能判定", "判定して、成功／失敗で分ける", "ダイスを振る", "表を振る"], "#4f8fe0"],
  ["❤ ステータス", "増減・SANチェック・成長", ["ステータスを増減", "SANチェック", "SANチェックして、成功／失敗で分ける", "成長"], "#d96a6a"],
  ["📦 変数・入力", "計算・聞く・選ぶ・確認", ["変数に入れる", "聞く（入力）", "選ぶ（選択肢）", "確認（いいえで止める）"], "#e0993a"],
  ["🔀 流れ", "もし・繰り返し・待つ・呼ぶ", ["もし…なら", "繰り返す", "待つ", "別のマクロを呼ぶ", "中断"], "#9a6ad9"],
  ["💬 表示・通知", "表示・メモ・通知・バイブ", ["表示する", "ログにメモ", "コピー・通知", "バイブ", "メモ書き"], "#3fb28f"],
];
var PLB_TCOL = { "判定して、成功／失敗で分ける": "#4f8fe0", "SANチェックして、成功／失敗で分ける": "#d96a6a", 技能判定: "#4f8fe0", ダイスを振る: "#4f8fe0", 表を振る: "#4f8fe0", ステータスを増減: "#d96a6a", SANチェック: "#d96a6a", 成長: "#d96a6a", 変数に入れる: "#e0993a", "聞く（入力）": "#e0993a", "選ぶ（選択肢）": "#e0993a", "確認（いいえで止める）": "#e0993a", "もし…なら": "#9a6ad9", 繰り返す: "#9a6ad9", 待つ: "#9a6ad9", 別のマクロを呼ぶ: "#9a6ad9", 中断: "#9a6ad9" };
async function plBlkChoose(ctx) {
  const types = plBlkTypes(ctx);
  for (;;) {
    const ci = await plChoice("ブロックを追加", "動きの種類を選んでください。", PLB_CATS.map((c) => ({ label: c[0], hint: c[1], color: c[3] })));
    if (ci == null) return null;
    const items = PLB_CATS[ci][2].map((l) => types.find((t) => t.label === l)).filter(Boolean);
    const ii = await plChoice(PLB_CATS[ci][0].replace(/^\S+\s/, ""), "選ぶと追加して、すぐ中身を直せます。（閉じると種類の選び直し）", items.map((t) => ({ label: t.label, hint: t.hint, color: PLB_TCOL[t.label] || PLB_CATS[ci][3] })));
    if (ii != null) return plBlkPrep([].concat(items[ii].make()));
  }
}
// ---- 一覧 ----
function plBlkList(box, list, ctx) {
  list.forEach((nd, i) => box.append(plBlkItem(nd, list, i, ctx)));
  if (!list.length && box === ctx.root) box.append(plEl("p", "pl-hint", "まだブロックがありません。下の「＋」で、最初の動きを足します。"));
  const add = plEl("div", "bk-add");
  const addAfter = async (at) => {
    const nds = await plBlkChoose(ctx);
    if (!nds) return;
    list.splice(at == null ? list.length : at, 0, ...nds);
    ctx.redraw();
    plBlkOpen(nds[0], list, ctx);
  };
  add.append(plBtn("＋ ブロックを追加", "bk-addb", () => addAfter()));
  if (plBlkClip)
    add.append(
      plBtn("貼り付け", "blk-mini", () => {
        const nd = plBlkPrep([plBlkStrip(plBlkClip)])[0];
        list.push(nd);
        ctx.redraw();
      }),
    );
  box.append(add);
  box._add = addAfter;
  box._list = list;
}
function plBlkItem(nd, list, idx, ctx) {
  const wrap = plEl("div", "bk-wrap c-" + plBlkColor(nd));
  wrap._nd = nd;
  const addHere = async () => {
    const n2 = await plBlkChoose(ctx);
    if (!n2) return;
    list.splice(idx + 1, 0, ...n2);
    ctx.redraw();
    plBlkOpen(n2[0], list, ctx);
  };
  const menu = (extra) => () => plBlkMenu(nd, list, idx, ctx, addHere, extra);
  if (nd.t === "if") {
    nd.br.forEach((b, bi) => {
      const first = bi === 0;
      wrap.append(
        plBlkCard({
          icon: "🔀",
          title: first ? "もし" : "それ以外もし",
          sub: b.cond || "成功",
          onTap: () => plBlkBranchEdit(nd, bi, ctx),
          onMenu: first ? menu() : () => plBlkBranchMenu(nd, bi, ctx),
          grip: first ? { wrap, list, idx, ctx } : null,
        }),
      );
      const inner = plEl("div", "bk-body");
      plBlkList(inner, b.body, ctx);
      wrap.append(inner);
    });
    if (nd.els) {
      wrap.append(plBlkCard({ icon: "↪", title: "それ以外", sub: "上のどれでもないとき", onTap: () => plBlkBranchMenu(nd, -1, ctx), onMenu: () => plBlkBranchMenu(nd, -1, ctx) }));
      const inner = plEl("div", "bk-body");
      plBlkList(inner, nd.els, ctx);
      wrap.append(inner);
    }
    const more = plEl("div", "bk-more");
    more.append(
      plBtn("＋ それ以外もし", "blk-mini", () => {
        nd.br.push({ cond: "成功", body: [] });
        ctx.redraw();
      }),
    );
    if (!nd.els)
      more.append(
        plBtn("＋ それ以外", "blk-mini", () => {
          nd.els = [];
          ctx.redraw();
        }),
      );
    wrap.append(more);
    return wrap;
  }
  const [icon, title, sub] = plBlkInfo(nd);
  wrap.append(plBlkCard({ icon, title, sub, onTap: () => plBlkEdit(nd, list, ctx), onMenu: menu(), grip: { wrap, list, idx, ctx } }));
  if (nd.t === "loop") {
    const inner = plEl("div", "bk-body");
    plBlkList(inner, nd.body, ctx);
    wrap.append(inner);
  }
  return wrap;
}
function plBlkCard(o) {
  const c = plEl("div", "bk");
  const main = plBtn("", "bk-main", () => {
    if (Date.now() < plBlkNoTap) return;
    o.onTap();
  });
  main.append(plEl("span", "bk-ic", o.icon), plEl("span", "bk-tx"));
  main.lastChild.append(plEl("b", null, o.title), plEl("small", null, o.sub));
  c.append(main);
  const mb = plBtn("⋮", "bk-menu", o.onMenu);
  mb.setAttribute("aria-label", "このブロックのメニュー");
  c.append(mb);
  if (o.grip) {
    const g = plEl("span", "bk-grip", "⠿");
    g.setAttribute("aria-label", "ドラッグして並べ替え");
    c.append(g);
    plBlkDrag(g, o.grip.wrap, o.grip.list, o.grip.idx, o.grip.ctx, c);
  }
  return c;
}
// ---- ドラッグで並べ替え（同じ入れ物の中）：⠿ をつかむ／カードを長押し ----
var plBlkNoTap = 0;
function plBlkDragStart(el, e, wrap, list, idx, ctx) {
  const nd = wrap._nd;
  const bad = new Set(); // 自分の中には入れない
  (function d(n) {
    if (n.t === "if") {
      n.br.forEach((b) => {
        bad.add(b.body);
        b.body.forEach(d);
      });
      if (n.els) {
        bad.add(n.els);
        n.els.forEach(d);
      }
    }
    if (n.t === "loop") {
      bad.add(n.body);
      n.body.forEach(d);
    }
  })(nd);
  const ind = plEl("div", "bk-ind");
  ind.style.display = "none";
  document.body.append(ind);
  const y0 = e.clientY,
    sc0 = ctx.scroller ? ctx.scroller.scrollTop : 0;
  const x0 = e.clientX == null ? 0 : e.clientX,
    left0 = wrap.getBoundingClientRect().left;
  let best = null;
  try {
    el.setPointerCapture(e.pointerId);
  } catch (x) {}
  wrap.classList.add("drag");
  const stopTouch = (t) => t.preventDefault();
  document.addEventListener("touchmove", stopTouch, { passive: false });
  // 入れられる場所（どの入れ物の何番目か）から、指に一番近いものを選ぶ
  const pick = (cx, cy) => {
    let bst = null;
    [ctx.root].concat(Array.from(ctx.root.querySelectorAll(".bk-body"))).forEach((b) => {
      if (!b._list || bad.has(b._list) || wrap.contains(b)) return;
      const kids = Array.from(b.children).filter((x) => x.classList.contains("bk-wrap") && x !== wrap);
      const br = b.getBoundingClientRect();
      for (let i = 0; i <= kids.length; i++) {
        const y = i < kids.length ? kids[i].getBoundingClientRect().top - 3 : kids.length ? kids[kids.length - 1].getBoundingClientRect().bottom + 3 : br.top + 12;
        const dd = Math.abs(cy - y) + 0.9 * Math.abs(left0 + (cx - x0) - br.left);
        if (!bst || dd < bst.d) bst = { d: dd, list: b._list, at: i, y, x: br.left, w: br.width };
      }
    });
    return bst;
  };
  el.onpointermove = (m) => {
    if (ctx.scroller) {
      const r = ctx.scroller.getBoundingClientRect();
      if (m.clientY < r.top + 50) ctx.scroller.scrollTop -= 14;
      else if (m.clientY > r.bottom - 50) ctx.scroller.scrollTop += 14;
    }
    const dy = m.clientY - y0 + (ctx.scroller ? ctx.scroller.scrollTop - sc0 : 0);
    wrap.style.transform = "translate(" + Math.max(-40, Math.min(80, m.clientX - x0)) + "px," + dy + "px)";
    best = pick(m.clientX, m.clientY);
    if (best) {
      ind.style.display = "block";
      ind.style.top = best.y - 1 + "px";
      ind.style.left = best.x + "px";
      ind.style.width = best.w + "px";
    }
  };
  const end = (cancel) => {
    document.removeEventListener("touchmove", stopTouch);
    el.onpointermove = el.onpointerup = el.onpointercancel = null;
    plBlkNoTap = Date.now() + 400;
    wrap.style.transform = "";
    wrap.classList.remove("drag");
    ind.remove();
    if (!cancel && best) {
      const oi = list.indexOf(nd);
      if (oi >= 0) {
        list.splice(oi, 1);
        best.list.splice(best.at, 0, nd);
        ctx.redraw();
      }
    }
  };
  el.onpointerup = () => end(false);
  el.onpointercancel = () => end(true);
}
function plBlkDrag(grip, wrap, list, idx, ctx, card) {
  grip.onpointerdown = (e) => {
    if (e.button != null && e.button > 0) return;
    e.preventDefault();
    plBlkDragStart(grip, e, wrap, list, idx, ctx);
  };
  // カードの長押し（0.4秒）でも、つかめる。動かす前に指が動いたら、ふつうのスクロール
  const main = card.querySelector(".bk-main");
  let tm = null,
    sx = 0,
    sy = 0;
  const clear = () => {
    if (tm) clearTimeout(tm);
    tm = null;
  };
  main.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button > 0) return;
    sx = e.clientX;
    sy = e.clientY;
    clear();
    tm = setTimeout(() => {
      tm = null;
      try {
        navigator.vibrate && navigator.vibrate(18);
      } catch (x) {}
      plBlkDragStart(main, { clientX: sx, clientY: sy, pointerId: e.pointerId }, wrap, list, idx, ctx);
    }, 400);
  });
  main.addEventListener("pointermove", (e) => {
    if (tm && (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8)) clear();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => main.addEventListener(ev, clear));
  main.addEventListener("contextmenu", (e) => e.preventDefault());
}
// ---- ⋮ メニュー ----
async function plBlkMenu(nd, list, idx, ctx, addHere) {
  const ops = [
    ["編集", "中身を直す", () => plBlkEdit(nd, list, ctx)],
    ["▶ このブロックだけ試す", "記録しないテスト。前のブロックで作った変数は使えません", () => plBlkTry([nd])],
    ["この下にブロックを追加", "", addHere],
    ["↑ 上へ", "", () => plBlkMove(list, idx, -1, ctx)],
    ["↓ 下へ", "", () => plBlkMove(list, idx, 1, ctx)],
    [
      "複製",
      "",
      () => {
        list.splice(idx + 1, 0, plBlkPrep([plBlkStrip(nd)])[0]);
        ctx.redraw();
      },
    ],
    [
      "切る",
      "別の場所の「貼り付け」で入れられます",
      () => {
        plBlkClip = plBlkStrip(nd);
        list.splice(idx, 1);
        ctx.redraw();
        toast("切りました。移したい場所の「貼り付け」で入れられます");
      },
    ],
    [
      "消す",
      "「貼り付け」で戻せます",
      () => {
        plBlkClip = plBlkStrip(nd);
        list.splice(idx, 1);
        ctx.redraw();
        toast("消しました（「貼り付け」で戻せます）");
      },
    ],
  ];
  const i = await plChoice(plBlkInfo(nd)[1] || "ブロック", "", ops.map((o) => ({ label: o[0], hint: o[1] })));
  if (i != null) ops[i][2]();
}
async function plBlkBranchMenu(nd, bi, ctx) {
  const ops = [];
  if (bi >= 0) ops.push(["条件を直す", () => plBlkBranchEdit(nd, bi, ctx)]);
  ops.push([
    bi >= 0 ? "この分岐を消す" : "「それ以外」を消す",
    () => {
      if (bi >= 0) nd.br.splice(bi, 1);
      else nd.els = null;
      ctx.redraw();
    },
  ]);
  const i = await plChoice(bi >= 0 ? "それ以外もし" : "それ以外", "", ops.map((o) => ({ label: o[0] })));
  if (i != null) ops[i][1]();
}
function plBlkMove(list, idx, d, ctx) {
  const j = idx + d;
  if (j < 0 || j >= list.length) return;
  [list[idx], list[j]] = [list[j], list[idx]];
  ctx.redraw();
}
// 1つのブロック（と中身）だけを、記録しないで動かす
function plBlkTry(nodes) {
  const sh = document.getElementById("blkSheet");
  if (sh) sh.remove();
  plMacroRun({ id: "try", name: "ブロックを試す", body: plBlkUnparse(nodes) }, "", { dry: true, check: true });
}
// ---- 見本のプレビュー ----
function plBlkOutline(nodes, depth, out) {
  nodes.forEach((nd) => {
    const pad = "　".repeat(depth);
    if (nd.t === "if") {
      nd.br.forEach((b, i) => {
        out.push([depth, "🔀", (i ? "それ以外もし " : "もし ") + (b.cond || "成功")]);
        plBlkOutline(b.body, depth + 1, out);
      });
      if (nd.els) {
        out.push([depth, "↪", "それ以外"]);
        plBlkOutline(nd.els, depth + 1, out);
      }
      return;
    }
    const [ic, ti, sb] = plBlkInfo(nd);
    out.push([depth, ic, ti + "：" + sb]);
    if (nd.t === "loop") plBlkOutline(nd.body, depth + 1, out);
  });
  return out;
}
function plMacroSamplePreview(sm) {
  const ctx = { redraw() {}, changed() {}, dr: { id: "" } };
  let tree;
  try {
    tree = plBlkPrep(plMacroParse(sm.body, { comments: true }));
  } catch (e) {
    toast("見本を読めませんでした：" + e.message);
    return;
  }
  const rows = plBlkOutline(tree.filter((n) => n.t !== "comment"), 0, []);
  plBlkSheet(
    ctx,
    "見本：" + sm.name,
    (bd) => {
      const ds = plMacroDesc(sm.body);
      if (ds) bd.append(plEl("p", "bs-desc", ds));
      const box = plEl("div", "bs-prev");
      rows.forEach(([d, ic, t]) => {
        const r = plEl("div", "bs-pr");
        r.style.paddingLeft = d * 14 + "px";
        r.append(plEl("span", null, ic), plEl("span", null, t));
        box.append(r);
      });
      bd.append(plBlkFld("手順（こういうブロックになります）", box), plEl("p", "pl-hint", "「追加する」で自分のマクロにコピーします。あとから ✎ で自由に直せます。"));
    },
    [
      ["▶ 試す", "blk-mini", (close) => { close(); plMacroRun({ id: "try", name: sm.name, body: sm.body }, "", { dry: true, check: true }); }],
      [
        "追加する",
        "blk-mini blk-primary",
        (close) => {
          const a = plMacros();
          a.push({ id: plMacroNewId(), name: plMacroUniqueName(sm.name), body: plBlkUnparse(plBlkPrep(plMacroParse(sm.body, { comments: true }))) });
          plMacrosSave(a);
          close();
          renderPlayPal(plRec(), plCalc(plRec()));
          toast("「" + sm.name + "」を追加しました");
        },
      ],
    ],
  );
}
// ---- 編集シート ----
function plBlkSheet(ctx, title, build, foot) {
  const old = document.getElementById("blkSheet");
  if (old) old.remove();
  const ov = plEl("div");
  ov.id = "blkSheet";
  const p = plEl("div", "bs-p");
  const hd = plEl("div", "bs-h");
  hd.append(plEl("b", null, title));
  const bd = plEl("div", "bs-b");
  const ft = plEl("div", "bs-ft");
  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    ov.remove();
    ctx.redraw();
  };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    if (!plId("statusAskDialog").classList.contains("hidden") || !plId("inputDialog").classList.contains("hidden")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  };
  hd.append(plBtn("完了", "bs-done", close));
  (foot || []).forEach(([t, cls, fn]) => ft.append(plBtn(t, cls, () => fn(close))));
  p.append(hd, bd);
  if (ft.childNodes.length) p.append(ft);
  ov.append(p);
  ov.onclick = (e) => {
    if (e.target === ov) close();
  };
  document.addEventListener("keydown", onKey, true);
  const rebuild = () => {
    bd.textContent = "";
    build(bd, rebuild);
  };
  rebuild();
  document.body.append(ov);
  return close;
}
function plBlkFld(label, ...els) {
  const d = plEl("div", "bs-f");
  d.append(plEl("label", null, label), ...els);
  return d;
}
function plBlkChips(items, pick) {
  const d = plEl("div", "bs-chips");
  items.forEach(([t, v]) => d.append(plBtn(t, "blk-mini", () => pick(v))));
  return d;
}
function plBlkSegs(opts, cur, pick) {
  const d = plEl("div", "bs-seg");
  opts.forEach(([v, t]) => d.append(plBtn(t, "bs-sg" + (v === cur ? " on" : ""), () => pick(v))));
  return d;
}
function plBlkDelFoot(nd, list, ctx) {
  return [
    ["▶ 試す", "blk-mini", () => plBlkTry([nd])],
    [
      "消す",
      "blk-mini blk-danger",
      (close) => {
        const i = list.indexOf(nd);
        if (i >= 0) {
          plBlkClip = plBlkStrip(nd);
          list.splice(i, 1);
        }
        close();
        toast("消しました（「貼り付け」で戻せます）");
      },
    ],
  ];
}
function plBlkBranchEdit(nd, bi, ctx) {
  const b = nd.br[bi];
  plBlkSheet(ctx, bi === 0 ? "もし（条件）" : "それ以外もし（条件）", (bd) => {
    bd.append(
      plBlkFld(
        "この条件のとき、下のブロックを動かします",
        plBlkCond(b.cond, (v) => {
          b.cond = v;
          ctx.changed();
        }, ctx),
      ),
    );
  });
}
function plBlkOpen(nd, list, ctx) {
  if (nd.t === "if") plBlkBranchEdit(nd, 0, ctx);
  else plBlkEdit(nd, list, ctx);
}
function plBlkEdit(nd, list, ctx) {
  const ch = ctx.changed;
  const f = nd._f;
  const upd = (key) => (v) => {
    f[key] = v;
    plBlkCompose(nd);
    ch();
  };
  const info = plBlkInfo(nd);
  plBlkSheet(
    ctx,
    info[1],
    (bd, rebuild) => {
      const vi = (val, ph, fn, cls) => plBlkVarIn(val, ph, fn, ctx, cls);
      switch (nd.t) {
        case "cmd":
          if (nd._k === "skill") {
            bd.append(
              plBlkFld("判定のしかた", plBlkSegs([["CCB", "CCB（6版）"], ["CC", "CC（7版）"]], f.mode, (v) => { upd("mode")(v); rebuild(); })),
              plBlkFld("技能", plBlkSel(plBlkNames(ctx), f.name, upd("name"), "blk-sel-n")),
              plBlkFld("倍率", plBlkSegs([["", "そのまま"], ["5", "×5"]], f.mul, (v) => { upd("mul")(v); rebuild(); })),
            );
            const m = plBlkIn(f.mod, "例 -10、+5（空なら補正なし）", upd("mod"), "blk-num");
            m.inputMode = "text";
            const add = (d) => {
              const cur = parseInt(f.mod || "0", 10) || 0,
                n = d === 0 ? 0 : cur + d;
              f.mod = n === 0 ? "" : n > 0 ? "+" + n : String(n);
              plBlkCompose(nd);
              ch();
              m.value = f.mod;
            };
            bd.append(plBlkFld("補正", m, plBlkChips([["−20", -20], ["−10", -10], ["−5", -5], ["＋5", 5], ["＋10", 10], ["＋20", 20], ["なし", 0]], add)));
          } else if (nd._k === "stat") {
            const a = vi(f.amt, "例 3、1d6", upd("amt"), "grow");
            bd.append(
              plBlkFld("ステータス・技能", plBlkSel(plBlkNames(ctx), f.name, upd("name"), "blk-sel-n")),
              plBlkFld("操作", plBlkSegs([["+", "＋ 増やす"], ["-", "− 減らす"], ["=", "＝ 決める"]], f.op, (v) => { upd("op")(v); rebuild(); })),
              plBlkFld("量（数・ダイス。すぐ前の結果を使うなら「直前の結果」）", a, plBlkChips([["直前の結果", "{前回}"]].concat(["1", "2", "3", "5", "1d3", "1d6", "1d10", "2d6"].map((x) => [x, x])), (v) => { f.amt = v; plBlkCompose(nd); ch(); a.querySelector("input").value = v; })),
              plEl("p", "bs-note", "｛前回｝＝直前の結果（すぐ前に振ったダイスの数字）。欄の「{ }」で、ほかの値も選べます。"),
              plBlkFld("理由（ログに残る・任意）", vi(f.why, "例 出血", upd("why"), "grow")),
            );
          } else if (nd._k === "sanc") {
            bd.append(plBlkFld("成功したときの減少", plBlkIn(f.a, "例 1", upd("a"))), plBlkFld("失敗したときの減少", plBlkIn(f.b, "例 1d6", upd("b"))));
          } else if (nd._k === "table") {
            bd.append(plBlkFld("振る表", plBlkSel(plTables().map((t) => t.name), f.name, upd("name"), "blk-sel-n")));
          } else if (nd._k === "call") {
            bd.append(
              plBlkFld("呼ぶマクロ", plBlkSel(plMacros().filter((m) => m.id !== ctx.dr.id).map((m) => m.name), f.name, upd("name"), "blk-sel-n")),
              plBlkFld("渡すもの（任意）", vi(f.args, "例 5 毒", upd("args"), "grow")),
            );
          } else {
            bd.append(plBlkFld("ダイスの式（対抗・計算もできます）", vi(f.text, "例 2d6+3、RES(STR-12)", upd("text"), "grow")));
          }
          break;
        case "set": {
          const r = nd.rhs;
          const nm = plBlkIn(nd.name, "例 ダメージ", (v) => { nd.name = v.replace(/[\s=＝<>!:：#^,"「」{}()（）]/g, ""); ch(); });
          nm.onchange = () => {
            let v = nm.value.replace(/[\s=＝<>!:：#^,"「」{}()（）]/g, "");
            if (/^[0-9０-９]/.test(v)) v = "x" + v;
            nm.value = nd.name = v;
            ch();
          };
          bd.append(
            plBlkFld("変数の名前（あとで {名前} で使えます）", nm),
            plBlkFld(
              "入れるもの",
              plBlkSel(
                [["calc", "計算した結果"], ["roll", "ダイスを振った結果"], ["ask", "聞いた答え"], ["choose", "選んだもの"], ["confirm", "はい=1／いいえ=0"], ["table", "表の結果"]],
                r.k,
                (v) => {
                  nd.rhs = { calc: { k: "calc", text: "0" }, roll: { k: "roll", text: "1d100" }, ask: { k: "ask", rest: '"質問" 1', _q: "質問", _r: "1" }, choose: { k: "choose", rest: '"どれ？" 選択肢1 選択肢2', _q: "どれ？", _r: "選択肢1 選択肢2" }, confirm: { k: "confirm", rest: '"続けますか？"', _q: "続けますか？", _r: "" }, table: { k: "table", text: (plTables()[0] || { name: "表名" }).name } }[v];
                  ch();
                  rebuild();
                },
                "blk-sel-n",
              ),
            ),
          );
          if (r.k === "calc") bd.append(plBlkFld("式", vi(r.text, "例 {前回} * 2", (v) => { r.text = v; ch(); }, "grow")));
          else if (r.k === "roll") bd.append(plBlkFld("ダイスの式", vi(r.text, "例 2d6+3", (v) => { r.text = v; ch(); }, "grow")));
          else if (r.k === "table") bd.append(plBlkFld("表", plBlkSel(plTables().map((t) => t.name), r.text, (v) => { r.text = v; ch(); }, "blk-sel-n")));
          else {
            bd.append(plBlkFld("質問の文", vi(r._q, "例 何点のダメージ？", (v) => { r._q = v; plBlkRestOf(r); ch(); }, "grow")));
            if (r.k === "ask") bd.append(plBlkFld("最初に入っている値", plBlkIn(r._r, "例 1", (v) => { r._r = v; plBlkRestOf(r); ch(); })));
            if (r.k === "choose") bd.append(plBlkFld("選択肢（空白で区切る。「ラベル:値」も可）", plBlkIn(r._r, "例 軽傷 重傷 死亡", (v) => { r._r = v; plBlkRestOf(r); ch(); })));
          }
          const lab = plEl("label", "blk-chk");
          const ck = plEl("input");
          ck.type = "checkbox";
          ck.checked = !!nd.persist;
          ck.onchange = () => { nd.persist = ck.checked; ch(); };
          lab.append(ck, plEl("span", null, "覚える（次に動かすときも残す）"));
          bd.append(lab);
          break;
        }
        case "confirm":
          bd.append(plBlkFld("質問の文（「いいえ」ならマクロを止めます）", vi(nd.rhs._q, "例 続けますか？", (v) => { nd.rhs._q = v; plBlkRestOf(nd.rhs); ch(); }, "grow")));
          break;
        case "show":
          bd.append(
            plBlkFld("出し方", plBlkSegs([["表示", "結果に表示"], ["メモ", "ログにメモ"], ["コピー", "コピー"], ["通知", "通知"]], nd.kind, (v) => { nd.kind = v; ch(); rebuild(); })),
            plBlkFld("文（{変数}も入れられます）", vi(nd.text, "例 {技能}は{判定}", (v) => { nd.text = v; ch(); }, "grow")),
          );
          break;
        case "wait":
          bd.append(plBlkFld("待つ秒数", plBlkIn(nd.expr, "1", (v) => { nd.expr = v; ch(); }, "blk-num")));
          break;
        case "grow":
          bd.append(
            plBlkFld("動き", plBlkSegs([["roll", "成長ロールをする"], ["add", "技能を候補に入れる"]], nd.name ? "add" : "roll", (v) => { nd.name = v === "add" ? plBlkNames(ctx)[0] || "目星" : null; ch(); rebuild(); })),
          );
          if (nd.name) bd.append(plBlkFld("技能", plBlkSel(plBlkNames(ctx), nd.name, (v) => { nd.name = v; ch(); }, "blk-sel-n")));
          break;
        case "comment":
          bd.append(plBlkFld("説明（動きません。マクロ一覧の説明にも出ます）", plBlkIn(nd.text, "例 出血のダメージを自動で引く", (v) => { nd.text = v; ch(); })));
          break;
        case "loop":
          bd.append(
            plBlkFld("くり返し方", plBlkSegs([["times", "回数"], ["while", "条件の間"], ["until", "条件になるまで"]], nd.kind, (v) => { nd.kind = v; nd.expr = v === "times" ? "3" : "成功"; ch(); rebuild(); })),
          );
          if (nd.kind === "times") bd.append(plBlkFld("回数", plBlkIn(nd.expr, "3", (v) => { nd.expr = v; ch(); }, "blk-num")));
          else bd.append(plBlkFld("条件", plBlkCond(nd.expr, (v) => { nd.expr = v; ch(); }, ctx)));
          break;
        case "vib":
        case "stop":
          bd.append(plEl("p", "pl-hint", nd.t === "vib" ? "ここでスマホを震わせます。設定はありません。" : "ここでマクロを終えます。設定はありません。"));
          break;
      }
    },
    plBlkDelFoot(nd, list, ctx),
  );
}

// ---------- マクロの編集画面 ----------
function plPalMacroEdit(body) {
  const dr = playMacroDraft;
  const c = plRec(),
    k = plCalc(c);
  // はじめて開くとき：ブロックにできるか試す（できなければコードで開く）
  if (dr.mode !== "code" && !dr.tree) {
    try {
      dr.tree = plBlkPrep(plMacroParse(dr.body, { comments: true }));
      if (!plIsC(dr.body) && dr.body.trim()) dr.body = plBlkUnparse(dr.tree); // 昔の書き方は、C言語ふうに直して見せる
    } catch (e) {
      dr.mode = "code";
      dr.err = e.message;
    }
  }
  const back = async () => {
    if (dr.dirty && !(await askDialog({ title: "保存しないで戻りますか？", desc: "直したところは捨てられます。", okText: "捨てて戻る", cancelText: "編集を続ける", danger: true }))) return;
    playMacroDraft = null;
    renderPlayPal(plRec(), plCalc(plRec()));
  };
  const hd = plEl("div", "pl-row");
  hd.append(plBtn("← 一覧へ", "pl-chip sm", back), plEl("b", null, dr.isNew ? "新しいマクロ" : "マクロを編集"));
  hd.append(plBtn("保存", "primary pl-chip sm pl-hsave", () => doSave()));
  body.append(hd);
  const nm = plEl("input", "pl-q");
  nm.value = dr.name;
  nm.placeholder = "マクロの名前（@名前 で呼べます）";
  nm.setAttribute("aria-label", "マクロの名前");
  nm.oninput = () => {
    dr.name = nm.value;
    dr.dirty = true;
  };
  body.append(nm);
  // ブロック／コード
  const seg = plEl("div", "pl-seg pl-mseg");
  [
    ["block", "ブロック"],
    ["code", "コード"],
  ].forEach(([m, t]) =>
    seg.append(
      plBtn(t, "pl-segb" + (dr.mode === m ? " on" : ""), () => {
        if (dr.mode === m) return;
        if (m === "code") {
          if (dr.tree) dr.body = plBlkUnparse(dr.tree);
          dr.mode = "code";
          dr.err = "";
        } else {
          try {
            dr.tree = plBlkPrep(plMacroParse(dr.body, { comments: true }));
            dr.body = plBlkUnparse(dr.tree);
            dr.mode = "block";
            dr.paste = false;
          } catch (e) {
            toast("ブロックにできません：" + e.message);
            dr.err = e.message;
            renderPlayPal(plRec(), plCalc(plRec()));
            return;
          }
        }
        renderPlayPal(plRec(), plCalc(plRec()));
      }),
    ),
  );
  body.append(seg);
  const st = plEl("p", "pl-hint pl-mst");
  const check = () => {
    try {
      const prog = plMacroParse(dr.body);
      st.textContent = "✓ 書き方は大丈夫です（手順 " + prog.length + "）";
      st.classList.remove("bad");
    } catch (e) {
      st.textContent = "× " + e.message;
      st.classList.add("bad");
    }
  };
  if (dr.mode === "block") {
    const root = plEl("div", "blk-root");
    const ctx = { dr, k, c, root, scroller: document.getElementById("plPageMacro") };
    const pre = plEl("pre", "bk-code");
    ctx.changed = () => {
      dr.body = plBlkUnparse(dr.tree);
      dr.dirty = true;
      pre.textContent = dr.body || "（まだ空です）";
      check();
    };
    ctx.redraw = () => {
      ctx.changed();
      root.innerHTML = "";
      plBlkList(root, dr.tree, ctx);
    };
    plBlkList(root, dr.tree, ctx);
    dr.body = plBlkUnparse(dr.tree);
    body.append(root, st);
    const cd = plDet("コードで見る（読むだけ）", "mcodeview", false);
    cd.append(pre);
    body.append(cd);
    pre.textContent = dr.body || "（まだ空です）";
    check();
  } else {
    if (dr.err) body.append(plEl("p", "pl-hint pl-mst bad", "ブロックにできませんでした：" + dr.err + "\n直してから「ブロック」に切り替えてください。"));
    const ta = plEl("textarea", "pl-mta");
    ta.value = dr.body;
    ta.rows = 12;
    ta.spellcheck = false;
    ta.autocapitalize = "off";
    ta.placeholder = dr.paste ? "ここにマクロのコードを貼り付けてください。\n（C言語ふうの書き方も、昔の「もし…なら」の書き方も読めます）\n貼り付けたら「ブロック」に切り替えると、ブロックで直せます。" : "// 例\nvar d = roll(\"1d4\");\nHP -= d \"毒\";";
    ta.setAttribute("aria-label", "マクロのコード");
    ta.oninput = () => {
      dr.body = ta.value;
      dr.dirty = true;
      check();
    };
    const sym = plEl("div", "pl-sym");
    [["{", "{"], ["}", "}"], ["(", "("], [")", ")"], [";", ";"], ['"', '"'], ["=", " = "], ["==", " == "], ["<", " < "], [">", " > "], ["!", "!"], ["&&", " && "], ["||", " || "], ["//", "// "], ["字下げ", "  "]].forEach(([lab, ins]) =>
      sym.append(
        plBtn(lab, "pl-sy", () => {
          const s0 = ta.selectionStart == null ? ta.value.length : ta.selectionStart,
            e0 = ta.selectionEnd == null ? s0 : ta.selectionEnd;
          ta.setRangeText(ins, s0, e0, "end");
          dr.body = ta.value;
          dr.dirty = true;
          check();
          ta.focus();
        }),
      ),
    );
    body.append(sym, ta, st);
    check();
    const cp = plEl("div", "pl-row");
    cp.append(plBtn("コードをコピー", "pl-chip sm", () => plCopy(dr.body, "コードをコピーしました")));
    body.append(cp);
    const parts = plEl("div", "pl-chips");
    PLM_PARTS.forEach(([lab, sn]) =>
      parts.append(
        plBtn(lab, "pl-chip sm", () => {
          const s0 = ta.selectionStart == null ? ta.value.length : ta.selectionStart,
            e0 = ta.selectionEnd == null ? s0 : ta.selectionEnd;
          const pre = s0 > 0 && ta.value[s0 - 1] !== "\n" ? "\n" : "";
          ta.setRangeText(pre + sn, s0, e0, "end");
          dr.body = ta.value;
          dr.dirty = true;
          check();
          ta.focus();
        }),
      ),
    );
    const pd = plDet("部品を差し込む", "mparts", true);
    pd.append(parts);
    body.append(pd);
  }
  const save = () => {
    const name = dr.name.trim();
    if (!name) {
      toast("マクロの名前を書いてください");
      return false;
    }
    if (/^\s*[@＠]/.test(name)) {
      toast("名前の先頭に @ は付けません");
      return false;
    }
    const a = plMacros();
    if (a.some((m) => m.id !== dr.id && plMacroKey(m.name) === plMacroKey(name))) {
      toast("同じ名前のマクロがあります");
      return false;
    }
    const i = a.findIndex((m) => m.id === dr.id);
    const rec = { id: dr.id, name, body: dr.body };
    if (i >= 0) a[i] = rec;
    else a.push(rec);
    plMacrosSave(a);
    dr.isNew = false;
    dr.name = name;
    dr.dirty = false;
    return true;
  };
  function doSave() {
    if (save()) {
      toast("保存しました");
      playMacroDraft = null;
      renderPlayPal(plRec(), plCalc(plRec()));
    }
  }
  const run = (dry) => () => {
    plMacroRun({ id: dr.id, name: dr.name.trim() || "（名前なし）", body: dr.body }, "", { dry, check: true });
  };
  const act = plEl("div", "pl-mact");
  const r1 = plEl("div", "pl-row");
  r1.append(plBtn("テスト実行", "pl-chip", run(true)), plBtn("実行", "pl-chip", run(false)));
  const r2 = plEl("div", "pl-row r");
  r2.append(
    plBtn("消す", "pl-chip pl-danger", async () => {
      if (dr.isNew) {
        playMacroDraft = null;
        renderPlayPal(plRec(), plCalc(plRec()));
        return;
      }
      if (!(await askDialog({ title: "マクロを消す", desc: "「" + dr.name + "」を消します。", okText: "消す", danger: true }))) return;
      plMacrosSave(plMacros().filter((m) => m.id !== dr.id));
      playMacroDraft = null;
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
    plBtn("保存して一覧へ", "primary pl-send", () => doSave()),
  );
  act.append(r1, r2);
  body.append(act);
  const hb = plDet("ブロックの使い方", "mblkhelp", false);
  hb.append(plEl("p", "pl-hint pl-mhelp", plBlkHelp()));
  body.append(hb);
  const hp = plDet("コードの書き方（早見表）", "mhelp", false);
  hp.append(plEl("p", "pl-hint pl-mhelp", plMacroHelp()));
  body.append(hp);
}
