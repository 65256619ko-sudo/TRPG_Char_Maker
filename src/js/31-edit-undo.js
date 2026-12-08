// ===== 編集の取り消し・やり直し（変更ごとの状態を、できるだけ多く残す） =====
// 編集画面を開いてから、1つの操作ごとにフォーム全体の状態を1つ積む。↶ でひとつ前、↷ でやり直し。
// ・別の欄・別のボタンを触る直前に、それまでの変更を確定する（2回の変更が1回にまとまらないように）
// ・見た目が変わらない更新（出力文の再生成など）は履歴に数えず、↶↷ でも飛ばす（押しても変わらない、を防ぐ）
// ・途中まで戻って編集しても、先の状態は捨てずに残す
// ・件数と合計サイズに上限を置き、古い順に捨てる
(function () {
  const MAX_COUNT = 1000;
  const MAX_CHARS = 16000000; // 文字数の合計（約32MB）
  let stack = [], // { s: 復元用の全体, k: 見た目が同じかを比べる用 }
    idx = 0,
    total = 0,
    applying = false,
    timer = 0,
    touched = 0;
  const $ = (id) => document.getElementById(id);
  const inEditor = () => !$("editorView").classList.contains("hidden");
  function take() {
    const f = captureForm();
    return { s: JSON.stringify(f), k: JSON.stringify(slimForm(f)) };
  }
  function hasStep(dir) {
    for (let i = idx + dir; i >= 0 && i < stack.length; i += dir) if (stack[i].k !== stack[idx].k) return true;
    return false;
  }
  function buttons() {
    $("editUndo").disabled = !hasStep(-1);
    $("editRedo").disabled = !hasStep(1);
  }
  function replaceCur(e) {
    total += e.s.length - stack[idx].s.length;
    stack[idx] = e;
  }
  window.editHistReset = function () {
    clearTimeout(timer);
    const e = take();
    stack = [e];
    idx = 0;
    total = e.s.length;
    buttons();
  };
  // keepStash=true のときは「破棄を取り消す」の表示を消さない（破棄・取り消し自身の記録）
  window.editHistRecord = function (keepStash) {
    if (applying || !inEditor() || !stack.length) return;
    const e = take();
    if (e.k === stack[idx].k) {
      replaceCur(e); // 見た目は同じ：履歴は増やさず、中身だけ最新に
      return;
    }
    if (stack[idx + 1] && stack[idx + 1].k === e.k) {
      idx++;
      replaceCur(e);
    } else {
      // 途中まで戻ってから編集しても、先の状態は捨てずに残す。新しい状態は今の位置の直後に差し込む
      stack.splice(idx + 1, 0, e);
      idx++;
      total += e.s.length;
    }
    while (idx > 0 && (stack.length > MAX_COUNT || total > MAX_CHARS)) {
      total -= stack[0].s.length;
      stack.shift();
      idx--;
    }
    if (!keepStash && typeof discardStash !== "undefined" && discardStash) {
      discardStash = null;
      updateUndoUI();
    }
    buttons();
  };
  window.editHistFlush = function () {
    clearTimeout(timer);
    window.editHistRecord(true);
  };
  function schedule(ms) {
    touched = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => window.editHistRecord(), ms);
  }
  // ===== 戻した（やり直した）内容が分かるように、変わった欄へ移動して光らせる =====
  const ctlList = () =>
    [...view.querySelectorAll("input,select,textarea")].filter((e) => e.type !== "file" && e.type !== "button" && !e.closest("#editUndoBox"));
  const ctlVal = (e) => (e.type === "checkbox" || e.type === "radio" ? (e.checked ? "1" : "0") : e.value);
  const secOf = (e) => {
    const sec = e.closest("#editorView > section");
    return sec ? sec.id : "";
  };
  function ctlLabel(e) {
    let t = e.getAttribute("aria-label") || (e.closest("label") && e.closest("label").textContent) || e.placeholder || e.id || "";
    t = t.replace(/（[^）]*）/g, "").trim();
    const row = e.closest(".row, .skill-row, tr");
    const nm = row && row.querySelector("input[type=text], input:not([type])");
    if (nm && nm !== e && nm.value && !t.includes(nm.value)) t = nm.value + " " + t;
    return t.slice(0, 24) || "入力欄";
  }
  function flashChanged(beforeVals, beforeSecs, dir) {
    const after = ctlList();
    let targets = [];
    if (after.length === beforeVals.length) {
      after.forEach((e, i) => {
        if (ctlVal(e) !== beforeVals[i]) targets.push(e);
      });
    } else {
      // 行が増えた・減った：個数が変わった欄のかたまり（技能・ダメージなど）を示す
      const cnt = {};
      after.forEach((e) => (cnt[secOf(e)] = (cnt[secOf(e)] || 0) + 1));
      const secId = Object.keys({ ...cnt, ...beforeSecs }).find((k) => (cnt[k] || 0) !== (beforeSecs[k] || 0));
      const sec = secId && document.getElementById(secId);
      if (sec) targets = [sec];
    }
    if (!targets.length) return;
    const first = targets[0];
    const r0 = first.getBoundingClientRect();
    try {
      first.scrollIntoView({ block: "center" }); // 別のタブにある場合は、先にそのタブを開く
    } catch (e) {}
    targets.slice(0, 8).forEach((e) => {
      const box = e.closest(".row, .skill-row") || e;
      box.classList.remove("undo-flash");
      void box.offsetWidth;
      box.classList.add("undo-flash");
      setTimeout(() => box.classList.remove("undo-flash"), 1600);
    });
    const label = first.tagName === "SECTION" ? (first.querySelector("h2") ? first.querySelector("h2").textContent.trim() : "項目") : ctlLabel(first);
    toast((dir < 0 ? "↶ " : "↷ ") + label + (dir < 0 ? " を戻しました" : " をやり直しました"), 1800);
  }
  function go(dir) {
    window.editHistFlush();
    let to = idx + dir;
    while (to >= 0 && to < stack.length && stack[to].k === stack[idx].k) to += dir; // 見た目が同じ状態は飛ばす
    if (to < 0 || to >= stack.length) {
      buttons();
      return;
    }
    idx = to;
    applying = true;
    const bl = ctlList(),
      beforeVals = bl.map(ctlVal),
      beforeSecs = {};
    bl.forEach((e) => (beforeSecs[secOf(e)] = (beforeSecs[secOf(e)] || 0) + 1));
    try {
      restoreForm(JSON.parse(stack[idx].s));
      regenPaletteIfEmpty();
      replaceCur(take());
    } finally {
      applying = false;
    }
    if (typeof discardStash !== "undefined" && discardStash) {
      discardStash = null;
      updateUndoUI();
    }
    checkDirty();
    buttons();
    try {
      flashChanged(beforeVals, beforeSecs, dir);
    } catch (e) {}
    // 復元直後に画面側で遅れて値が整う場合があるので、操作がなければ少し後に今の見た目へ揃える
    const at = Date.now(),
      my = idx;
    [400, 1500].forEach((ms) =>
      setTimeout(() => {
        if (touched < at && idx === my && !applying) replaceCur(take());
      }, ms),
    );
  }
  window.__editHist = () => ({ stack: stack.map((e) => e.s), idx });
  $("editUndo").addEventListener("click", () => go(-1));
  $("editRedo").addEventListener("click", () => go(1));
  const view = $("editorView");
  // 別の欄・別のボタンを触る直前に、それまでの変更を確定する
  ["pointerdown", "focusin"].forEach((t) => view.addEventListener(t, () => window.editHistFlush(), true));
  view.addEventListener("change", () => schedule(0));
  view.addEventListener("input", () => schedule(500));
  ["click", "keyup"].forEach((t) => view.addEventListener(t, () => schedule(120)));
  // ボタン操作などで、入力イベントを伴わずに内容が変わる場合の取りこぼし対策（見た目が同じなら増えない）
  setInterval(() => {
    if (inEditor() && !document.hidden && !applying) window.editHistRecord();
  }, 2500);
})();
