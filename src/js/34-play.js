// ===== プレイ画面（ホームのカード／閲覧画面から入る） =====
// 上：名前とHP/MP/SAN、最新の結果（いつも見える）。中：ログ（チャット形式）。下：チャパレ（タブで切り替え・閉じられる）、書き込み欄、タブ。
// 書き込み欄は何でも書ける：ダイスの式／CCB<={目星}-10／RES(STR-10)／:HP-3 理由／SANC 1/1d6／表 名前／undo
// チャパレは、1回押すと書き込み欄に入り、同じものをもう1回押すか「送信」で実行する。
// 注意：このファイルは起動処理より後ろに置かれる。トップレベルの const / let は使わない（var を使う）。
var playId = null; // いま開いているキャラクターのid
var playFrom = "home"; // 戻り先："home" / "viewer"
var playTab = "dice"; // "dice" / "stat" / "tbl" / "log"
var playSel = "HP"; // 増減チャパレの対象
var playBusy = null; // 振っている間の AbortController
var playBuilt = false;
var playLogFilter = "all";
var playFavEdit = false;
var playPanel = "main"; // "main" / "set"（ダイス）、"main" / "edit"（表）
var playQ = "";
var PL_FAV = "trpg_play_favs_v1",
  PL_TBL = "trpg_play_tables_v1",
  PL_SET = "trpg_play_set_v1";
var PL_TITLES = { dice: "チャパレ（ダイス）", stat: "チャパレ（増減）", tbl: "ランダム表", log: "ログ・成長" };

function plGet(k, d) {
  try {
    const v = localStorage.getItem(k);
    return v == null ? d : JSON.parse(v);
  } catch (e) {
    return d;
  }
}
function plPut(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch (e) {}
}
function plSet() {
  const s = plGet(PL_SET, {}) || {};
  return {
    approxAt: Number(s.approxAt) > 0 ? Number(s.approxAt) : 100000000,
    hardExact: !!s.hardExact,
    autoCopy: !!s.autoCopy,
    palClosed: !!s.palClosed,
  };
}
function plSetSave(patch) {
  plPut(PL_SET, Object.assign(plSet(), patch));
}
function plEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function plBtn(text, cls, fn) {
  const b = plEl("button", cls, text);
  b.type = "button";
  if (fn) b.onclick = fn;
  return b;
}
function plId(id) {
  return document.getElementById(id);
}
function plHM(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
function plDur(sec) {
  if (!isFinite(sec)) return "とても長い時間";
  if (sec < 90) return "約" + Math.max(1, Math.round(sec)) + "秒";
  if (sec < 5400) return "約" + Math.round(sec / 60) + "分";
  if (sec < 172800) return "約" + (sec / 3600).toFixed(1) + "時間";
  return "約" + Math.round(sec / 86400) + "日";
}
async function plCopy(text, msg) {
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw Error("x");
    await navigator.clipboard.writeText(text);
  } catch (e) {
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.append(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    } catch (e2) {
      toast("コピーできませんでした");
      return false;
    }
  }
  toast(msg || "コピーしました");
  return true;
}

// ---------- キャラクターと状態 ----------
function plRec() {
  return cardRecord(playId);
}
function plData(c) {
  if (!c.play || typeof c.play !== "object") c.play = {};
  const p = c.play;
  if (!p.cur || typeof p.cur !== "object") p.cur = {};
  if (!Array.isArray(p.log)) p.log = [];
  if (!p.san || typeof p.san !== "object") p.san = { start: null, lost: 0 };
  if (!Array.isArray(p.grow)) p.grow = []; // 成長の候補（成功した技能の名前）
  return p;
}
function plCalc(c) {
  try {
    return viewerCompute(c.form);
  } catch (e) {
    return null;
  }
}
// 増減できる名前→もとの数値。能力値・基本ステータス（HP/MP/SAN/幸運/アイデアなど）・追加ステータス。技能は含めない
function plBases(k) {
  const o = {};
  if (!k) return o;
  Object.keys(k.ctx).forEach((n) => {
    if (typeof k.ctx[n] === "number" && Number.isFinite(k.ctx[n])) o[n] = k.ctx[n];
  });
  k.derived.forEach((d) => {
    if (/^-?\d+$/.test(d.value)) o[d.name] = Number(d.value);
  });
  k.extras.forEach((x) => {
    if (/^-?\d+$/.test(String(x.value))) o[x.name] = Number(x.value);
  });
  return o;
}
function plFind(map, name) {
  const low = String(name).toLowerCase();
  return Object.keys(map).find((x) => x.toLowerCase() === low);
}
function plMax(k, n) {
  return n === "HP" || n === "MP" ? plBases(k)[n] : null;
}
function plCur(c, k, n) {
  const p = plData(c);
  if (p.cur[n] != null) return p.cur[n];
  const b = plBases(k);
  return b[n] != null ? b[n] : null;
}
function plCtx(c, k) {
  const p = plData(c);
  const ctx = Object.assign({}, plBases(k));
  if (k) {
    k.skills.forEach((r) => {
      if (r.val != null && ctx[r.name] == null) ctx[r.name] = r.val;
    });
    if (k.db) {
      const d = String(k.db).replace(/^\+/, "");
      ctx.DB = d === "" ? "0" : d;
    }
  }
  Object.keys(p.cur).forEach((n) => {
    ctx[n] = p.cur[n];
  });
  return ctx;
}
function plSave() {
  persistManagerData();
}
function plPush(c, entry) {
  const p = plData(c);
  entry.t = new Date().toISOString();
  p.log.push(entry);
  if (p.log.length > 300) p.log.splice(0, p.log.length - 300);
  plSave();
  renderPlayLog(c);
}

