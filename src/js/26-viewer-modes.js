// ===== 閲覧モードの改善：シンプル／くわしく、確認印、戦闘欄、画像・PDFでの書き出し =====
// 起動時に呼ばれるものはないので、トップレベルの var / function だけで書く。
var vwCur = null; // いま閲覧しているキャラ（{name, form}）。モード切替で描き直すために覚えておく

function vwGetMode() {
  try {
    return localStorage.getItem("trpg_viewer_mode") === "detail" ? "detail" : "simple";
  } catch (e) {
    return "simple";
  }
}
function vwSetMode(m) {
  try {
    localStorage.setItem("trpg_viewer_mode", m === "detail" ? "detail" : "simple");
  } catch (e) {}
  if (!vwCur) return;
  const y = window.scrollY || 0;
  renderViewer(vwCur);
  window.scrollTo(0, y);
}
// 標準の技能表にない名前＝オリジナル技能
function vwIsOriginal(name) {
  if (!vwIsOriginal.set) {
    const s = new Set();
    try {
      presetCatalog.forEach((g) => g.items.forEach((it) => s.add(skillBaseName(it.name))));
    } catch (e) {}
    try {
      SKILL_CAT_BY_NAME.forEach((v, k) => s.add(k));
    } catch (e) {}
    vwIsOriginal.set = s;
  }
  return !vwIsOriginal.set.has(skillBaseName(name));
}
// 「振った技能」：ポイントを振った／その他が入っている／オリジナル技能
function vwSkillTouched(r) {
  if (r.occ > 0 || r.int > 0 || r.other > 0) return true;
  if (r.otx && !/^0*$/.test(r.otx)) return true;
  return vwIsOriginal(r.name);
}
function vwLim(fm, nums) {
  fm = String(fm || "").trim();
  if (!fm) return null;
  try {
    return /^[0-9+\-*/().\s]+$/.test(fm) ? rollFormula(fm) : resolveExpr(fm, nums);
  } catch (e) {
    return null;
  }
}

// 画面の一番上：シンプル／くわしく の切替と、書き出しボタン
function vwModeBar() {
  const mode = vwGetMode();
  const bar = vwEl("div", "vw-modebar vw-noexport vw-noprint");
  const seg = vwEl("div", "view-seg");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", "表示のくわしさ");
  [
    ["simple", "シンプル"],
    ["detail", "くわしく"],
  ].forEach(([m, l]) => {
    const b = vwEl("button", "seg", l);
    b.type = "button";
    b.setAttribute("aria-pressed", String(mode === m));
    if (mode === m) b.classList.add("on");
    b.onclick = () => {
      if (mode !== m) vwSetMode(m);
    };
    seg.append(b);
  });
  const ex = vwEl("div", "vw-export");
  const bi = vwEl("button", "small-btn", "共有・出力");
  bi.type = "button";
  bi.onclick = () => openShareHub({ kind: "viewer" });
  ex.append(bi);
  bar.append(seg, ex);
  return bar;
}

// 確認印：KPが「このキャラは数字が合っているか」を一目で確かめる
function vwChecks(k, f) {
  const pills = [];
  const add = (ok, text) => pills.push([ok, text]);
  if (f.spMode || k.pts.occ || k.pts.int) {
    [
      ["職業P", k.pts.occ, vwLim(f.spOccFormula, k.nums)],
      ["興味P", k.pts.int, vwLim(f.spIntFormula, k.nums)],
    ].forEach(([lb, used, lm]) => {
      if (lm === null) return;
      const rem = lm - used;
      add(rem >= 0, rem < 0 ? lb + " " + -rem + "超過" : lb + " 残り" + rem);
    });
  }
  const names2 = (rs) => rs.slice(0, 3).map((r) => r.name + (r.val != null ? " " + r.val : "")).join("、") + (rs.length > 3 ? " ほか" + (rs.length - 3) + "件" : "");
  const over = k.skills.filter((r) => r.val != null && r.val > 99 && !/クトゥルフ神話/.test(r.name));
  if (over.length) add(false, "99超の技能：" + names2(over));
  const bad = k.skills.filter((r) => r.raw && r.val == null && !r.dice);
  if (bad.length) add(false, "計算できない技能：" + names2(bad));
  if (!pills.length) return null;
  const box = vwEl("div", "vw-checks");
  box.setAttribute("aria-label", "確認");
  pills.forEach(([ok, t]) => box.append(vwEl("span", "vw-ck " + (ok ? "ok" : "warn"), (ok ? "✓ " : "⚠ ") + t)));
  return box;
}

