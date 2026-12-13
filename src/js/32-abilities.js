// ===== 自作の術・能力：ルールを先に決めておき、n を入れたらすぐ出力 =====
// 例）粘土人形：コスト「nMP」、決定ルール「STR=nd6／CON=nd6+2／SIZ=nd6／DEX=nd6／装甲=n」
// データはキャラクターの保存データ（abilities）に入る。 { id, name, cost, desc, effect, rules:[{label, formula}], n }
(function () {
  const $ = (id) => document.getElementById(id);
  const norm = (t) =>
    String(t == null ? "" : t)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[Ｄ]/g, "d")
      .replace(/[＋－×÷（）]/g, (m) => ({ "＋": "+", "－": "-", "×": "*", "÷": "/", "（": "(", "）": ")" })[m]);
  // n（または全角のｎ）を数字に置き換える。nd6・nMP・n時間 は置き換え、none・and などの英単語の中は触らない
  window.abSub = function (text, n) {
    return String(text == null ? "" : text).replace(/(?<![A-Za-z0-9_])[nｎ](?=[dDｄＤ][\dA-Z\u3040-\u30ff\u3400-\u9fff]|(?![a-z]))/g, String(n));
  };
  // 式の中の名前（MP・POW・SAN など）を、そのキャラの数値に置き換える。MPd6・1dMP・{MP}d6・3d6+MP・POW*5 のどれも可
  function abResolveNames(t, ctx) {
    const keys = Object.keys(ctx)
      .filter((k) => k && Number.isFinite(Number(ctx[k])))
      .sort((a, b) => b.length - a.length);
    const val = (n) => {
      const k = keys.find((x) => x.toLowerCase() === String(n).toLowerCase());
      return k == null ? null : Number(ctx[k]);
    };
    t = t.replace(/\{([^{}]+)\}/g, (m, n) => {
      const v = val(n.trim());
      if (v == null) throw Error("「" + n + "」の値が見つかりません");
      return String(v);
    });
    if (typeof substDiceNames === "function") t = substDiceNames(t, ctx);
    keys.forEach((k) => {
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      t = t.replace(new RegExp("(?<![A-Za-z0-9_])" + esc + "(?![A-Za-z0-9_])", "gi"), String(ctx[k]));
    });
    return t;
  }
  // 表示用：式の中の名前がキャラの数値として見つかるか（チャパレでは {MP}d6 の形にする）
  function abToPalette(f, ctx) {
    let t = f.replace(/\s+/g, "");
    Object.keys(ctx || {})
      .sort((a, b) => b.length - a.length)
      .forEach((k) => {
        const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // 2MPd6 / 2*MPd6 → ({MP}*2)d6（MP×2個）
        t = t.replace(new RegExp("(^|[^A-Za-z0-9_.{])(\\d+(?:\\.\\d+)?)\\*?" + esc + "(?=[dD]\\d)", "g"), "$1({" + k + "}*$2)");
        t = t.replace(new RegExp("(^|[^A-Za-z0-9_{])" + esc + "(?=[dD]\\d)", "g"), "$1{" + k + "}");
        t = t.replace(new RegExp("(\\d[dD])" + esc + "(?![A-Za-z0-9_}])", "g"), "$1{" + k + "}");
        t = t.replace(new RegExp("(^|[+\\-*/(])" + esc + "(?=$|[+\\-*/)])", "g"), "$1{" + k + "}");
      });
    return t;
  }
  // いまの能力値・基本ステータス・派生ステータス（MP・SANなど）の数値。閲覧画面では、見ているキャラの保存データから
  function formStatCtx(form) {
    if (!form) return typeof liveStatCtx === "function" ? liveStatCtx() : {};
    const ctx = {};
    names.forEach((n) => {
      const v = statTotal(form.base && form.base[n], form.baseAdd && form.baseAdd[n], form.baseOther && form.baseOther[n]);
      if (/^\d+$/.test(v)) ctx[n] = Number(v);
    });
    const dl = Array.isArray(form.derived) && form.derived.length ? form.derived : derivedDefinitions;
    for (let k = 0; k < 2; k++)
      dl.forEach((d) => {
        const n = d && d.name,
          f = String((d && d.formula) || "").trim();
        if (!n || !f || ctx[n] != null) return;
        try {
          const v = Number(resolveExpr(f, ctx));
          if (Number.isFinite(v)) ctx[n] = v;
        } catch (e) {}
      });
    return ctx;
  }
  // 式を振る。{ total, detail }。ダイスが無い式は計算だけ
  window.abRoll = function (formula, ctx) {
    let t = norm(formula).replace(/\s+/g, "");
    if (!t) throw Error("式が空です");
    if (ctx && Object.keys(ctx).length) t = abResolveNames(t, ctx);
    const s0 = t.toLowerCase();
    const parts = [];
    const num = s0.replace(/(\d*)d(\d+)/g, (_, c, d) => {
      const cnt = c === "" ? 1 : Number(c),
        faces = Number(d);
      if (!(cnt >= 1 && cnt <= 1000 && faces >= 1 && faces <= 100000)) throw Error("ダイスの個数は1〜1000、面は1〜100000にしてください");
      const rs = [];
      let sum = 0;
      for (let i = 0; i < cnt; i++) {
        const v = 1 + Math.floor(Math.random() * faces);
        rs.push(v);
        sum += v;
      }
      parts.push(cnt + "d" + faces + (cnt <= 12 ? "[" + rs.join(",") + "]" : "=" + sum));
      return String(sum);
    });
    const total = rollFormula(num);
    return { total, detail: parts.join(" ") };
  };
  const newId = () => "ab" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const STAT_PRESET = [
    ["STR", "nd6"],
    ["CON", "nd6+2"],
    ["SIZ", "nd6"],
    ["DEX", "nd6"],
    ["装甲", "n"],
  ];
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // ---------- 編集画面の欄 ----------
  const host = $("listFields");
  const sec = document.createElement("details");
  sec.className = "profile-block";
  sec.id = "abilitySec";
  sec.innerHTML =
    '<summary>自作の術・能力（nを入れてすぐ出す）</summary><p class="hint">コスト・説明・効果と、「n で決まる数値の式」（例：STR=nd6、装甲=n）を先に書いておくと、n を入れるだけで内容の表示・ダイス・コピー・チャパレ追加・人形のキャラ化ができます。式や文の中の n（nd6、nMP、n時間など）が数字に置き換わります。</p><div id="abilityList"></div>';
  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "small-btn list-add";
  addBtn.textContent = "＋ 術・能力を追加";
  addBtn.onclick = () => {
    abilities.push({ id: newId(), name: "", cost: "", desc: "", effect: "", rules: [], n: "" });
    window.renderAbilities(abilities.length - 1);
    notifyChanged();
  };
  sec.append(addBtn);
  if (host) host.append(sec);

  function notifyChanged() {
    sec.dispatchEvent(new Event("input", { bubbles: true }));
    sec.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function field(item, key, label, rows, ph) {
    const w = document.createElement("div");
    const l = document.createElement("label");
    l.textContent = label;
    const t = document.createElement("textarea");
    t.rows = rows;
    t.value = item[key] || "";
    t.placeholder = ph || "";
    t.addEventListener("input", () => (item[key] = t.value));
    w.append(l, t);
    return w;
  }
  window.renderAbilities = function (openIdx) {
    const list = $("abilityList");
    if (!list) return;
    list.textContent = "";
    abilities.forEach((item, i) => {
      const d = document.createElement("details");
      d.className = "ab-item";
      if (i === openIdx || (openIdx == null && abilities.length === 1 && !item.name)) d.open = true;
      const sm = document.createElement("summary");
      const setSum = () => (sm.textContent = item.name || "（名前なし）");
      setSum();
      d.append(sm);
      const nl = document.createElement("label");
      nl.textContent = "名前";
      const ni = document.createElement("input");
      ni.type = "text";
      ni.value = item.name || "";
      ni.placeholder = "例：粘土人形の術";
      ni.addEventListener("input", () => {
        item.name = ni.value;
        setSum();
      });
      d.append(nl, ni);
      d.append(field(item, "cost", "コスト（nが使えます）", 3, "例：nMP\nn時間の坐禅と詠唱\n粘土"));
      d.append(field(item, "desc", "説明", 3, ""));
      d.append(field(item, "effect", "効果（nが使えます）", 4, "例：nMPの込められた粘土ができる…"));
      const rl = document.createElement("label");
      rl.textContent = "nで決まる数値（名前 ＝ 式。nが入ります）";
      d.append(rl);
      const rbox = document.createElement("div");
      const drawRules = () => {
        rbox.textContent = "";
        item.rules.forEach((r, k) => {
          const row = document.createElement("div");
          row.className = "ab-rule";
          const a = document.createElement("input");
          a.type = "text";
          a.value = r.label || "";
          a.placeholder = "STR";
          a.setAttribute("aria-label", "数値の名前");
          a.addEventListener("input", () => (r.label = a.value));
          const b = document.createElement("input");
          b.type = "text";
          b.value = r.formula || "";
          b.placeholder = "nd6+2";
          b.setAttribute("aria-label", "式（nが使えます）");
          b.autocapitalize = "off";
          b.spellcheck = false;
          b.addEventListener("input", () => (r.formula = b.value));
          const x = document.createElement("button");
          x.type = "button";
          x.textContent = "×";
          x.setAttribute("aria-label", "この行を消す");
          x.onclick = () => {
            item.rules.splice(k, 1);
            drawRules();
            notifyChanged();
          };
          row.append(a, b, x);
          rbox.append(row);
        });
      };
      drawRules();
      d.append(rbox);
      const tools = document.createElement("div");
      tools.className = "ab-tools";
      const addR = document.createElement("button");
      addR.type = "button";
      addR.className = "small-btn";
      addR.textContent = "＋ 行を追加";
      addR.onclick = () => {
        item.rules.push({ label: "", formula: "" });
        drawRules();
        const ins = rbox.querySelectorAll("input");
        if (ins.length) ins[ins.length - 2].focus();
      };
      const pre = document.createElement("button");
      pre.type = "button";
      pre.className = "small-btn";
      pre.textContent = "STR・CON・SIZ・DEX・装甲を入れる";
      pre.onclick = () => {
        STAT_PRESET.forEach(([label, formula]) => {
          const ex = item.rules.find((r) => r.label === label);
          if (ex) ex.formula = ex.formula || formula;
          else item.rules.push({ label, formula });
        });
        drawRules();
        notifyChanged();
      };
      tools.append(addR, pre);
      d.append(tools);
      const run = document.createElement("div");
      run.className = "ab-run";
      const nIn = document.createElement("input");
      nIn.type = "number";
      nIn.inputMode = "numeric";
      nIn.min = "1";
      nIn.value = item.n || "";
      nIn.placeholder = "n";
      nIn.setAttribute("aria-label", "n の値");
      nIn.addEventListener("input", () => (item.n = nIn.value));
      const go = document.createElement("button");
      go.type = "button";
      go.className = "primary";
      go.textContent = "nで出す";
      go.onclick = () => window.openAbilityDialog(item, $("charName").value);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "danger small-btn";
      del.textContent = "削除";
      del.onclick = async () => {
        const ok = await askDialog({ title: "「" + (item.name || "名前なし") + "」を削除しますか？", okText: "削除", danger: true });
        if (ok === null || ok === false) return;
        abilities.splice(i, 1);
        window.renderAbilities();
        notifyChanged();
      };
      run.append(document.createTextNode("n ="), nIn, go, del);
      d.append(run);
      list.append(d);
    });
    sec.classList.toggle("has-items", abilities.length > 0);
  };
  window.renderAbilities();

  // ---------- 出力ダイアログ ----------
  const dlg = $("abilityDialog"),
    body = $("abilityBody"),
    acts = $("abilityActions"),
    nField = $("abilityN");
  let cur = null; // { item, owner, results:{index:{total,detail}} }
  const ctxNow = () => {
    try {
      return formStatCtx(cur && cur.viewer ? cur.form : null);
    } catch (e) {
      return {};
    }
  };
  const curN = () => Math.max(1, Math.min(1000, Math.floor(Number(nField.value)) || 1));
  const rulesOf = () => (cur.item.rules || []).filter((r) => r && (r.label || r.formula) && String(r.formula || "").trim());
  function textOf() {
    const n = curN(),
      it = cur.item,
      L = [];
    L.push("【" + (it.name || "術・能力") + "】n=" + n);
    if ((it.cost || "").trim()) L.push("コスト：" + abSub(it.cost, n).trim().replace(/\n/g, " ／ "));
    if ((it.desc || "").trim()) L.push("説明：" + abSub(it.desc, n).trim());
    if ((it.effect || "").trim()) L.push("効果：" + abSub(it.effect, n).trim());
    rulesOf().forEach((r, i) => {
      const f = abSub(r.formula, n),
        res = cur.results[i];
      L.push((r.label || "?") + "：" + f + (res ? " → " + res.total : ""));
    });
    return L.join("\n");
  }
  function render() {
    const n = curN(),
      it = cur.item;
    $("abilityTitle").textContent = it.name || "術・能力";
    body.textContent = "";
    const blk = (title, text) => {
      if (!(text || "").trim()) return;
      const b = document.createElement("div");
      b.className = "ab-block";
      const h = document.createElement("h3");
      h.textContent = title;
      const p = document.createElement("pre");
      p.textContent = abSub(text, n).trim();
      b.append(h, p);
      body.append(b);
    };
    blk("コスト", it.cost);
    blk("説明", it.desc);
    blk("効果", it.effect);
    const rs = rulesOf();
    if (rs.length) {
      const b = document.createElement("div");
      b.className = "ab-block";
      const h = document.createElement("h3");
      h.textContent = "nで決まる数値";
      b.append(h);
      const tb = document.createElement("table");
      tb.className = "ab-table";
      rs.forEach((r, i) => {
        const tr = document.createElement("tr");
        const l = document.createElement("td"),
          f = document.createElement("td"),
          v = document.createElement("td"),
          g = document.createElement("td");
        l.className = "l";
        l.textContent = r.label || "?";
        f.className = "f";
        f.textContent = abSub(r.formula, n);
        v.className = "r";
        const res = cur.results[i];
        if (res) {
          v.textContent = String(res.total);
          if (res.detail) {
            const sm = document.createElement("small");
            sm.textContent = res.detail;
            v.append(sm);
          }
        } else v.textContent = "—";
        const bt = document.createElement("button");
        bt.type = "button";
        bt.textContent = res ? "振り直す" : "振る";
        bt.onclick = () => {
          rollOne(i);
          render();
        };
        g.append(bt);
        tr.append(l, f, v, g);
        tb.append(tr);
      });
      b.append(tb);
      body.append(b);
    }
    if (!body.children.length) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "コスト・説明・効果・式が空です。編集画面で書いてください。";
      body.append(p);
    }
    renderActions(rs.length > 0);
  }
  function rollOne(i) {
    const r = rulesOf()[i];
    try {
      cur.results[i] = abRoll(abSub(r.formula, curN()), ctxNow());
    } catch (e) {
      cur.results[i] = { total: "式を確認", detail: String(e.message || e) };
    }
  }
  function mkBtn(text, cls, fn) {
    const b = document.createElement("button");
    b.type = "button";
    if (cls) b.className = cls;
    b.textContent = text;
    b.onclick = fn;
    return b;
  }
  function renderActions(hasRules) {
    acts.textContent = "";
    if (hasRules)
      acts.append(
        mkBtn("ぜんぶ振る", "primary", () => {
          rulesOf().forEach((_, i) => rollOne(i));
          render();
        }),
      );
    acts.append(
      mkBtn("コピー", "", async () => {
        try {
          await navigator.clipboard.writeText(textOf());
          toast("コピーしました");
        } catch (e) {
          toast("コピーできませんでした");
        }
      }),
    );
    if (!cur.viewer)
    acts.append(
      mkBtn("メモに追記", "", () => {
        const m = $("memo");
        m.value = (m.value ? m.value.replace(/\s*$/, "") + "\n\n" : "") + textOf();
        m.dispatchEvent(new Event("input", { bubbles: true }));
        m.dispatchEvent(new Event("change", { bubbles: true }));
        toast("メモに追記しました");
      }),
    );
    if (hasRules) {
      if (!cur.viewer)
      acts.append(
        mkBtn("チャパレに追加", "", () => {
          const n = curN(),
            lines = getPaletteCommandLines();
          let c = 0;
          rulesOf().forEach((r) => {
            const f = abToPalette(norm(abSub(r.formula, n)), ctxNow());
            if (!DICE_ANY_RE.test(f.replace(/\{[^{}]+\}/g, "1"))) return;
            const label = ((cur.item.name || "術") + " " + (r.label || "")).replace(/[【】]/g, "").trim();
            lines.push(f + " 【" + label + "】");
            c++;
          });
          if (!c) return toast("ダイスの式がないので、追加するものがありません");
          commitExtraCommands(lines);
          toast("チャパレに" + c + "行追加しました");
        }),
      );
      acts.append(mkBtn("人形（別キャラ）を作る", "", makeDoll));
    }
  }
  const STATS = ["STR", "CON", "POW", "DEX", "APP", "SIZ", "INT", "EDU"];
  async function makeDoll() {
    const n = curN(),
      it = cur.item,
      rs = rulesOf();
    rs.forEach((_, i) => {
      if (!cur.results[i]) rollOne(i);
    });
    const name = await askDialog({ title: "作るキャラクターの名前", desc: "n=" + n + " の結果で、ステータスを入れた別のキャラクターをホームに作ります。", value: (it.name || "人形") + " n=" + n, okText: "作る" });
    if (!name || !String(name).trim()) return render();
    const base = {},
      extrasArr = [];
    rs.forEach((r, i) => {
      const label = String(r.label || "").trim().toUpperCase(),
        v = cur.results[i] && cur.results[i].total;
      if (!label || typeof v !== "number") return;
      if (STATS.includes(label)) base[label] = String(Math.round(v));
      else extrasArr.push({ name: String(r.label).trim(), value: String(v) });
    });
    const owner = (cur.owner || "").trim();
    const form = {
      base: { ...statFormulas, ...base },
      derived: derivedDefinitions,
      skills: [{ name: "", value: "" }],
      extras: extrasArr,
      charName: String(name).trim(),
      playerName: "",
      memo: "【作成元】" + (owner ? owner + "の" : "") + (it.name || "術") + "（n=" + n + "）\n" + textOf(),
    };
    const rec = { id: uid(), groupId: currentGroupIds[0] || null, groupIds: [...currentGroupIds], createdAt: new Date().toISOString(), name: form.charName, form, updatedAt: new Date().toISOString() };
    managerData.characters.push(rec);
    if (persistManagerData()) {
      if (typeof renderHome === "function") renderHome();
      toast("「" + form.charName + "」をホームに作りました", 3500);
    } else {
      managerData.characters.pop();
      toast("保存できませんでした");
    }
  }
  window.openAbilityDialog = function (item, owner, viewer, form) {
    cur = { item, owner: owner || "", results: {}, viewer: !!viewer, form: form || null };
    nField.value = String(Math.max(1, Math.floor(Number(item.n)) || 1));
    dlg.classList.remove("hidden");
    render();
  };
  const setN = (v) => {
    nField.value = String(Math.max(1, Math.min(1000, v)));
    if (cur) {
      cur.item.n = nField.value;
      cur.results = {};
      render();
    }
  };
  $("abilityNMinus").onclick = () => setN(curN() - 1);
  $("abilityNPlus").onclick = () => setN(curN() + 1);
  nField.addEventListener("input", () => {
    if (!cur) return;
    cur.item.n = String(curN());
    cur.results = {};
    render();
  });
  $("abilityClose").onclick = () => {
    dlg.classList.add("hidden");
    if (!cur || !cur.viewer) if (!$("editorView").classList.contains("hidden")) window.renderAbilities();
  };
})();
