// ===== マクロのコードは、C言語ふうの書き方が基本 =====
// 例：
//   // 毒のダメージ
//   var d = roll("1d4");
//   HP -= d "毒";
//   if (d >= 3) { show("重い"); } else { show("軽い"); }
// 中身は今までと同じ手順の木（plMacroParse）。C言語ふうの文章は、先に「1行1手順」の昔の書き方に直してから読む。
// 昔の書き方（もし…なら／ここまで）も、そのまま読める。
var PLC_FLAGS = ["成功", "失敗", "クリティカル", "ファンブル", "イクストリーム", "ハード", "通常成功"];
var PLC_IDENT = /[A-Za-z_\u3040-\u30ff\u3400-\u9fff々ー][A-Za-z0-9_\u3040-\u30ff\u3400-\u9fff々ー]*/g;
var PLC_NAME = "[^\\s+\\-=*/<>!&|(){};,\"']+";

// C言語ふうの文章か？（昔の書き方と見分ける）
function plIsC(body) {
  const lines = String(body == null ? "" : body).split(/\r?\n/);
  for (let s of lines) {
    s = s.trim();
    if (!s || /^(?:#|＃|※|\/\/)/.test(s)) continue;
    if (/^\/\*/.test(s) || /^\}/.test(s) || /\{\s*$/.test(s) || /;\s*(?:\/\/.*)?$/.test(s)) return true;
    if (/^(?:if|while|for|repeat)\s*\(/.test(s) || /^do\s*(?:\{|$)/.test(s) || /^return\s*;?$/.test(s)) return true;
    if (/^(?:var|let|int|auto|static|remember)\s+\S+\s*=/.test(s)) return true;
    if (new RegExp("^" + PLC_NAME + "\\s*(?:\\+=|-=)\\s*\\S").test(s)) return true;
  }
  return false;
}

// ---------- 文を切り分ける ----------
function plCScan(src) {
  const items = [];
  let cur = "",
    sl = 1,
    line = 1,
    depth = 0,
    lit = 0,
    i = 0,
    brk = 0,
    err = 0;
  const n = src.length;
  const put = (ch) => {
    if (!cur.trim() && ch.trim()) sl = line;
    if (brk && !err && ch.trim()) err = brk; // 1行で終わったように見えるのに、次の行へ続いている
    cur += ch;
  };
  const push = (k, text) => {
    items.push({ k, text, line: sl, err });
    brk = err = 0;
  };
  while (i < n) {
    const ch = src[i],
      two = src.substr(i, 2);
    if (ch === "\n") {
      if (cur.trim() && depth === 0 && lit === 0 && !brk && !/[+\-*\/=,&|<>(!?:]\s*$/.test(cur)) brk = line;
      line++;
      cur += " ";
      i++;
      continue;
    }
    if (two === "//" || (!cur.trim() && (ch === "#" || ch === "＃" || ch === "※"))) {
      let j = i;
      while (j < n && src[j] !== "\n") j++;
      if (!cur.trim()) items.push({ k: "comment", text: src.slice(i + (two === "//" ? 2 : 1), j).trim(), line });
      i = j;
      continue;
    }
    if (two === "/*") {
      const j = src.indexOf("*/", i + 2),
        end = j < 0 ? n : j + 2,
        seg = src.slice(i, end);
      if (!cur.trim()) items.push({ k: "comment", text: seg.slice(2, j < 0 ? undefined : -2).trim().replace(/\s*\n\s*/g, " "), line });
      line += (seg.match(/\n/g) || []).length;
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && src[j] !== ch) {
        if (src[j] === "\\") j++;
        if (src[j] === "\n") line++;
        j++;
      }
      put(src.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "{") {
      if (depth > 0) put(ch);
      else if (/(?:\)|\belse|\bdo)\s*$/.test(cur)) {
        push("open", cur.trim());
        cur = "";
      } else {
        lit++;
        put(ch);
      }
      i++;
      continue;
    }
    if (ch === "}") {
      if (depth > 0) put(ch);
      else if (lit > 0) {
        lit--;
        put(ch);
      } else {
        if (cur.trim()) {
          push("stmt", cur.trim());
          cur = "";
        }
        brk = err = 0;
        items.push({ k: "close", line });
      }
      i++;
      continue;
    }
    if (ch === ";" && depth === 0 && lit === 0) {
      if (cur.trim()) push("stmt", cur.trim());
      cur = "";
      brk = err = 0;
      i++;
      continue;
    }
    put(ch);
    i++;
  }
  if (cur.trim()) push("stmt", cur.trim());
  return items;
}
function plCSplit(s) {
  const out = [];
  let cur = "",
    d = 0,
    q = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      cur += ch;
      if (ch === "\\") cur += s[++i] || "";
      else if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
    } else if (ch === "(") {
      d++;
      cur += ch;
    } else if (ch === ")") {
      d--;
      cur += ch;
    } else if (ch === "," && d === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}
function plCUnq(a) {
  const m = String(a).trim().match(/^(["'])([\s\S]*)\1$/);
  return m ? m[2].replace(/\\(["'\\])/g, "$1").replace(/\\n/g, " ") : null;
}
function plCEsc(t) {
  return '"' + String(t).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

// ---------- 式の読み替え（変数の名前を {名前} に） ----------
// 条件の中の、ステータス・技能の名前（HP・SAN・目星…）。{名前}にして、数として比べる
function plCStats() {
  try {
    return plBases(plCalc(plRec())) || {};
  } catch (e) {
    return {};
  }
}
function plCx(text, st, cond) {
  if (!st.stats) st.stats = plCStats();
  const parts = String(text).split(/(\{[^{}]*\})/);
  return parts
    .map((p, i) => {
      if (i % 2) return p;
      return p.replace(PLC_IDENT, (id, off) => {
        if (off > 0 && /[0-9A-Za-z_]/.test(p[off - 1])) return id; // 2d6 の d6 など
        if (st.vars.has(id)) return "{" + id + "}";
        if (Object.prototype.hasOwnProperty.call(st.iters, id)) return st.iters[id];
        if (/^引数\d+$/.test(id)) return "{" + id + "}";
        if (PLM_BUILTIN.indexOf(id) >= 0 && !(cond && PLC_FLAGS.indexOf(id) >= 0)) return "{" + id + "}";
        if (st.stats[id] != null || /^(?:HP|MP)最大$/.test(id)) return "{" + id + "}";
        return id;
      });
    })
    .join("");
}
function plCCond(c, st, line) {
  let s = String(c).trim();
  const lits = []; // "…" の中の文字は、名前の読み替えから守る（"拳銃" は文字のまま）
  s = s.replace(/"([^"]*)"|'([^']*)'/g, (m, a, b) => "\u0001" + (lits.push(a != null ? a : b) - 1) + "\u0002");
  s = s.replace(/!\s*(成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|通常成功)(?![A-Za-z0-9_\u3040-\u30ff\u3400-\u9fff])/g, "$1ではない");
  if (/!(?!=)/.test(s)) throw plMacroErr(line, "「!」は「!成功」「!失敗」などの形だけ使えます（それ以外は「!=」や、条件を反対にして書いてください）");
  s = s.replace(/&&/g, " かつ ").replace(/\|\|/g, " または ").replace(/==/g, "=");
  return plCx(s, st, true)
    .replace(/\u0001(\d+)\u0002/g, (m, i) => lits[+i])
    .replace(/\s+/g, " ")
    .trim();
}
function plCNeg(c, line) {
  const swap = { ">=": "<", "<=": ">", ">": "<=", "<": ">=", "=": "!=", "!=": "=" };
  const one = (a) => {
    a = a.trim();
    let m;
    if ((m = a.match(/^(成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|通常成功)\s*ではない$/))) return m[1];
    if ((m = a.match(/^(成功|失敗|クリティカル|ファンブル|イクストリーム|ハード|通常成功)$/))) return m[1] + "ではない";
    if ((m = a.match(/^(.+?)\s*(>=|<=|!=|=|>|<)\s*(.+)$/))) return m[1] + " " + swap[m[2]] + " " + m[3];
    throw plMacroErr(line, "「do { } while (条件)」の条件が複雑です。「do { } until (止まる条件)」の形で書いてください");
  };
  const hasOr = /\sまたは\s/.test(c),
    hasAnd = /\sかつ\s/.test(c);
  if (hasOr && hasAnd) throw plMacroErr(line, "「do { } while (条件)」の条件が複雑です。「do { } until (止まる条件)」の形で書いてください");
  if (hasOr) return c.split(/\s+または\s+/).map(one).join(" かつ ");
  if (hasAnd) return c.split(/\s+かつ\s+/).map(one).join(" または ");
  return one(c);
}
// 関数のかたちの右辺（roll / ask / choose / confirm / table）か、ふつうの式か
function plCArg(a, st) {
  const u = plCUnq(a);
  return u != null ? u : plCx(a, st, false);
}
function plCRhs(r, st, line) {
  r = r.trim();
  const m = r.match(/^([A-Za-z_]\w*)\s*\(([\s\S]*)\)$/);
  if (m) {
    const f = m[1].toLowerCase(),
      a = plCSplit(m[2]);
    if (f === "roll") return "振る " + plCArg(a[0] || "1d100", st);
    if (f === "table") return "表 " + plCArg(a[0] || "", st);
    if (f === "confirm") return "確認 " + plCEsc(plCArg(a[0] || "", st));
    if (f === "ask") return "聞く " + plCEsc(plCArg(a[0] || "", st)) + (a[1] != null && a[1] !== "" ? " " + plCArg(a[1], st) : "");
    if (f === "choose") return "選ぶ " + plCEsc(plCArg(a[0] || "", st)) + a.slice(1).map((x) => " " + plCEsc(plCArg(x, st))).join("");
  }
  const u = plCUnq(r);
  if (u != null) return u; // var s = "ナイフ"; → 文字そのもの
  return plCx(r, st, false);
}

// ---------- 1つの文を、1行ぶんの昔の書き方にする ----------
function plCStmt(text, line, st) {
  let m;
  if (/^return$/.test(text)) return ["中断"];
  if ((m = text.match(/^(var|let|int|auto|double|float|static|remember)\s+(\S+?)\s*=(?!=)\s*([\s\S]+)$/))) {
    const kw = m[1],
      name = m[2];
    const rhs = plCRhs(m[3], st, line);
    if (kw === "static") return ["覚える " + name + " ?= " + rhs];
    return [(kw === "remember" ? "覚える " : "") + name + " = " + rhs];
  }
  // 宣言済みの変数への代入
  if ((m = text.match(new RegExp("^(" + PLC_NAME + ")\\s*(\\+=|-=|\\*=|/=|=)(?!=)\\s*([\\s\\S]+)$"))) && st.vars.has(m[1])) {
    const name = m[1],
      pre = st.pers.has(name) ? "覚える " : "";
    if (m[2] === "=") return [pre + name + " = " + plCRhs(m[3], st, line)];
    return [pre + name + " = {" + name + "} " + m[2][0] + " (" + plCx(m[3], st, false) + ")"];
  }
  if ((m = text.match(new RegExp("^(" + PLC_NAME + ")\\s*(\\+\\+|--)$"))) && st.vars.has(m[1])) return [(st.pers.has(m[1]) ? "覚える " : "") + m[1] + " = {" + m[1] + "} " + m[2][0] + " 1"];
  // ステータス・技能の増減
  if ((m = text.match(new RegExp("^(" + PLC_NAME + ")\\s*(\\+\\+|--)$")))) return [":" + m[1] + m[2][0] + "1"];
  if ((m = text.match(new RegExp("^(" + PLC_NAME + ")\\s*(\\+=|-=|=)(?!=)\\s*([\\s\\S]+)$")))) {
    let amt = m[3].trim(),
      why = "";
    const w = amt.match(/^([\s\S]*?)\s+("(?:[^"\\]|\\.)*")\s*$/);
    if (w) {
      amt = w[1];
      why = plCUnq(w[2]) || "";
    }
    amt = plCx(amt, st, false).replace(/\s+/g, "");
    return [":" + m[1] + (m[2] === "=" ? "=" : m[2][0]) + amt + (why ? " " + why : "")];
  }
  // 関数
  if ((m = text.match(/^([A-Za-z_]\w*)\s*\(([\s\S]*)\)$/))) {
    const f = m[1].toLowerCase(),
      a = plCSplit(m[2]);
    const A = (i) => (a[i] == null ? "" : plCArg(a[i], st));
    switch (f) {
      case "roll":
        return ["振る " + A(0)];
      case "ccb":
      case "cc": {
        const sk = A(0),
          mod = a[1] == null || a[1] === "" ? "" : A(1).replace(/\s+/g, ""),
          mul = a[2] == null || a[2] === "" ? "" : "*" + A(2).replace(/\s+/g, "");
        const sg = mod && !/^[+-]/.test(mod) ? "+" + mod : mod;
        return ["振る " + f.toUpperCase() + "<={" + sk + "}" + mul + (sg === "0" || sg === "+0" ? "" : sg)];
      }
      case "sanc":
        return ["SANC " + A(0).replace(/\s+/g, "") + "/" + A(1).replace(/\s+/g, "")];
      case "table":
        return ["表 " + A(0)];
      case "call":
        return ["呼ぶ " + A(0) + a.slice(1).map((x, i) => " " + A(i + 1)).join("")];
      case "show":
      case "print":
        return ["表示 " + A(0)];
      case "memo":
        return ["メモ " + A(0)];
      case "copy":
        return ["コピー " + A(0)];
      case "notify":
        return ["通知 " + A(0)];
      case "wait":
        return ["待つ " + A(0).replace(/\s+/g, "") + "秒"];
      case "vibrate":
        return ["バイブ"];
      case "confirm":
        return ["確認 " + plCEsc(A(0))];
      case "grow":
        return ["成長ロール"];
      case "growlist":
        return ["成長候補に入れる " + A(0)];
      case "stat":
      case "setstat": {
        const amt = A(1).replace(/\s+/g, ""),
          why = a[2] != null ? A(2) : "";
        const sg = f === "setstat" ? "=" : /^[+-]/.test(amt) ? "" : "+";
        return [":" + A(0) + sg + amt + (why ? " " + why : "")];
      }
    }
    throw plMacroErr(line, "「" + m[1] + "」という命令は知りません");
  }
  // 昔の書き方の1行・ふつうの式は、そのまま通す
  if (/^(?::|@|＠|SANC\b|SANチェック|CCB\b|CC\b|RES\s*\(|\d+[dD]\d|\d*[dD]%|表\s|表示\b|メモ\b|コピー\b|通知\b|バイブ|待つ|呼ぶ|成長|中断|確認|振る\s|ロール\s)/.test(text)) return [text];
  throw plMacroErr(line, "「" + text + "」が読めません。文の終わりに ; を付け忘れていないか、命令の名前が合っているか確かめてください");
}

// ---------- C言語ふうの文章 → 昔の書き方の行（番号は元の行のまま） ----------
function plCTranspile(src, keepC) {
  const items = plCScan(String(src == null ? "" : src));
  const st = { vars: new Set(), pers: new Set(), iters: {} };
  items.forEach((it) => {
    if (it.k !== "stmt") return;
    const m = it.text.match(/^(var|let|int|auto|double|float|static|remember)\s+(\S+?)\s*=(?!=)/);
    if (m) {
      st.vars.add(m[2]);
      if (m[1] === "static" || m[1] === "remember") st.pers.add(m[2]);
    }
  });
  const out = [];
  const frames = [];
  let pending = null,
    queue = [];
  const emit = (s, n) => out.push({ s, n });
  const flushComments = () => {
    queue.forEach((c) => out.push(c));
    queue = [];
  };
  const closePending = () => {
    if (!pending) return;
    const f = frames.pop();
    emit("ここまで", pending.line);
    pending = null;
    flushComments();
    if (f && f.iter) delete st.iters[f.iter];
  };
  items.forEach((it) => {
    const { k, line } = it;
    if (k === "comment") {
      if (keepC) (pending ? queue : out).push({ s: "# " + it.text, n: line, c: true });
      return;
    }
    if (k === "close") {
      if (pending) closePending();
      if (!frames.length) throw plMacroErr(line, "「}」が多すぎます");
      pending = { line };
      return;
    }
    const t = it.text;
    if (k === "open") {
      let m;
      if (pending) {
        const top = frames[frames.length - 1];
        if (top.kind === "if" && (m = t.match(/^else\s+if\s*\(([\s\S]*)\)$/))) {
          pending = null;
          emit("それ以外もし " + plCCond(m[1], st, line) + " なら", line);
          flushComments();
          return;
        }
        if (top.kind === "if" && /^else$/.test(t)) {
          pending = null;
          emit("それ以外", line);
          flushComments();
          return;
        }
        closePending();
      }
      if ((m = t.match(/^if\s*\(([\s\S]*)\)$/))) {
        frames.push({ kind: "if", line });
        emit("もし " + plCCond(m[1], st, line) + " なら", line);
      } else if ((m = t.match(/^while\s*\(([\s\S]*)\)$/))) {
        frames.push({ kind: "loop", line });
        emit(plCCond(m[1], st, line) + " の間 繰り返す", line);
      } else if ((m = t.match(/^repeat\s*\(([\s\S]*)\)$/))) {
        frames.push({ kind: "loop", line });
        emit(plCx(m[1].trim(), st, false) + "回 繰り返す", line);
      } else if ((m = t.match(/^for\s*\(([\s\S]*)\)$/))) {
        const p = plCSplit(m[1].replace(/;/g, ","));
        const a = (p[0] || "").match(/^(?:var|let|int|auto)?\s*([A-Za-z_]\w*)\s*=\s*([01])$/),
          b = (p[1] || "").match(/^([A-Za-z_]\w*)\s*(<=|<)\s*([\s\S]+)$/),
          c = (p[2] || "").match(/^([A-Za-z_]\w*)\s*(?:\+\+|\+=\s*1)$|^\+\+\s*([A-Za-z_]\w*)$/);
        if (!a || !b || !c || b[1] !== a[1] || (c[1] || c[2]) !== a[1]) throw plMacroErr(line, "for は (int i = 0; i < 回数; i++) の形だけ使えます（回数だけなら repeat(回数) が簡単です）");
        const base = Number(a[2]),
          lim = plCx(b[3].trim(), st, false);
        let count;
        if (base === 0) count = b[2] === "<" ? lim : "(" + lim + ")+1";
        else count = b[2] === "<=" ? lim : "(" + lim + ")-1";
        st.iters[a[1]] = base === 1 ? "{回数}" : "({回数}-1)";
        frames.push({ kind: "loop", iter: a[1], line });
        emit(count + "回 繰り返す", line);
      } else if (/^do$/.test(t)) {
        frames.push({ kind: "do", idx: out.length, line });
        emit("__DO__", line);
      } else if (/^else\b/.test(t)) throw plMacroErr(line, "「else」は「if」の { } のすぐ後ろに書きます");
      else throw plMacroErr(line, "「" + t + "」のあとの { } が読めません（if・while・for・repeat・do が使えます）");
      return;
    }
    // 文
    if (pending) {
      const top = frames[frames.length - 1];
      let m;
      if (top.kind === "do" && (m = t.match(/^(while|until)\s*\(([\s\S]*)\)$/))) {
        const c = plCCond(m[2], st, line);
        out[top.idx].s = (m[1] === "until" ? c : plCNeg(c, line)) + " まで 繰り返す";
        closePending();
        return;
      }
      closePending();
    }
    if (/^(?:if|while|for|repeat)\s*\(/.test(t)) throw plMacroErr(line, "「" + t.split("(")[0].trim() + "」の中身は { } で囲んでください");
    if (it.err) throw plMacroErr(it.err, "文の終わりに ; がありません");
    plCStmt(t, line, st).forEach((s) => emit(s, line));
  });
  if (pending) closePending();
  if (frames.length) throw plMacroErr(frames[frames.length - 1].line, "この { に対応する「}」が足りません");
  out.forEach((o) => {
    if (o.s === "__DO__") throw plMacroErr(o.n, "「do { }」の最後に while (条件) か until (条件) が必要です");
  });
  return out;
}

// ---------- 手順の木 → C言語ふうの文章 ----------
function plBlkUnparse(nodes) {
  const decl = new Set(),
    pers = new Set();
  (function col(ns) {
    ns.forEach((n) => {
      if (n.t === "set" && n.name) {
        decl.add(n.name);
        if (n.persist) pers.add(n.name);
      }
      if (n.t === "if") {
        n.br.forEach((b) => col(b.body));
        if (n.els) col(n.els);
      }
      if (n.t === "loop") col(n.body);
    });
  })(nodes);
  const seen = new Set(),
    seenP = new Set();
  const isId = (s) => /^[A-Za-z_\u3040-\u30ff\u3400-\u9fff々ー][A-Za-z0-9_\u3040-\u30ff\u3400-\u9fff々ー]*$/.test(s);
  const wordCh = /[0-9A-Za-z_\u3040-\u30ff\u3400-\u9fff々ー]/;
  // {名前} → 名前（前後が文字でつながらないとき）
  // 条件の中では、ステータス・技能の名前も、かっこなしで書く（読むとき、数として比べる）
  let statMap = null;
  const isStat = (n) => {
    if (/^(?:HP|MP)最大$/.test(n)) return true;
    if (!statMap) statMap = plCStats();
    return statMap[n] != null;
  };
  const conv = (s, cond) =>
    String(s == null ? "" : s).replace(/\{([^{}]+)\}/g, (m, nm, off, all) => {
      const name = nm.trim();
      if (!isId(name)) return m;
      const ok = decl.has(name) || /^引数\d+$/.test(name) || (PLM_BUILTIN.indexOf(name) >= 0 && !(cond && PLC_FLAGS.indexOf(name) >= 0)) || isStat(name);
      if (!ok) return m;
      const b = all[off - 1],
        a = all[off + m.length];
      if ((b && wordCh.test(b)) || (a && wordCh.test(a))) return m;
      return name;
    });
  const num = (s) => /^[-+]?\d+(?:\.\d+)?$/.test(s);
  const condOut = (c) => {
    const st = plCondParse(c);
    return st.rows
      .map((r) => {
        if (r.t === "raw") return conv(r.text, true);
        if (r.t === "flag") return (r.neg ? "!" : "") + r.v;
        if (r.op === "含む" || r.op === "含まない") return conv(r.a, true) + " が " + conv(r.b, true) + " を" + r.op;
        return conv(r.a, true) + " " + (r.op === "=" ? "==" : r.op) + " " + conv(r.b, true);
      })
      .join(st.join === "または" ? " || " : " && ");
  };
  const lines = (ns, ind) => {
    const pad = "  ".repeat(ind),
      out = [];
    ns.forEach((nd) => {
      switch (nd.t) {
        case "comment":
          out.push(pad + "// " + nd.text);
          break;
        case "cmd": {
          const t = String(nd.text || "").trim();
          if (!t) break;
          const k = { text: t };
          plBlkClassify(k);
          const f = k._f;
          if (k._k === "stat" && !decl.has(f.name) && new RegExp("^" + PLC_NAME + "$").test(f.name)) out.push(pad + f.name + " " + (f.op === "=" ? "=" : f.op + "=") + " " + conv(f.amt) + (f.why ? " " + plCEsc(f.why) : "") + ";");
          else if (k._k === "stat") out.push(pad + (f.op === "=" ? "setstat(" + plCEsc(f.name) + ", " + conv(f.amt) : "stat(" + plCEsc(f.name) + ", " + (f.op === "-" ? "-" : "") + conv(f.amt)) + (f.why ? ", " + plCEsc(f.why) : "") + ");");
          else if (k._k === "sanc") out.push(pad + "sanc(" + conv(f.a) + ", " + conv(f.b) + ");");
          else if (k._k === "table") out.push(pad + "table(" + plCEsc(f.name) + ");");
          else if (k._k === "skill") {
            const mod = f.mod ? f.mod.replace(/\s/g, "") : "";
            out.push(pad + f.mode.toLowerCase() + "(" + plCEsc(f.name) + (mod || f.mul ? ", " + (mod || "0") : "") + (f.mul ? ", " + f.mul : "") + ");");
          } else if (k._k === "call") out.push(pad + "call(" + plCEsc(f.name) + (f.args ? ", " + plCEsc(f.args) : "") + ");");
          else out.push(pad + "roll(" + plCEsc(t) + ");");
          break;
        }
        case "set": {
          if (!nd.name) break;
          const r = nd.rhs;
          let rh;
          if (r.k === "roll") rh = "roll(" + plCEsc(r.text || "1d100") + ")";
          else if (r.k === "table") rh = "table(" + plCEsc(r.text || "") + ")";
          else if (r.k === "ask") {
            const q = plMacroQ(r.rest);
            rh = "ask(" + plCEsc(q.q) + (q.rest ? ", " + (num(q.rest) ? q.rest : plCEsc(q.rest)) : "") + ")";
          } else if (r.k === "choose") {
            const q = plMacroQ(r.rest);
            rh = "choose(" + plCEsc(q.q) + plMacroTokens(q.rest).map((x) => ", " + plCEsc(x)).join("") + ")";
          } else if (r.k === "confirm") rh = "confirm(" + plCEsc(plMacroQ(r.rest).q) + ")";
          else {
            const tx = r.text === "" || r.text == null ? "0" : String(r.text).trim();
            // 数・式・変数でない、ただの文字は "…" で書く
            rh = /^[^0-9{}()（）+\-*\/^%#<>=,，"]+$/.test(tx) ? plCEsc(tx) : conv(tx);
          }
          let kw;
          if (nd.persist && nd.init) kw = "static ";
          else if (nd.persist) kw = seenP.has(nd.name) ? "" : "remember ";
          else kw = !seen.has(nd.name) || pers.has(nd.name) ? "var " : "";
          seen.add(nd.name);
          if (nd.persist) seenP.add(nd.name);
          out.push(pad + kw + nd.name + " = " + rh + ";");
          break;
        }
        case "confirm":
          out.push(pad + "confirm(" + plCEsc(plMacroQ(nd.rhs.rest).q) + ");");
          break;
        case "if":
          nd.br.forEach((b, i) => {
            out.push(pad + (i === 0 ? "if (" : "} else if (") + condOut(b.cond || "成功") + ") {");
            out.push(...lines(b.body, ind + 1));
          });
          if (nd.els) {
            out.push(pad + "} else {");
            out.push(...lines(nd.els, ind + 1));
          }
          out.push(pad + "}");
          break;
        case "loop": {
          const e = nd.expr === "" || nd.expr == null ? (nd.kind === "times" ? "1" : "成功") : nd.expr;
          if (nd.kind === "times") out.push(pad + "repeat (" + conv(e) + ") {");
          else if (nd.kind === "while") out.push(pad + "while (" + condOut(e) + ") {");
          else out.push(pad + "do {");
          out.push(...lines(nd.body, ind + 1));
          out.push(pad + (nd.kind === "until" ? "} until (" + condOut(e) + ");" : "}"));
          break;
        }
        case "show":
          out.push(pad + { 表示: "show", メモ: "memo", コピー: "copy", 通知: "notify" }[nd.kind] + "(" + plCEsc(nd.text || "") + ");");
          break;
        case "vib":
          out.push(pad + "vibrate();");
          break;
        case "wait":
          out.push(pad + "wait(" + conv(nd.expr === "" ? "1" : nd.expr) + ");");
          break;
        case "stop":
          out.push(pad + "return;");
          break;
        case "grow":
          out.push(pad + (nd.name ? "growlist(" + plCEsc(nd.name) + ");" : "grow();"));
          break;
      }
    });
    return out;
  };
  const s = lines(nodes, 0).join("\n");
  return s ? s + "\n" : "";
}