// 戦闘欄：DB・回避・武器（ダメージのある技能）
function vwCombat(k) {
  const weapons = k.skills.filter((r) => r.damage || r.dmore.length);
  if (!weapons.length) return null;
  const dodge = k.derived.find((d) => d.name === "回避");
  const small = [k.db !== "" ? "DB " + k.db : "", dodge && dodge.value !== "—" ? "回避 " + dodge.value : ""].filter(Boolean).join("　");
  const sec = vwSec("戦闘", small);
  weapons.forEach((r) => {
    const row = vwEl("div", "vw-skill" + (r.dice ? " dice" : "")),
      nm = vwEl("div", "n");
    nm.append(document.createTextNode(r.name));
    vwDmgSpans(nm, r);
    row.append(nm, vwEl("div", "v", r.text));
    sec.append(row);
  });
  return sec;
}

// 技能1行の内訳（くわしく表示）：初期値は必ず出す（オリジナル技能でも見える）
function vwSkillPt(r) {
  const p = vwEl("span", "pt");
  const part = (cls, t) => {
    const i = vwEl("i", cls, t);
    p.append(i, document.createTextNode(" "));
  };
  part("", "初期値 " + (r.pbase === "" ? "0" : r.pbase));
  if (r.occ) part("o", "職業 ＋" + r.occ);
  if (r.int) part("t", "興味 ＋" + r.int);
  if (r.otx && !/^0*$/.test(r.otx)) part("", "その他 " + (/^\d+$/.test(r.otx) ? "＋" : "") + r.otx);
  return p;
}

// ----- 画像にする -----
// 長いキャラは、区切りのよい所で複数枚に分ける（1枚が長すぎると、端末によって途切れるため）。
// 閉じている項目（外見・生活など）も開いた状態で入れる。
var vwImgUrls = [];
var vwImgBlobs = [];
var VW_PAGE_W = 480;
var VW_PAGE_H = 1000; // 1枚の高さの目安（px。書き出しは2倍まで拡大）。幅480に対して約2倍＝スマホの画面くらいの縦長

