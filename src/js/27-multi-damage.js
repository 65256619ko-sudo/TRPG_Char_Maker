// ===== 1つの技能に、ダメージ式を複数つける =====
// 「主」のダメージ式（.damage-value）に加えて、名前つきの追加ダメージ式（.dmg-extra）を何本でも足せる。
// 例：ショットガン 近距離 4d6／中距離 2d6／遠距離 1d6。チャパレでは【技能名（名前）】の別の行として出る。
// 保存形式：skills[].damageMore = [{label, value}]（なければ省略。古いデータはそのまま読める）
// すべて function 宣言（起動時の addSkill から呼ばれるため、巻き上げが効くように）。

// 追加欄の中身（空欄も含む）
function rowDamageExtras(r) {
  return [...r.querySelectorAll(".dmg-extra")].map((e) => ({
    label: e.querySelector(".dmg-x-label").value.trim(),
    value: e.querySelector(".dmg-x-value").value.trim(),
  }));
}
// 保存用：入力のあるものだけ。なければ undefined
function rowDamageMoreData(r) {
  const a = rowDamageExtras(r).filter((x) => x.label || x.value);
  return a.length ? a : undefined;
}
// 出力用：このの技能のダメージ式をすべて [{label, value}] で返す。
// label は【】に入れる名前。主は技能名（なければ「ダメージ判定」）、追加は「技能名（名前）」。名前が空なら「ダメージ2」…
function rowDamageList(r) {
  const base = r.querySelector(".skill-name").value.trim() || "ダメージ判定";
  const out = [];
  const p = r.querySelector(".damage-value").value.trim();
  if (p) out.push({ label: base, value: p });
  rowDamageExtras(r).forEach((x, i) => {
    if (x.value) out.push({ label: base + "（" + (x.label || "ダメージ" + (i + 2)) + "）", value: x.value });
  });
  return out;
}
function rowHasDamage(r) {
  return rowDamageList(r).length > 0;
}
// 式の中に技能名が出てくるか調べるための、ダメージ式の文字列（主＋追加）
function rowDamageTexts(r) {
  return [r.querySelector(".damage-value").value, ...rowDamageExtras(r).map((x) => x.value)];
}
function addDamageExtra(r, label, value) {
  const more = r.querySelector(".dmg-more-list");
  if (!more) return null;
  const e = document.createElement("div");
  e.className = "dmg-extra";
  const l = document.createElement("input");
  l.className = "dmg-x-label";
  l.placeholder = "名前（例：近距離）";
  l.setAttribute("aria-label", "追加ダメージ式の名前");
  l.value = label || "";
  const v = document.createElement("input");
  v.className = "dmg-x-value";
  v.placeholder = "例：2d6+DB";
  v.setAttribute("aria-label", "追加ダメージ式");
  v.value = value || "";
  const d = document.createElement("button");
  d.type = "button";
  d.className = "dmg-x-del danger";
  d.textContent = "×";
  d.title = "この追加ダメージ式を消す";
  d.setAttribute("aria-label", "この追加ダメージ式を消す");
  d.onclick = () => {
    e.remove();
    syncDamageUi(r);
    recalcSkillRow(r);
    r.dispatchEvent(new Event("input", { bubbles: true }));
  };
  [l, v].forEach((i) =>
    i.addEventListener("input", () => {
      syncDamageUi(r);
      recalcSkillRow(r);
    }),
  );
  e.append(l, v, d);
  more.append(e);
  return e;
}
function setRowDamageMore(r, arr) {
  r.querySelectorAll(".dmg-extra").forEach((e) => e.remove());
  (Array.isArray(arr) ? arr : []).forEach((x) => {
    if (x && (String(x.label || "").trim() || String(x.value || "").trim())) addDamageExtra(r, String(x.label || ""), String(x.value || ""));
  });
  syncDamageUi(r);
}
// 技能行に、追加欄と「＋ダメージ式を追加」を作る（addSkill から呼ぶ）
function buildDamageMore(r) {
  const wrap = r.querySelector(".dmg-wrap");
  if (!wrap || r.querySelector(".dmg-more")) return;
  const box = document.createElement("div");
  box.className = "dmg-more";
  const list = document.createElement("div");
  list.className = "dmg-more-list";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "dmg-add";
  add.textContent = "＋ダメージ式を追加";
  add.title = "この技能に、ダメージ式をもう1本足します（例：ショットガンの近距離・中距離・遠距離）";
  add.onclick = () => {
    const e = addDamageExtra(r, "", "");
    r.classList.add("dmg-open");
    delete r.dataset.dmgClosed;
    syncDamageUi(r);
    if (e) e.querySelector(".dmg-x-label").focus();
  };
  box.append(list, add);
  wrap.append(box);
}