// ---------- 画面の出入り ----------
function playOpen(id) {
  const c = cardRecord(id);
  if (!c || !c.form) return;
  playFrom = document.body.classList.contains("viewer-mode") ? "viewer" : "home";
  playId = id;
  plBuild();
  ["homeView", "groupView", "editorView", "viewerView"].forEach((i) => plId(i).classList.add("hidden"));
  plId("playView").classList.remove("hidden");
  setScreen("play");
  playTab = "dice";
  playPanel = "main";
  plId("plCmd").value = "";
  plRender();
  plStripFromLog(c);
  plScrollEnd();
}
function playClose() {
  if (playBusy) playBusy.abort();
  plId("playView").classList.add("hidden");
  const id = playId;
  if (playFrom === "viewer" && id && cardRecord(id)) showViewer(id);
  else showHome();
}
function plBuild() {
  if (playBuilt) return;
  playBuilt = true;
  const inp = plId("plCmd");
  inp.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      plSubmit();
    }
  };
  inp.oninput = plSyncArmed;
  plId("plSend").onclick = plSubmit;
  plId("plClear").onclick = () => {
    inp.value = "";
    plSyncArmed();
    inp.focus();
  };
  plId("playBack").onclick = playClose;
  document.querySelectorAll("#playBar [data-pane]").forEach((b) => {
    b.onclick = () => {
      playTab = b.dataset.pane;
      playPanel = "main";
      plRender();
    };
  });
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      document.body.style.setProperty("--dock-h", plId("playDock").offsetHeight + "px");
    }).observe(plId("playDock"));
  }
}
function plRender() {
  const c = plRec();
  if (!c) return;
  const k = plCalc(c);
  document.querySelectorAll("#playBar [data-pane]").forEach((b) => b.classList.toggle("on", b.dataset.pane === playTab));
  renderPlayHead(c, k);
  renderPlayPal(c, k);
  renderPlayLog(c);
}
function plScrollEnd() {
  requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight)));
}
function renderPlayHead(c, k) {
  const box = plId("playHead");
  box.innerHTML = "";
  box.append(plEl("div", "pl-name", c.name || "名称未設定"));
  const row = plEl("div", "pl-tiles");
  ["HP", "MP", "SAN"].forEach((n) => {
    const cur = plCur(c, k, n),
      max = plMax(k, n);
    const t = plEl("button", "pl-tile" + (playTab === "stat" && playSel === n ? " sel" : ""));
    t.type = "button";
    t.append(plEl("span", "pl-tl", n));
    t.append(plEl("b", "pl-tv" + (cur != null && cur <= 0 ? " warn" : ""), cur == null ? "—" : String(cur)));
    t.append(plEl("small", null, max == null ? "" : "/" + max));
    t.onclick = () => {
      playSel = n;
      playTab = "stat";
      playPanel = "main";
      plRender();
    };
    row.append(t);
  });
  box.append(row);
}

// ---------- 書き込み欄 ----------
function plSyncArmed() {
  const v = plId("plCmd").value.trim();
  document.querySelectorAll("#playPalBody [data-cmd]").forEach((b) => b.classList.toggle("armed", v !== "" && b.dataset.cmd.trim() === v));
}
// チャパレ：1回目は書き込み欄に入れる、同じものをもう1回押したら実行
function plTap(cmd, caret) {
  const inp = plId("plCmd");
  if (inp.value.trim() === cmd.trim() && caret == null) {
    plSubmit();
    return;
  }
  inp.value = cmd;
  plSyncArmed();
  if (caret != null) {
    inp.focus();
    inp.setSelectionRange(caret, caret);
  }
}
function plAppend(txt) {
  const inp = plId("plCmd");
  inp.value = inp.value.replace(/\s+$/, "") + txt;
  plSyncArmed();
}
async function plSubmit() {
  const inp = plId("plCmd");
  const t = inp.value.trim();
  if (!t) {
    inp.focus();
    return;
  }
  if (playBusy) {
    toast("いま振っています。終わるまでお待ちください");
    return;
  }
  await plExec(t);
}
async function plExec(raw) {
  const c = plRec(),
    k = plCalc(c);
  const t = DiceEngine.normalize(raw).trim();
  try {
    let m;
    if (t[0] === ":") return await plCmdStat(c, k, t);
    if ((m = t.match(/^(?:SANC|SANチェック|SAN\s*チェック)\s*(.*)$/i))) return await plCmdSan(c, k, m[1]);
    if ((m = t.match(/^(?:表|table|tbl)\s+(.+)$/i))) return await plCmdTable(c, k, m[1].trim());
    if (/^(?:undo|取消|取り消し|取りけし)$/i.test(t)) return plUndoStat();
    await plRoll(t, t);
  } catch (e) {
    plStrip({ cls: "err", label: "エラー", text: e.message || String(e) });
  }
}

