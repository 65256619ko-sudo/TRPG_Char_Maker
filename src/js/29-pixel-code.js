// ===== 画像に「キャラ情報コード」のページを足す（LINEなどで画像を再圧縮しても、読み込めるように） =====
// 画像ファイルの中のメタデータ（28-share-hub.js の tEXt）は、LINEなどが画像を再圧縮すると消える。
// そこで、キャラ情報そのものを「白黒の四角のマス目」にして、画像のページとして描いておく（QRコードに似た、このツール専用のもの）。
// ・四角い太枠の中に、N×N のマス目。1マスは「色つき」で、1マスに3ビット（赤・緑・青のそれぞれが 光る／光らない の8色）を持たせて、小さくしてある。
//   誤りがあっても直せるように、リード・ソロモン符号（RS(255,223)）で守る。
// ・マスの大きさは 6px。画像が縮小・JPEG化されても、枠の大きさからマスの位置を割り出して読む。
// ・読み取りは画像ファイルから（カメラの撮影ではない：傾きや歪みは想定しない）。
// すべて function 宣言／var（起動後に使うため）。外部ライブラリは使っていない。

var PC_SIZES = [48, 64, 80, 96, 112, 128, 144]; // マス目の一辺の数（小さい順に、入る最初のものを使う）
var PC_B = 3; // 1マスのビット数（3＝8色）
var PC_CELL = 6; // 1マスの大きさ（px）
var PC_NSYM = 32; // 1ブロック255バイトのうち、誤り訂正が32バイト（データは223バイト）
var GF_EXP = new Uint8Array(512),
  GF_LOG = new Uint8Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
function gfMul(a, b) {
  return a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;
}
function gfDiv(a, b) {
  return a ? GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255] : 0;
}
function gfInv(a) {
  return GF_EXP[255 - GF_LOG[a]];
}
function polyScale(p, x) {
  return p.map((c) => gfMul(c, x));
}
function polyAdd(p, q) {
  const r = new Array(Math.max(p.length, q.length)).fill(0);
  for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i];
  for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i];
  return r;
}
function polyMul(p, q) {
  const r = new Array(p.length + q.length - 1).fill(0);
  for (let j = 0; j < q.length; j++) for (let i = 0; i < p.length; i++) r[i + j] ^= gfMul(p[i], q[j]);
  return r;
}
function polyEval(p, x) {
  let y = p[0];
  for (let i = 1; i < p.length; i++) y = gfMul(y, x) ^ p[i];
  return y;
}
var rsGenCache = null;
function rsGen(nsym) {
  if (rsGenCache && rsGenCache.n === nsym) return rsGenCache.g;
  let g = [1];
  for (let i = 0; i < nsym; i++) g = polyMul(g, [1, GF_EXP[i]]);
  rsGenCache = { n: nsym, g };
  return g;
}
// data（配列）にチェック用のバイトを足して返す
function rsEncode(data, nsym) {
  const gen = rsGen(nsym),
    out = data.concat(new Array(nsym).fill(0));
  for (let i = 0; i < data.length; i++) {
    const c = out[i];
    if (c) for (let j = 1; j < gen.length; j++) out[i + j] ^= gfMul(gen[j], c);
  }
  return data.concat(out.slice(data.length));
}
function rsSyndromes(msg, nsym) {
  const s = [0];
  for (let i = 0; i < nsym; i++) s.push(polyEval(msg, GF_EXP[i]));
  return s;
}
// 誤りを直した（データ部分の）配列を返す。直せなければ null
function rsDecode(msgIn, nsym) {
  const msg = msgIn.slice(),
    synd = rsSyndromes(msg, nsym);
  if (Math.max(...synd) === 0) return msg.slice(0, msg.length - nsym);
  const fs = synd.slice(1);
  let errLoc = [1],
    oldLoc = [1];
  for (let i = 0; i < nsym; i++) {
    let delta = fs[i];
    for (let j = 1; j < errLoc.length; j++) delta ^= gfMul(errLoc[errLoc.length - 1 - j], fs[i - j]);
    oldLoc = oldLoc.concat([0]);
    if (delta) {
      if (oldLoc.length > errLoc.length) {
        const nl = polyScale(oldLoc, delta);
        oldLoc = polyScale(errLoc, gfInv(delta));
        errLoc = nl;
      }
      errLoc = polyAdd(errLoc, polyScale(oldLoc, delta));
    }
  }
  while (errLoc.length && errLoc[0] === 0) errLoc.shift();
  const errs = errLoc.length - 1;
  if (errs * 2 > nsym) return null;
  const loc = errLoc.slice().reverse(),
    pos = [];
  for (let i = 0; i < msg.length; i++) if (polyEval(loc, GF_EXP[i]) === 0) pos.push(msg.length - 1 - i);
  if (pos.length !== errs) return null;
  const coefPos = pos.map((p) => msg.length - 1 - p);
  let eloc = [1];
  coefPos.forEach((c) => (eloc = polyMul(eloc, polyAdd([1], [GF_EXP[c % 255], 0]))));
  const prod = polyMul(synd.slice().reverse(), eloc);
  let rem = prod.slice(Math.max(0, prod.length - (eloc.length - 1 + 1)));
  while (rem.length < eloc.length) rem.unshift(0);
  const X = coefPos.map((c) => GF_EXP[c % 255]);
  const E = new Array(msg.length).fill(0);
  X.forEach((Xi, i) => {
    const Xinv = gfInv(Xi);
    let prime = 1;
    X.forEach((Xj, j) => {
      if (j !== i) prime = gfMul(prime, 1 ^ gfMul(Xinv, Xj));
    });
    const y = gfMul(Xi, polyEval(rem, Xinv));
    E[pos[i]] = gfDiv(y, prime);
  });
  const fixed = polyAdd(msg, E);
  if (Math.max(...rsSyndromes(fixed, nsym)) !== 0) return null;
  return fixed.slice(0, fixed.length - nsym);
}

