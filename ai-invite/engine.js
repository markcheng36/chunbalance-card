/* AI 代邀小幫手 共用引擎
   頁面用 <body data-scenario="date"> 指定情境；網址 ?d= 帶入編輯過的內容（只存改動的部分）。 */
(function () {
  "use strict";

  /* ---------- 內容：預設 + 網址改動 ---------- */
  function b64urlToBytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  async function pack(obj) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) {
      try {
        const cs = new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        const buf = new Uint8Array(await new Response(cs).arrayBuffer());
        return "z" + bytesToB64url(buf);
      } catch (e) { /* fall through */ }
    }
    return "j" + bytesToB64url(raw);
  }
  async function unpack(str) {
    const kind = str[0], bytes = b64urlToBytes(str.slice(1));
    let raw = bytes;
    if (kind === "z") {
      const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      raw = new Uint8Array(await new Response(ds).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(raw));
  }
  /* 儲存後端（Google Apps Script 網址）；空白 = 只用預設內容 */
  const API = "https://chun-hub.a89524005-e3c.workers.dev/";
  async function loadSaved(k, ms) {
    if (!API) return null;
    const ctl = window.AbortController ? new AbortController() : null;
    const timer = setTimeout(() => ctl && ctl.abort(), ms || 4000);
    try {
      const r = await fetch(API + "?k=" + encodeURIComponent(k) + "&t=" + Date.now(), { signal: ctl && ctl.signal });
      const j = await r.json();
      try { localStorage.setItem("ai-invite-saved-" + k, JSON.stringify(j.data || null)); } catch (e) {}
      return j.data || null;
    } catch (e) {
      try { return JSON.parse(localStorage.getItem("ai-invite-saved-" + k) || "null"); } catch (e2) { return null; }
    } finally { clearTimeout(timer); }
  }
  async function save(k, d, password) {
    const r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: password, k: k, d: d }) });
    return r.json();
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function flatten(obj, pre, out) {
    out = out || {};
    if (obj && typeof obj === "object") {
      for (const k of Object.keys(obj)) flatten(obj[k], pre ? pre + "." + k : k, out);
      if (Array.isArray(obj)) out[(pre ? pre + "." : "") + "#len"] = obj.length;
    } else out[pre] = obj;
    return out;
  }
  function diff(base, cur) {
    const a = flatten(base), b = flatten(cur), d = {};
    for (const k of Object.keys(b)) if (a[k] !== b[k]) d[k] = b[k];
    return d;
  }
  function apply(base, d) {
    const o = clone(base);
    const keys = Object.keys(d || {});
    // set lengths first
    keys.filter(k => k.endsWith("#len")).forEach(k => {
      const path = k.replace(/\.?#len$/, "");
      const arr = path ? get(o, path) : o;
      if (Array.isArray(arr)) arr.length = d[k];
    });
    keys.filter(k => !k.endsWith("#len")).forEach(k => set(o, k, d[k]));
    return o;
  }
  function get(o, path) { return path.split(".").reduce((x, k) => (x == null ? x : x[k]), o); }
  function set(o, path, v) {
    const ks = path.split(".");
    let x = o;
    for (let i = 0; i < ks.length - 1; i++) {
      if (x[ks[i]] == null || typeof x[ks[i]] !== "object") x[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {};
      x = x[ks[i]];
    }
    x[ks[ks.length - 1]] = v;
  }
  window.AIInvite = { pack, unpack, diff, apply, clone, loadSaved, save, hasApi: !!API, API };

  const key = document.body.dataset.scenario;
  if (!key) return; // 編輯頁只用上面的工具

  /* ---------- 小工具 ---------- */
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let S, WHO;
  const state = { dodges: 0, v: {} };
  function fill(t, bold) {
    return esc(t)
      .replace(/\{who\}/g, esc(WHO))
      .replace(/\{n\}/g, String(state.dodges))
      .replace(/\{([abc])\}/g, (m, k) => bold ? "<b>" + esc(state.v[k] || "") + "</b>" : esc(state.v[k] || ""))
      .replace(/\n/g, "<br>");
  }
  function fillPlain(t) {
    return String(t || "").replace(/\{who\}/g, WHO).replace(/\{n\}/g, String(state.dodges))
      .replace(/\{([abc])\}/g, (m, k) => state.v[k] || "");
  }
  function safeHref(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }

  /* ---------- 版面 ---------- */
  document.body.insertAdjacentHTML("afterbegin",
    '<div class="app"><header><span class="brand" id="brand"></span><span class="counter" id="counter">閃了 0 次</span></header>' +
    '<main class="view" id="view"><div class="mascot" id="mascot" aria-hidden="true">' +
    '<svg viewBox="0 0 120 120" class="bob"><line x1="60" y1="22" x2="60" y2="10" stroke="#2b2a3d" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M60 12 C56 4 46 8 52 15 L60 21 L68 15 C74 8 64 4 60 12Z" fill="#d9534f" stroke="#2b2a3d" stroke-width="2"/>' +
    '<rect x="22" y="24" width="76" height="62" rx="26" fill="#ffffff" stroke="#2b2a3d" stroke-width="3"/>' +
    '<rect x="32" y="36" width="56" height="36" rx="16" fill="#2b2a3d"/>' +
    '<g class="blink"><ellipse cx="48" cy="53" rx="5" ry="6.5" fill="#fbf7f2"/><ellipse cx="72" cy="53" rx="5" ry="6.5" fill="#fbf7f2"/></g>' +
    '<path id="mouth" d="M54 64 q6 -3 12 0" stroke="#fbf7f2" stroke-width="2.5" fill="none" stroke-linecap="round"/>' +
    '<ellipse cx="36" cy="72" rx="6" ry="3.5" fill="#f2a7a0" opacity=".8"/><ellipse cx="84" cy="72" rx="6" ry="3.5" fill="#f2a7a0" opacity=".8"/>' +
    '<circle cx="20" cy="55" r="5" fill="#7fb8a4" stroke="#2b2a3d" stroke-width="2.5"/><circle cx="100" cy="55" r="5" fill="#7fb8a4" stroke="#2b2a3d" stroke-width="2.5"/>' +
    '<rect x="40" y="86" width="40" height="24" rx="10" fill="#ffffff" stroke="#2b2a3d" stroke-width="3"/>' +
    '<path d="M60 94 c-3 -5 -10 -2 -7 3 l7 7 l7 -7 c3 -5 -4 -8 -7 -3z" fill="#f2a7a0" stroke="#2b2a3d" stroke-width="1.8"/>' +
    '<path class="sweat" d="M95 26 q-5 8 0 11 q5 -3 0 -11z" fill="#9cc9e8" stroke="#2b2a3d" stroke-width="1.6"/></svg></div>' +
    '<div class="chat" id="chat" aria-live="polite"></div><div class="sub" id="sub"></div></main>' +
    '<section class="panel" id="panel"></section></div><div class="toast" id="toast"></div>');

  const chat = document.getElementById("chat");
  const panel = document.getElementById("panel");
  const sub = document.getElementById("sub");
  const counter = document.getElementById("counter");
  const view = document.getElementById("view");
  const mascot = document.getElementById("mascot");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = ms => new Promise(r => setTimeout(r, reduce ? Math.min(ms, 120) : ms));
  const MAX = 6;

  function scrollDown() { chat.scrollTop = chat.scrollHeight; }
  function bubble(html, cls) {
    const d = document.createElement("div");
    d.className = "msg" + (cls ? " " + cls : "");
    d.innerHTML = html;
    chat.appendChild(d); scrollDown();
    return d;
  }
  async function say(text, cls, typeMs) {
    if (!String(text || "").trim()) return;
    const t = bubble('<span class="typing"><i></i><i></i><i></i></span>');
    t.style.padding = "0";
    await wait(typeMs || 750);
    t.remove();
    return bubble(fill(text), cls);
  }
  function setPanel(html) { panel.innerHTML = html; }
  function setSub(text) { sub.style.opacity = 0; setTimeout(() => { sub.innerHTML = fill(text); sub.style.opacity = 1; }, 120); }
  let toastT;
  function toast(text) {
    const t = document.getElementById("toast");
    t.textContent = text; t.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200);
  }
  function smile() {
    mascot.classList.add("happy");
    document.getElementById("mouth").setAttribute("d", "M50 62 q10 10 20 0");
  }

  /* ---------- 1. 開場 ---------- */
  async function start() {
    document.getElementById("brand").textContent = fillPlain(S.brand);
    await wait(300);
    for (const line of S.intro) await say(line);
    await say(S.ask, "big", 900);
    setSub(S.sub0);
    askPanel();
  }

  /* ---------- 2. 逃跑按鈕 ---------- */
  function askPanel() {
    const NO_TEXT = ["不要"].concat(S.noText || []);
    setPanel('<div class="ask" id="ask"><button class="btn primary" id="yes">好啊</button><button class="btn" id="no">不要</button></div>');
    const ask = document.getElementById("ask");
    const yes = document.getElementById("yes");
    const no = document.getElementById("no");
    let last = 0;

    function dodge(e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      const now = Date.now();
      if (now - last < 160 || !no.isConnected) return;
      last = now;
      state.dodges++;
      counter.textContent = "閃了 " + state.dodges + " 次";
      counter.classList.add("on");
      yes.style.setProperty("--s", (1 + state.dodges * 0.16).toFixed(2));
      if (state.dodges >= MAX) {
        no.remove();
        setSub(S.noSub[MAX - 1] || "");
        const n = document.createElement("div");
        n.className = "gone-note"; n.textContent = fillPlain(S.goneNote);
        ask.appendChild(n);
        yes.style.left = "50%";
        yes.style.transform = "translate(-50%,-50%) scale(var(--s,1))";
        return;
      }
      no.textContent = NO_TEXT[state.dodges] || "不要";
      setSub(S.noSub[state.dodges - 1] || "");
      moveNo();
    }
    function moveNo() {
      const A = ask.getBoundingClientRect();
      const Y = yes.getBoundingClientRect();
      const w = no.offsetWidth, h = no.offsetHeight;
      let x, y, tries = 0;
      do {
        x = Math.random() * (A.width - w);
        y = Math.random() * (A.height - h);
        tries++;
        const nx = A.left + x, ny = A.top + y;
        const overlap = !(nx + w < Y.left - 12 || nx > Y.right + 12 || ny + h < Y.top - 12 || ny > Y.bottom + 12);
        if (!overlap) break;
      } while (tries < 40);
      no.style.left = x + "px";
      no.style.top = (y + h / 2) + "px";
    }
    no.addEventListener("pointerdown", dodge);
    no.addEventListener("click", dodge);
    no.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") dodge(e); });
    ask.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse" || !no.isConnected) return;
      const r = no.getBoundingClientRect();
      const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
      const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
      if (Math.hypot(dx, dy) < 28) dodge();
    });
    yes.addEventListener("click", celebrate);
  }

  /* ---------- 3. 慶祝 ---------- */
  function celebrate() {
    smile();
    counter.classList.remove("on");
    sub.textContent = "";
    chat.hidden = true;
    const y = document.createElement("div");
    y.className = "yay"; y.id = "yay";
    y.innerHTML = "<h1>" + fill(S.yay[0]) + "</h1><p>" + fill(S.yay[1]) + "</p>";
    view.appendChild(y);
    setPanel('<button class="btn primary" id="go" style="width:100%">那我們來排一下 →</button>');
    document.getElementById("go").addEventListener("click", plan);
    confetti();
  }
  function confetti() {
    if (reduce) return;
    const c = document.createElement("canvas"); c.id = "fx"; document.body.appendChild(c);
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.scale(dpr, dpr);
    const colors = ["#d9534f", "#f2a7a0", "#7fb8a4", "#2b2a3d", "#f4c95d"];
    const P = Array.from({ length: 90 }, () => ({
      x: innerWidth / 2, y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3,
      r: Math.random() * 5 + 3, c: colors[(Math.random() * colors.length) | 0],
      heart: Math.random() < 0.35, rot: Math.random() * 6
    }));
    let f = 0;
    (function tick() {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      P.forEach(p => {
        p.vy += 0.22; p.x += p.vx; p.y += p.vy; p.rot += 0.08;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.heart) { ctx.font = (p.r * 3) + "px sans-serif"; ctx.fillText("♥", -p.r, p.r); }
        else ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
        ctx.restore();
      });
      if (++f < 150) requestAnimationFrame(tick); else c.remove();
    })();
  }

  /* ---------- 4. 三題 ---------- */
  async function plan() {
    const y = document.getElementById("yay"); if (y) y.remove();
    chat.hidden = false; chat.innerHTML = "";
    setPanel("");
    for (const line of S.planIntro) await say(line);
    const keys = ["a", "b", "c"];
    for (let i = 0; i < S.questions.length && i < 3; i++) await askOne(S.questions[i], keys[i]);
    await say(S.letter.intro);
    setPanel('<button class="btn primary" id="open" style="width:100%">打開信</button>');
    await new Promise(r => document.getElementById("open").addEventListener("click", r, { once: true }));
    letter();
  }
  async function askOne(Q, k) {
    const opts = (Q.opts || []).filter(o => String(o.btn || "").trim());
    if (!opts.length) return;
    await say(Q.q, "big", 700);
    const pick = await new Promise(resolve => {
      setPanel('<div class="grid2">' + opts.map((o, i) =>
        '<button class="btn" data-i="' + i + '">' + fill(o.btn) + "</button>").join("") + "</div>");
      panel.querySelectorAll("button").forEach(b =>
        b.addEventListener("click", () => resolve(opts[+b.dataset.i]), { once: true }));
    });
    setPanel("");
    state.v[k] = fillPlain(pick.word || pick.btn);
    bubble(fill(pick.btn), "me");
    if (String(pick.reply || "").trim()) await say(pick.reply + "", "", 900).then(m => { if (m) m.insertAdjacentHTML("beforeend", '<span class="tag">✓ 已記下</span>'); });
    await wait(250);
  }

  /* ---------- 5. 信 ---------- */
  function letter() {
    const L = S.letter;
    chat.remove(); sub.remove();
    const ps = state.dodges === 0 && L.psZero ? L.psZero : L.ps;
    const wrap = document.createElement("div");
    wrap.className = "letter-wrap";
    wrap.innerHTML =
      '<article class="letter"><h2>' + fill(L.title) + "</h2>" +
      L.lines.filter(t => String(t).trim()).map(t => "<p>" + fill(t, true) + "</p>").join("") +
      (ps ? '<p class="ps">' + fill(ps) + "</p>" : "") +
      '<p class="sign">' + fill(L.sign) + "</p>" +
      (L.stamp ? '<div class="stamp">' + fill(L.stamp) + "</div>" : "") + "</article>";
    view.appendChild(wrap);
    const href = L.cta && safeHref(L.cta.href);
    const hasCta = !!(href && L.cta.text);
    setPanel(
      (hasCta ? '<a class="btn primary cta" href="' + esc(href) + '" target="_blank" rel="noopener">' + fill(L.cta.text) + "</a>" : "") +
      '<button class="btn' + (hasCta ? "" : " primary") + '" id="share" style="width:100%">' + fill(L.shareBtn) + "</button>" +
      '<button class="btn" id="again" style="width:100%">再玩一次</button>'
    );
    document.getElementById("share").addEventListener("click", () => share(withLink(fillPlain(L.shareText))));
    document.getElementById("again").addEventListener("click", () => location.reload());
  }
  // 分享文沒有網址的話，補上這一頁的網址，朋友才點得到
  function withLink(t) { return /https?:\/\//.test(t) ? t : t + "\n你也來看看 👉 " + location.href.split("#")[0]; }
  async function share(text) {
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    try {
      await navigator.clipboard.writeText(text);
      toast("已複製，貼給朋友吧！也可以直接截圖這封信");
    } catch (e) {
      toast("請直接截圖這封信分享 📸");
    }
  }

  /* ---------- 啟動 ---------- */
  (async function boot() {
    const base = (window.AI_INVITE_DEFAULTS || {})[key];
    let d = null;
    const p = new URLSearchParams(location.search).get("d");
    if (p) { try { d = await unpack(p); } catch (e) { d = null; } }
    if (!d) d = window.AI_INVITE_PRESET !== undefined ? window.AI_INVITE_PRESET : await loadSaved(key);   // 個人版：p.html 先讀好
    S = d ? apply(base, d) : clone(base);
    WHO = S.who || "";
    document.title = fillPlain(S.brand);
    start();
  })();
})();
