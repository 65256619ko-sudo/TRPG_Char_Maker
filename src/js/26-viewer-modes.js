// ===== 閲覧モードの改善：シンプル／くわしく、確認印、戦闘欄、画像・PDFでの書き出し =====
// 起動時に呼ばれるものはないので、トップレベルの var / function だけで書く。
var vwCur = null; // いま閲覧しているキャラ（{name, form}）。モード切替で描き直すために覚えておく
var vwImgUrl = "";
var vwImgBlob = null;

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
  const bi = vwEl("button", "small-btn", "画像にする");
  bi.type = "button";
  bi.onclick = vwExportImage;
  const bp = vwEl("button", "small-btn", "印刷・PDF");
  bp.type = "button";
  bp.onclick = vwPrint;
  ex.append(bi, bp);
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
function vwFileName(ext) {
  const n = ((vwCur && vwCur.name) || "character").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "character";
  return n + "." + ext;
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
async function vwRenderPng() {
  const W = 480;
  const src = document.getElementById("viewerBody");
  const cs = getComputedStyle(document.body);
  const wrap = document.createElement("div");
  wrap.className = document.body.className.replace(/\bhidden\b/g, "");
  wrap.style.cssText = "position:fixed;left:-99999px;top:0;width:" + W + "px;box-sizing:border-box;padding:12px;background:" + (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? cs.backgroundColor : "#0d1020") + ";color:" + cs.color + ";font-family:" + cs.fontFamily + ";font-size:" + cs.fontSize + ";line-height:" + cs.lineHeight + ";";
  const clone = src.cloneNode(true);
  clone.querySelectorAll(".vw-noexport, .vw-tools, .vw-cats").forEach((e) => e.remove());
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
  wrap.append(clone);
  document.body.append(wrap);
  try {
    const H = Math.ceil(wrap.scrollHeight);
    wrap.removeAttribute("style");
    wrap.style.cssText = "width:" + W + "px;height:" + H + "px;box-sizing:border-box;padding:12px;background:" + (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" ? cs.backgroundColor : "#0d1020") + ";color:" + cs.color + ";font-family:" + cs.fontFamily + ";font-size:" + cs.fontSize + ";line-height:" + cs.lineHeight + ";";
    wrap.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    const xhtml = new XMLSerializer().serializeToString(wrap);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject x="0" y="0" width="100%" height="100%"><style>' + vwCollectCss().replace(/]]>/g, "]] >") + "</style>" + xhtml + "</foreignObject></svg>";
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error("画像の組み立てに失敗しました"));
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
    const scale = Math.max(1, Math.min(2, 12000 / H));
    const cv = document.createElement("canvas");
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    const ctx = cv.getContext("2d");
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("画像を書き出せませんでした"))), "image/png"));
  } finally {
    wrap.remove();
  }
}
async function vwExportImage() {
  if (!vwCur) return;
  toast("画像を作っています…");
  try {
    const blob = await vwRenderPng();
    if (vwImgUrl) URL.revokeObjectURL(vwImgUrl);
    vwImgBlob = blob;
    vwImgUrl = URL.createObjectURL(blob);
    document.getElementById("vwImgPreview").src = vwImgUrl;
    let canShare = false;
    try {
      const file = new File([blob], vwFileName("png"), { type: "image/png" });
      canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    } catch (e) {}
    document.getElementById("vwImgShare").classList.toggle("hidden", !canShare);
    document.getElementById("vwImgDialog").classList.remove("hidden");
  } catch (e) {
    toast("画像にできませんでした：" + (e.message || String(e)) + "。「印刷・PDF」をお使いください");
  }
}
function vwCloseImg() {
  document.getElementById("vwImgDialog").classList.add("hidden");
  document.getElementById("vwImgPreview").removeAttribute("src");
  if (vwImgUrl) URL.revokeObjectURL(vwImgUrl);
  vwImgUrl = "";
  vwImgBlob = null;
}
function vwPrint() {
  document.body.classList.add("vw-printing");
  const done = () => {
    document.body.classList.remove("vw-printing");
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
  el("vwImgSave").onclick = () => {
    if (!vwImgUrl) return;
    const a = document.createElement("a");
    a.href = vwImgUrl;
    a.download = vwFileName("png");
    document.body.append(a);
    a.click();
    a.remove();
    toast("画像を保存しました");
  };
  el("vwImgShare").onclick = async () => {
    if (!vwImgBlob) return;
    try {
      await navigator.share({ files: [new File([vwImgBlob], vwFileName("png"), { type: "image/png" })], title: (vwCur && vwCur.name) || "" });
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
