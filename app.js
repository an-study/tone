(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const EXPORT_SIDE = 4096, PREVIEW_SIDE = 1080;

  // フィルター定義。b=明るさ c=コントラスト s=彩度 w=暖かさ f=フェード v=ビネット g=粒状感
  // mono=白黒量 sep=セピア量 st=色かぶせ量(sh=暗部色 hi=明部色)
  const PRESETS = [
    { id: "none", name: "なし" },
    { id: "asa", name: "朝焼け", b: 6, c: 8, s: 14, w: 38, f: 6, v: 12 },
    { id: "film", name: "フィルム", b: 2, c: 10, s: -12, w: 10, f: 24, g: 34, v: 14 },
    { id: "mono", name: "モノクロ", mono: 1, c: 18, b: 2, g: 22, v: 20 },
    { id: "warm", name: "ぬくもり", b: 8, c: -4, s: 6, w: 55, f: 10 },
    { id: "cool", name: "ひんやり", c: 6, s: -4, w: -45, f: 4 },
    { id: "old", name: "古写真", c: -6, s: -20, w: 30, f: 38, sep: 0.35, g: 28, v: 30 },
    { id: "vivid", name: "ビビッド", c: 18, s: 48, b: 3 },
    { id: "soft", name: "ふんわり", c: -16, b: 10, s: -6, f: 22, v: 6 },
    { id: "cine", name: "シネマ", c: 16, s: -6, f: 6, st: 1, v: 30, sh: [40, 110, 130], hi: [200, 140, 90] },
    { id: "neon", name: "ネオン", c: 20, s: 40, w: -20, st: 1, v: 24, sh: [90, 40, 150], hi: [40, 190, 200] },
    { id: "sepia", name: "セピア", sep: 0.9, c: 6, f: 14, v: 22 }
  ];
  const SLIDERS = [
    { key: "b", label: "明るさ", min: -100, max: 100 },
    { key: "c", label: "コントラスト", min: -100, max: 100 },
    { key: "s", label: "彩度", min: -100, max: 100 },
    { key: "w", label: "暖かさ", min: -100, max: 100 },
    { key: "f", label: "フェード", min: 0, max: 100 },
    { key: "v", label: "ビネット", min: 0, max: 100 },
    { key: "g", label: "粒状感", min: 0, max: 100 }
  ];
  const RATIOS = [
    { label: "元の比率", v: null },
    { label: "1:1", v: 1 },
    { label: "4:5", v: 4 / 5 },
    { label: "3:4", v: 3 / 4 },
    { label: "9:16", v: 9 / 16 },
    { label: "16:9", v: 16 / 9 }
  ];

  const view = $("view");
  const vctx = view.getContext("2d", { willReadFrequently: true });
  let full = null, isSample = true, origSize = null;
  let rot = 0, ratio = null, presetId = "none", strength = 100;
  const adj = { b: 0, c: 0, s: 0, w: 0, f: 0, v: 0, g: 0 };
  let base = null, baseDirty = true, raf = 0, holding = false;
  const thumbCanvases = {};

  function setStatus(t) { $("status").textContent = t; }

  // スライダーの塗り(0基準 or 中央基準)
  function paint(inp) {
    const min = Number(inp.min), max = Number(inp.max), v = Number(inp.value);
    const pct = ((v - min) / (max - min)) * 100;
    let a = 0, b = pct;
    if (min < 0) { a = Math.min(50, pct); b = Math.max(50, pct); }
    inp.style.setProperty("--a", a + "%");
    inp.style.setProperty("--b", b + "%");
  }
  const signed = (v) => (v > 0 ? "+" + v : String(v));

  // ---------- 画像の下ごしらえ ----------
  function makeBase(maxSide) {
    const fw = full.width, fh = full.height;
    const sw = rot % 2 ? fh : fw, sh = rot % 2 ? fw : fh;
    let cw = sw, ch = sh;
    if (ratio) { if (sw / sh > ratio) cw = sh * ratio; else ch = sw / ratio; }
    const cx = (sw - cw) / 2, cy = (sh - ch) / 2;
    const s = Math.min(1, maxSide / Math.max(cw, ch));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(cw * s));
    c.height = Math.max(1, Math.round(ch * s));
    const x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.scale(c.width / cw, c.height / ch);
    x.translate(-cx, -cy);
    const M = [[1, 0, 0, 1, 0, 0], [0, 1, -1, 0, fh, 0], [-1, 0, 0, -1, fw, fh], [0, -1, 1, 0, 0, fw]][rot];
    x.transform(M[0], M[1], M[2], M[3], M[4], M[5]);
    x.drawImage(full, 0, 0);
    return c;
  }

  function effective() {
    const p = PRESETS.find((q) => q.id === presetId) || {};
    const k = strength / 100;
    const g = (key) => (p[key] || 0) * k;
    return {
      b: g("b") + adj.b, c: g("c") + adj.c, s: g("s") + adj.s, w: g("w") + adj.w,
      f: Math.max(0, g("f") + adj.f), v: Math.max(0, g("v") + adj.v), gr: Math.max(0, g("g") + adj.g),
      mono: g("mono"), sep: g("sep"), st: g("st"),
      sh: p.sh || [128, 128, 128], hi: p.hi || [128, 128, 128]
    };
  }

  // 色の加工(プレビューも書き出しも同じ処理)
  function process(src, out, P) {
    out.width = src.width; out.height = src.height;
    const x = out.getContext("2d", { willReadFrequently: true });
    x.drawImage(src, 0, 0);
    const neutral = !(P.b || P.c || P.s || P.w || P.f || P.gr || P.mono || P.sep || P.st);
    if (!neutral) {
      const img = x.getImageData(0, 0, out.width, out.height), d = img.data, n = d.length;
      const expo = Math.pow(2, P.b / 100), ck = Math.max(0, 1 + P.c / 100), sat = Math.max(0, 1 + P.s / 100);
      const mono = Math.min(1, P.mono), sep = Math.min(1, P.sep), st = Math.min(1, P.st);
      const wr = P.w * 0.35, wg = P.w * 0.06, wb = -P.w * 0.35;
      const fa = Math.min(1, P.f / 100) * 0.2, fb = fa * 225;
      const ga = P.gr * 0.8;
      const sh = P.sh, hi = P.hi;
      let seed = 123456789;
      for (let i = 0; i < n; i += 4) {
        let r = d[i] * expo, g = d[i + 1] * expo, b = d[i + 2] * expo;
        r = (r - 128) * ck + 128; g = (g - 128) * ck + 128; b = (b - 128) * ck + 128;
        let L = 0.299 * r + 0.587 * g + 0.114 * b;
        if (sat !== 1) { r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat; }
        if (mono > 0) {
          L = 0.299 * r + 0.587 * g + 0.114 * b;
          r += (L - r) * mono; g += (L - g) * mono; b += (L - b) * mono;
        }
        if (sep > 0) {
          const tr = 0.393 * r + 0.769 * g + 0.189 * b;
          const tg = 0.349 * r + 0.686 * g + 0.168 * b;
          const tb = 0.272 * r + 0.534 * g + 0.131 * b;
          r += (tr - r) * sep; g += (tg - g) * sep; b += (tb - b) * sep;
        }
        if (st > 0) {
          let l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          l = l < 0 ? 0 : l > 1 ? 1 : l;
          r += ((sh[0] * (1 - l) + hi[0] * l) - 128) * st * 0.45;
          g += ((sh[1] * (1 - l) + hi[1] * l) - 128) * st * 0.45;
          b += ((sh[2] * (1 - l) + hi[2] * l) - 128) * st * 0.45;
        }
        r += wr; g += wg; b += wb;
        if (fa > 0) { r = r * (1 - fa) + fb; g = g * (1 - fa) + fb; b = b * (1 - fa) + fb; }
        if (ga > 0) {
          seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
          const nz = ((seed >>> 0) / 4294967296 - 0.5) * ga;
          r += nz; g += nz; b += nz;
        }
        d[i] = r; d[i + 1] = g; d[i + 2] = b;
      }
      x.putImageData(img, 0, 0);
    }
    if (P.v > 0) {
      const w = out.width, h = out.height;
      const gr = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
      gr.addColorStop(0, "rgba(0,0,0,0)");
      gr.addColorStop(1, "rgba(0,0,0," + (0.85 * Math.min(100, P.v) / 100).toFixed(3) + ")");
      x.fillStyle = gr;
      x.fillRect(0, 0, w, h);
    }
  }

  // ---------- 描画 ----------
  function ensureBase() {
    if (baseDirty || !base) { base = makeBase(PREVIEW_SIDE); baseDirty = false; }
  }
  function render() {
    raf = 0;
    if (!full || holding) return;
    ensureBase();
    process(base, view, effective());
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(render); }

  function showOriginal() {
    if (!full) return;
    ensureBase();
    view.width = base.width; view.height = base.height;
    vctx.drawImage(base, 0, 0);
    $("chip").textContent = "元の写真";
    $("chip").hidden = false;
  }
  function updateChip() {
    const chip = $("chip");
    if (isSample) { chip.textContent = "見本の写真"; chip.hidden = false; } else { chip.hidden = true; }
  }

  // ---------- 見本の写真 ----------
  async function loadSample() {
    const img = new Image();
    img.src = "img/sample.webp?v=1";
    await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c;
  }

  // ---------- サムネイル ----------
  function buildStrip() {
    const strip = $("strip");
    PRESETS.forEach((p) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "preset"; b.dataset.id = p.id;
      b.setAttribute("aria-pressed", p.id === presetId ? "true" : "false");
      const c = document.createElement("canvas"); c.width = 152; c.height = 152;
      const sp = document.createElement("span"); sp.textContent = p.name;
      b.append(c, sp); strip.append(b);
      thumbCanvases[p.id] = c;
      b.addEventListener("click", () => selectPreset(p.id));
    });
  }
  function renderThumbs() {
    const src = document.createElement("canvas"); src.width = 152; src.height = 152;
    const m = Math.min(full.width, full.height);
    src.getContext("2d").drawImage(full, (full.width - m) / 2, (full.height - m) / 2, m, m, 0, 0, 152, 152);
    PRESETS.forEach((p) => {
      const g = (k) => p[k] || 0;
      const P = { b: g("b"), c: g("c"), s: g("s"), w: g("w"), f: g("f"), v: g("v"), gr: g("g"), mono: g("mono"), sep: g("sep"), st: g("st"), sh: p.sh || [128, 128, 128], hi: p.hi || [128, 128, 128] };
      process(src, thumbCanvases[p.id], P);
    });
  }
  function selectPreset(id) {
    presetId = id;
    document.querySelectorAll(".preset").forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === id ? "true" : "false"));
    $("strength").disabled = id === "none";
    schedule();
  }

  // ---------- 調整・切り抜きUI ----------
  function buildSliders() {
    const box = $("sliders");
    SLIDERS.forEach((s) => {
      const row = document.createElement("div"); row.className = "row";
      const lab = document.createElement("label"); lab.htmlFor = "adj-" + s.key; lab.textContent = s.label;
      const out = document.createElement("output"); out.id = "adjout-" + s.key; out.textContent = "0";
      const inp = document.createElement("input"); inp.type = "range"; inp.id = "adj-" + s.key;
      inp.min = s.min; inp.max = s.max; inp.value = 0; paint(inp);
      inp.addEventListener("input", () => { adj[s.key] = Number(inp.value); out.textContent = signed(adj[s.key]); paint(inp); schedule(); });
      row.append(lab, out, inp); box.append(row);
    });
  }
  function resetAdj() {
    SLIDERS.forEach((s) => {
      adj[s.key] = 0;
      const inp = $("adj-" + s.key); inp.value = 0; paint(inp);
      $("adjout-" + s.key).textContent = "0";
    });
    schedule();
  }
  function buildRatios() {
    const box = $("ratios");
    RATIOS.forEach((r, i) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "opt"; b.textContent = r.label;
      b.setAttribute("aria-pressed", i === 0 ? "true" : "false");
      b.addEventListener("click", () => {
        ratio = r.v; baseDirty = true;
        box.querySelectorAll(".opt").forEach((o) => o.setAttribute("aria-pressed", o === b ? "true" : "false"));
        schedule(); updateNote();
      });
      box.append(b);
    });
  }
  function resetCrop() {
    rot = 0; ratio = null; baseDirty = true;
    $("ratios").querySelectorAll(".opt").forEach((o, i) => o.setAttribute("aria-pressed", i === 0 ? "true" : "false"));
  }
  function updateNote() {
    if (!full || isSample) { $("sizeNote").textContent = "保存する画像は、長辺 " + EXPORT_SIDE + "px までの JPEG になります。"; return; }
    const b = makeBase(EXPORT_SIDE);
    $("sizeNote").textContent = "元の写真 " + origSize[0] + "×" + origSize[1] + " → 保存サイズ " + b.width + "×" + b.height + "(JPEG)";
  }

  // ---------- タブ ----------
  function setTab(which) {
    [["F", "tabF", "panF"], ["A", "tabA", "panA"], ["C", "tabC", "panC"]].forEach(([k, t, p]) => {
      $(t).setAttribute("aria-selected", k === which ? "true" : "false");
      $(p).hidden = k !== which;
    });
  }
  $("tabF").addEventListener("click", () => setTab("F"));
  $("tabA").addEventListener("click", () => setTab("A"));
  $("tabC").addEventListener("click", () => setTab("C"));

  // ---------- 読み込み ----------
  function adopt(src, ow, oh) {
    const s = Math.min(1, EXPORT_SIDE / Math.max(src.width, src.height));
    let c = src;
    if (s < 1) {
      c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(src.width * s)); c.height = Math.max(1, Math.round(src.height * s));
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high";
      x.drawImage(src, 0, 0, c.width, c.height);
    }
    full = c; isSample = false; origSize = [ow, oh];
    resetCrop(); renderThumbs(); updateChip(); updateNote(); updateButtons(); schedule();
  }
  async function loadFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) { setStatus("画像ファイルを選んでください。"); return; }
    setStatus("読み込み中…");
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const nw = img.naturalWidth, nh = img.naturalHeight;
      const s = Math.min(1, EXPORT_SIDE / Math.max(nw, nh));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(nw * s)); c.height = Math.max(1, Math.round(nh * s));
      const x = c.getContext("2d"); x.imageSmoothingQuality = "high";
      x.drawImage(img, 0, 0, c.width, c.height);
      adopt(c, nw, nh);
      setStatus("読み込みました。フィルターを選んで「保存」を押してください。");
    } catch (e) {
      setStatus("この写真を開けませんでした。JPEG か PNG の写真を選んでください。");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function updateButtons() { $("btnSave").disabled = isSample || !full; }

  // ---------- カメラ(使えない場合は標準カメラ) ----------
  let stream = null, facing = "environment";
  function stopStream() {
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    $("camVideo").srcObject = null;
  }
  function closeCam() { stopStream(); $("cam").hidden = true; }
  async function startStream() {
    stopStream();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 4096 }, height: { ideal: 3072 } }
    });
    const v = $("camVideo");
    v.srcObject = stream;
    await v.play();
  }
  function fallbackCamera(reason) {
    setStatus(reason + "標準のカメラを開きます(シャッター音が鳴る場合があります)。");
    $("inCam").click();
  }
  async function openCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      fallbackCamera("この画面ではアプリのカメラを使えません。"); return;
    }
    try {
      await startStream();
      $("cam").hidden = false;
    } catch (e) {
      stopStream();
      fallbackCamera("アプリのカメラを開けませんでした。ブラウザの設定で、カメラの使用を許可してください。");
    }
  }
  function shoot() {
    const v = $("camVideo");
    if (!v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    const ow = c.width, oh = c.height;
    closeCam();
    adopt(c, ow, oh);
    setStatus("撮影しました。フィルターを選んで「保存」を押してください。");
  }
  $("camShot").addEventListener("click", shoot);
  $("camClose").addEventListener("click", closeCam);
  $("camFlip").addEventListener("click", async () => {
    facing = facing === "environment" ? "user" : "environment";
    try { await startStream(); } catch (e) { facing = facing === "environment" ? "user" : "environment"; try { await startStream(); } catch (e2) { closeCam(); } }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && !$("cam").hidden) closeCam(); });

  // ---------- 保存 ----------
  function stamp() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  let sheetUrl = null;
  function closeSheet() { $("sheet").hidden = true; if (sheetUrl) { URL.revokeObjectURL(sheetUrl); sheetUrl = null; } $("outImg").removeAttribute("src"); }
  function openSheet(blob) { closeSheet(); sheetUrl = URL.createObjectURL(blob); $("outImg").src = sheetUrl; $("sheet").hidden = false; }
  $("btnSheetClose").addEventListener("click", closeSheet);

  async function save() {
    if (isSample || !full) return;
    $("btnSave").disabled = true;
    setStatus("書き出し中…");
    await new Promise((r) => setTimeout(r, 30));
    try {
      const b = makeBase(EXPORT_SIDE);
      const out = document.createElement("canvas");
      process(b, out, effective());
      const blob = await new Promise((res) => out.toBlob(res, "image/jpeg", 0.93));
      if (!blob) throw new Error("encode");
      const name = "tone-" + stamp() + ".jpg";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = name;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus("保存しました(" + name + "、" + out.width + "×" + out.height + ")。ダウンロードフォルダに入ります。");
    } catch (e) {
      setStatus("書き出しに失敗しました。もう一度お試しください。");
    } finally {
      updateButtons();
    }
  }

  // ---------- イベント ----------
  $("btnCam").addEventListener("click", openCam);
  $("btnPick").addEventListener("click", () => $("inPick").click());
  $("inCam").addEventListener("change", (e) => { loadFile(e.target.files[0]); e.target.value = ""; });
  $("inPick").addEventListener("change", (e) => { loadFile(e.target.files[0]); e.target.value = ""; });
  $("btnSave").addEventListener("click", save);
  $("strength").addEventListener("input", (e) => { strength = Number(e.target.value); $("strengthOut").textContent = e.target.value; paint(e.target); schedule(); });
  $("btnAdjReset").addEventListener("click", resetAdj);
  $("btnRot").addEventListener("click", () => { rot = (rot + 1) % 4; baseDirty = true; schedule(); updateNote(); });
  $("btnAll").addEventListener("click", () => {
    resetAdj(); resetCrop(); strength = 100; $("strength").value = 100; $("strengthOut").textContent = "100"; paint($("strength"));
    selectPreset("none"); updateNote();
  });

  const hold = (on) => {
    if (!full) return;
    holding = on;
    if (on) showOriginal(); else { updateChip(); schedule(); }
  };
  view.addEventListener("pointerdown", () => hold(true));
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => view.addEventListener(ev, () => { if (holding) hold(false); }));
  view.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---------- 起動 ----------
  buildStrip(); buildSliders(); buildRatios(); paint($("strength"));
  updateNote(); updateButtons();
  loadSample().then((c) => {
    if (full) return; // 先に写真を選んでいたら、そちらを使う
    full = c; renderThumbs(); updateChip(); render();
  }).catch(() => setStatus("写真を選ぶと、フィルターを試せます。"));

})();
