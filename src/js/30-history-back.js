// ===== 戻る操作（スマホの戻るボタン・ブラウザの戻る）への対応 =====
// 画面の深さ（ホーム0 → グループ1.. → 編集/閲覧 → 編集からの閲覧）とダイアログの数を数えて、ブラウザの履歴と数をそろえる。
// 戻る操作が来たら、いちばん上のダイアログを閉じ、なければ画面の「戻る」ボタンを押したのと同じ動きにする。
(function () {
  const vis = (el) => el && !el.classList.contains("hidden");
  function openDialogs() {
    const list = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.id !== "guideBar" && vis(d) && d.isConnected);
    list.sort((a, b) => (parseInt(getComputedStyle(a).zIndex, 10) || 0) - (parseInt(getComputedStyle(b).zIndex, 10) || 0));
    return list;
  }
  function groupDepth() {
    let n = 0,
      id = typeof viewGroupId !== "undefined" ? viewGroupId : null;
    const seen = new Set();
    while (id && !seen.has(id) && n < 20) {
      seen.add(id);
      const g = managerData.groups.find((x) => x.id === id);
      if (!g) break;
      n++;
      id = groupParents(g)[0] || null;
    }
    return n;
  }
  function screenDepth() {
    const b = document.body.classList;
    if (b.contains("group-mode")) return Math.max(1, groupDepth());
    if (b.contains("editor-mode")) return groupDepth() + 1;
    if (b.contains("play-mode")) return groupDepth() + 1 + (typeof playFrom !== "undefined" && playFrom === "viewer" ? 1 : 0);
    if (b.contains("viewer-mode")) return groupDepth() + 1 + (typeof viewerSrc !== "undefined" && viewerSrc === "editor" ? 1 : 0);
    return 0;
  }
  const computeDepth = () => screenDepth() + openDialogs().length;
  const cur = () => (history.state && typeof history.state.d === "number" ? history.state.d : 0);
  let timer = 0;
  function sync() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const t = computeDepth(),
        c = cur();
      if (t > c) for (let i = c + 1; i <= t; i++) history.pushState({ d: i }, "", location.href);
      else if (t < c) history.go(t - c);
    }, 0);
  }
  function closeTopDialog() {
    const d = openDialogs().pop();
    if (!d) return false;
    const btns = [...d.querySelectorAll("button")].filter((b) => !b.classList.contains("hidden") && b.offsetParent !== null && !b.disabled);
    const t = (b) => b.textContent.trim();
    const pick =
      btns.find((b) => /(Close|Cancel)$/.test(b.id)) ||
      btns.find((b) => /^(←\s*)?(戻る|閉じる|キャンセル|やめる|×)$/.test(t(b)));
    if (pick) pick.click();
    else d.classList.add("hidden");
    return true;
  }
  function screenBack() {
    const b = document.body.classList;
    const click = (id) => document.getElementById(id).click();
    if (b.contains("play-mode")) click("playBack");
    else if (b.contains("viewer-mode")) click("viewerBack");
    else if (b.contains("editor-mode")) click("backHome");
    else if (b.contains("group-mode")) click("groupBack");
  }
  window.addEventListener("popstate", () => {
    const ui = computeDepth();
    if (cur() >= ui) {
      sync();
      return;
    }
    if (!closeTopDialog()) screenBack();
    sync();
  });
  // 画面の切り替え・ダイアログの開閉（class の変化、ダイアログの追加・削除）を見張る
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: true, childList: true });
  try {
    history.replaceState({ d: 0 }, "", location.href);
  } catch (e) {}
  sync();
})();
