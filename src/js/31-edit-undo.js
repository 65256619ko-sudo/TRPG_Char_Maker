// ===== 編集の取り消し・やり直し（変更ごとの状態を、できるだけ多く残す） =====
// 編集画面を開いてから、入力が落ち着くたび（または欄を離れたとき）にフォーム全体の状態を1つ積む。
// ↶ でひとつ前の状態、↷ でやり直し。メモリを使いすぎないよう、件数と合計サイズに上限を置き、古いものから捨てる。
(function () {
  const MAX_COUNT = 1000;
  const MAX_CHARS = 16000000; // 文字数の合計（約32MB）。超えたら古い順に捨てる
  let stack = [],
    idx = 0,
    total = 0,
    applying = false,
    timer = 0;
  const snap = () => JSON.stringify(captureForm());
  const $ = (id) => document.getElementById(id);
  const inEditor = () => !$("editorView").classList.contains("hidden");
  function buttons() {
    $("editUndo").disabled = idx <= 0;
    $("editRedo").disabled = idx >= stack.length - 1;
  }
  window.editHistReset = function () {
    clearTimeout(timer);
    const s = snap();
    stack = [s];
    idx = 0;
    total = s.length;
    buttons();
  };
  // keepStash=true のときは「破棄を取り消す」の表示を消さない（破棄・取り消し自身の記録）
  window.editHistRecord = function (keepStash) {
    if (applying || !inEditor() || !stack.length) return;
    const s = snap();
    if (s === stack[idx]) return;
    // 途中まで戻ってから編集しても、先の状態（↷で行ける分）は捨てずに残す。新しい状態は今の位置の直後に差し込む
    if (stack[idx + 1] === s) idx++;
    else {
      stack.splice(idx + 1, 0, s);
      idx++;
      total += s.length;
    }
    while (idx > 0 && (stack.length > MAX_COUNT || total > MAX_CHARS)) {
      total -= stack[0].length;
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
  let touched = 0; // 最後に入力などがあった時刻
  function schedule(ms) {
    touched = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => window.editHistRecord(), ms);
  }
  function go(to) {
    window.editHistFlush();
    if (to < 0 || to >= stack.length) return;
    idx = to;
    applying = true;
    try {
      restoreForm(JSON.parse(stack[idx]));
      regenPaletteIfEmpty();
      const ns = snap();
      total += ns.length - stack[idx].length;
      stack[idx] = ns;
    } finally {
      applying = false;
    }
    if (typeof discardStash !== "undefined" && discardStash) {
      discardStash = null;
      updateUndoUI();
    }
    checkDirty();
    buttons();
    // 復元直後に画面側で遅れて値が整う場合があるので、操作がなければ少し後に今の見た目へ揃える（履歴を増やさない）
    const at = Date.now(),
      my = idx;
    [400, 1500].forEach((ms) =>
      setTimeout(() => {
        if (touched < at && idx === my && !applying) {
          const ns2 = snap();
          total += ns2.length - stack[idx].length;
          stack[idx] = ns2;
        }
      }, ms),
    );
  }
  $("editUndo").addEventListener("click", () => go(idx - 1));
  $("editRedo").addEventListener("click", () => go(idx + 1));
  const view = $("editorView");
  view.addEventListener("change", () => schedule(0));
  ["input", "click", "pointerup", "keyup"].forEach((t) => view.addEventListener(t, () => schedule(800)));
  // ボタン操作などで、入力イベントを伴わずに内容が変わる場合の取りこぼし対策
  setInterval(() => {
    if (inEditor() && !document.hidden && !applying) window.editHistRecord();
  }, 2500);
})();
