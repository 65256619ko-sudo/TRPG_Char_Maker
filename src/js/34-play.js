// ===== プレイ画面（ホームのカード／閲覧画面から入る） =====
// 上：名前とHP/MP/SAN（折りたたみ可）、最新の結果（いつも見える）。中：ログ（シナリオごと）。下：予測変換、チャパレ（タブ別・畳める）、書き込み欄、タブ。
// 書き込み欄は何でも書ける：ダイスの式／CCB<={目星}-10／RES(STR-10)／:HP-3 理由／:幸運=5／SANC 1/1d6／表 名前／undo
// チャパレは、1回押すと書き込み欄に入り、同じものをもう1回押すか「送信」で実行する。
// 注意：このファイルは起動処理より後ろに置かれる。トップレベルの const / let は使わない（var を使う）。
var playId = null; // いま開いているキャラクターのid
var playFrom = "home"; // 戻り先："home" / "viewer"
var playTab = "dice"; // 見えているページ："dice"（左）/ "stat"（中）/ "macro"（右）
var playSel = "HP"; // 増減チャパレの対象
var playBusy = null; // 振っている間の AbortController
var playBuilt = false;
var playLogFilter = "all"; // all / stat / roll / tbl
var playFind = ""; // "" / crit / fumble / cf / one / hundred / ok / ng
var playLogQ = "";
var playScAll = false; // true＝全シナリオを並べる
var playFavEdit = false;
var playPanel = "main"; // 右ページ："main" / "edit"（表の編集）
var playQ = "";
var playSheet = false; // 下から引き出すログが開いているか（保存しない）
var playSetOpen = false; // ⚙設定が開いているか
var playPop = null; // ヘッダーの数値を押して出した「±」の対象
var plMc = null; // 動いているマクロ（35-play-macro.js）
var plLast = null; // 直前のロール・増減・表の結果（マクロが読む）
var PL_FAV = "trpg_play_favs_v1",
  PL_TBL = "trpg_play_tables_v1",
  PL_SET = "trpg_play_set_v1",
  PL_USE = "trpg_play_use_v1";
