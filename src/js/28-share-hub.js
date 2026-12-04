// ===== 「共有・出力」と「反映・読み込み」：ばらばらだったボタンを、それぞれ1つの入口にまとめる =====
// ・共有・出力：ホームのカードの「⋯」／編集画面の「その他」／閲覧画面の「共有」から開く。方法（リンク・画像・ファイル・印刷・ココフォリア用）を選ぶ。
// ・反映・読み込み：ホームの「読み込み」／編集画面の「その他」から開く。方法（ファイル・貼り付け・共有リンク・画像）を選ぶ。
// ・画像（PNG）には、キャラ情報（共有コード）を埋め込む。その画像を「読み込み」で選ぶと、キャラを取り込める。
// 注意：このファイルは起動処理より後ろ。起動時に呼ばれる関数は function 宣言、トップレベルの変数は var を使う。

// ---------- PNG にキャラ情報を埋め込む／取り出す ----------
var PNG_KEY = "TRPGChar"; // tEXt チャンクのキーワード
var crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunks(u8) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (u8.length < 20 || sig.some((v, i) => u8[i] !== v)) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = [];
  let p = 8;
  while (p + 12 <= u8.length) {
    const len = dv.getUint32(p),
      type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    if (p + 12 + len > u8.length) break;
    out.push({ type, start: p, len, data: u8.subarray(p + 8, p + 8 + len) });
    p += 12 + len;
    if (type === "IEND") break;
  }
  return out;
}
// blob（PNG）に、text（ASCIIのみ）を tEXt チャンクとして足した blob を返す。失敗したら元の blob
async function pngEmbed(blob, text) {
  try {
    const u8 = new Uint8Array(await blob.arrayBuffer()),
      ch = pngChunks(u8);
    if (!ch) return blob;
    const iend = ch.find((c) => c.type === "IEND");
    if (!iend) return blob;
    const body = new Uint8Array(PNG_KEY.length + 1 + text.length);
    for (let i = 0; i < PNG_KEY.length; i++) body[i] = PNG_KEY.charCodeAt(i);
    for (let i = 0; i < text.length; i++) body[PNG_KEY.length + 1 + i] = text.charCodeAt(i) & 0xff;
    const typed = new Uint8Array(4 + body.length);
    typed.set([0x74, 0x45, 0x58, 0x74]); // "tEXt"
    typed.set(body, 4);
    const chunk = new Uint8Array(12 + body.length),
      dv = new DataView(chunk.buffer);
    dv.setUint32(0, body.length);
    chunk.set(typed, 4);
    dv.setUint32(8 + body.length, crc32(typed));
    return new Blob([u8.subarray(0, iend.start), chunk, u8.subarray(iend.start)], { type: "image/png" });
  } catch (e) {
    return blob;
  }
}
// 画像ファイルから共有コードを取り出す。なければ null
async function pngExtractShare(file) {
  try {
    const ch = pngChunks(new Uint8Array(await file.arrayBuffer()));
    if (!ch) return null;
    for (const c of ch) {
      if (c.type !== "tEXt") continue;
      const z = c.data.indexOf(0);
      if (z < 0) continue;
      const key = String.fromCharCode(...c.data.subarray(0, z));
      if (key === PNG_KEY) return String.fromCharCode(...c.data.subarray(z + 1));
    }
  } catch (e) {}
  return null;
}
function isImageFile(f) {
  return /^image\//.test(f.type || "") || /\.(png|jpe?g|webp)$/i.test(f.name || "");
}
// 画像を選んだとき：キャラ情報が入っていれば、確認して新規キャラとして開く
async function openCharacterFromImage(file) {
  // 画像のメタデータ（元のファイルのまま）→ だめなら、画像の中に描かれた「キャラ情報コード」のページ（再圧縮されていてもよい）
  const code = (await pngExtractShare(file)) || (await pcExtractShare(file));
  if (!code) {
    toast("この画像には、キャラ情報が入っていません。「キャラ情報コード」と書かれた画像（最後の1枚）を選んでください。見つからなければ、送った人にリンクをもらってください", 7000);
    return false;
  }
  await openShareCode(code, () => {});
  return true;
}
// 閲覧画面のキャラの共有コード（画像に埋め込む用。ロックメモと画像は入れない）
async function vwShareCode(lite) {
  let st = null;
  const prevSecret = shareIncludeSecret;
  try {
    if (viewerSrc === "list") {
      const c = cardRecord(viewerId);
      if (!c) return null;
      st = cardLoadBackground(c);
      await new Promise((r) => setTimeout(r, 0));
    }
    shareIncludeSecret = false;
    const obj = await buildShareObject(112, true);
    delete obj.toolImages;
    delete obj.toolImageActive;
    if (lite) {
      if (obj.data) obj.data.memo = ""; // 長すぎるときの短縮版：メモ欄と追加情報は省く
      delete obj.toolExtra;
    }
    return await packShare(JSON.stringify(obj));
  } catch (e) {
    return null;
  } finally {
    shareIncludeSecret = prevSecret;
    if (st) cardUnloadBackground(st);
  }
}

