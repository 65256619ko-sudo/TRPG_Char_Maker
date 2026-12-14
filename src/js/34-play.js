// ===== プレイ画面（ホームのカード／閲覧画面から入る）：ダイス・HP/MP/SANの増減・SANチェック・ログ・ランダム表 =====
// 注意：このファイルは起動処理より後ろに置かれる。トップレベルの const / let は使わない（var を使う）。
var playId = null; // いま開いているキャラクターのid
var playFrom = "home"; // 戻り先："home" / "viewer"
var playTab = "dice";
var playSel = "HP"; // 増減の対象
var playMod = null; // 技能判定の補正：null / {t:"add",v:-10} / {t:"half"}
var playBusy = null; // 振っている間の AbortController
var playBuilt = false;
var playLogFilter = "all";
var playFavEdit = false;
var playSkillQ = "";
var PL_FAV = "trpg_play_favs_v1",
  PL_TBL = "trpg_play_tables_v1",
  PL_SET = "trpg_play_set_v1";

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
  return p;
}
function plCalc(c) {
  try {
    return viewerCompute(c.form);
  } catch (e) {
    return null;
  }
}
function plMax(k, n) {
  const d = k && k.derived.find((x) => x.name === n);
  return d && /^-?\d+$/.test(d.value) ? Number(d.value) : null;
}
function plCur(c, k, n) {
  const p = plData(c);
  return p.cur[n] != null ? p.cur[n] : plMax(k, n);
}
function plCtx(c, k) {
  const ctx = Object.assign({}, k ? k.ctx : {});
  if (k)
    k.skills.forEach((r) => {
      if (r.val != null && ctx[r.name] == null) ctx[r.name] = r.val;
    });
  ["HP", "MP", "SAN"].forEach((n) => {
    const v = plCur(c, k, n);
    if (v != null) ctx[n] = v;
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
  plRender();
  window.scrollTo(0, 0);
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
  buildPlayDice();
  buildPlayStat();
  buildPlayLog();
  buildPlayTables();
  plId("playBack").onclick = playClose;
  document.querySelectorAll("#playBar [data-pane]").forEach((b) => {
    b.onclick = () => {
      playTab = b.dataset.pane;
      plRender();
      window.scrollTo(0, 0);
    };
  });
}
function plRender() {
  const c = plRec();
  if (!c) return;
  const k = plCalc(c);
  document.querySelectorAll("#playBar [data-pane]").forEach((b) => b.classList.toggle("on", b.dataset.pane === playTab));
  ["dice", "stat", "log", "tbl"].forEach((n) => plId("playPane-" + n).classList.toggle("hidden", n !== playTab));
  renderPlayHead(c, k);
  if (playTab === "dice") renderPlayDice(c, k);
  else if (playTab === "stat") renderPlayStat(c, k);
  else if (playTab === "log") renderPlayLog(c);
  else renderPlayTables(c, k);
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
    const v = plEl("b", "pl-tv" + (cur != null && cur <= 0 ? " warn" : ""), cur == null ? "—" : String(cur));
    t.append(v);
    t.append(plEl("small", null, max == null ? "" : n === "SAN" ? "初期 " + max : "最大 " + max));
    t.onclick = () => {
      playSel = n;
      playTab = "stat";
      plRender();
    };
    row.append(t);
  });
  box.append(row);
}