// 技能名の読み（予測変換用。名前だけの対応表）
var PL_YOMI = {
  目星: "めぼし",
  聞き耳: "ききみみ",
  図書館: "としょかん",
  隠れる: "かくれる",
  隠す: "かくす",
  忍び歩き: "しのびあるき",
  応急手当: "おうきゅうてあて",
  医学: "いがく",
  心理学: "しんりがく",
  説得: "せっとく",
  言いくるめ: "いいくるめ",
  信用: "しんよう",
  値切り: "ねぎり",
  変装: "へんそう",
  鍵開け: "かぎあけ",
  機械修理: "きかいしゅうり",
  電気修理: "でんきしゅうり",
  運転: "うんてん",
  操縦: "そうじゅう",
  乗馬: "じょうば",
  水泳: "すいえい",
  跳躍: "ちょうやく",
  登攀: "とうはん",
  投擲: "とうてき",
  回避: "かいひ",
  拳: "こぶし",
  こぶし: "こぶし",
  頭突き: "ずつき",
  組み付き: "くみつき",
  拳銃: "けんじゅう",
  歴史: "れきし",
  考古学: "こうこがく",
  人類学: "じんるいがく",
  博物学: "はくぶつがく",
  地質学: "ちしつがく",
  化学: "かがく",
  生物学: "せいぶつがく",
  物理学: "ぶつりがく",
  天文学: "てんもんがく",
  薬学: "やくがく",
  法律: "ほうりつ",
  経理: "けいり",
  芸術: "げいじゅつ",
  製作: "せいさく",
  写真術: "しゃしんじゅつ",
  精神分析: "せいしんぶんせき",
  電子工学: "でんしこうがく",
  母国語: "ぼこくご",
  外国語: "がいこくご",
  クトゥルフ神話: "くとぅるふしんわ",
  追跡: "ついせき",
  幸運: "こううん",
  知識: "ちしき",
  アイデア: "あいであ",
  耐久力: "たいきゅうりょく",
  装甲: "そうこう",
  正気度: "せいきど",
  魔力: "まりょく",
  ダメージボーナス: "だめーじぼーなす",
};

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
    headClosed: !!s.headClosed,
    open: s.open && typeof s.open === "object" ? s.open : {},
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
// 折りたためる区画（開閉を覚える）
function plDet(title, key, def) {
  const s = plSet();
  const d = plEl("details", "pl-det");
  d.open = key in s.open ? !!s.open[key] : !!def;
  d.append(plEl("summary", null, title));
  d.ontoggle = () => {
    const o = Object.assign({}, plSet().open);
    o[key] = d.open;
    plSetSave({ open: o });
  };
  return d;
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
  if (!Array.isArray(p.pins)) p.pins = []; // ヘッダに出すステータス
  // シナリオ（ログ・成長の候補をシナリオごとに分ける）。旧データ（grow・sent）は最初のシナリオへ移す
  if (!Array.isArray(p.sc) || !p.sc.length) p.sc = [{ id: "s0", name: "（シナリオ未設定）", grow: [], sent: p.sent || "" }];
  if (Array.isArray(p.grow)) {
    const g0 = p.sc[0].grow || (p.sc[0].grow = []);
    p.grow.forEach((n) => {
      if (!g0.includes(n)) g0.push(n);
    });
    delete p.grow;
  }
  p.sc.forEach((s) => {
    if (!s.gr || typeof s.gr !== "object") s.gr = {}; // 成長ロールの結果 {技能名:{roll,val,ok,gain}}
    if (!Array.isArray(s.grow)) s.grow = [];
    if (s.sent == null) s.sent = "";
  });
  if (!p.scId || !p.sc.some((s) => s.id === p.scId)) p.scId = p.sc[0].id;
  return p;
}
function plSc(c) {
  const p = plData(c);
  return p.sc.find((s) => s.id === p.scId) || p.sc[0];
}
function plEntrySc(e, p) {
  return e.sc || p.sc[0].id;
}
function plCalc(c) {
  try {
    return viewerCompute(c.form);
  } catch (e) {
    return null;
  }
}
// 増減できる名前→もとの数値。能力値・基本ステータス（HP/MP/SAN/幸運/アイデアなど）・追加ステータス。技能は含めない
// 増減できる名前（技能の成功値も含む）
function plBases(k) {
  const o = plBasesNoSk(k);
  if (k)
    k.skills.forEach((r) => {
      if (r.val != null && o[r.name] == null) o[r.name] = r.val;
    });
  return o;
}
// 技能だけの名前（能力値・基本ステータス・追加ステータスと同じ名前は除く）
function plSkillOnly(k) {
  const no = plBasesNoSk(k);
  return (k ? k.skills : []).filter((r) => r.val != null && no[r.name] == null).map((r) => r.name);
}
function plBasesNoSk(k) {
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
  const nk = plNorm(name).replace(/\s+/g, "");
  return Object.keys(map).find((x) => plNorm(x).replace(/\s+/g, "") === nk);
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
  entry.sc = p.scId;
  if (plMc) {
    entry.mc = plMc.id; // マクロの実行は、ログの中で1つにまとめる
    entry.mn = plMc.name;
  }
  p.log.push(entry);
  if (p.log.length > 600) p.log.splice(0, p.log.length - 600);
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
  playSheet = false;
  playSetOpen = false;
  playPop = null;
  playMacroDraft = null;
  playScAll = false;
  plId("plCmd").value = "";
  plRender();
  plId("playSwipe").scrollLeft = 0;
  plStripFromLog(c);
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
    } else if (e.key === "Tab" && !e.shiftKey && plSugList.length) {
      e.preventDefault();
      plSugList[0].apply();
      plSyncArmed();
      plRenderSug();
      plRenderCtx();
    }
  };
  inp.oninput = () => {
    plSyncArmed();
    plRenderSug();
    plRenderCtx();
  };
  inp.onfocus = plRenderSug;
  inp.onclick = plRenderSug;
  inp.onkeyup = (e) => {
    if (e.key.indexOf("Arrow") === 0 || e.key === "Home" || e.key === "End") plRenderSug();
  };
  inp.onblur = () => {
    setTimeout(() => {
      if (document.activeElement !== inp) plId("plSug").classList.add("hidden");
    }, 180);
  };
  plId("plSend").onclick = plSubmit;
  plId("plClear").onclick = () => {
    inp.value = "";
    plSyncArmed();
    plRenderCtx();
    inp.focus();
    plRenderSug();
  };
  // 左右にスワイプして、ダイス／増減・表を切り替える（動いた先を見出しに反映）
  const sw = plId("playSwipe");
  let raf = 0;
  sw.addEventListener(
    "scroll",
    () => {
      if (Date.now() < plPageLock) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = sw.clientWidth ? Math.round(sw.scrollLeft / sw.clientWidth) : 0;
        const t = ["dice", "stat", "macro"][Math.max(0, Math.min(2, i))];
        if (t !== playTab) {
          playTab = t;
          plSyncSeg();
        }
      });
    },
    { passive: true },
  );
  // いちばん下の「最新の結果」を押すと、ログが下から出てくる
  plId("playLatest").onclick = (e) => {
    if (e.target.closest("button")) return;
    plToggleSheet();
  };
  // キーボードが出ても、下の帯が隠れないようにする（見えている範囲に合わせる）
  const vv = window.visualViewport;
  if (vv) {
    const sync = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const st = document.documentElement.style;
      st.setProperty("--kb", kb + "px");
      st.setProperty("--vvh", Math.round(vv.height) + "px");
      st.setProperty("--vvt", Math.round(vv.offsetTop) + "px");
      document.body.classList.toggle("kb-on", kb > 120);
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    sync();
  }
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      document.body.style.setProperty("--dock-h", plId("playDock").offsetHeight + "px");
    }).observe(plId("playDock"));
  }
}
var plPageLock = 0;
function plGoPage(t) {
  playTab = t;
  const sw = plId("playSwipe");
  plPageLock = Date.now() + 500;
  sw.scrollTo({ left: ["dice", "stat", "macro"].indexOf(t) * sw.clientWidth, behavior: "smooth" });
  plSyncSeg();
}
function plSyncSeg() {
  document.querySelectorAll("#plNav .pl-segb").forEach((b) => b.classList.toggle("on", b.dataset.page === playTab));
}
// ログの引き出し：開く／閉じる（開いたら、いちばん新しいログを見せる）
function plToggleSheet(force) {
  playSheet = force == null ? !playSheet : !!force;
  if (playSheet) playSetOpen = false;
  plRender();
  if (playSheet) plScrollEnd();
}
function plRender() {
  const c = plRec();
  if (!c) return;
  const k = plCalc(c);
  plId("playView").classList.toggle("sheet-open", playSheet);
  plId("playSheet").classList.toggle("hidden", !playSheet);
  plId("playSetBox").classList.toggle("hidden", !playSetOpen);
  renderPlayHead(c, k);
  renderPlayPal(c, k);
  renderPlayLog(c);
  plRenderCtx();
}
// ログの引き出しを開いているときは、そこを一番下まで。閉じているときは何もしない
function plScrollEnd() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const sh = plId("playSheet");
      if (sh && !sh.classList.contains("hidden")) sh.scrollTop = sh.scrollHeight;
    }),
  );
}
function renderPlayHead(c, k) {
  const S = plSet(),
    p = plData(c);
  const box = plId("playHead");
  box.innerHTML = "";
  const top = plEl("div", "pl-toprow");
  const back = plBtn("←", "pl-back", () => playClose());
  back.id = "playBack";
  back.setAttribute("aria-label", "戻る");
  const nm = plEl("span", "pl-name", String(c.name || "名称未設定").replace(/(.)[（(][ぁ-ゖァ-ヺー・=＝\s]+[）)]\s*$/, "$1"));
  nm.title = c.name || "";
  top.append(back, nm);
  box.classList.toggle("closed", !!S.headClosed);
  {
    // 閉じているとき・キーボードが出ているときは、HP/MP/SANを1行で見せる
    const sm = ["HP", "MP", "SAN"].concat(p.pins).map((n) => (plCur(c, k, n) == null ? "" : n + " " + plCur(c, k, n))).filter(Boolean).join("  ");
    top.append(plEl("span", "pl-sum", sm));
  }
  const sc = plBtn("📖 " + (plSc(c).name === "（シナリオ未設定）" ? "未設定" : plSc(c).name), "pl-sc" + (playSheet ? " on" : ""), () => {
    // シナリオの切り替えは、ログの引き出しの上のほう
    if (playSheet) {
      plToggleSheet(false);
      return;
    }
    plSetSave({ open: Object.assign({}, plSet().open, { sc: true }) });
    plToggleSheet(true);
    plId("playSheet").scrollTop = 0;
  });
  sc.title = "シナリオを切り替える（ログを開く）";
  const gear = plBtn("⚙", "pl-gear" + (playSetOpen ? " on" : ""), () => {
    playSetOpen = !playSetOpen;
    if (playSetOpen) playSheet = false;
    plRender();
  });
  gear.setAttribute("aria-label", "設定");
  top.append(
    sc,
    gear,
    plBtn(S.headClosed ? "▶ 開く" : "▼ 閉じる", "pl-fold" + (S.headClosed ? "" : " open"), () => {
      plSetSave({ headClosed: !S.headClosed });
      renderPlayHead(c, k);
    }),
  );
  box.append(top);
  // 変わった値は、タイルを光らせて差を浮かべる（ゲームのHPバーと同じ「いま減った／増えた」の手応え）
  if (plPrevVals.id !== c.id) plPrevVals = { id: c.id, v: {} };
  const prevV = plPrevVals.v;
  plPrevVals.v = {};
  if (!S.headClosed) {
    const row = plEl("div", "pl-tiles");
    ["HP", "MP", "SAN"].concat(p.pins.filter((n) => !["HP", "MP", "SAN"].includes(n))).forEach((n) => {
      const cur = plCur(c, k, n),
        max = plMax(k, n);
      if (cur == null) return;
      const t = plEl("button", "pl-tile" + (playPop === n ? " sel" : ""));
      t.type = "button";
      t.append(plEl("span", "pl-tl", n));
      t.append(plEl("b", "pl-tv" + (cur <= 0 && ["HP", "MP", "SAN"].includes(n) ? " warn" : ""), String(cur)));
      t.append(plEl("small", null, max == null ? "" : "/" + max));
      // ゲージ（HP・MPは最大値に対して、SANは99に対して）
      const gmax = n === "SAN" ? 99 : max;
      if (gmax > 0 && ["HP", "MP", "SAN"].includes(n)) {
        const ratio = Math.max(0, Math.min(1, cur / gmax));
        const g = plEl("i", "pl-gg g-" + n.toLowerCase() + (ratio <= 0.25 ? " low" : ratio <= 0.5 ? " mid" : ""));
        const gi = plEl("i");
        gi.style.width = Math.round(ratio * 100) + "%";
        g.append(gi);
        t.append(g);
        t.setAttribute("aria-label", n + " " + cur + (max != null ? " / " + max : ""));
      }
      const pv = prevV[n];
      plPrevVals.v[n] = cur;
      if (pv != null && pv !== cur && typeof cur === "number" && typeof pv === "number") {
        const dlt = cur - pv;
        t.classList.add(dlt < 0 ? "fx-dn" : "fx-up");
        t.append(plEl("span", "pl-delta " + (dlt < 0 ? "dn" : "up"), (dlt < 0 ? "−" : "＋") + Math.abs(dlt)));
      }
      t.onclick = () => {
        playPop = playPop === n ? null : n;
        renderPlayHead(c, k);
      };
      row.append(t);
    });
    box.append(row);
    // 数値を押すと、その場で ± を出す
    if (playPop && plCur(c, k, playPop) != null) {
      const pop = plEl("div", "pl-pop");
      pop.append(plEl("b", "pl-pn", playPop));
      [-5, -3, -1, 1, 3, 5].forEach((d) => pop.append(plBtn((d < 0 ? "−" : "＋") + Math.abs(d), "pl-chip pl-pb " + (d < 0 ? "m" : "p"), () => plExec(":" + playPop + (d < 0 ? "-" : "+") + Math.abs(d)))));
      const cu = plBtn("…", "pl-chip pl-pb", plPopCustom);
      cu.setAttribute("aria-label", "量を入力");
      const un = plBtn("↶", "pl-chip pl-pb", () => plExec("undo"));
      un.setAttribute("aria-label", "取り消し");
      pop.append(cu, un);
      box.append(pop);
    }
  }
  // ページの切り替えは、親指の届く下（書き込み欄の上）に置く
  const seg = plEl("div", "pl-seg");
  [
    ["dice", "🎲 ダイス"],
    ["stat", "❤ 増減・表"],
    ["macro", "🧩 マクロ"],
  ].forEach(([id, t]) => {
    const b = plBtn(t, "pl-segb" + (playTab === id ? " on" : ""), () => plGoPage(id));
    b.dataset.page = id;
    b.setAttribute("role", "tab");
    seg.append(b);
  });
  const nav = plId("plNav");
  nav.textContent = "";
  nav.append(seg);
}
var plPrevVals = { id: null, v: {} };
async function plPopCustom() {
  const n = playPop;
  if (!n) return;
  const v = await askDialog({ title: n + " を増減する", desc: "例：-3　＋2　-1d6 ナイフ　=5（理由は後ろに書けます）", value: "", okText: "実行" });
  if (v === null) return;
  const t = v.trim().replace(/^[－−ー]/, "-").replace(/^＋/, "+").replace(/^＝/, "=");
  if (!t) return;
  if (!/^[+\-=]/.test(t)) {
    toast("先頭に − ＋ ＝ のどれかを付けてください");
    return;
  }
  plExec(":" + n + t);
}