// ---------- 入口のダイアログ（共有・出力／反映・読み込み） ----------
var hubEl = null;
function hubClose() {
  if (hubEl) hubEl.remove();
  hubEl = null;
}
function hubOpen(title, who, items, note) {
  hubClose();
  const d = document.createElement("div");
  d.id = "hubDialog";
  d.setAttribute("role", "dialog");
  d.setAttribute("aria-modal", "true");
  const card = document.createElement("div");
  card.className = "delete-dialog-card out-card";
  const top = document.createElement("div");
  top.className = "growth-top";
  const back = document.createElement("button");
  back.type = "button";
  back.textContent = "← 戻る";
  back.onclick = hubClose;
  const h = document.createElement("h2");
  h.textContent = title;
  top.append(back, h);
  card.append(top);
  if (who) {
    const w = document.createElement("p");
    w.className = "out-who";
    w.textContent = who;
    card.append(w);
  }
  let list = null;
  items.forEach((it) => {
    if (it.head) {
      const hd = document.createElement("div");
      hd.className = "out-h";
      hd.textContent = it.head;
      card.append(hd);
      list = document.createElement("div");
      list.className = "hub-list";
      card.append(list);
      return;
    }
    if (!list) {
      list = document.createElement("div");
      list.className = "hub-list";
      card.append(list);
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hub-item";
    const t = document.createElement("b");
    t.textContent = it.label;
    const s = document.createElement("small");
    s.textContent = it.desc || "";
    b.append(t, s);
    b.onclick = async () => {
      hubClose();
      await new Promise((r) => setTimeout(r, 30));
      try {
        await it.run();
      } catch (e) {
        toast("できませんでした：" + (e.message || String(e)));
      }
    };
    list.append(b);
  });
  if (note) {
    const n = document.createElement("p");
    n.className = "hint";
    n.textContent = note;
    card.append(n);
  }
  d.append(card);
  d.addEventListener("click", (e) => {
    if (e.target === d) hubClose();
  });
  document.body.append(d);
  hubEl = d;
}
// 共有・出力。ctx：{kind:"card", id} ／ {kind:"editor"} ／ {kind:"viewer"}
function openShareHub(ctx) {
  let kind = ctx.kind,
    id = ctx.id,
    who = "";
  if (kind === "viewer") {
    if (viewerSrc === "editor") kind = "editor";
    else {
      kind = "card";
      id = viewerId;
    }
  }
  if (kind === "card") {
    const c = cardRecord(id);
    if (!c) return;
    who = c.name || "名称未設定";
  } else who = (document.getElementById("charName").value || "").trim() || "名称未設定";
  const inViewer = ctx.kind === "viewer";
  // 画像・印刷は閲覧画面で作る。閲覧画面が開いていなければ開いてから実行する
  const viaViewer = (fn) => async () => {
    if (!inViewer) {
      if (kind === "card") showViewer(id);
      else showViewerFromEditor();
      await new Promise((r) => setTimeout(r, 120));
    }
    await fn();
  };
  const shareRun = (mode) => () => (kind === "card" ? cardShare(id, mode) : mode === "file" ? shareWithImages() : shareLink());
  const items = [
    { head: "見せる・送る" },
    { label: "画像", desc: "閲覧画面を画像に（長いときは複数枚）。キャラ情報入りで、あとから読み込めます", run: viaViewer(() => vwExportImage()) },
    { label: "リンク（URL）", desc: "開くだけで取り込めるリンクをコピー。LINEなどに貼れます", run: shareRun("link") },
    { label: "ファイル（画像つき）", desc: "画像ごと、友達のこのツールに渡せるファイル", run: shareRun("file") },
    { label: "印刷・PDF", desc: "閲覧画面を、明るい配色で印刷／PDFに", run: viaViewer(() => vwPrint()) },
    { head: "ココフォリアに出す" },
    {
      label: "チャパレ・駒（JSON）",
      desc: "コピー／ファイル保存。設定もここで変えられます",
      run: () => {
        if (kind === "card") return openOutputDialog(id);
        if (inViewer) returnToEditorFromViewer();
        showEditorTab("out");
        const el = document.getElementById("generate");
        if (el) el.scrollIntoView({ block: "center" });
      },
    },
  ];
  hubOpen("共有・出力", who, items);
}
// 反映・読み込み。ctx：{kind:"home"} ／ {kind:"editor"}
function openImportHub(ctx) {
  const pickImg = () => {
    const f = document.getElementById("imgPickFile");
    f.value = "";
    f.click();
  };
  const items =
    ctx.kind === "home"
      ? [
          { head: "新しいキャラとして読み込む" },
          { label: "ファイルを選ぶ", desc: "バックアップ／ココフォリアのJSON／いあきゃらのテキスト／キャラ情報入りの画像（自動で判別）", run: () => document.getElementById("backupFile").click() },
          { label: "共有リンクを貼り付ける", desc: "LINEなどで届いたリンク。途中で空白や改行が入っていてもOK", run: () => openShareFromPaste() },
        ]
      : [
          { head: "いまのキャラに反映する" },
          {
            label: "JSON・いあきゃらテキストを貼り付け",
            desc: "ココフォリアのJSON／いあきゃらのテキスト（ファイルも選べます）",
            run: () => document.getElementById("openJsonImport").click(),
          },
          {
            label: "チャパレの内容をフォームへ",
            desc: "手で直したチャットパレットを、入力欄に戻します",
            run: () => document.getElementById("reflectPalette").click(),
          },
          { head: "新しいキャラとして開く" },
          { label: "共有リンクを貼り付ける", desc: "LINEなどで届いたリンク", run: () => openShareFromPaste() },
          { label: "キャラ情報入りの画像から", desc: "このツールで作った画像（元のファイルのまま）", run: pickImg },
        ];
  hubOpen(ctx.kind === "home" ? "読み込み" : "反映・読み込み", "", items);
}
(function () {
  const f = document.getElementById("imgPickFile");
  if (f)
    f.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) await openCharacterFromImage(file);
    });
  const bind = (id, fn) => {
    const el = document.getElementById(id);
    if (el) el.onclick = fn;
  };
  bind("openShareHubEditor", () => {
    document.getElementById("editorMenu").classList.add("hidden");
    document.getElementById("editorMore").setAttribute("aria-expanded", "false");
    openShareHub({ kind: "editor" });
  });
  bind("openImportHubEditor", () => {
    document.getElementById("editorMenu").classList.add("hidden");
    document.getElementById("editorMore").setAttribute("aria-expanded", "false");
    openImportHub({ kind: "editor" });
  });
  bind("viewerShare", () => openShareHub({ kind: "viewer" }));
})();