function pcCrc32(bytes) {
  return crc32(Uint8Array.from(bytes));
}
// 並びを散らす（連続した読み取りミスを、いくつものブロックに分ける）ためのマスク
function pcMask(i) {
  let x = 0x9e3779b9 ^ (i * 2654435761);
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  return (x >>> 0) & 0xff;
}
function pcBlocks(N) {
  return Math.floor(Math.floor((N * N * PC_B) / 8) / 255);
}
// kind（'d' など1文字）と bytes から、マス目（N と 0/1 の並び）を作る。入らなければ null
function pcEncode(kind, bytes) {
  const len = bytes.length,
    body = [kind.charCodeAt(0), ...bytes],
    crc = pcCrc32(body),
    payload = [0x54, 0x43, (len >> 8) & 255, len & 255, ...body, (crc >>> 24) & 255, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255];
  if (len > 65535) return null;
  const N = PC_SIZES.find((n) => pcBlocks(n) * (255 - PC_NSYM) >= payload.length);
  if (!N) return null;
  const nb = pcBlocks(N),
    dlen = 255 - PC_NSYM,
    enc = [];
  for (let b = 0; b < nb; b++) {
    const chunk = payload.slice(b * dlen, (b + 1) * dlen);
    while (chunk.length < dlen) chunk.push(0);
    enc.push(rsEncode(chunk, PC_NSYM));
  }
  const total = Math.ceil((N * N * PC_B) / 8),
    raw = new Array(total).fill(0);
  for (let b = 0; b < nb; b++) for (let i = 0; i < 255; i++) raw[i * nb + b] = enc[b][i];
  const bits = new Uint8Array(N * N * PC_B);
  for (let k = 0; k < total; k++) {
    const v = raw[k] ^ pcMask(k);
    for (let t = 0; t < 8; t++) {
      const idx = k * 8 + t;
      if (idx < bits.length) bits[idx] = (v >> (7 - t)) & 1;
    }
  }
  // 3ビットずつを1マスの値（0〜7）にする
  const cells = new Uint8Array(N * N);
  for (let i = 0; i < cells.length; i++) {
    let v = 0;
    for (let t = 0; t < PC_B; t++) v = (v << 1) | bits[i * PC_B + t];
    cells[i] = v;
  }
  return { N, bits, cells };
}
// マス目（bits）から {kind, bytes}。直せなければ null
function pcDecodeBits(N, bits) {
  const nb = pcBlocks(N),
    total = Math.ceil((N * N * PC_B) / 8),
    raw = new Array(total).fill(0);
  for (let k = 0; k < total; k++) {
    let v = 0;
    for (let t = 0; t < 8; t++) v = (v << 1) | (bits[k * 8 + t] || 0);
    raw[k] = v ^ pcMask(k);
  }
  const dlen = 255 - PC_NSYM;
  let payload = [];
  for (let b = 0; b < nb; b++) {
    const blk = [];
    for (let i = 0; i < 255; i++) blk.push(raw[i * nb + b]);
    const d = rsDecode(blk, PC_NSYM);
    if (!d) return null;
    payload = payload.concat(d);
    if (b === 0 && !(d[0] === 0x54 && d[1] === 0x43)) return null; // 合言葉が違う
  }
  const len = (payload[2] << 8) | payload[3];
  if (5 + len + 4 > payload.length) return null;
  const body = payload.slice(4, 5 + len),
    c = payload.slice(5 + len, 9 + len),
    crc = ((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | c[3]) >>> 0;
  if (pcCrc32(body) !== crc) return null;
  return { kind: String.fromCharCode(body[0]), bytes: Uint8Array.from(body.slice(1)) };
}

// ---------- 画像にする（キャラ情報コードのページ） ----------
// code：共有コード（先頭が形式、残りがbase64url）。入らなければ null
async function pcRenderPage(name, code) {
  const enc = pcEncode(code[0], Array.from(b64urlDecode(code.slice(1))));
  if (!enc) return null;
  const N = enc.N,
    cell = PC_CELL,
    side = (N + 4) * cell,
    PW = Math.max(side + 80, 600),
    x0 = Math.floor((PW - side) / 2),
    y0 = 96,
    H = y0 + side + 28;
  const cv = document.createElement("canvas");
  cv.width = PW;
  cv.height = H;
  const g = cv.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, PW, H);
  g.fillStyle = "#111";
  g.textBaseline = "top";
  g.font = "bold 28px sans-serif";
  g.fillText("キャラ情報コード　" + String(name || "").slice(0, 18), x0, 14);
  g.font = "16px sans-serif";
  g.fillText("このツールの「読み込み」で、この画像を選ぶと、キャラを取り込めます。", x0, 54);
  g.fillText("（見やすい画像のほうは、別の画像です）", x0, 74);
  g.fillStyle = "#000";
  g.fillRect(x0, y0, side, side);
  g.fillStyle = "#fff";
  g.fillRect(x0 + 2 * cell, y0 + 2 * cell, N * cell, N * cell);
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      const v = enc.cells[r * N + c];
      g.fillStyle = "rgb(" + (v & 4 ? 255 : 0) + "," + (v & 2 ? 255 : 0) + "," + (v & 1 ? 255 : 0) + ")";
      g.fillRect(x0 + (2 + c) * cell, y0 + (2 + r) * cell, cell, cell);
    }
  return await new Promise((res) => cv.toBlob(res, "image/png"));
}
// ImageData から {kind, bytes}。見つからなければ null
function pcDecodeImage(id) {
  const w = id.width,
    h = id.height,
    n = w * h,
    gray = new Uint8Array(n),
    hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) {
    const v = (id.data[i * 4] * 77 + id.data[i * 4 + 1] * 150 + id.data[i * 4 + 2] * 29) >> 8;
    gray[i] = v;
    hist[v]++;
  }
  // 白と黒の分かれ目（大津の方法）
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0,
    sB = 0,
    best = -1,
    thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB,
      mF = (sum - sB) / wF,
      v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) {
      best = v;
      thr = t;
    }
  }
  // 太枠の上の辺：画像の幅の4割より長く黒が続く、いちばん上の行
  let fy = -1,
    fx = 0,
    fw = 0;
  for (let y = 0; y < h && fy < 0; y++) {
    let run = 0,
      bestRun = 0,
      bestStart = 0;
    for (let x = 0; x < w; x++) {
      if (gray[y * w + x] <= thr) {
        run++;
        if (run > bestRun) {
          bestRun = run;
          bestStart = x - run + 1;
        }
      } else run = 0;
    }
    if (bestRun >= w * 0.4) {
      fy = y;
      fx = bestStart;
      fw = bestRun;
    }
  }
  if (fy < 0) return null;
  // マスの中ほどの色（赤・緑・青）の平均。それぞれ 128 より大きければ 1
  const sample = (cx, cy, half) => {
    let sr = 0,
      sg = 0,
      sb = 0,
      k = 0;
    for (let y = Math.max(0, Math.round(cy - half)); y <= Math.min(h - 1, Math.round(cy + half)); y++)
      for (let x = Math.max(0, Math.round(cx - half)); x <= Math.min(w - 1, Math.round(cx + half)); x++) {
        const i = (y * w + x) * 4;
        sr += id.data[i];
        sg += id.data[i + 1];
        sb += id.data[i + 2];
        k++;
      }
    if (!k) return 0;
    return (sr / k > 128 ? 4 : 0) | (sg / k > 128 ? 2 : 0) | (sb / k > 128 ? 1 : 0);
  };
  for (const N of PC_SIZES) {
    const cell = fw / (N + 4);
    if (cell < 1.5 || fy + fw > h + 3) continue;
    const bits = new Uint8Array(N * N * PC_B),
      half = Math.max(0.4, cell * 0.22);
    for (let r = 0; r < N; r++)
      for (let c = 0; c < N; c++) {
        const v = sample(fx + (c + 2.5) * cell, fy + (r + 2.5) * cell, half),
          i = (r * N + c) * PC_B;
        for (let t = 0; t < PC_B; t++) bits[i + t] = (v >> (PC_B - 1 - t)) & 1;
      }
    const d = pcDecodeBits(N, bits);
    if (d) return d;
  }
  return null;
}
// 画像ファイルから共有コードを取り出す（キャラ情報コードのページ）。なければ null
async function pcExtractShare(file) {
  try {
    const bmp = await createImageBitmap(file);
    let w = bmp.width,
      h = bmp.height;
    const k = Math.min(1, 4096 / Math.max(w, h));
    w = Math.round(w * k);
    h = Math.round(h * k);
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    const d = pcDecodeImage(g.getImageData(0, 0, w, h));
    return d ? d.kind + b64urlEncode(d.bytes) : null;
  } catch (e) {
    return null;
  }
}