function vwFileName(ext, i, n) {
  const base = ((vwCur && vwCur.name) || "character").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "character";
  return base + (n > 1 ? "_" + (i + 1) : "") + "." + ext;
}
async function vwToDataUrl(src) {
  const r = await fetch(src);
  const b = await r.blob();
  return await new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(b);
  });
}
function vwCollectCss() {
  let css = "";
  for (const sh of document.styleSheets) {
    try {
      for (const rule of sh.cssRules) css += rule.cssText + "\n";
    } catch (e) {}
  }
  return css;
}
function vwPageStyle(H) {
  const cs = getComputedStyle(document.body);
  const bg = cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? cs.backgroundColor : "#0d1020";
  return (
    "width:" + VW_PAGE_W + "px;box-sizing:border-box;padding:12px;background:" + bg + ";color:" + cs.color + ";font-family:" + cs.fontFamily + ";font-size:" + cs.fontSize + ";line-height:" + cs.lineHeight + ";" +
    (H ? "height:" + H + "px;" : "")
  );
}
function vwMakeWrap() {
  const wrap = document.createElement("div");
  wrap.className = document.body.className.replace(/\bhidden\b/g, "");
  wrap.style.cssText = "position:fixed;left:-99999px;top:0;" + vwPageStyle(0);
  return wrap;
}
// 画面に出ている #viewerBody を、書き出し用に整えた複製にする（道具を外す・画像をデータURLに・閉じた項目を開く）
async function vwPrepareClone() {
  const src = document.getElementById("viewerBody");
  const clone = src.cloneNode(true);
  clone.querySelectorAll(".vw-noexport, .vw-tools, .vw-cats").forEach((e) => e.remove());
  clone.querySelectorAll("details").forEach((d) => d.setAttribute("open", ""));
  const origImgs = [...src.querySelectorAll("img")];
  const cloneImgs = [...clone.querySelectorAll("img")];
  for (let i = 0; i < cloneImgs.length; i++) {
    const o = origImgs[i];
    try {
      cloneImgs[i].src = await vwToDataUrl(o.currentSrc || o.src);
    } catch (e) {
      cloneImgs[i].remove();
    }
  }
  return clone;
}
// 高さの目安を測りながら、limit に収まる単位に分ける。大きすぎる要素は中身を分けて、外枠だけ複製して持たせる。
// 戻り値：[{node, h}]（node は複製。h はその高さ）
function vwUnits(el, limit) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const h = r.height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  const kids = [...el.children];
  if (h <= limit || !kids.length) return [{ node: el.cloneNode(true), h }];
  const pieces = [];
  let shell = el.cloneNode(false),
    cur = 0,
    count = 0;
  const flush = () => {
    if (count) pieces.push({ node: shell, h: cur + 24 });
    shell = el.cloneNode(false);
    cur = 0;
    count = 0;
  };
  kids.forEach((k) => {
    vwUnits(k, limit).forEach((u) => {
      if (count && cur + u.h > limit) flush();
      shell.append(u.node);
      cur += u.h;
      count++;
    });
  });
  flush();
  return pieces;
}
// 組み立てた1枚分の要素（wrap）をPNGにする
async function vwWrapToPng(wrap) {
  document.body.append(wrap);
  try {
    const H = Math.max(40, Math.ceil(wrap.scrollHeight));
    wrap.removeAttribute("style");
    wrap.style.cssText = vwPageStyle(H);
    wrap.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    const xhtml = new XMLSerializer().serializeToString(wrap);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + VW_PAGE_W + '" height="' + H + '"><foreignObject x="0" y="0" width="100%" height="100%"><style>' + vwCollectCss().replace(/]]>/g, "]] >") + "</style>" + xhtml + "</foreignObject></svg>";
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("画像の組み立てに失敗しました"));
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
    const scale = Math.max(1, Math.min(2, 8000 / H));
    const cv = document.createElement("canvas");
    cv.width = Math.round(VW_PAGE_W * scale);
    cv.height = Math.round(H * scale);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("画像を書き出せませんでした"))), "image/png"));
  } finally {
    wrap.remove();
  }
}
// 閲覧画面を、1枚または複数枚のPNGにする
async function vwRenderPages() {
  const clone = await vwPrepareClone();
  const probe = vwMakeWrap();
  probe.append(clone);
  document.body.append(probe);
  let units;
  try {
    units = vwUnits(clone, VW_PAGE_H);
  } finally {
    probe.remove();
  }
  // units は {node, h}。1枚ぶんずつまとめる（clone 自体を分けた場合は、1つ1つが #viewerBody の殻つきの1枚）
  const blobs = [];
  for (const u of units) {
    const wrap = vwMakeWrap();
    wrap.append(u.node);
    blobs.push(await vwWrapToPng(wrap));
  }
  return blobs;
}
async function vwExportImage() {
  if (!vwCur) return;
  toast("画像を作っています…");
  try {
    let blobs = await vwRenderPages();
    // 画像の中に、キャラ情報（共有コード）を入れておく：あとで「読み込み」でこの画像を選ぶと、キャラを取り込める
    const code = await vwShareCode();
    if (code) blobs = await Promise.all(blobs.map((b) => pngEmbed(b, code)));
    // さらに、LINEなどで再圧縮されても読める「キャラ情報コード」のページを、最後の1枚として足す（入りきらないときはメモ欄を省く）
    let codePage = false;
    if (code) {
      try {
        let cb = await pcRenderPage(vwCur && vwCur.name, code);
        if (!cb) {
          const lc = await vwShareCode(true);
          if (lc) cb = await pcRenderPage(vwCur && vwCur.name, lc);
        }
        if (cb) {
          blobs = blobs.concat([await pngEmbed(cb, code)]);
          codePage = true;
        }
      } catch (e) {}
    }
    vwClearImgs();
    vwImgBlobs = blobs;
    vwImgUrls = blobs.map((b) => URL.createObjectURL(b));
    const list = document.getElementById("vwImgList");
    list.textContent = "";
    const n = blobs.length;
    document.getElementById("vwImgHint").textContent =
      (n - (codePage ? 1 : 0) > 1 ? "長いので、" + (n - (codePage ? 1 : 0)) + "枚に分けました。順に並べて使ってください。" : "") +
      "画像の長押しでも保存できます。" +
      (codePage
        ? " 最後の1枚は「キャラ情報コード」です。LINEなどで画像として送って再圧縮されても、この1枚をホームの「読み込み」で選べばキャラを取り込めます（ロックメモは入りません）。取り込ませたい相手には、この1枚も一緒に送ってください。"
        : code
          ? " この画像にはキャラ情報が入っていますが、LINEなどで「画像」として送ると消えます。取り込ませたい相手には「リンクもコピー」のリンクを一緒に送ってください。"
          : "");
    vwImgUrls.forEach((u, i) => {
      const fig = vwEl("div", "vw-img-item");
      const im = document.createElement("img");
      im.className = "vw-img-preview";
      im.alt = "閲覧画面の画像 " + (i + 1) + "/" + n;
      im.src = u;
      fig.append(im);
      if (n > 1) {
        const b = vwEl("button", "small-btn", "この画像を保存（" + (i + 1) + "/" + n + "）");
        b.type = "button";
        b.onclick = () => vwSaveOne(i);
        fig.append(b);
      }
      list.append(fig);
    });
    document.getElementById("vwImgSave").textContent = n > 1 ? "すべて保存（" + n + "枚）" : "画像を保存";
    let canShare = false;
    try {
      const files = blobs.map((b, i) => new File([b], vwFileName("png", i, n), { type: "image/png" }));
      canShare = !!(navigator.canShare && navigator.canShare({ files }));
    } catch (e) {}
    document.getElementById("vwImgShare").classList.toggle("hidden", !canShare);
    document.getElementById("vwImgDialog").classList.remove("hidden");
  } catch (e) {
    toast("画像にできませんでした：" + (e.message || String(e)) + "。「印刷・PDF」をお使いください");
  }
}
function vwClearImgs() {
  vwImgUrls.forEach((u) => URL.revokeObjectURL(u));
  vwImgUrls = [];
  vwImgBlobs = [];
}
function vwCloseImg() {
  document.getElementById("vwImgDialog").classList.add("hidden");
  document.getElementById("vwImgList").textContent = "";
  vwClearImgs();
}
function vwSaveOne(i) {
  if (!vwImgUrls[i]) return;
  const a = document.createElement("a");
  a.href = vwImgUrls[i];
  a.download = vwFileName("png", i, vwImgUrls.length);
  document.body.append(a);
  a.click();
  a.remove();
}
async function vwSaveAll() {
  const n = vwImgUrls.length;
  for (let i = 0; i < n; i++) {
    vwSaveOne(i);
    if (i < n - 1) await new Promise((r) => setTimeout(r, 400)); // 続けて保存するとき、ブラウザに止められにくいよう少し間をあける
  }
  toast(n > 1 ? n + "枚の画像を保存しました" : "画像を保存しました");
}
function vwPrint() {
  // 閉じている項目も開いて印刷し、終わったら元の開閉に戻す
  const closed = [...document.querySelectorAll("#viewerBody details:not([open])")];
  closed.forEach((d) => (d.open = true));
  document.body.classList.add("vw-printing");
  const done = () => {
    document.body.classList.remove("vw-printing");
    closed.forEach((d) => (d.open = false));
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  setTimeout(() => {
    try {
      window.print();
    } catch (e) {
      done();
      toast("印刷を開けませんでした");
    }
  }, 60);
}

(() => {
  const el = (id) => document.getElementById(id);
  el("vwImgClose").onclick = vwCloseImg;
  el("vwImgDialog").addEventListener("click", (e) => {
    if (e.target === el("vwImgDialog")) vwCloseImg();
  });
  el("vwImgSave").onclick = vwSaveAll;
  el("vwImgLink").onclick = () => (viewerSrc === "list" ? cardShare(viewerId, "link") : shareLink());
  el("vwImgShare").onclick = async () => {
    if (!vwImgBlobs.length) return;
    const n = vwImgBlobs.length;
    try {
      await navigator.share({ files: vwImgBlobs.map((b, i) => new File([b], vwFileName("png", i, n), { type: "image/png" })), title: (vwCur && vwCur.name) || "" });
    } catch (e) {
      if (e && e.name !== "AbortError") toast("共有できませんでした。「画像を保存」をお使いください");
    }
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el("vwImgDialog").classList.contains("hidden")) vwCloseImg();
  });
})();

// ダメージ式の表示（主＋追加。追加は名前つき）
function vwDmgSpans(nm, r) {
  if (r.damage) nm.append(setIconText(vwEl("span", "d"), "sword", r.damage));
  (r.dmore || []).forEach((x) => {
    const sp = setIconText(vwEl("span", "d"), "sword", "");
    if (x.label) sp.append(vwEl("span", "dl", x.label));
    sp.append(document.createTextNode(x.value));
    nm.append(sp);
  });
}