// ---------- ダイス ----------
function buildPlayDice() {
  const p = plId("playPane-dice");
  p.innerHTML = "";
  const res = plEl("div", "pl-res empty");
  res.id = "playResult";
  res.setAttribute("aria-live", "polite");
  res.textContent = "ここに結果が出ます";
  p.append(res);
  const top = plEl("div", "pl-row");
  const mode = plBtn("", "pl-chip pl-mode", () => {
    rollMode = rollMode === "CCB" ? "CC" : "CCB";
    try {
      localStorage.setItem("trpgCharmakerRollMode_v1", rollMode);
    } catch (e) {}
    updateRollModeButton();
    plRender();
  });
  mode.id = "plMode";
  top.append(mode, plEl("span", "pl-hint", "技能を押すとすぐ判定します"));
  const mods = plEl("div", "pl-mods");
  mods.id = "plMods";
  p.append(top, mods);
  const q = plEl("input", "pl-q");
  q.id = "plSkillQ";
  q.type = "search";
  q.placeholder = "技能を探す";
  q.setAttribute("aria-label", "技能を探す");
  q.autocomplete = "off";
  q.oninput = () => {
    playSkillQ = q.value;
    renderPlaySkills(plRec(), plCalc(plRec()));
  };
  const sk = plEl("div", "pl-skills");
  sk.id = "plSkills";
  p.append(q, sk);

  const fm = plEl("div", "pl-card");
  fm.append(plEl("h3", null, "式で振る"));
  const row = plEl("div", "pl-fm");
  const inp = plEl("input");
  inp.id = "plFormula";
  inp.value = "1d100";
  inp.autocomplete = "off";
  inp.autocapitalize = "off";
  inp.spellcheck = false;
  inp.setAttribute("aria-label", "ダイスの式");
  inp.setAttribute("enterkeyhint", "go");
  inp.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      plRollFormula();
    }
  };
  const star = plBtn("★", "pl-star", () => plFavAdd());
  star.title = "この式をお気に入りに入れる";
  star.setAttribute("aria-label", "お気に入りに入れる");
  const go = plBtn("振る", "primary pl-go", () => plRollFormula());
  go.id = "plGo";
  row.append(inp, star, go);
  fm.append(row);
  fm.append(plEl("p", "pl-hint", "例：2d6+3　/　{POW}*5　/　3#1d100<=60　/　CCB<=70　/　1d6+DB"));
  const favs = plEl("div", "pl-favs");
  favs.id = "plFavs";
  fm.append(favs);
  p.append(fm);

  const op = plEl("div", "pl-card");
  op.append(plEl("h3", null, "対抗ロール（抵抗表）"));
  const r2 = plEl("div", "pl-op");
  const a = plEl("input");
  a.id = "plOpA";
  a.placeholder = "能動（例：STR）";
  a.setAttribute("list", "plNames");
  a.setAttribute("aria-label", "能動側の値");
  const vs = plEl("span", "pl-vs", "対");
  const b = plEl("input");
  b.id = "plOpB";
  b.placeholder = "受動（例：12）";
  b.setAttribute("list", "plNames");
  b.setAttribute("aria-label", "受動側の値");
  [a, b].forEach((x) => {
    x.autocomplete = "off";
    x.autocapitalize = "off";
    x.spellcheck = false;
  });
  const og = plBtn("対抗で振る", "primary", () => plRollOpposed());
  r2.append(a, vs, b, og);
  op.append(r2);
  op.append(plEl("p", "pl-hint", "成功率＝50＋5×(能動−受動)％。数字でも、STR などの名前でも書けます。"));
  const dl = plEl("datalist");
  dl.id = "plNames";
  op.append(dl);
  p.append(op);

  const st = plEl("details", "pl-card pl-set");
  st.append(plEl("summary", null, "ダイスの設定"));
  const s = plSet();
  const l1 = plEl("label");
  l1.append(plEl("span", null, "近似にする個数（これを超えたら近似で振る）"));
  const sel = plEl("select");
  sel.id = "plApprox";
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
  const l2 = plEl("label", "pl-chk");
  const ck = plEl("input");
  ck.type = "checkbox";
  ck.id = "plHard";
  ck.checked = s.hardExact;
  ck.onchange = () => plSetSave({ hardExact: ck.checked });
  l2.append(ck, plEl("span", null, "どうしても正確に振る（1億個を超えても。とても時間がかかります）"));
  st.append(l1, l2);
  st.append(plEl("p", "pl-hint", "1億個までは小分けで正確に振り、進み具合を出します。近似で振った結果には「(近似)」と出ます。"));
  p.append(st);
}
function renderPlayDice(c, k) {
  const m = plId("plMode");
  m.textContent = "判定：" + rollMode + (rollMode === "CCB" ? "（6版）" : "（7版）");
  const mods = plId("plMods");
  mods.innerHTML = "";
  mods.append(plEl("span", "pl-hint", "補正"));
  [
    ["−20", { t: "add", v: -20 }],
    ["−10", { t: "add", v: -10 }],
    ["−5", { t: "add", v: -5 }],
    ["＋5", { t: "add", v: 5 }],
    ["＋10", { t: "add", v: 10 }],
    ["＋20", { t: "add", v: 20 }],
    ["半分", { t: "half" }],
  ].forEach(([lab, v]) => {
    const on = playMod && playMod.t === v.t && playMod.v === v.v;
    const b = plBtn(lab, "pl-chip" + (on ? " on" : ""), () => {
      playMod = on ? null : v;
      renderPlayDice(plRec(), plCalc(plRec()));
    });
    b.setAttribute("aria-pressed", String(!!on));
    mods.append(b);
  });
  renderPlaySkills(c, k);
  renderPlayFavs();
  const dl = plId("plNames");
  dl.innerHTML = "";
  Object.keys(plCtx(c, k))
    .slice(0, 80)
    .forEach((n) => {
      const o = document.createElement("option");
      o.value = n;
      dl.append(o);
    });
}
function plTarget(val) {
  if (!playMod) return val;
  return playMod.t === "half" ? Math.floor(val / 2) : val + playMod.v;
}
function renderPlaySkills(c, k) {
  const box = plId("plSkills");
  box.innerHTML = "";
  const q = playSkillQ.trim().toLowerCase();
  const rows = (k ? k.skills : []).filter((r) => r.val != null && (!q || r.name.toLowerCase().includes(q)));
  if (!rows.length) {
    box.append(plEl("span", "pl-hint", q ? "見つかりません" : "判定できる技能がありません（技能欄に数値を入れてください）"));
    return;
  }
  rows.forEach((r) => {
    const t = plTarget(r.val);
    const b = plBtn("", "pl-skill", () => plRollSkill(r.name, r.val));
    b.append(plEl("span", null, r.name), plEl("b", null, String(t)));
    box.append(b);
  });
}
function plRollSkill(name, val) {
  const t = plTarget(val);
  const mod = playMod ? (playMod.t === "half" ? " 半分" : " 補正" + (playMod.v > 0 ? "＋" : "−") + Math.abs(playMod.v)) : "";
  plRoll(rollMode + "<=" + t, name + "（" + t + "）" + mod);
}
function plRollFormula() {
  const v = plId("plFormula").value.trim();
  if (!v) return;
  plRoll(v, v);
}
function plRollOpposed() {
  const a = plId("plOpA").value.trim(),
    b = plId("plOpB").value.trim();
  if (!a || !b) {
    plShowError("能動と受動の両方を入れてください（例：STR と 12）");
    return;
  }
  plRoll("RES((" + a + ")-(" + b + "))", "対抗：" + a + " 対 " + b);
}
// 実行：見積もり → （必要なら警告）→ 小分けで振る → 結果表示とログ
async function plRoll(cmd, label) {
  if (playBusy) return;
  const c = plRec(),
    k = plCalc(c),
    S = plSet();
  const base = { ctx: plCtx(c, k), approxAt: S.approxAt, hardExact: S.hardExact };
  try {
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
          "。\n画面をつけたまま、このアプリを開いたままにしてください。近似で振りたいときは、やめて設定の「どうしても正確に」を外してください。",
        okText: "それでも正確に振る",
        cancelText: "やめる",
        danger: sec > 3600,
      });
      if (!ok) return;
    }
  } catch (e) {
    plShowError(e.message);
    return;
  }
  const ac = new AbortController();
  playBusy = ac;
  plId("plGo").disabled = true;
  const prog = plProgress(ac);
  try {
    const res = await DiceEngine.run(
      cmd,
      Object.assign({}, base, {
        signal: ac.signal,
        onProgress: (p) => prog.set(p.done, p.total),
      }),
    );
    prog.remove();
    plShowResult(res, label);
    const r0 = res.rows[0];
    plPush(c, {
      k: "roll",
      in: label,
      text: res.bcdice,
      rank: res.rows.length === 1 && r0.judge ? r0.judge.rank : null,
      flash: res.rows.length === 1 && r0.judge ? r0.judge.flash : null,
      approx: res.approx,
    });
  } catch (e) {
    prog.remove();
    if (e && e.name === "Cancelled") plShowNote("中止しました");
    else plShowError(e.message || String(e));
  } finally {
    playBusy = null;
    const g = plId("plGo");
    if (g) g.disabled = false;
  }
}
function plProgress(ac) {
  const box = plId("playResult");
  box.className = "pl-res run";
  box.innerHTML = "";
  box.append(plEl("div", "pl-run-t", "振っています…"));
  const bar = plEl("div", "pl-bar"),
    fill = plEl("i");
  bar.append(fill);
  const txt = plEl("div", "pl-run-n", "");
  const cancel = plBtn("中止", "pl-cancel", () => ac.abort());
  box.append(bar, txt, cancel, plEl("p", "pl-hint", "画面をつけたままにしてください"));
  plSeeResult();
  return {
    set(d, t) {
      fill.style.width = Math.min(100, (d / t) * 100) + "%";
      txt.textContent = d.toLocaleString() + " / " + t.toLocaleString() + " 個";
    },
    remove() {},
  };
}
function plSeeResult() {
  try {
    plId("playResult").scrollIntoView({ block: "nearest" });
  } catch (e) {}
}
function plShowError(msg) {
  const box = plId("playResult");
  box.className = "pl-res err";
  box.innerHTML = "";
  box.append(plEl("div", "pl-err", msg));
  plSeeResult();
}
function plShowNote(msg) {
  const box = plId("playResult");
  box.className = "pl-res empty";
  box.textContent = msg;
}
function plShowResult(res, label) {
  const box = plId("playResult");
  box.innerHTML = "";
  box.className = "pl-res";
  void box.offsetWidth;
  const r0 = res.rows[0];
  const single = res.rows.length === 1;
  box.append(plEl("div", "pl-res-l", label));
  if (single && r0.judge) {
    const j = r0.judge;
    box.classList.add(j.ok ? "ok" : "ng");
    if (j.rank === "critical" || j.rank === "extreme") box.classList.add("fx-crit");
    if (j.rank === "fumble") box.classList.add("fx-fumble");
    if (j.flash === "one") box.classList.add("fx-one");
    if (j.flash === "hundred") box.classList.add("fx-hundred");
    if (r0.roll != null) box.append(plEl("div", "pl-big", String(r0.roll)));
    else box.append(plEl("div", "pl-big", DiceEngine.fmtBig(r0.total, 24)));
    const badge = plEl("div", "pl-badge", j.label);
    box.append(badge);
    if (j.flash === "one") box.append(plEl("div", "pl-flash", "★ 1 ★  ぴったり最高の出目！"));
    if (j.flash === "hundred") box.append(plEl("div", "pl-flash", "✖ 100 ✖  最悪の出目…"));
    if (j.flash) {
      try {
        if (navigator.vibrate) navigator.vibrate(j.flash === "one" ? [40, 40, 80] : [160]);
      } catch (e) {}
    }
  } else if (single) {
    box.append(plEl("div", "pl-big", DiceEngine.fmtBig(r0.total, 24)));
  } else if (res.summary) {
    const s = res.summary;
    box.append(plEl("div", "pl-big", DiceEngine.fmtBig(s.sum, 24)));
    box.append(plEl("div", "pl-badge", "合計　最大 " + DiceEngine.fmtBig(s.max, 12) + " / 最小 " + DiceEngine.fmtBig(s.min, 12) + (s.ok != null ? " / 成功 " + s.ok + "回" : "")));
  }
  if (res.approx) box.append(plEl("div", "pl-approx", "近似で振りました（個数が多いため）"));
  let t = res.bcdice;
  if (t.length > 1500) t = t.slice(0, 1500) + "…（全" + t.length + "文字。コピーで全文）";
  box.append(plEl("pre", "pl-pre", t));
  const row = plEl("div", "pl-row r");
  const full = (label && !/^[0-9A-Za-z{(#<=+\-*/^ ]+$/.test(label) ? label + "\n" : "") + res.bcdice;
  row.append(plBtn("コピー", "pl-chip", () => plCopy(full, "結果をコピーしました（ココフォリアに貼れます）")));
  box.append(row);
  plSeeResult();
}
// お気に入り
function renderPlayFavs() {
  const box = plId("plFavs");
  box.innerHTML = "";
  const f = plGet(PL_FAV, []) || [];
  f.forEach((s, i) => {
    const w = plEl("span", "pl-fav");
    w.append(
      plBtn(s, "pl-chip", () => {
        plId("plFormula").value = s;
        plRoll(s, s);
      }),
    );
    if (playFavEdit)
      w.append(
        plBtn("×", "pl-x", () => {
          f.splice(i, 1);
          plPut(PL_FAV, f);
          renderPlayFavs();
        }),
      );
    box.append(w);
  });
  if (f.length) {
    const e = plBtn(playFavEdit ? "整理を終える" : "★整理", "pl-chip pl-ghost", () => {
      playFavEdit = !playFavEdit;
      renderPlayFavs();
    });
    box.append(e);
  } else box.append(plEl("span", "pl-hint", "よく使う式は ★ で登録できます"));
}
function plFavAdd() {
  const v = plId("plFormula").value.trim();
  if (!v) return;
  const f = plGet(PL_FAV, []) || [];
  if (f.includes(v)) {
    toast("もう登録されています");
    return;
  }
  f.push(v);
  plPut(PL_FAV, f.slice(-30));
  renderPlayFavs();
  toast("お気に入りに入れました");
}

// ---------- 増減・SANチェック ----------
function buildPlayStat() {
  const p = plId("playPane-stat");
  p.innerHTML = "";
  const c1 = plEl("div", "pl-card");
  c1.id = "plStatCard";
  p.append(c1);
  const c2 = plEl("div", "pl-card");
  c2.id = "plSanCard";
  p.append(c2);
}
function renderPlayStat(c, k) {
  const p = plData(c);
  const card = plId("plStatCard");
  card.innerHTML = "";
  card.append(plEl("h3", null, "増減（1回ごとにログへ）"));
  const sel = plEl("div", "pl-row");
  ["HP", "MP", "SAN"].forEach((n) => {
    const cur = plCur(c, k, n);
    const b = plBtn(n + " " + (cur == null ? "—" : cur), "pl-chip big" + (playSel === n ? " on" : ""), () => {
      playSel = n;
      plRender();
    });
    b.setAttribute("aria-pressed", String(playSel === n));
    sel.append(b);
  });
  card.append(sel);
  const amt = plEl("input");
  amt.id = "plAmt";
  amt.placeholder = "量（例：3　/　1d6　/　2d6+1）";
  amt.autocomplete = "off";
  amt.setAttribute("inputmode", "text");
  amt.setAttribute("aria-label", "増減する量");
  card.append(amt);
  const q = plEl("div", "pl-row");
  [1, 2, 3, 4, 5, 6, 8, 10].forEach((n) =>
    q.append(
      plBtn(String(n), "pl-chip", () => {
        amt.value = String(n);
      }),
    ),
  );
  card.append(q);
  const why = plEl("input");
  why.id = "plWhy";
  why.placeholder = "理由（任意：ナイフで切られた 等）";
  why.autocomplete = "off";
  why.setAttribute("aria-label", "理由");
  card.append(why);
  const row = plEl("div", "pl-row r");
  const undo = plBtn("↶ 取り消し", "pl-chip", () => plUndoStat());
  const ac = plEl("label", "pl-chip pl-chk2");
  const ack = plEl("input");
  ack.type = "checkbox";
  ack.checked = plSet().autoCopy;
  ack.onchange = () => plSetSave({ autoCopy: ack.checked });
  ac.append(ack, plEl("span", null, "ココフォリア用にコピー"));
  const dec = plBtn("− 減らす", "pl-dec", () => plChange(-1));
  const inc = plBtn("＋ 増やす", "primary pl-inc", () => plChange(1));
  row.append(undo, ac, dec, inc);
  card.append(row);
  card.append(plEl("p", "pl-hint", "コピーをオンにすると、押すたびに「:HP-3」のような文がコピーされます。ココフォリアのチャットに貼ると、そちらのステータスも変わります。"));
  const setr = plEl("div", "pl-row");
  const cv = plEl("input", "pl-small");
  cv.id = "plSet";
  cv.type = "number";
  cv.inputMode = "numeric";
  cv.placeholder = "現在値";
  cv.setAttribute("aria-label", "現在値を直接決める");
  setr.append(plEl("span", "pl-hint", playSel + "の現在値を"), cv, plBtn("にそろえる", "pl-chip", () => plSetValue()));
  card.append(setr);

  const san = plId("plSanCard");
  san.innerHTML = "";
  san.append(plEl("h3", null, "SANチェック"));
  const sr = plEl("div", "pl-row");
  const si = plEl("input");
  si.id = "plSan";
  si.placeholder = "成功/失敗（例：1/1d6）";
  si.autocomplete = "off";
  si.setAttribute("aria-label", "SANチェックの減少（成功/失敗）");
  const sg = plBtn("SANチェック", "primary", () => plSanCheck());
  si.style.flex = "1 1 100%";
  sg.style.marginLeft = "auto";
  sr.append(si, sg);
  san.append(sr);
  const day = p.san.start != null ? p.san.lost : 0;
  const lim = p.san.start != null ? Math.floor(p.san.start / 5) : null;
  san.append(plEl("p", "pl-hint", "今日のSAN減少：" + day + (lim != null ? "（開始時SAN " + p.san.start + "。1日で " + lim + " 以上減ると不定の狂気の目安）" : "")));
  const dr = plEl("div", "pl-row");
  dr.append(plBtn("1日の区切り（リセット）", "pl-chip", () => plDayReset()));
  san.append(dr);
  const info = plEl("div", "pl-notice hidden");
  info.id = "plSanInfo";
  san.append(info);
}
function plStatCopyText(n, d) {
  return ":" + n + (d >= 0 ? "+" : "") + d;
}
// 値を変える。coreです。
function plApply(c, k, n, d, why) {
  const p = plData(c);
  const from = plCur(c, k, n);
  if (from == null) {
    toast(n + "の値が分かりません（能力値から計算できません）");
    return null;
  }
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
  if (to <= 0) toast(n + " が " + to + " になりました");
  else if (n !== "SAN" && mx != null && to > mx) toast(n + " が最大値（" + mx + "）を超えています");
  else if (n === "SAN" && to > 99) toast("SANが99を超えています");
  if (plSet().autoCopy) plCopy(plStatCopyText(n, d), plStatCopyText(n, d) + " をコピーしました");
  return { from, to };
}
async function plChange(sign) {
  const c = plRec(),
    k = plCalc(c);
  const raw = plId("plAmt").value.trim();
  if (!raw) {
    toast("量を入れてください（例：3 や 1d6）");
    plId("plAmt").focus();
    return;
  }
  let amount,
    note = "";
  try {
    if (/^\d+$/.test(raw)) amount = Number(raw);
    else {
      const r = await DiceEngine.run(raw, { ctx: plCtx(c, k) });
      amount = Number(r.rows[0].total);
      if (!Number.isSafeInteger(amount)) throw Error("値が大きすぎます");
      note = raw + "＝" + amount;
    }
  } catch (e) {
    toast(e.message || "量を計算できません");
    return;
  }
  const why = plId("plWhy").value.trim();
  const r = plApply(c, k, playSel, sign * amount, [why, note].filter(Boolean).join(" "));
  if (!r) return;
  plId("plAmt").value = "";
  plId("plWhy").value = "";
  plRender();
  toast(playSel + " " + r.from + " → " + r.to + (note ? "（" + note + "）" : ""));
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
    toast(e.n + " を " + e.from + " に戻しました");
    return;
  }
  toast("取り消せる増減がありません");
}
function plSetValue() {
  const c = plRec(),
    k = plCalc(c);
  const v = plId("plSet").value;
  if (v === "" || !Number.isFinite(Number(v))) {
    toast("数値を入れてください");
    return;
  }
  const to = Math.trunc(Number(v)),
    from = plCur(c, k, playSel);
  plData(c).cur[playSel] = to;
  plPush(c, { k: "stat", n: playSel, d: to - (from == null ? to : from), from: from == null ? to : from, to, why: "現在値をそろえた" });
  plRender();
}
function plDayReset() {
  const c = plRec();
  const p = plData(c);
  p.san = { start: null, lost: 0 };
  plSave();
  plRender();
  toast("1日の区切りにしました");
}
async function plSanCheck() {
  const c = plRec(),
    k = plCalc(c),
    p = plData(c);
  const raw = plId("plSan").value.trim();
  const m = raw.normalize("NFKC").match(/^(.+?)\s*\/\s*(.+)$/);
  if (!m) {
    toast("「成功/失敗」の形で入れてください（例：1/1d6）");
    plId("plSan").focus();
    return;
  }
  const cur = plCur(c, k, "SAN");
  if (cur == null) {
    toast("SANの値が分かりません");
    return;
  }
  try {
    const ctx = plCtx(c, k);
    const chk = await DiceEngine.run(rollMode + "<=" + cur, { ctx });
    const row = chk.rows[0];
    const ok = row.judge.ok;
    const loss = await DiceEngine.run(ok ? m[1] : m[2], { ctx });
    const amount = Number(loss.rows[0].total);
    const why = "SANチェック " + raw + "（" + row.roll + "/" + cur + " " + row.judge.label + "→" + (ok ? m[1] : m[2]) + "＝" + amount + "）";
    plPush(c, { k: "roll", in: "SANチェック（" + cur + "）", text: chk.bcdice, rank: row.judge.rank, flash: row.judge.flash });
    const r = plApply(c, k, "SAN", -amount, why);
    if (!r) return;
    plRender();
    const msgs = [];
    msgs.push("出目 " + row.roll + "（SAN " + cur + "）＞ " + row.judge.label + "。SAN " + r.from + " → " + r.to + "（−" + amount + "）");
    if (amount >= 5) msgs.push("1回で5以上減りました。アイデアロールに成功すると一時的狂気です。");
    const lim = Math.floor(p.san.start / 5);
    if (p.san.lost >= lim) msgs.push("今日の減少が " + p.san.lost + "（開始時SANの1/5＝" + lim + " 以上）。不定の狂気の目安です。");
    if (r.to <= 0) msgs.push("SANが0以下です。");
    const info = plId("plSanInfo");
    info.classList.remove("hidden");
    info.innerHTML = "";
    msgs.forEach((t) => info.append(plEl("div", null, t)));
    plId("plSan").value = raw;
  } catch (e) {
    toast(e.message || "SANチェックに失敗しました");
  }
}

// ---------- ログ ----------
function buildPlayLog() {
  plId("playPane-log").innerHTML = "";
}
function renderPlayLog(c) {
  const p = plData(c);
  const box = plId("playPane-log");
  box.innerHTML = "";
  const top = plEl("div", "pl-row");
  [
    ["all", "すべて"],
    ["stat", "増減"],
    ["roll", "ロール"],
    ["tbl", "表"],
  ].forEach(([v, t]) => {
    const b = plBtn(t, "pl-chip" + (playLogFilter === v ? " on" : ""), () => {
      playLogFilter = v;
      renderPlayLog(plRec());
    });
    top.append(b);
  });
  box.append(top);
  const list = plEl("div", "pl-log");
  const items = p.log.filter((e) => playLogFilter === "all" || e.k === playLogFilter).slice().reverse();
  if (!items.length) list.append(plEl("p", "pl-hint", "まだログがありません。ダイスを振ったり、HP/MP/SANを増減したりすると、ここに並びます。"));
  items.slice(0, 200).forEach((e) => {
    const r = plEl("div", "pl-li " + e.k + (e.k === "roll" && e.rank ? " rk-" + e.rank : ""));
    r.append(plEl("span", "pl-lt", plHM(e.t)));
    const body = plEl("div", "pl-lb");
    let copy = "";
    if (e.k === "stat") {
      body.append(plEl("b", null, e.n + " " + e.from + " → " + e.to + "（" + (e.d >= 0 ? "＋" : "−") + Math.abs(e.d) + "）"));
      if (e.why) body.append(plEl("div", "pl-lw", e.why));
      copy = plStatCopyText(e.n, e.d);
    } else if (e.k === "roll") {
      body.append(plEl("b", null, e.in || ""));
      body.append(plEl("div", "pl-lw", e.text || ""));
      copy = e.text || "";
    } else {
      body.append(plEl("b", null, e.in || ""));
      body.append(plEl("div", "pl-lw", e.text || ""));
      copy = e.text || "";
    }
    r.append(body);
    r.append(plBtn("コピー", "pl-chip", () => plCopy(copy, "コピーしました：" + copy.slice(0, 30))));
    list.append(r);
  });
  box.append(list);
  const row = plEl("div", "pl-row r");
  row.append(
    plBtn("全部コピー", "pl-chip", () => {
      const t = p.log
        .map((e) => plHM(e.t) + " " + (e.k === "stat" ? e.n + " " + e.from + "→" + e.to + (e.why ? " " + e.why : "") : (e.in ? e.in + " " : "") + (e.text || "")))
        .join("\n");
      plCopy(t, "ログ全体をコピーしました");
    }),
    plBtn("ログを消す", "pl-chip pl-danger", async () => {
      if (!(await askDialog({ title: "ログを消す", desc: "このキャラクターのプレイログを全部消します。現在のHP/MP/SANはそのままです。", okText: "消す", danger: true }))) return;
      p.log = [];
      plSave();
      renderPlayLog(plRec());
    }),
  );
  box.append(row);
}

// ---------- ランダム表（発狂表など。自分で登録して使う） ----------
function plTables() {
  let t = plGet(PL_TBL, null);
  if (!Array.isArray(t)) {
    t = [
      {
        id: "sample",
        name: "例：おみくじ",
        rows: ["大吉：なんでも +10 補正", "中吉：{1d6}点だけ良いことがある", "小吉：まあまあ", "凶：次の判定は −10"],
      },
    ];
    plPut(PL_TBL, t);
  }
  return t;
}
function buildPlayTables() {
  plId("playPane-tbl").innerHTML = "";
}
function renderPlayTables(c, k) {
  const box = plId("playPane-tbl");
  box.innerHTML = "";
  const tbls = plTables();
  box.append(plEl("p", "pl-hint", "発狂表などを、自分で登録して振れます。1行が1項目です。項目に {1d10} と書くと、振った数が入ります（持続ラウンドなどに）。"));
  tbls.forEach((t, i) => {
    const d = plEl("details", "pl-card pl-tbl");
    if (t.open) d.open = true;
    d.ontoggle = () => {
      t.open = d.open;
      plPut(PL_TBL, tbls);
    };
    const sm = plEl("summary");
    sm.append(plEl("b", null, t.name || "（名前なし）"), plEl("small", null, " " + t.rows.length + "項目"));
    d.append(sm);
    const out = plEl("div", "pl-tbl-out");
    const go = plBtn("この表を振る", "primary", async () => {
      if (!t.rows.length) {
        toast("項目がありません");
        return;
      }
      const idx = Math.floor(Math.random() * t.rows.length);
      const txt = await plTableText(t.rows[idx], plCtx(c, k));
      out.textContent = "";
      out.append(plEl("b", null, "［" + (idx + 1) + "/" + t.rows.length + "］ "), document.createTextNode(txt));
      out.classList.add("on");
      plPush(c, { k: "tbl", in: t.name, text: "［" + (idx + 1) + "/" + t.rows.length + "］ " + txt });
    });
    const ed = plEl("div", "pl-tbl-ed");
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
      t.rows = ta.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      plPut(PL_TBL, tbls);
      renderPlayTables(plRec(), plCalc(plRec()));
      toast("保存しました");
    });
    const del = plBtn("この表を消す", "pl-chip pl-danger", async () => {
      if (!(await askDialog({ title: "表を消す", desc: "「" + (t.name || "") + "」を消しますか？", okText: "消す", danger: true }))) return;
      tbls.splice(i, 1);
      plPut(PL_TBL, tbls);
      renderPlayTables(plRec(), plCalc(plRec()));
    });
    const r2 = plEl("div", "pl-row r");
    r2.append(del, sv);
    ed.append(nm, ta, r2);
    d.append(go, out, plEl("div", "pl-sep"), ed);
    box.append(d);
  });
  const add = plBtn("＋ 表を追加", "pl-chip big", () => {
    tbls.push({ id: "t" + Date.now(), name: "新しい表", rows: [], open: true });
    plPut(PL_TBL, tbls);
    renderPlayTables(plRec(), plCalc(plRec()));
  });
  box.append(add);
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