// ---------- 最新の結果（上にいつも出る） ----------
function plStrip(o) {
  const box = plId("playLatest");
  box.className = "pl-res" + (o.cls ? " " + o.cls : "");
  box.innerHTML = "";
  void box.offsetWidth;
  if (o.big != null) box.append(plEl("div", "pl-big", o.big));
  const info = plEl("div", "pl-info");
  if (o.label) info.append(plEl("div", "pl-res-l", o.label));
  if (o.badge) info.append(plEl("span", "pl-badge", o.badge));
  if (o.flash) info.append(plEl("div", "pl-flash", o.flash));
  if (o.note) info.append(plEl("div", "pl-approx", o.note));
  if (o.text) {
    let t = o.text;
    if (t.length > 700) t = t.slice(0, 700) + "…（全" + t.length + "文字。コピーで全文）";
    info.append(plEl("pre", "pl-pre", t));
  }
  box.append(info);
  if (o.copy) box.append(plBtn("コピー", "pl-chip pl-cp", () => plCopy(o.copy, "コピーしました（ココフォリアに貼れます）")));
}
function plStripFromLog(c) {
  const p = plData(c);
  for (let i = p.log.length - 1; i >= 0; i--) {
    const e = p.log[i];
    if (e.k === "stat") {
      plStrip({ cls: "stat", label: e.n, big: String(e.to), badge: (e.d >= 0 ? "＋" : "−") + Math.abs(e.d), text: e.why || "", copy: plStatCopyText(e.n, e.d) });
      return;
    }
    if (e.k === "roll" || e.k === "tbl") {
      plStrip({ cls: e.rank ? (["critical", "extreme", "hard", "success"].includes(e.rank) ? "ok" : "ng") : "", label: e.in, badge: e.rl || "", text: e.text, copy: e.text });
      return;
    }
  }
  plStrip({ cls: "empty", label: "ここに最新の結果が出ます", text: "" });
}
function plProgress(ac) {
  const box = plId("playLatest");
  box.className = "pl-res run";
  box.innerHTML = "";
  const info = plEl("div", "pl-info");
  info.append(plEl("div", "pl-res-l", "振っています…（画面をつけたままに）"));
  const bar = plEl("div", "pl-bar"),
    fill = plEl("i");
  bar.append(fill);
  const txt = plEl("div", "pl-run-n", "");
  info.append(bar, txt);
  box.append(info, plBtn("中止", "pl-cancel", () => ac.abort()));
  return {
    set(d, t) {
      fill.style.width = Math.min(100, (d / t) * 100) + "%";
      txt.textContent = d.toLocaleString() + " / " + t.toLocaleString() + " 個";
    },
  };
}
function plShowResult(res, label) {
  const r0 = res.rows[0];
  const single = res.rows.length === 1;
  const o = { label, text: res.bcdice, copy: (label && !/^[0-9A-Za-z{(#<=+\-*/^ ]+$/.test(label) ? label + "\n" : "") + res.bcdice };
  if (res.approx) o.note = "近似で振りました（個数が多いため）";
  if (single && r0.judge) {
    const j = r0.judge;
    o.cls = (j.ok ? "ok" : "ng") + (j.rank === "critical" || j.rank === "extreme" ? " fx-crit" : "") + (j.rank === "fumble" ? " fx-fumble" : "");
    if (j.flash === "one") o.cls += " fx-one";
    if (j.flash === "hundred") o.cls += " fx-hundred";
    o.big = r0.roll != null ? String(r0.roll) : DiceEngine.fmtBig(r0.total, 18);
    o.badge = j.label;
    if (j.flash === "one") o.flash = "★ 1 ★ 最高の出目！";
    if (j.flash === "hundred") o.flash = "✖ 100 ✖ 最悪の出目…";
    if (j.flash) {
      try {
        if (navigator.vibrate) navigator.vibrate(j.flash === "one" ? [40, 40, 80] : [160]);
      } catch (e) {}
    }
  } else if (single) {
    o.big = DiceEngine.fmtBig(r0.total, 18);
  } else if (res.summary) {
    const s = res.summary;
    o.big = DiceEngine.fmtBig(s.sum, 18);
    o.badge = "合計　最大 " + DiceEngine.fmtBig(s.max, 10) + " / 最小 " + DiceEngine.fmtBig(s.min, 10) + (s.ok != null ? " / 成功 " + s.ok + "回" : "");
  }
  return o;
}

// ---------- ダイス ----------
async function plRoll(cmd, label) {
  const c = plRec(),
    k = plCalc(c),
    S = plSet();
  const base = { ctx: plCtx(c, k), approxAt: S.approxAt, hardExact: S.hardExact };
  const est = DiceEngine.estimate(cmd, base);
  if (S.hardExact && est.exact > BigInt(DiceEngine.EXACT_CAP)) {
    const sec = Number(est.exact) / Math.max(1, DiceEngine.speedTest(40).perSec);
    const ok = await askDialog({
      title: "とても時間がかかります",
      desc:
        "ダイスが " +
        DiceEngine.fmtBig(est.exact, 40) +
        " 個あります。この端末だと、振り終わるまで" +
        plDur(sec) +
        "かかる見込みです" +
        (sec > 3600 ? "（現実的に終わらない可能性があります）" : "") +
        "。画面をつけたまま、このアプリを開いたままにしてください。近似で振りたいときは、やめて設定の「どうしても正確に」を外してください。",
      okText: "それでも正確に振る",
      cancelText: "やめる",
      danger: sec > 3600,
    });
    if (!ok) return;
  }
  const ac = new AbortController();
  playBusy = ac;
  plId("plSend").disabled = true;
  const prog = plProgress(ac);
  try {
    const res = await DiceEngine.run(
      cmd,
      Object.assign({}, base, {
        signal: ac.signal,
        onProgress: (p) => prog.set(p.done, p.total),
      }),
    );
    const o = plShowResult(res, label);
    const r0 = res.rows[0];
    // 成功した技能は、成長の候補に入れる（{技能名} で判定したときだけ）
    let grown = null;
    const gm = cmd.match(/^\s*(?:CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}/i);
    if (gm && res.rows.length === 1 && r0.judge && r0.judge.ok && k) {
      const sk = k.skills.find((s) => s.val != null && s.name.toLowerCase() === gm[1].trim().toLowerCase());
      const p = plData(c);
      if (sk && !p.grow.includes(sk.name)) {
        p.grow.push(sk.name);
        grown = sk.name;
      }
    }
    if (grown) o.note = (o.note ? o.note + " / " : "") + "成長の候補に「" + grown + "」を追加";
    plStrip(o);
    plPush(c, {
      k: "roll",
      in: label,
      text: res.bcdice,
      rank: res.rows.length === 1 && r0.judge ? r0.judge.rank : null,
      rl: res.rows.length === 1 && r0.judge ? r0.judge.label : "",
      flash: res.rows.length === 1 && r0.judge ? r0.judge.flash : null,
      approx: res.approx,
      grow: grown,
    });
    plScrollEnd();
    if (grown && playTab === "log") renderPlayPal(c, k);
  } catch (e) {
    if (e && e.name === "Cancelled") plStrip({ cls: "empty", label: "中止しました" });
    else plStrip({ cls: "err", label: "エラー", text: e.message || String(e) });
  } finally {
    playBusy = null;
    plId("plSend").disabled = false;
  }
}

// ---------- 増減（:HP-3 理由 ／ :幸運=5） ----------
function plStatCopyText(n, d) {
  return ":" + n + (d >= 0 ? "+" : "") + d;
}
function plApply(c, k, n, d, why) {
  const p = plData(c);
  const from = plCur(c, k, n);
  if (from == null) throw Error("「" + n + "」の値が分かりません");
  const to = from + d;
  p.cur[n] = to;
  if (n === "SAN" && d < 0) {
    if (p.san.start == null) {
      p.san.start = from;
      p.san.lost = 0;
    }
    p.san.lost += -d;
  }
  plPush(c, { k: "stat", n, d, from, to, why: why || "" });
  const mx = plMax(k, n);
  if (to <= 0 && (n === "HP" || n === "MP" || n === "SAN")) toast(n + " が " + to + " になりました");
  else if (mx != null && to > mx) toast(n + " が最大値（" + mx + "）を超えています");
  else if (n === "SAN" && to > 99) toast("SANが99を超えています");
  if (plSet().autoCopy) plCopy(plStatCopyText(n, d), plStatCopyText(n, d) + " をコピーしました");
  return { from, to };
}
async function plAmount(raw, c, k) {
  if (/^\d+$/.test(raw)) return { v: Number(raw), note: "" };
  const r = await DiceEngine.run(raw, { ctx: plCtx(c, k) });
  const v = Number(r.rows[0].total);
  if (!Number.isSafeInteger(v)) throw Error("値が大きすぎます");
  return { v, note: raw + "＝" + v };
}
async function plCmdStat(c, k, t) {
  const m = t.match(/^:\s*([^\s+\-=]+)\s*([+\-=])\s*(\S+)\s*(.*)$/);
  const names = Object.keys(plBases(k));
  if (!m) throw Error("書き方：:HP-3 理由　／　:SAN-1d6 ナイフ　／　:幸運=5\n使える名前：" + names.slice(0, 14).join("、") + "…");
  const n = plFind(plBases(k), m[1]);
  if (!n) throw Error("「" + m[1] + "」というステータスがありません。\n使える名前：" + names.slice(0, 14).join("、") + "…");
  const a = await plAmount(m[3], c, k);
  const from = plCur(c, k, n);
  const d = m[2] === "=" ? a.v - from : m[2] === "-" ? -a.v : a.v;
  const r = plApply(c, k, n, d, [m[4].trim(), a.note].filter(Boolean).join(" "));
  plStrip({
    cls: "stat",
    label: n + " " + r.from + " → " + r.to,
    big: String(r.to),
    badge: (d >= 0 ? "＋" : "−") + Math.abs(d),
    text: [m[4].trim(), a.note].filter(Boolean).join("　"),
    copy: plStatCopyText(n, d),
  });
  plScrollEnd();
  renderPlayHead(c, k);
  if (playTab === "stat") renderPlayPal(c, k);
}
function plUndoStat() {
  const c = plRec(),
    k = plCalc(c),
    p = plData(c);
  for (let i = p.log.length - 1; i >= 0; i--) {
    const e = p.log[i];
    if (e.k !== "stat") continue;
    p.cur[e.n] = e.from;
    if (e.n === "SAN" && e.d < 0) p.san.lost = Math.max(0, p.san.lost + e.d);
    p.log.splice(i, 1);
    plSave();
    plRender();
    plStrip({ cls: "stat", label: e.n + " を戻しました", big: String(e.from), badge: "取り消し" });
    return;
  }
  plStrip({ cls: "err", label: "取り消せる増減がありません" });
}
async function plCmdSan(c, k, rest) {
  const p = plData(c);
  const m = String(rest).match(/^(.+?)\s*\/\s*(.+)$/);
  if (!m) throw Error("書き方：SANC 1/1d6（成功したときの減少/失敗したときの減少）");
  const cur = plCur(c, k, "SAN");
  if (cur == null) throw Error("SANの値が分かりません");
  const ctx = plCtx(c, k);
  const chk = await DiceEngine.run(rollMode + "<=" + cur, { ctx });
  const row = chk.rows[0];
  const ok = row.judge.ok;
  const used = ok ? m[1] : m[2];
  const loss = await DiceEngine.run(used, { ctx });
  const amount = Number(loss.rows[0].total);
  plPush(c, { k: "roll", in: "SANチェック（SAN " + cur + "）", text: chk.bcdice, rank: row.judge.rank, rl: row.judge.label, flash: row.judge.flash });
  const r = plApply(c, k, "SAN", -amount, "SANチェック " + m[1] + "/" + m[2] + "（" + row.roll + "/" + cur + " " + row.judge.label + "→" + used + "＝" + amount + "）");
  const msgs = [];
  if (amount >= 5) msgs.push("1回で5以上減少：アイデアロールに成功すると一時的狂気の目安");
  const lim = Math.floor((p.san.start == null ? r.from : p.san.start) / 5);
  if (p.san.lost >= lim) msgs.push("今日の減少 " + p.san.lost + "（開始時SANの1/5＝" + lim + "以上）：不定の狂気の目安");
  if (r.to <= 0) msgs.push("SANが0以下です");
  plStrip({
    cls: (ok ? "ok" : "ng") + (row.judge.flash === "one" ? " fx-one" : row.judge.flash === "hundred" ? " fx-hundred" : ""),
    label: "SANチェック（SAN " + cur + "）" + m[1] + "/" + m[2],
    big: String(row.roll),
    badge: row.judge.label + "　SAN " + r.from + "→" + r.to + "（−" + amount + "）",
    flash: row.judge.flash === "one" ? "★ 1 ★" : row.judge.flash === "hundred" ? "✖ 100 ✖" : "",
    text: msgs.join("\n"),
  });
  plScrollEnd();
  renderPlayHead(c, k);
  if (playTab === "stat") renderPlayPal(c, k);
}

// ---------- ランダム表 ----------
function plTables() {
  let t = plGet(PL_TBL, null);
  if (!Array.isArray(t)) {
    t = [{ id: "sample", name: "おみくじ", rows: ["大吉：なんでも +10 補正", "中吉：{1d6}点だけ良いことがある", "小吉：まあまあ", "凶：次の判定は −10"] }];
    plPut(PL_TBL, t);
  }
  return t;
}
async function plCmdTable(c, k, name) {
  const tbls = plTables();
  const low = name.toLowerCase();
  const t = tbls.find((x) => String(x.name).toLowerCase() === low) || tbls.find((x) => String(x.name).toLowerCase().includes(low));
  if (!t) throw Error("「" + name + "」という表がありません。表タブで登録できます");
  if (!t.rows.length) throw Error("「" + t.name + "」に項目がありません");
  const idx = Math.floor(Math.random() * t.rows.length);
  const txt = await plTableText(t.rows[idx], plCtx(c, k));
  const head = "［" + (idx + 1) + "/" + t.rows.length + "］ " + txt;
  plStrip({ cls: "tbl", label: "表：" + t.name, badge: (idx + 1) + "/" + t.rows.length, text: txt, copy: t.name + " " + head });
  plPush(c, { k: "tbl", in: "表：" + t.name, text: head });
  plScrollEnd();
}
async function plTableText(s, ctx) {
  const re = /\{([^{}]+)\}/g;
  let out = "",
    last = 0,
    m;
  while ((m = re.exec(s))) {
    out += s.slice(last, m.index);
    try {
      const r = await DiceEngine.run(m[1], { ctx });
      out += r.rows[0].total.toString();
    } catch (e) {
      out += m[0];
    }
    last = re.lastIndex;
  }
  return out + s.slice(last);
}

// ---------- ログ（チャット形式） ----------
function renderPlayLog(c) {
  if (!c) return;
  const p = plData(c);
  const box = plId("playLog");
  box.innerHTML = "";
  const items = p.log.filter((e) => playLogFilter === "all" || e.k === playLogFilter);
  if (!items.length) {
    box.append(plEl("p", "pl-hint pl-empty", "ここにこれまでの結果が溜まっていきます。下の欄に式を書いて「送信」、またはチャパレを押してみてください。"));
    return;
  }
  items.slice(-200).forEach((e) => {
    const r = plEl("div", "pl-li " + e.k + (e.k === "roll" && e.rank ? " rk-" + e.rank : ""));
    const top = plEl("div", "pl-lh");
    top.append(plEl("span", "pl-lt", plHM(e.t)));
    let copy = "",
      re = "";
    if (e.k === "stat") {
      top.append(plEl("b", null, e.n + " " + e.from + " → " + e.to + "（" + (e.d >= 0 ? "＋" : "−") + Math.abs(e.d) + "）"));
      copy = plStatCopyText(e.n, e.d);
    } else {
      top.append(plEl("b", null, e.in || ""));
      if (e.rl) top.append(plEl("span", "pl-lbadge", e.rl));
      copy = e.text || "";
      re = e.k === "roll" ? e.in || "" : "";
    }
    r.append(top);
    const detail = e.k === "stat" ? e.why || "" : e.text || "";
    if (detail) r.append(plEl("div", "pl-lw", detail));
    if (e.grow) r.append(plEl("div", "pl-lg", "成長の候補：" + e.grow));
    const acts = plEl("div", "pl-la");
    if (re && !/^SANチェック/.test(re) && !/^表：/.test(re)) acts.append(plBtn("↺ もう一度", "pl-mini", () => plTap(re)));
    acts.append(plBtn("コピー", "pl-mini", () => plCopy(copy, "コピーしました")));
    r.append(acts);
    box.append(r);
  });
}

// ---------- チャパレ（下の帯） ----------
function plChip(label, cmd, cls, caret) {
  const b = plBtn(label, "pl-chip" + (cls ? " " + cls : ""), () => plTap(cmd, caret));
  b.dataset.cmd = cmd;
  return b;
}
function plSec(text) {
  return plEl("div", "pl-sec", text);
}
function renderPlayPal(c, k) {
  const S = plSet();
  const head = plId("playPalHead"),
    body = plId("playPalBody");
  head.innerHTML = "";
  head.append(plEl("span", "pl-pt", PL_TITLES[playTab]));
  if (playTab === "dice")
    head.append(
      plBtn("⚙", "pl-mini", () => {
        playPanel = playPanel === "set" ? "main" : "set";
        renderPlayPal(c, k);
      }),
    );
  head.append(
    plBtn(S.palClosed ? "▴ 開く" : "▾ 閉じる", "pl-mini", () => {
      plSetSave({ palClosed: !S.palClosed });
      renderPlayPal(c, k);
    }),
  );
  body.innerHTML = "";
  body.classList.toggle("hidden", S.palClosed);
  body.classList.toggle("tall", playTab === "tbl" && playPanel === "edit");
  if (S.palClosed) return;
  if (playTab === "dice") (playPanel === "set" ? plPalSettings : plPalDice)(body, c, k);
  else if (playTab === "stat") plPalStat(body, c, k);
  else if (playTab === "tbl") (playPanel === "edit" ? plPalTblEdit : plPalTbl)(body, c, k);
  else plPalLog(body, c, k);
  plSyncArmed();
}
function plPalDice(body, c, k) {
  const top = plEl("div", "pl-row");
  top.append(
    plBtn("判定：" + rollMode + (rollMode === "CCB" ? "（6版）" : "（7版）"), "pl-chip", () => {
      rollMode = rollMode === "CCB" ? "CC" : "CCB";
      try {
        localStorage.setItem("trpgCharmakerRollMode_v1", rollMode);
      } catch (e) {}
      updateRollModeButton();
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
    plChip("対抗", "RES()", "", 4),
    plBtn("★登録", "pl-chip", () => plFavAdd()),
  );
  body.append(top);
  const adj = plEl("div", "pl-row");
  adj.append(plEl("span", "pl-hint", "補正を書き足す"));
  ["-20", "-10", "-5", "+5", "+10", "+20"].forEach((t) => adj.append(plBtn(t.replace("-", "−").replace("+", "＋"), "pl-chip sm", () => plAppend(t))));
  body.append(adj);
  const q = plEl("input", "pl-q");
  q.type = "search";
  q.placeholder = "技能を探す";
  q.value = playQ;
  q.autocomplete = "off";
  q.setAttribute("aria-label", "技能を探す");
  q.oninput = () => {
    playQ = q.value;
    fillSkills();
  };
  body.append(q);
  const sk = plEl("div", "pl-chips");
  body.append(sk);
  const fillSkills = () => {
    sk.innerHTML = "";
    const f = playQ.trim().toLowerCase();
    const rows = (k ? k.skills : []).filter((r) => r.val != null && (!f || r.name.toLowerCase().includes(f)));
    if (!rows.length) sk.append(plEl("span", "pl-hint", f ? "見つかりません" : "判定できる技能がありません（技能欄に数値を入れてください）"));
    rows.forEach((r) => {
      const b = plChip("", rollMode + "<={" + r.name + "}", "skill");
      b.append(plEl("span", null, r.name), plEl("b", null, String(r.val)));
      sk.append(b);
    });
    plSyncArmed();
  };
  fillSkills();
  // 基本ステータス（アイデア・幸運・知識など）
  const ds = (k ? k.derived : []).filter((d) => /^-?\d+$/.test(d.value) && !["HP", "MP", "SAN", "DB"].includes(d.name));
  if (ds.length) {
    body.append(plSec("基本ステータス"));
    const r = plEl("div", "pl-chips");
    ds.forEach((d) => {
      const b = plChip("", rollMode + "<={" + d.name + "}", "skill");
      b.append(plEl("span", null, d.name), plEl("b", null, d.value));
      r.append(b);
    });
    body.append(r);
  }
  const dm = (k ? k.skills : []).filter((r) => r.damage);
  if (dm.length) {
    body.append(plSec("ダメージ"));
    const r = plEl("div", "pl-chips");
    dm.forEach((s) => {
      const b = plChip("", s.damage, "skill");
      b.append(plEl("span", null, s.name), plEl("b", null, s.damage));
      r.append(b);
    });
    body.append(r);
  }
  const f = plGet(PL_FAV, []) || [];
  body.append(plSec("お気に入りの式"));
  const fr = plEl("div", "pl-chips");
  f.forEach((s, i) => {
    const w = plEl("span", "pl-fav");
    w.append(plChip(s, s));
    if (playFavEdit)
      w.append(
        plBtn("×", "pl-x", () => {
          f.splice(i, 1);
          plPut(PL_FAV, f);
          renderPlayPal(plRec(), plCalc(plRec()));
        }),
      );
    fr.append(w);
  });
  if (f.length)
    fr.append(
      plBtn(playFavEdit ? "整理を終える" : "整理", "pl-chip sm pl-ghost", () => {
        playFavEdit = !playFavEdit;
        renderPlayPal(plRec(), plCalc(plRec()));
      }),
    );
  else fr.append(plEl("span", "pl-hint", "下の欄に式を書いて「★登録」"));
  body.append(fr);
  const nums = k ? k.nums : {};
  if (Object.keys(nums).length) {
    const d = plEl("details", "pl-det");
    d.append(plEl("summary", null, "能力値×5で判定"));
    const r = plEl("div", "pl-chips");
    Object.keys(nums).forEach((n) => {
      const b = plChip("", rollMode + "<={" + n + "}*5", "skill");
      b.append(plEl("span", null, n + "×5"), plEl("b", null, String(nums[n] * 5)));
      r.append(b);
    });
    d.append(r);
    body.append(d);
  }
  body.append(plEl("p", "pl-hint", "書き方の例：CCB<={目星}-10　/　2d6+{POW}　/　3#1d100<=60　/　1d6+DB　/　RES(STR-12)"));
}
function plPalSettings(body) {
  const s = plSet();
  const l1 = plEl("label", "pl-lab");
  l1.append(plEl("span", null, "近似にする個数（これを超えたら近似で振る）"));
  const sel = plEl("select");
  [
    [10000, "1万個"],
    [100000, "10万個"],
    [1000000, "100万個"],
    [10000000, "1000万個"],
    [100000000, "1億個（標準）"],
  ].forEach(([v, t]) => {
    const o = plEl("option", null, t);
    o.value = String(v);
    if (v === s.approxAt) o.selected = true;
    sel.append(o);
  });
  sel.onchange = () => plSetSave({ approxAt: Number(sel.value) });
  l1.append(sel);
  body.append(l1);
  const mk = (txt, key) => {
    const l = plEl("label", "pl-lab pl-chk");
    const ck = plEl("input");
    ck.type = "checkbox";
    ck.checked = !!s[key];
    ck.onchange = () => plSetSave({ [key]: ck.checked });
    l.append(ck, plEl("span", null, txt));
    body.append(l);
  };
  mk("どうしても正確に振る（1億個を超えても。とても時間がかかります）", "hardExact");
  mk("増減のたびに「:HP-3」をコピーする（ココフォリアに貼る用）", "autoCopy");
  body.append(plEl("p", "pl-hint", "1億個までは小分けで正確に振り、進み具合と中止ボタンを出します。近似で振った結果には「近似」と出ます。"));
  body.append(
    plBtn("← 戻る", "pl-chip", () => {
      playPanel = "main";
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
  );
}
function plFavAdd() {
  const v = plId("plCmd").value.trim();
  if (!v) {
    toast("下の欄に式を書いてから押してください");
    return;
  }
  const f = plGet(PL_FAV, []) || [];
  if (f.includes(v)) {
    toast("もう登録されています");
    return;
  }
  f.push(v);
  plPut(PL_FAV, f.slice(-30));
  renderPlayPal(plRec(), plCalc(plRec()));
  toast("お気に入りに入れました");
}
function plPalStat(body, c, k) {
  const bases = plBases(k);
  const main = ["HP", "MP", "SAN"].filter((n) => bases[n] != null);
  if (bases[playSel] == null) playSel = main[0] || Object.keys(bases)[0] || "HP";
  const sel = plEl("div", "pl-row");
  main.forEach((n) => {
    const cur = plCur(c, k, n);
    const b = plBtn(n + " " + (cur == null ? "—" : cur), "pl-chip" + (playSel === n ? " on" : ""), () => {
      playSel = n;
      renderPlayHead(c, k);
      renderPlayPal(c, k);
    });
    sel.append(b);
  });
  body.append(sel);
  const others = Object.keys(bases).filter((n) => !main.includes(n));
  if (others.length) {
    const d = plEl("details", "pl-det");
    if (!main.includes(playSel)) d.open = true;
    d.append(plEl("summary", null, "ほかのステータス（" + (main.includes(playSel) ? "幸運・POW・追加ステータスなど" : playSel) + "）"));
    const r = plEl("div", "pl-chips");
    others.slice(0, 40).forEach((n) => {
      const cur = plCur(c, k, n);
      r.append(
        plBtn(n + " " + cur, "pl-chip sm" + (playSel === n ? " on" : ""), () => {
          playSel = n;
          renderPlayHead(c, k);
          renderPlayPal(c, k);
        }),
      );
    });
    d.append(r);
    body.append(d);
  }
  const amts = ["1", "2", "3", "4", "5", "1d3", "1d6", "2d6"];
  [
    ["−", "-"],
    ["＋", "+"],
  ].forEach(([lab, sg]) => {
    const r = plEl("div", "pl-row");
    r.append(plEl("span", "pl-sg " + (sg === "-" ? "m" : "p"), lab));
    amts.forEach((a) => r.append(plChip(a, ":" + playSel + sg + a)));
    body.append(r);
  });
  const t = plEl("div", "pl-row");
  t.append(
    plBtn("↶ 取り消し", "pl-chip", () => plExec("undo")),
    plChip("SANチェック", "SANC 1/1d6"),
    plChip("値を決める", ":" + playSel + "=", "", (":" + playSel + "=").length),
  );
  body.append(t);
  const p = plData(c);
  const day = p.san.start != null ? p.san.lost : 0;
  body.append(plEl("p", "pl-hint", "書き方：:HP-3 ナイフ　/　:SAN-1d6　/　:幸運=5　（理由は後ろに）　/　SANC 1/1d6\n今日のSAN減少：" + day + (p.san.start != null ? "（開始時SAN " + p.san.start + "）" : "")));
  const r2 = plEl("div", "pl-row");
  r2.append(
    plBtn("1日の区切り", "pl-chip sm", () => {
      p.san = { start: null, lost: 0 };
      plSave();
      renderPlayPal(c, k);
      toast("1日の区切りにしました");
    }),
  );
  body.append(r2);
}
function plPalTbl(body, c, k) {
  const tbls = plTables();
  const r = plEl("div", "pl-chips");
  tbls.forEach((t) => {
    const b = plChip(t.name || "（名前なし）", "表 " + t.name);
    r.append(b);
  });
  if (!tbls.length) r.append(plEl("span", "pl-hint", "表がありません。「編集」で追加できます"));
  body.append(r);
  body.append(
    plBtn("編集・追加", "pl-chip", () => {
      playPanel = "edit";
      renderPlayPal(c, k);
    }),
  );
  body.append(plEl("p", "pl-hint", "表の名前を押すと書き込み欄に「表 名前」が入ります。もう1回押すと振ります。発狂表などは、自分で登録して使います。"));
}
function plPalTblEdit(body, c, k) {
  const tbls = plTables();
  body.append(
    plBtn("← 戻る", "pl-chip", () => {
      playPanel = "main";
      renderPlayPal(c, k);
    }),
  );
  body.append(plEl("p", "pl-hint", "1行が1項目です。項目に {1d10} と書くと、振った数が入ります（持続ラウンドなどに）。"));
  tbls.forEach((t, i) => {
    const d = plEl("details", "pl-card");
    if (t.open) d.open = true;
    d.ontoggle = () => {
      t.open = d.open;
      plPut(PL_TBL, tbls);
    };
    const sm = plEl("summary");
    sm.append(plEl("b", null, t.name || "（名前なし）"), plEl("small", null, " " + t.rows.length + "項目"));
    d.append(sm);
    const nm = plEl("input");
    nm.value = t.name || "";
    nm.placeholder = "表の名前";
    nm.setAttribute("aria-label", "表の名前");
    const ta = plEl("textarea");
    ta.value = t.rows.join("\n");
    ta.rows = 6;
    ta.placeholder = "1行に1項目\n例：恐怖症：{1d10}ラウンド逃げ出す";
    ta.setAttribute("aria-label", "表の項目");
    const sv = plBtn("保存", "pl-chip", () => {
      t.name = nm.value.trim() || "（名前なし）";
      t.rows = ta.value
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      plPut(PL_TBL, tbls);
      renderPlayPal(plRec(), plCalc(plRec()));
      toast("保存しました");
    });
    const del = plBtn("この表を消す", "pl-chip pl-danger", async () => {
      if (!(await askDialog({ title: "表を消す", desc: "「" + (t.name || "") + "」を消しますか？", okText: "消す", danger: true }))) return;
      tbls.splice(i, 1);
      plPut(PL_TBL, tbls);
      renderPlayPal(plRec(), plCalc(plRec()));
    });
    const r2 = plEl("div", "pl-row r");
    r2.append(del, sv);
    d.append(nm, ta, r2);
    body.append(d);
  });
  body.append(
    plBtn("＋ 表を追加", "pl-chip", () => {
      tbls.push({ id: "t" + Date.now(), name: "新しい表", rows: [], open: true });
      plPut(PL_TBL, tbls);
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
  );
}
function plPalLog(body, c, k) {
  const p = plData(c);
  const f = plEl("div", "pl-row");
  [
    ["all", "すべて"],
    ["stat", "増減"],
    ["roll", "ロール"],
    ["tbl", "表"],
  ].forEach(([v, t]) =>
    f.append(
      plBtn(t, "pl-chip" + (playLogFilter === v ? " on" : ""), () => {
        playLogFilter = v;
        renderPlayPal(c, k);
        renderPlayLog(c);
        plScrollEnd();
      }),
    ),
  );
  body.append(f);
  body.append(plSec("成長の候補（判定に成功した技能）"));
  const g = plEl("div", "pl-chips");
  p.grow.forEach((n, i) =>
    g.append(
      plBtn(n + " ×", "pl-chip sm", () => {
        p.grow.splice(i, 1);
        plSave();
        renderPlayPal(c, k);
      }),
    ),
  );
  if (!p.grow.length) g.append(plEl("span", "pl-hint", "技能の判定に成功すると、ここに溜まります（チャパレの技能ボタンか {技能名} で判定したとき）"));
  body.append(g);
  const sendRow = plEl("div", "pl-row r");
  sendRow.append(plBtn("成長記録に送る", "primary pl-send", () => plSendGrowth()));
  body.append(sendRow);
  const r = plEl("div", "pl-row r");
  r.append(
    plBtn("全部コピー", "pl-chip", () => {
      const t = p.log.map((e) => plHM(e.t) + " " + (e.k === "stat" ? e.n + " " + e.from + "→" + e.to + (e.why ? " " + e.why : "") : (e.in ? e.in + " " : "") + (e.text || ""))).join("\n");
      plCopy(t, "ログ全体をコピーしました");
    }),
    plBtn("ログを消す", "pl-chip pl-danger", async () => {
      if (!(await askDialog({ title: "ログを消す", desc: "このキャラクターのプレイログを全部消します。現在のHP/MP/SANと成長の候補はそのままです。", okText: "消す", danger: true }))) return;
      p.log = [];
      plSave();
      renderPlayLog(plRec());
    }),
  );
  body.append(r);
}
// 成長記録へ：成功した技能（候補）と、ステータスの増減の合計を、「未反映」の下書きとして成長記録に入れる
function plSendGrowthEntry(c, scenario) {
  const p = plData(c);
  const f = c.form;
  if (!Array.isArray(f.growthLog)) f.growthLog = [];
  const growth = p.grow.map((n) => ({ skill: n, amount: "1d10" }));
  const since = p.sent || "";
  const net = {};
  p.log.forEach((e) => {
    if (e.k === "stat" && String(e.t) > since) net[e.n] = (net[e.n] || 0) + e.d;
  });
  Object.keys(net).forEach((n) => {
    if (net[n] !== 0) growth.push({ skill: n, amount: (net[n] > 0 ? "+" : "") + net[n] });
  });
  if (!growth.length) return 0;
  const d = new Date();
  const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  f.growthLog.push({
    id: "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    date,
    scenario,
    memo: "プレイ画面から。技能の成長は、成長ロール（1d100が技能値より大きいとき）に成功した行だけ残してください。",
    growth,
    gains: [],
    applied: false,
  });
  p.grow = [];
  p.sent = new Date().toISOString();
  p.san = { start: null, lost: 0 };
  c.updatedAt = new Date().toISOString();
  plSave();
  return growth.length;
}
async function plSendGrowth() {
  const c = plRec();
  const p = plData(c);
  const hasStat = p.log.some((e) => e.k === "stat" && String(e.t) > (p.sent || ""));
  if (!p.grow.length && !hasStat) {
    toast("送るものがありません（成功した技能も、増減もまだありません）");
    return;
  }
  const name = await askDialog({
    title: "成長記録に送る",
    desc: "成功した技能 " + p.grow.length + " 件と、ステータスの増減の合計を、成長記録に「未反映」で入れます。技能は成長ロールをして、成功したものだけ残してから反映してください。",
    value: "",
    okText: "送る",
  });
  if (name === null) return;
  const n = plSendGrowthEntry(c, name.trim() || "（シナリオ名なし）");
  plRender();
  toast(n + "行を成長記録に入れました。ホームの「成長」から反映できます");
}