// ---------- 書き込み欄 ----------
// 技能のロールの式（CCB<={目星}-10 / CCB<={POW}*5）を分けて読む
var PL_SKRE = /^(CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}\s*(?:\*\s*(\d+))?\s*([+\-]\s*\d+)?$/i;
function plSkillInput(v) {
  let t;
  try {
    t = DiceEngine.normalize(v == null ? plId("plCmd").value : v).trim();
  } catch (e) {
    return null;
  }
  const m = t.match(PL_SKRE);
  if (!m) return null;
  return { mode: m[1].toUpperCase(), name: m[2].trim(), mul: m[3] || "", mod: m[4] ? Number(m[4].replace(/\s/g, "")) : 0 };
}
function plSameSkill(a, b) {
  return !!(a && b && plNorm(a.name) === plNorm(b.name) && a.mul === b.mul);
}
function plSyncArmed() {
  const v = plId("plCmd").value.trim();
  const cur = plSkillInput(v);
  document.querySelectorAll("#plPageDice [data-cmd], #plPageStat [data-cmd]").forEach((b) => {
    const cmd = b.dataset.cmd.trim();
    const on = v !== "" && (cmd === v || (cur && plSameSkill(cur, plSkillInput(cmd))));
    b.classList.toggle("armed", !!on);
  });
}
// チャパレ：1回目は書き込み欄に入れる、同じものをもう1回押したら実行（補正を付けたあとでも同じ技能なら実行）
function plTap(cmd, caret) {
  const inp = plId("plCmd");
  if (caret == null) {
    const v = inp.value.trim();
    if (v === cmd.trim() || plSameSkill(plSkillInput(v), plSkillInput(cmd))) {
      plSubmit();
      return;
    }
  }
  inp.value = cmd;
  plSyncArmed();
  plRenderCtx();
  if (caret != null) {
    inp.focus();
    inp.setSelectionRange(caret, caret);
  }
}
function plAppend(txt) {
  const inp = plId("plCmd");
  inp.value = inp.value.replace(/\s+$/, "") + txt;
  plSyncArmed();
  plRenderCtx();
}
// 補正を足す：技能の式なら、−10 のあとに ＋5 で −5 になる（式の末尾で計算する）
function plAdjust(d) {
  const inp = plId("plCmd");
  const m = plSkillInput();
  if (!m) {
    plAppend((d > 0 ? "+" : "") + d);
    return;
  }
  const nv = m.mod + d;
  inp.value = m.mode + "<={" + m.name + "}" + (m.mul ? "*" + m.mul : "") + (nv ? (nv > 0 ? "+" : "") + nv : "");
  plSyncArmed();
  plRenderCtx();
  plRenderSug();
}
// 書き込み欄の上：技能の式が入っているときだけ、補正と成長を出す
function plRenderCtx() {
  const box = plId("plCtx");
  const m = plSkillInput();
  const c = plRec();
  box.innerHTML = "";
  if (!m || !c) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  const ra = plEl("div", "pl-ca"),
    rb = plEl("div", "pl-cbr");
  ra.append(plEl("span", "pl-cl", m.name + (m.mul ? "×" + m.mul : "") + (m.mod ? " " + (m.mod > 0 ? "＋" : "−") + Math.abs(m.mod) : "")));
  [-20, -10, -5, 5, 10, 20].forEach((d) => rb.append(plBtn((d < 0 ? "−" : "＋") + Math.abs(d), "pl-chip sm pl-cb " + (d < 0 ? "m" : "p"), () => plAdjust(d))));
  box.append(ra, rb);
  const k = plCalc(c);
  const sk = !m.mul && k ? k.skills.find((r) => r.val != null && plNorm(r.name) === plNorm(m.name)) : null;
  if (sk) {
    const sc = plSc(c);
    const inG = sc.grow.includes(sk.name);
    const g = plBtn(inG ? "成長候補 ✓" : "成長候補へ", "pl-chip sm pl-cg" + (inG ? " on" : ""), () => {
      const i = sc.grow.indexOf(sk.name);
      if (i >= 0) {
        sc.grow.splice(i, 1);
        delete sc.gr[sk.name];
      } else sc.grow.push(sk.name);
      plSave();
      plRenderCtx();
      if (playSheet) renderPlayPal(c, k);
    });
    const r = plBtn("成長ロール", "pl-chip sm pl-cg", () => plGrowthRoll(true, sk.name));
    ra.append(g, r);
  }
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
  if (plMc) {
    toast("マクロの実行中です。「中止」で止められます");
    return;
  }
  const ok = await plExec(t);
  // 実行できたら、書き込み欄はまっさらに（実行中に書き換えていたら、そのまま残す）
  if (ok && inp.value.trim() === t) {
    inp.value = "";
    plSyncArmed();
    plRenderCtx();
    plRenderSug();
  }
}
async function plExec(raw) {
  const c = plRec(),
    k = plCalc(c);
  const t = DiceEngine.normalize(raw).trim();
  try {
    let m,
      r;
    if (t[0] === ":") r = await plCmdStat(c, k, t);
    else if ((m = t.match(/^(?:SANC|SANチェック|SAN\s*チェック)\s*(.*)$/i))) r = await plCmdSan(c, k, m[1]);
    else if ((m = t.match(/^(?:表|table|tbl)\s+(.+)$/i))) r = await plCmdTable(c, k, m[1].trim());
    else if (/^(?:undo|取消|取り消し|取りけし)$/i.test(t)) r = plUndoStat();
    else if (t[0] === "@") r = await plMacroCall(t);
    else r = await plRoll(t, t);
    if (r !== false) plLearn(t);
    return r !== false;
  } catch (e) {
    // 名前が分からないだけなら、エラーにせず「もしかして」を聞く
    let fixed = null;
    try {
      fixed = await plDidYouMean(t, e, c, k);
    } catch (e2) {}
    if (fixed) return plExec(fixed);
    plStrip({ cls: "err", label: "エラー", text: e.message || String(e) });
    return false;
  }
}
function plLev(a, b) {
  const m = a.length,
    n = b.length;
  const d = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
// 近い名前を探す（読み・部分一致・1〜2文字の打ち間違い）
function plClosest(word, list, keysOf) {
  const q = plNorm(word);
  if (!q) return [];
  return list
    .map((it) => {
      const keys = keysOf(it).map(plNorm).filter(Boolean);
      let s = plMatch(q, keys);
      if (s <= 0 && q.length >= 2) {
        const dist = Math.min.apply(null, keys.map((x) => plLev(q, x)));
        if (dist <= (q.length <= 3 ? 1 : 2)) s = 40 - dist * 10;
      }
      return { it, s };
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map((x) => x.it);
}
// 選んでもらう小さなダイアログ（技能の質問の画面を使い回す）。戻り値：選んだ番号／やめたら null
function plChoice(title, desc, opts) {
  return new Promise((resolve) => {
    const dlg = plId("statusAskDialog"),
      list = plId("statusAskList"),
      never = plId("statusAskNever");
    never.parentNode.classList.add("hidden");
    plId("statusAskTitle").textContent = title;
    plId("statusAskDesc").textContent = desc;
    list.textContent = "";
    const oldQ = dlg.querySelector(".sa-q");
    if (oldQ) oldQ.remove();
    const done = (r) => {
      const q0 = dlg.querySelector(".sa-q");
      if (q0) q0.remove();
      dlg.classList.add("hidden");
      dlg.onclick = null;
      plId("statusAskCancel").onclick = null;
      document.removeEventListener("keydown", onKey, true);
      never.parentNode.classList.remove("hidden");
      resolve(r);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        done(null);
      }
    };
    opts.forEach((o, i) => {
      const b = plEl("button", i === 0 ? "primary" : "");
      b.type = "button";
      b.append(o.label);
      if (o.color) b.style.borderLeft = "6px solid " + o.color;
      if (o.hint) b.append(plEl("small", null, o.hint));
      b.onclick = () => done(i);
      list.append(b);
    });
    // 多いときは、名前で絞り込める欄を出す（欄を押すまでキーボードは出ない）
    if (opts.length >= 8) {
      const q = plEl("input", "sa-q");
      q.type = "search";
      q.placeholder = "名前で探す";
      q.setAttribute("aria-label", "名前で探す");
      q.autocomplete = "off";
      q.oninput = () => {
        const w = plNorm(q.value);
        let shown = 0;
        Array.from(list.children).forEach((b, i) => {
          const o = opts[i];
          const hit = !w || plNorm(o.label + " " + (o.hint || "")).includes(w);
          b.classList.toggle("hidden", !hit);
          if (hit) shown++;
        });
        let em = list.querySelector(".sa-empty");
        if (!shown && !em) list.append(plEl("p", "pl-hint sa-empty", "見つかりません"));
        if (shown && em) em.remove();
      };
      list.before(q);
    }
    plId("statusAskCancel").onclick = () => done(null);
    dlg.onclick = (e) => {
      if (e.target === dlg) done(null);
    };
    document.addEventListener("keydown", onKey, true);
    dlg.classList.remove("hidden");
    list.querySelector("button").focus();
  });
}
// 名前が見つからなかったときの「もしかして」。直した式を返す。やめる・候補なしは null
async function plDidYouMean(t, e, c, k) {
  let word = null,
    cands = [],
    build = null,
    kind = "";
  if (e && e.unknown) {
    word = e.unknown;
    kind = "技能・ステータス";
    cands = plClosest(word, plNameCands(c, k), (x) => [x.name, PL_YOMI[x.name] || ""]).map((x) => ({ label: x.name, hint: String(x.val) }));
    build = (n) => (t.includes("{" + word + "}") ? t.split("{" + word + "}").join("{" + n + "}") : t.split(word).join("{" + n + "}"));
  } else if (e && e.unknownStat) {
    word = e.unknownStat;
    kind = "ステータス";
    const b = plBases(k);
    cands = plClosest(word, Object.keys(b), (n) => [n, PL_YOMI[n] || ""]).map((n) => ({ label: n, hint: String(plCur(c, k, n)) }));
    build = (n) => t.replace(/^:\s*[^\s+\-=]+/, ":" + n);
  } else if (e && e.unknownTable) {
    word = e.unknownTable;
    kind = "表";
    cands = plClosest(word, plTables(), (x) => [x.name]).map((x) => ({ label: x.name, hint: x.rows.length + "項目" }));
    build = (n) => t.replace(/^(?:表|table|tbl)\s+.+$/i, "表 " + n);
  }
  if (!word || !cands.length) return null;
  const i = await plChoice("「" + word + "」は見つかりません", "もしかして、この" + kind + "ですか？選ぶと、その名前に直して実行します。", cands);
  return i == null ? null : build(cands[i].label);
}

// ---------- 最新の結果（上にいつも出る） ----------
function plStrip(o) {
  const box = plId("playLatest");
  box.className = "pl-res" + (o.cls ? " " + o.cls : "");
  box.innerHTML = "";
  void box.offsetWidth;
  // 大きく出すのは最低限：名前（技能名・式）／結果の値／判定。くわしくはログに残る
  const showText = o.text && (/\b(err|tbl|empty)\b/.test(o.cls || "") || o.warn);
  box.append(plEl("div", "pl-res-l", o.label || ""));
  if (o.big != null) box.append(plEl("div", "pl-big", o.big));
  if (o.badge) box.append(plEl("span", "pl-badge", o.badge));
  if (o.copy) box.append(plBtn("⧉", "pl-cp", () => plCopy(o.copy, "コピーしました（ココフォリアに貼れます）")));
  if (showText) {
    let t = o.text;
    if (t.length > 400) t = t.slice(0, 400) + "…";
    box.append(plEl("div", "pl-res-t", t));
  }
  if (box.querySelector(".pl-cp")) box.querySelector(".pl-cp").setAttribute("aria-label", "コピー");
}
// 判定の式から、見出しに出す短い名前を作る（CCB<={目星}-10 → 目星 −10）
function plShortLabel(cmd) {
  const s = String(cmd || "").trim();
  let m = s.match(/^(?:CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}\s*([+\-][0-9]+)?\s*$/i);
  if (m) return m[1] + (m[2] ? " " + m[2].replace("-", "−") : "");
  m = s.match(/^(?:CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}\s*\*\s*(\d+)\s*$/i);
  if (m) return m[1] + "×" + m[2];
  return s.length > 28 ? s.slice(0, 28) + "…" : s;
}
function plStripFromLog(c) {
  const p = plData(c);
  for (let i = p.log.length - 1; i >= 0; i--) {
    const e = p.log[i];
    if (e.k === "stat") {
      plStrip({ cls: "stat", label: e.n, big: String(e.to), badge: (e.d >= 0 ? "＋" : "−") + Math.abs(e.d), copy: plStatCopyText(e.n, e.d) });
      return;
    }
    if (e.k === "roll" || e.k === "tbl") {
      plStrip({ cls: e.rank ? (["critical", "extreme", "hard", "success"].includes(e.rank) ? "ok" : "ng") : (e.k === "tbl" ? "tbl" : ""), label: plShortLabel(e.in), badge: e.rl || "", text: e.k === "tbl" ? e.text : "", copy: e.text });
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
  const o = { label: plShortLabel(label), text: res.bcdice, copy: (label && !/^[0-9A-Za-z{(#<=+\-*/^ ]+$/.test(label) ? label + "\n" : "") + res.bcdice };
  if (single && r0.judge) {
    const j = r0.judge;
    o.cls = (j.ok ? "ok" : "ng") + (j.rank === "critical" || j.rank === "extreme" ? " fx-crit" : "") + (j.rank === "fumble" ? " fx-fumble" : "");
    if (j.flash === "one") o.cls += " fx-one";
    if (j.flash === "hundred") o.cls += " fx-hundred";
    o.big = r0.roll != null ? String(r0.roll) : r0.fdisp != null ? r0.fdisp : DiceEngine.fmtBig(r0.total, 18);
    o.badge = j.label;
    if (j.flash) {
      try {
        if (navigator.vibrate) navigator.vibrate(j.flash === "one" ? [40, 40, 80] : [160]);
      } catch (e) {}
    }
  } else if (single) {
    o.big = r0.fdisp != null ? r0.fdisp : DiceEngine.fmtBig(r0.total, 18);
  } else if (res.summary) {
    const s = res.summary;
    o.big = s.fdisp != null ? s.fdisp : DiceEngine.fmtBig(s.sum, 18);
    o.badge = "合計" + (s.ok != null ? "・成功" + s.ok + "回" : "");
  }
  if (res.approx) o.badge = (o.badge ? o.badge + "・" : "") + "近似";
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
    if (!ok) return false;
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
    plLast = {
      kind: "roll",
      total: res.rows.length === 1 ? (r0.roll != null && r0.judge ? r0.roll : r0.total) : res.summary ? res.summary.sum : r0.total,
      judge: res.rows.length === 1 && r0.judge ? r0.judge : null,
      okCount: res.summary && res.summary.ok != null ? res.summary.ok : null,
    };
    // 成功した技能は、このシナリオの成長の候補に入れる（{技能名} で判定したときだけ）
    let grown = null;
    const gm = cmd.match(/^\s*(?:CCB|CC)\s*(?:<=|<|=)?\s*\{([^{}]+)\}/i);
    if (gm && res.rows.length === 1 && r0.judge && r0.judge.ok && k) {
      const sk = k.skills.find((s) => s.val != null && plNorm(s.name) === plNorm(gm[1].trim()));
      const g = plSc(c).grow;
      if (sk && !g.includes(sk.name)) {
        g.push(sk.name);
        grown = sk.name;
      }
    }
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
    if (grown && playSheet) renderPlayPal(c, k);
    plRenderCtx();
  } catch (e) {
    if (e && e.name === "Cancelled") {
      plStrip({ cls: "empty", label: "中止しました" });
      return false;
    }
    if (e && e.unknown) {
      plStripFromLog(c); // 名前の打ち間違いは、呼び出し元で「もしかして」を聞く
      throw e;
    }
    plStrip({ cls: "err", label: "エラー", text: e.message || String(e) });
    return false;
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
  plPush(c, { k: "stat", n, d, from, to, why: why || "", sk: plSkillOnly(k).includes(n) });
  plLast = { kind: "stat", n, d, to };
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
  if (!n) {
    const ex = Error("「" + m[1] + "」というステータスがありません。\n使える名前：" + names.slice(0, 14).join("、") + "…");
    ex.unknownStat = m[1];
    throw ex;
  }
  const a = await plAmount(m[3], c, k);
  const from = plCur(c, k, n);
  const d = m[2] === "=" ? a.v - from : m[2] === "-" ? -a.v : a.v;
  const r = plApply(c, k, n, d, [m[4].trim(), a.note].filter(Boolean).join(" "));
  plStrip({
    cls: "stat",
    label: n,
    big: String(r.to),
    badge: (d >= 0 ? "＋" : "−") + Math.abs(d),
    copy: plStatCopyText(n, d),
  });
  plScrollEnd();
  renderPlayHead(c, k);
  renderPlayPal(c, k);
}
function plUndoStat() {
  const c = plRec(),
    p = plData(c);
  for (let i = p.log.length - 1; i >= 0; i--) {
    const e = p.log[i];
    if (e.k !== "stat") continue;
    p.cur[e.n] = e.from;
    if (e.n === "SAN" && e.d < 0) p.san.lost = Math.max(0, p.san.lost + e.d);
    p.log.splice(i, 1);
    plSave();
    plRender();
    plStrip({ cls: "stat", label: e.n, big: String(e.from), badge: "取り消し" });
    return;
  }
  plStrip({ cls: "err", label: "取り消せる増減がありません" });
  return false;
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
  plLast = { kind: "san", total: row.roll, judge: row.judge, delta: -amount };
  const msgs = [];
  if (amount >= 5) msgs.push("1回で5以上減少：アイデアロールに成功すると一時的狂気の目安");
  const lim = Math.floor((p.san.start == null ? r.from : p.san.start) / 5);
  if (p.san.lost >= lim) msgs.push("今日の減少 " + p.san.lost + "（開始時SANの1/5＝" + lim + "以上）：不定の狂気の目安");
  if (r.to <= 0) msgs.push("SANが0以下です");
  plStrip({
    cls: (ok ? "ok" : "ng") + (row.judge.flash === "one" ? " fx-one" : row.judge.flash === "hundred" ? " fx-hundred" : ""),
    label: "SANチェック",
    big: String(row.roll),
    badge: row.judge.label + "　SAN " + r.from + "→" + r.to,
    text: msgs.join("\n"),
    warn: msgs.length > 0,
  });
  plScrollEnd();
  renderPlayHead(c, k);
  renderPlayPal(c, k);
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
  const low = plNorm(name);
  const t = tbls.find((x) => plNorm(x.name) === low) || tbls.find((x) => plNorm(x.name).includes(low));
  if (!t) {
    const ex = Error("「" + name + "」という表がありません。表タブで登録できます");
    ex.unknownTable = name;
    throw ex;
  }
  if (!t.rows.length) throw Error("「" + t.name + "」に項目がありません");
  const idx = Math.floor(Math.random() * t.rows.length);
  const txt = await plTableText(t.rows[idx], plCtx(c, k));
  const head = "［" + (idx + 1) + "/" + t.rows.length + "］ " + txt;
  plLast = { kind: "tbl", text: txt, idx: idx + 1 };
  plStrip({ cls: "tbl", label: t.name, badge: idx + 1 + "/" + t.rows.length, text: txt, copy: t.name + " " + head });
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

// ---------- ログ（チャット形式・シナリオごと・検索） ----------
function plFindMatch(e) {
  if (!playFind) return true;
  const r = e.k === "roll" ? e.rank : null;
  switch (playFind) {
    case "crit":
      return r === "critical";
    case "fumble":
      return r === "fumble";
    case "cf":
      return r === "critical" || r === "fumble";
    case "one":
      return e.flash === "one";
    case "hundred":
      return e.flash === "hundred";
    case "ok":
      return ["critical", "extreme", "hard", "success"].includes(r);
    case "ng":
      return r === "fail" || r === "fumble";
  }
  return true;
}
function plLogMatch(e) {
  if (playLogFilter !== "all" && e.k !== playLogFilter) return false;
  if (!plFindMatch(e)) return false;
  const q = playLogQ.trim();
  if (q) {
    const hay = DiceEngine.normalize([e.in, e.text, e.why, e.n, e.rl, e.grow, e.mn].join(" ")).toLowerCase();
    return q
      .split(/\s+/)
      .every((w) => hay.includes(DiceEngine.normalize(w).toLowerCase()));
  }
  return true;
}
function plLogScope(p) {
  return playScAll ? p.log : p.log.filter((e) => plEntrySc(e, p) === p.scId);
}
// ログの行から、お気に入りに入れる式を作る（SANチェックは対象外）
function plFavText(e) {
  if (e.k === "stat") return ":" + e.n + (e.d >= 0 ? "+" : "-") + Math.abs(e.d);
  if (e.k === "tbl") return String(e.in || "").replace(/^表：/, "表 ");
  if (e.k === "roll" && e.in && !/^SANチェック/.test(e.in)) return e.in;
  return "";
}
function plFavToggle(t) {
  const f = plGet(PL_FAV, []) || [];
  const i = f.indexOf(t);
  if (i >= 0) {
    f.splice(i, 1);
    toast("お気に入りから外しました");
  } else {
    f.push(t);
    toast("お気に入りに入れました：" + t);
  }
  plPut(PL_FAV, f.slice(-40));
  return true;
}
function plLogItem(e) {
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
  const fav = plFavText(e);
  if (fav) {
    const on = (plGet(PL_FAV, []) || []).includes(fav);
    const b = plBtn(on ? "★ お気に入り済み" : "☆ お気に入り", "pl-mini" + (on ? " on" : ""), () => {
      if (plFavToggle(fav)) {
        renderPlayLog(plRec());
        renderPlayPal(plRec(), plCalc(plRec()));
      }
    });
    acts.append(b);
  }
  acts.append(plBtn("コピー", "pl-mini", () => plCopy(copy, "コピーしました")));
  r.append(acts);
  return r;
}
// ログの並び：マクロの実行（同じ mc）は、折りたたみ1つにまとめる。いちばん新しいものは開いておく
function plLogNodes(items) {
  const out = [];
  let grp = null,
    gid = null;
  items.forEach((e) => {
    if (e.mc) {
      if (gid !== e.mc) {
        gid = e.mc;
        grp = plEl("details", "pl-grp pl-mg");
        grp._name = e.mn || "";
        grp._n = 0;
        out.push(grp);
      }
      grp.append(plLogItem(e));
      grp._n++;
    } else {
      gid = null;
      out.push(plLogItem(e));
    }
  });
  out.forEach((n, i) => {
    if (!n._name && n._name !== "") return;
    if (n.tagName !== "DETAILS") return;
    const sm = plEl("summary");
    sm.append(plEl("b", null, "▶ マクロ：" + n._name), plEl("small", null, "　" + n._n + "件"));
    n.prepend(sm);
    n.open = i === out.length - 1;
  });
  return out;
}
function renderPlayLog(c) {
  if (!c) return;
  const p = plData(c);
  const box = plId("playLog");
  box.innerHTML = "";
  const items = plLogScope(p).filter(plLogMatch);
  const filtering = playLogFilter !== "all" || playFind || playLogQ.trim();
  if (!items.length) {
    box.append(plEl("p", "pl-hint pl-empty", filtering ? "条件に合うものがありません。上の「絞り込み・検索」で変えられます。" : "ここにこれまでの結果が溜まっていきます。下の欄に式を書いて「送信」、または技能のボタンを押してみてください。"));
    return;
  }
  if (filtering) box.append(plEl("p", "pl-hint pl-filt", "絞り込み中：" + items.length + "件（上の「絞り込み・検索」で解除できます）"));
  if (!playScAll) {
    plLogNodes(items.slice(-250)).forEach((n) => box.append(n));
    return;
  }
  // 全シナリオ：シナリオごとに折りたたみ
  p.sc.forEach((s) => {
    const its = items.filter((e) => plEntrySc(e, p) === s.id);
    if (!its.length) return;
    const d = plEl("details", "pl-grp");
    d.open = s.id === p.scId;
    const sm = plEl("summary");
    sm.append(plEl("b", null, "📖 " + s.name), plEl("small", null, "　" + its.length + "件"));
    d.append(sm);
    plLogNodes(its.slice(-250)).forEach((n) => d.append(n));
    box.append(d);
  });
}

// ---------- 予測変換 ----------
var plSugList = [];
function plNorm(s) {
  return String(s == null ? "" : s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}
// 一致の強さ（0〜100）。完全一致＞前方一致＞部分一致＞飛び飛び一致（2文字以上）
function plMatch(q, keys) {
  let best = 0;
  for (const k of keys) {
    if (!k) continue;
    let s = 0;
    if (k === q) s = 100;
    else if (k.startsWith(q)) s = 88 - Math.min(20, k.length - q.length);
    else {
      const i = k.indexOf(q);
      if (i > 0) s = 62 - Math.min(20, i);
      else if (q.length >= 2) {
        let j = 0,
          gap = 0,
          last = -1;
        for (let a = 0; a < k.length && j < q.length; a++) {
          if (k[a] === q[j]) {
            if (last >= 0) gap += a - last - 1;
            last = a;
            j++;
          }
        }
        if (j === q.length) s = 34 - Math.min(24, gap * 3);
      }
    }
    if (s > best) best = s;
  }
  return best;
}
function plUse() {
  const u = plGet(PL_USE, {}) || {};
  return { names: u.names && typeof u.names === "object" ? u.names : {}, cmds: Array.isArray(u.cmds) ? u.cmds : [] };
}
function plLearn(cmd) {
  const u = plUse();
  u.cmds = [cmd].concat(u.cmds.filter((x) => x !== cmd)).slice(0, 40);
  const re = /\{([^{}]+)\}/g;
  let m;
  while ((m = re.exec(cmd))) u.names[m[1]] = Math.min(50, (u.names[m[1]] || 0) + 1);
  const st = cmd.match(/^:\s*([^\s+\-=]+)/);
  if (st) u.names[st[1]] = Math.min(50, (u.names[st[1]] || 0) + 1);
  plPut(PL_USE, u);
}
function plNameCands(c, k) {
  const out = [];
  const seen = {};
  const push = (name, kind, val) => {
    if (seen[name]) return;
    seen[name] = 1;
    out.push({ name, kind, val, keys: [plNorm(name), plNorm(PL_YOMI[name] || "")] });
  };
  if (k) {
    k.skills.forEach((r) => {
      if (r.val != null) push(r.name, "skill", r.val);
    });
    k.derived.forEach((d) => {
      if (/^-?\d+$/.test(d.value)) push(d.name, "stat", Number(d.value));
    });
    Object.keys(k.nums || {}).forEach((n) => push(n, "num", k.nums[n]));
    k.extras.forEach((x) => {
      if (/^-?\d+$/.test(String(x.value))) push(x.name, "stat", Number(x.value));
    });
  }
  return out;
}
function plSuggest() {
  const inp = plId("plCmd");
  const c = plRec();
  if (!c) return [];
  const k = plCalc(c),
    use = plUse(),
    S = plSet();
  const v = inp.value;
  const pos = inp.selectionStart == null ? v.length : inp.selectionStart;
  const head = v.slice(0, pos),
    tail = v.slice(pos);
  const out = [];
  const setText = (text, caret) => () => {
    inp.value = text;
    const p2 = caret == null ? text.length : caret;
    inp.setSelectionRange(p2, p2);
  };
  const add = (label, hint, apply, score) => out.push({ label, hint: hint || "", apply, score });
  const bonus = (name) => Math.min(15, (use.names[name] || 0) * 3);
  const cands = plNameCands(c, k);
  const bases = plBases(k);
  const mode = rollMode;

  // 1) 空欄：最近使った式とお気に入り
  if (v.trim() === "") {
    use.cmds.slice(0, 6).forEach((t, i) => add(t, "最近", setText(t), 90 - i));
    (plGet(PL_FAV, []) || []).slice(0, 4).forEach((t, i) => {
      if (!use.cmds.slice(0, 6).includes(t)) add(t, "★", setText(t), 60 - i);
    });
    return out.sort((a, b) => b.score - a.score).slice(0, 8);
  }
  let m;
  // 1.5) @マクロ名
  if ((m = head.match(/^\s*[@＠]\s*(\S*)$/))) {
    const q = plNorm(m[1]);
    plMacros().forEach((mac) => {
      const s2 = q ? plMatch(q, [plNorm(mac.name)]) : 50;
      if (s2 > 0) add("@" + mac.name, "マクロ", setText("@" + mac.name + " "), s2);
    });
    return out.sort((a, b) => b.score - a.score).slice(0, 8);
  }
  // 2) :名前 ／ :名前± の量
  if ((m = head.match(/^(\s*[:：]\s*)([^\s+\-=＋－＝]*)$/))) {
    const q = plNorm(m[2]);
    Object.keys(bases).forEach((n) => {
      const ck = [plNorm(n), plNorm(PL_YOMI[n] || "")];
      const s = q ? plMatch(q, ck) : n === "HP" || n === "MP" || n === "SAN" ? 70 : 20;
      if (s > 0) add(":" + n, String(plCur(c, k, n)), setText(m[1] + n + tail, (m[1] + n).length), s + bonus(n));
    });
  } else if ((m = head.match(/^(\s*[:：]\s*[^\s+\-=＋－＝]+\s*([+\-=＋－＝]))([^\s]*)$/))) {
    const q = plNorm(m[3]);
    const sign = DiceEngine.normalize(m[2]);
    const list = ["1", "2", "3", "4", "5", "1d3", "1d6", "2d6", "1d10"];
    const nm = (head.match(/[:：]\s*([^\s+\-=＋－＝]+)/) || [])[1];
    if (sign === "=" && nm && plMax(k, plFind(bases, nm) || "") != null) list.unshift(String(plMax(k, plFind(bases, nm))));
    list.forEach((a, i) => {
      if (!q || a.startsWith(q)) add(a, "", setText(m[1] + a + tail, (m[1] + a).length), 80 - i);
    });
  }
  // 3) 表 名前
  else if ((m = head.match(/^(\s*(?:表|table|tbl)\s+)(.*)$/i))) {
    const q = plNorm(m[2]);
    plTables().forEach((t) => {
      const s = q ? plMatch(q, [plNorm(t.name)]) : 50;
      if (s > 0) add("表 " + t.name, t.rows.length + "項目", setText(m[1] + t.name, (m[1] + t.name).length), s);
    });
  }
  // 4) CCB / CC のあとの技能名
  else if ((m = head.match(/^\s*(CCB|CC)\s*(?:<=|<|=)?\s*\{?([^{}\s+\-*/^()<>=#,]*)$/i))) {
    const q = plNorm(m[2]);
    const pre = m[1].toUpperCase();
    cands.forEach((cd) => {
      if (cd.kind === "num") return;
      const s = q ? plMatch(q, cd.keys) : cd.kind === "skill" ? 40 : 20;
      if (s > 0) add(cd.name, String(cd.val), setText(pre + "<={" + cd.name + "}" + tail, (pre + "<={" + cd.name + "}").length), s + bonus(cd.name));
    });
  } else {
    // 5) 行頭の1語：技能名・ステータス名・コマンド・ダイス
    const atStart = head.match(/^\s*([^\s+\-*/^()<>=#,{}:：]*)$/);
    const tok = head.match(/(\{?)([^\s+\-*/^()<>=#,{}:：]+)$/);
    const dm = tok && tok[2].match(/^(\d*)[dD](\d*)$/);
    if (dm) {
      const cnt = dm[1] || "1";
      [100, 6, 10, 8, 4, 20, 3, 12, 2].forEach((f, i) => {
        if (!dm[2] || String(f).startsWith(dm[2])) {
          const t = cnt + "d" + f;
          add(t, "", () => {
            const st = head.length - tok[0].length;
            inp.value = v.slice(0, st) + t + tail;
            const p2 = st + t.length;
            inp.setSelectionRange(p2, p2);
          }, 78 - i);
        }
      });
    }
    if (atStart) {
      const q = plNorm(atStart[1]);
      cands.forEach((cd) => {
        const s = plMatch(q, cd.keys);
        if (s <= 0) return;
        if (cd.kind === "num") add(cd.name + "×5", String(cd.val * 5), setText(mode + "<={" + cd.name + "}*5"), s - 6 + bonus(cd.name));
        else add(cd.name, cd.kind === "skill" ? mode + " " + cd.val : String(cd.val), setText(mode + "<={" + cd.name + "}"), s + bonus(cd.name));
        if (cd.kind !== "skill" && bases[cd.name] != null) add(":" + cd.name + "を増減", String(plCur(c, k, cd.name)), setText(":" + cd.name + "-", (":" + cd.name + "-").length), s - 14 + bonus(cd.name));
      });
      [
        ["CCB<=", "6版の判定", "CCB<=", 5],
        ["CC<=", "7版の判定", "CC<=", 4],
        ["RES()", "対抗ロール", "RES()", 4],
        ["SANC 1/1d6", "SANチェック", "SANC 1/1d6", 10],
        ["undo", "増減の取り消し", "undo", 5],
      ].forEach(([lab, hint, text, caretBack]) => {
        const s = plMatch(q, [plNorm(lab)]);
        if (s > 0 && q.length >= 2) add(lab, hint, setText(text, text === "RES()" ? 4 : text.length), s - 2);
      });
      plTables().forEach((t) => {
        const s = q.length >= 2 ? plMatch(q, [plNorm(t.name)]) : 0;
        if (s > 0) add("表 " + t.name, "ランダム表", setText("表 " + t.name), s - 4);
      });
      use.cmds.concat(plGet(PL_FAV, []) || []).forEach((t) => {
        const s = q.length >= 2 ? plMatch(q, [plNorm(t)]) : 0;
        if (s > 0 && !out.some((o) => o.label === t)) add(t, "履歴", setText(t), s - 12);
      });
    } else if (tok) {
      // 式の途中：{技能名} を差し込む
      const q = plNorm(tok[2]);
      cands.forEach((cd) => {
        const s = plMatch(q, cd.keys);
        if (s <= 0) return;
        add("{" + cd.name + "}", String(cd.val), () => {
          const st = head.length - tok[0].length;
          const t = "{" + cd.name + "}";
          inp.value = v.slice(0, st) + t + tail;
          inp.setSelectionRange(st + t.length, st + t.length);
        }, s + bonus(cd.name));
      });
      if (plMatch(q, ["db"]) > 60)
        add("DB", "ダメージボーナス", () => {
          const st = head.length - tok[0].length;
          inp.value = v.slice(0, st) + "DB" + tail;
          inp.setSelectionRange(st + 2, st + 2);
        }, 70);
    }
  }
  // 同じ表示は強いほうだけ残す
  const best = {};
  out.forEach((o) => {
    if (!best[o.label] || best[o.label].score < o.score) best[o.label] = o;
  });
  return Object.keys(best)
    .map((x) => best[x])
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}
function plRenderSug() {
  const box = plId("plSug");
  const inp = plId("plCmd");
  if (!box) return;
  let list = [];
  try {
    list = document.activeElement === inp ? plSuggest() : [];
  } catch (e) {
    list = [];
  }
  plSugList = list;
  box.innerHTML = "";
  box.classList.toggle("hidden", !list.length);
  list.forEach((s, i) => {
    const b = plEl("button", "pl-sug" + (i === 0 ? " first" : ""));
    b.type = "button";
    b.append(plEl("span", null, s.label));
    if (s.hint) b.append(plEl("small", null, s.hint));
    b.onpointerdown = (e) => e.preventDefault(); // 入力欄からフォーカスを外さない
    b.onclick = () => {
      s.apply();
      inp.focus();
      plSyncArmed();
      plRenderSug();
    };
    box.append(b);
  });
}

// ---------- チャパレ（下の帯） ----------
function plChip(label, cmd, cls, caret) {
  const b = plBtn(label, "pl-chip" + (cls ? " " + cls : ""), () => plTap(cmd, caret));
  b.dataset.cmd = cmd;
  return b;
}
// 中身の入れ替え（スクロール位置は保つ）
function plFill(id, fn, c, k) {
  const el = plId(id),
    st = el.scrollTop;
  el.innerHTML = "";
  fn(el, c, k);
  el.scrollTop = st;
}
// 左右のページ、ログの引き出しの上の道具、設定を、まとめて描き直す
function renderPlayPal(c, k) {
  if (!c) {
    c = plRec();
    if (!c) return;
  }
  if (!k) k = plCalc(c);
  plFill("plPageDice", plPalDice, c, k);
  plFill("plPageStat", playPanel === "edit" ? plPalTblEdit : plPalRight, c, k);
  plFill("plPageMacro", plPalMacro, c, k);
  if (playSheet) {
    const sh = plId("playSheet"),
      st = sh.scrollTop;
    const tb = plId("playSheetTools");
    tb.innerHTML = "";
    const head = plEl("div", "pl-shead");
    head.append(plEl("b", null, "📖 " + plSc(c).name), plEl("small", null, "ログ " + plLogScope(plData(c)).length + "件"), plBtn("▼ 閉じる", "pl-mini pl-tg open", () => plToggleSheet(false)));
    tb.append(head);
    plPalLog(tb, c, k);
    sh.scrollTop = st;
  }
  if (playSetOpen) {
    const sb = plId("playSetBox");
    sb.innerHTML = "";
    plPalSettings(sb);
  }
  document.body.classList.toggle("pl-medit", !!playMacroDraft);
  plSyncArmed();
}
// 右のページ：増減 → ランダム表
function plPalRight(body, c, k) {
  plPalStat(body, c, k);
  const d = plDet("ランダム表（発狂表など）", "tb", true);
  plPalTbl(d, c, k);
  body.append(d);
}
function plPalDice(body, c, k) {
  // 道具の行は1行（横にスライドできる）。技能のボタンを一番目立つ場所に置く
  const tool = plEl("div", "pl-tool wrap");
  tool.append(
    plBtn(rollMode === "CCB" ? "CCB 6版" : "CC 7版", "pl-chip sm on", () => {
      rollMode = rollMode === "CCB" ? "CC" : "CCB";
      try {
        localStorage.setItem("trpgCharmakerRollMode_v1", rollMode);
      } catch (e) {}
      updateRollModeButton();
      renderPlayPal(plRec(), plCalc(plRec()));
    }),
    plChip("対抗", "RES()", "sm", 4),
  );
  tool.append(plBtn("★ いまの式を登録", "pl-chip sm", () => plFavAdd()));
  tool.lastChild.setAttribute("aria-label", "いまの式をお気に入りに登録");
  body.append(tool);
  const q = plEl("input", "pl-q");
  q.type = "search";
  q.placeholder = "技能を探す（ひらがなでも）";
  q.value = playQ;
  q.autocomplete = "off";
  q.setAttribute("aria-label", "技能を探す");
  q.oninput = () => {
    playQ = q.value;
    fillSkills();
  };
  body.append(q);
  const sk = plEl("div", "pl-chips grid");
  body.append(sk);
  const fillSkills = () => {
    sk.innerHTML = "";
    const f = plNorm(playQ.trim());
    const rows = (k ? k.skills : []).filter((r) => r.val != null && (!f || plMatch(f, [plNorm(r.name), plNorm(PL_YOMI[r.name] || "")]) > 0));
    if (!rows.length) sk.append(plEl("span", "pl-hint", f ? "見つかりません" : "判定できる技能がありません（技能欄に数値を入れてください）"));
    rows.forEach((r) => {
      const b = plChip("", rollMode + "<={" + r.name + "}", "skill");
      const cv = plCur(c, k, r.name);
      const vb = plEl("b", cv !== r.val ? "chg" : null, String(cv == null ? r.val : cv));
      if (cv !== r.val) vb.title = "シートの値 " + r.val;
      b.append(plEl("span", null, r.name), vb);
      sk.append(b);
    });
    plSyncArmed();
  };
  fillSkills();
  // 基本ステータス（アイデア・幸運・知識など）
  const ds = (k ? k.derived : []).filter((d) => /^-?\d+$/.test(d.value) && !["HP", "MP", "SAN", "DB"].includes(d.name));
  if (ds.length) {
    const d2 = plDet("基本ステータス", "bs", true);
    const r = plEl("div", "pl-chips");
    ds.forEach((d) => {
      const b = plChip("", rollMode + "<={" + d.name + "}", "skill");
      b.append(plEl("span", null, d.name), plEl("b", null, d.value));
      r.append(b);
    });
    d2.append(r);
    body.append(d2);
  }
  const dm = (k ? k.skills : []).filter((r) => r.damage);
  if (dm.length) {
    const d3 = plDet("ダメージ", "dm", true);
    const r = plEl("div", "pl-chips");
    dm.forEach((s) => {
      const b = plChip("", s.damage, "skill");
      b.append(plEl("span", null, s.name), plEl("b", null, s.damage));
      r.append(b);
    });
    d3.append(r);
    body.append(d3);
  }
  plMacroChips(body);
  const f = plGet(PL_FAV, []) || [];
  const d4 = plDet("お気に入りの式", "fv", true);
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
  d4.append(fr);
  body.append(d4);
  const nums = k ? k.nums : {};
  if (Object.keys(nums).length) {
    const d = plDet("能力値×5で判定", "n5", false);
    const r = plEl("div", "pl-chips");
    Object.keys(nums).forEach((n) => {
      const b = plChip("", rollMode + "<={" + n + "}*5", "skill");
      b.append(plEl("span", null, n + "×5"), plEl("b", null, String(nums[n] * 5)));
      r.append(b);
    });
    d.append(r);
    body.append(d);
  }
  const helpDet = plDet("使い方・書き方の例", "dhelp", false);
  body.append(helpDet);
  helpDet.append(plEl("p", "pl-hint", "技能を1回押す＝下の欄に入る（補正と成長が出ます）。もう1回押す＝振る。振ったら欄は空になります。\n書き方の例：CCB<={目星}-10　/　2d6+{POW}　/　3#1d100<=60　/　1d6+DB　/　RES(STR-12)\n右へスワイプで「増減・表」。"));
}
function plPalSettings(body) {
  const s = plSet();
  const hd = plEl("div", "pl-shead");
  hd.append(plEl("b", null, "⚙ 設定"), plBtn("▼ 閉じる", "pl-mini pl-tg open", () => {
    playSetOpen = false;
    plRender();
  }));
  body.append(hd);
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
  const p = plData(c);
  const skOnly = plSkillOnly(k);
  const all = Object.keys(bases).filter((n) => !skOnly.includes(n));
  const main = ["HP", "MP", "SAN"].filter((n) => bases[n] != null);
  if (bases[playSel] == null) playSel = main[0] || all[0] || "HP";
  // ステータスは全部ここに並べる（折りたたみ可）。押すと対象になる
  const d = plEl("div", "pl-selrow");
  const r0 = plEl("div", "pl-tool wrap");
  main.concat(all.filter((n) => !main.includes(n))).forEach((n) => {
    const cur = plCur(c, k, n);
    r0.append(
      plBtn(n + " " + cur + (p.pins.includes(n) ? " 📌" : ""), "pl-chip sm" + (playSel === n ? " on" : ""), () => {
        playSel = n;
        renderPlayHead(c, k);
        renderPlayPal(c, k);
      }),
    );
  });
  d.append(r0);
  const pinRow = plEl("div", "pl-row");
  if (!["HP", "MP", "SAN"].includes(playSel)) {
    const pinned = p.pins.includes(playSel);
    pinRow.append(
      plBtn(pinned ? "📌 " + playSel + " を上から外す" : "📌 " + playSel + " を上に出す", "pl-chip sm", () => {
        if (pinned) p.pins.splice(p.pins.indexOf(playSel), 1);
        else p.pins.push(playSel);
        plSave();
        renderPlayHead(c, k);
        renderPlayPal(c, k);
      }),
    );
  }
  d.append(pinRow);
  body.append(d);
  if (skOnly.length) {
    const ds = plDet("技能の成功値（押して選ぶ）", "stsk", skOnly.includes(playSel));
    const rs = plEl("div", "pl-chips");
    skOnly.forEach((n) => {
      const cur = plCur(c, k, n);
      rs.append(
        plBtn(n + " " + cur + (p.pins.includes(n) ? " 📌" : ""), "pl-chip sm" + (playSel === n ? " on" : ""), () => {
          playSel = n;
          renderPlayHead(c, k);
          renderPlayPal(c, k);
        }),
      );
    });
    ds.append(rs);
    body.append(ds);
  }
  const amts = ["1", "2", "3", "5", "1d3", "1d6", "2d6"];
  [
    ["−", "-"],
    ["＋", "+"],
  ].forEach(([lab, sg]) => {
    const r = plEl("div", "pl-amts");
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
  const fv = (plGet(PL_FAV, []) || []).filter((x) => /^(:|SANC)/i.test(x));
  const dF = plDet("お気に入り（増減）", "fvs", true);
  const rF = plEl("div", "pl-chips");
  fv.forEach((x) => rF.append(plChip(x, x)));
  rF.append(plBtn("★ 欄の内容を登録", "pl-chip sm", () => plFavAdd()));
  if (!fv.length) rF.append(plEl("span", "pl-hint", "欄に :HP-3 と書いて★。ログの「☆」からも入れられます"));
  dF.append(rF);
  body.append(dF);
  const day = p.san.start != null ? p.san.lost : 0;
  const dEtc = plDet("その他（1日の区切り・現在値のリセット）", "etc", false);
  dEtc.append(plEl("p", "pl-hint", "欄への書き方：:HP-3 ナイフ　:幸運=5　SANC 1/1d6\n今日のSAN減少：" + day + (p.san.start != null ? "（開始時SAN " + p.san.start + "）" : "")));
  const r2 = plEl("div", "pl-row");
  r2.append(
    plBtn("1日の区切り", "pl-chip sm", () => {
      p.san = { start: null, lost: 0 };
      plSave();
      renderPlayPal(c, k);
      toast("1日の区切りにしました");
    }),
    plBtn("現在値をキャラシに合わせる", "pl-chip sm pl-danger", async () => {
      if (!(await askDialog({ title: "現在値をキャラシに合わせる", desc: "プレイ中に変えた現在値（HP・MP・SANなど）を全部消して、いまのキャラシの値に戻します。成長記録を反映したあとに使います。ログは残ります。", okText: "合わせる", danger: true }))) return;
      p.cur = {};
      plSave();
      plRender();
      toast("キャラシの値に合わせました");
    }),
  );
  dEtc.append(r2);
  body.append(dEtc);
}
function plPalTbl(body, c, k) {
  const tbls = plTables();
  const r = plEl("div", "pl-chips");
  tbls.forEach((t) => r.append(plChip(t.name || "（名前なし）", "表 " + t.name)));
  if (!tbls.length) r.append(plEl("span", "pl-hint", "表がありません。「編集・追加」で作れます"));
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
  const refresh = () => {
    renderPlayPal(c, k);
    renderPlayLog(c);
    plScrollEnd();
  };
  // 道具（シナリオ・絞り込み・成長・コピー）は1行にまとめて、ログを広く見せる
  const tools = plDet("道具：シナリオ・絞り込み・成長・コピー", "lt", false);
  body.append(tools);
  // シナリオ
  const ds = plDet("シナリオ（ログを分ける）", "sc", false);
  const sr = plEl("div", "pl-chips");
  p.sc.forEach((s) => {
    const n = p.log.filter((e) => plEntrySc(e, p) === s.id).length;
    sr.append(
      plBtn("📖 " + s.name + "（" + n + "）", "pl-chip sm" + (p.scId === s.id ? " on" : ""), () => {
        p.scId = s.id;
        plSave();
        plRender();
        plScrollEnd();
      }),
    );
  });
  ds.append(sr);
  const sr2 = plEl("div", "pl-row");
  sr2.append(
    plBtn("＋ 新しいシナリオ", "pl-chip sm", async () => {
      const name = await askDialog({ title: "新しいシナリオ", desc: "ここから先のログと成長の候補は、このシナリオに入ります。HP・MP・SANの現在値はそのまま引き継ぎます。", value: "", okText: "つくる" });
      if (name === null) return;
      const s = { id: "s" + Date.now().toString(36), name: name.trim() || "新しいシナリオ", grow: [], sent: "" };
      p.sc.push(s);
      p.scId = s.id;
      p.san = { start: null, lost: 0 };
      plSave();
      plRender();
      toast("シナリオ「" + s.name + "」を始めました");
    }),
    plBtn("名前を変える", "pl-chip sm", async () => {
      const s = plSc(c);
      const name = await askDialog({ title: "シナリオの名前", value: s.name, okText: "変える" });
      if (name === null || !name.trim()) return;
      s.name = name.trim();
      plSave();
      plRender();
    }),
    plBtn("このシナリオを消す", "pl-chip sm pl-danger", async () => {
      if (p.sc.length < 2) {
        toast("シナリオが1つしかないので消せません");
        return;
      }
      const s = plSc(c);
      if (!(await askDialog({ title: "シナリオを消す", desc: "「" + s.name + "」のログと成長の候補を消します。成長記録に送ったものは消えません。", okText: "消す", danger: true }))) return;
      p.log = p.log.filter((e) => plEntrySc(e, p) !== s.id);
      p.sc = p.sc.filter((x) => x.id !== s.id);
      p.scId = p.sc[0].id;
      plSave();
      plRender();
    }),
  );
  ds.append(sr2);
  tools.append(ds);
  // 絞り込み・検索
  const df = plDet("絞り込み・検索", "fd", false);
  const f = plEl("div", "pl-row");
  [
    ["all", "すべて"],
    ["stat", "増減"],
    ["roll", "ロール"],
    ["tbl", "表"],
  ].forEach(([v, t]) =>
    f.append(
      plBtn(t, "pl-chip sm" + (playLogFilter === v ? " on" : ""), () => {
        playLogFilter = v;
        refresh();
      }),
    ),
  );
  f.append(
    plBtn(playScAll ? "全シナリオ" : "このシナリオだけ", "pl-chip sm" + (playScAll ? " on" : ""), () => {
      playScAll = !playScAll;
      refresh();
    }),
  );
  df.append(f);
  const scope = plLogScope(p).filter((e) => e.k === "roll");
  const cnt = (fn) => scope.filter(fn).length;
  const cf = plEl("div", "pl-row");
  [
    ["crit", "クリティカル", cnt((e) => e.rank === "critical")],
    ["fumble", "ファンブル", cnt((e) => e.rank === "fumble")],
    ["cf", "クリ・ファン", cnt((e) => e.rank === "critical" || e.rank === "fumble")],
    ["one", "出目1", cnt((e) => e.flash === "one")],
    ["hundred", "出目100", cnt((e) => e.flash === "hundred")],
    ["ok", "成功", cnt((e) => ["critical", "extreme", "hard", "success"].includes(e.rank))],
    ["ng", "失敗", cnt((e) => e.rank === "fail" || e.rank === "fumble")],
  ].forEach(([v, t, n]) =>
    cf.append(
      plBtn(t + " " + n, "pl-chip sm" + (playFind === v ? " on" : ""), () => {
        playFind = playFind === v ? "" : v;
        refresh();
      }),
    ),
  );
  df.append(cf);
  const q = plEl("input", "pl-q");
  q.type = "search";
  q.placeholder = "ログを検索（技能名・式・理由など）";
  q.value = playLogQ;
  q.autocomplete = "off";
  q.setAttribute("aria-label", "ログを検索");
  q.oninput = () => {
    playLogQ = q.value;
    renderPlayLog(c);
  };
  df.append(q);
  tools.append(df);
  // 成長
  const dg = plDet("成長の候補（このシナリオで成功した技能）", "gr", false);
  const sc = plSc(c);
  const g = plEl("div", "pl-chips");
  sc.grow.forEach((n, i) => {
    const r = sc.gr[n];
    const lab = r ? n + "　" + r.roll + (r.ok ? " 成功 ＋" + r.gain : " 失敗") : n;
    g.append(
      plBtn(lab + " ×", "pl-chip sm" + (r ? (r.ok ? " on" : " pl-ghost") : ""), () => {
        sc.grow.splice(i, 1);
        delete sc.gr[n];
        plSave();
        renderPlayPal(c, k);
      }),
    );
  });
  if (!sc.grow.length) g.append(plEl("span", "pl-hint", "技能の判定に成功すると、ここに溜まります（チャパレの技能ボタンか {技能名} で判定したとき）"));
  dg.append(g);
  const todo = sc.grow.filter((n) => !sc.gr[n]).length;
  const rollRow = plEl("div", "pl-row");
  if (sc.grow.length)
    rollRow.append(
      plBtn(todo ? "成長ロールをする（" + todo + "件）" : "成長ロールをやり直す", "pl-chip", () => plGrowthRoll(todo === 0)),
      plEl("span", "pl-hint", "1d100が技能値より大きければ成功。成功すると1d10上がります"),
    );
  dg.append(rollRow);
  const sendRow = plEl("div", "pl-row r");
  sendRow.append(plBtn("成長記録に送る", "primary pl-send", () => plSendGrowth()));
  dg.append(sendRow);
  tools.append(dg);
  const dop = plDet("コピー・消去", "op", false);
  const r = plEl("div", "pl-row r");
  r.append(
    plBtn("このシナリオをコピー", "pl-chip sm", () => {
      const t = plLogScope(p)
        .map((e) => plHM(e.t) + " " + (e.k === "stat" ? e.n + " " + e.from + "→" + e.to + (e.why ? " " + e.why : "") : (e.in ? e.in + " " : "") + (e.text || "")))
        .join("\n");
      plCopy(t, "ログをコピーしました");
    }),
    plBtn("ログだけ消す", "pl-chip sm pl-danger", async () => {
      if (!(await askDialog({ title: "ログを消す", desc: "表示しているシナリオのログを全部消します。現在のHP/MP/SANと成長の候補はそのままです。", okText: "消す", danger: true }))) return;
      const id = p.scId;
      p.log = p.log.filter((e) => plEntrySc(e, p) !== id);
      plSave();
      refresh();
    }),
  );
  dop.append(r);
  tools.append(dop);
}
// 成長ロール：候補の技能を、いまの技能値で振る。1d100が技能値より大きければ成功、1d10上がる
async function plGrowthRoll(again, only) {
  const c = plRec(),
    k = plCalc(c),
    sc = plSc(c);
  if (only && !sc.grow.includes(only)) sc.grow.push(only);
  const names = only ? [only] : sc.grow.filter((n) => again || !sc.gr[n]);
  if (!names.length) return;
  for (const n of names) {
    const sk = k && k.skills.find((s) => s.name === n);
    const val = sk && sk.val != null ? plCur(c, k, n) : null;
    if (val == null) {
      toast("「" + n + "」の技能値が分かりません");
      continue;
    }
    const r = await DiceEngine.run("1d100");
    const roll = Number(r.rows[0].total);
    const ok = roll > val || (rollMode === "CC" && roll > 95);
    let gain = 0;
    if (ok) gain = Number((await DiceEngine.run("1d10")).rows[0].total);
    sc.gr[n] = { roll, val, ok, gain };
    plPush(c, { k: "roll", in: "成長ロール：" + n + "（" + val + "）", text: "(1D100>" + val + ") > " + roll + " > " + (ok ? "成長 ＋" + gain + "（" + val + "→" + (val + gain) + "）" : "成長なし"), rank: null, rl: ok ? "成長" : "なし" });
    plStrip({ cls: ok ? "ok" : "ng", label: "成長：" + n, big: String(roll), badge: ok ? "＋" + gain + "（" + val + "→" + (val + gain) + "）" : "成長なし" });
  }
  plSave();
  renderPlayPal(c, k);
  plRenderCtx();
}
// 成長記録へ：成功した技能（候補）と、ステータスの増減の合計を、「未反映」の下書きとして成長記録に入れる
function plSendGrowthEntry(c, scenario) {
  const p = plData(c);
  const sc = plSc(c);
  const f = c.form;
  if (!Array.isArray(f.growthLog)) f.growthLog = [];
  // 成長ロール済みなら、成功した分を決まった値で。まだなら、1d10で下書き
  const growth = [];
  sc.grow.forEach((n) => {
    const r = sc.gr && sc.gr[n];
    if (!r) growth.push({ skill: n, amount: "1d10" });
    else if (r.ok) growth.push({ skill: n, amount: String(r.gain) });
  });
  const since = sc.sent || "";
  const net = {};
  p.log.forEach((e) => {
    if (e.k === "stat" && !e.sk && plEntrySc(e, p) === sc.id && String(e.t) > since) net[e.n] = (net[e.n] || 0) + e.d;
  });
  Object.keys(net).forEach((n) => {
    if (net[n] !== 0) growth.push({ skill: n, amount: (net[n] > 0 ? "+" : "") + net[n] });
  });
  if (!growth.length && !sc.grow.length) return 0;
  const d = new Date();
  const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  f.growthLog.push({
    id: "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    date,
    scenario,
    memo: sc.grow.some((n) => !(sc.gr && sc.gr[n]))
      ? "プレイ画面から。技能の成長は、成長ロール（1d100が技能値より大きいとき）に成功した行だけ残してください。"
      : "プレイ画面から。成長ロール済み（成功した技能だけ入れています）。",
    growth,
    gains: [],
    applied: false,
  });
  sc.grow = [];
  sc.gr = {};
  sc.sent = new Date().toISOString();
  p.san = { start: null, lost: 0 };
  c.updatedAt = new Date().toISOString();
  plSave();
  return growth.length;
}
async function plSendGrowth() {
  const c = plRec();
  const p = plData(c);
  const sc = plSc(c);
  const hasStat = p.log.some((e) => e.k === "stat" && !e.sk && plEntrySc(e, p) === sc.id && String(e.t) > (sc.sent || ""));
  if (!sc.grow.length && !hasStat) {
    toast("送るものがありません（このシナリオで成功した技能も、増減もまだありません）");
    return;
  }
  const name = await askDialog({
    title: "成長記録に送る",
    desc: "成功した技能 " + sc.grow.length + " 件と、ステータスの増減の合計を、成長記録に「未反映」で入れます。技能は成長ロールをして、成功したものだけ残してから反映してください。反映したあとは「増減」タブの「現在値をキャラシに合わせる」で現在値を整えられます。",
    value: /未設定/.test(sc.name) ? "" : sc.name,
    okText: "送る",
  });
  if (name === null) return;
  const n = plSendGrowthEntry(c, name.trim() || (/未設定/.test(sc.name) ? "（シナリオ名なし）" : sc.name));
  plRender();
  toast(n + "行を成長記録に入れました。ホームの「成長」から反映できます");
}
