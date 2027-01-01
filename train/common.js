/* 訓練與調整記錄：學生頁和後台共用的小工具（資料都存在鈞衡舍的後台，不存在手機裡） */
var TR = (function () {
  var API = 'https://chun-hub.a89524005-e3c.workers.dev/train';
  var $ = function (i) { return document.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var parse = function (s) { var a = String(s).split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
  var days = function (s) { return Math.round((parse(ymd(new Date())) - parse(s)) / 864e5); };
  var md = function (s) { var d = parse(s); return (d.getMonth() + 1) + '/' + d.getDate() + '（' + '日一二三四五六'[d.getDay()] + '）'; };
  var MOVES = ['深蹲', '硬舉', '臥推', '肩推', '划船', '引體向上', '臀推', '弓箭步'];
  var RPE = { 10: '完全做不動了，再一下都不行', 9: '很硬，大概只能再做 1 下', 8: '吃力，大概還能再做 2 下', 7: '有點吃力，還能再做 3 下左右', 6: '開始有感覺，還能再做 4 下以上', 5: '中等，做得很穩', 4: '輕鬆', 3: '很輕鬆', 2: '幾乎沒感覺', 1: '完全沒感覺' };
  var BF = [['w', '體重', 'kg'], ['f', '體脂率', '%'], ['m', '骨骼肌量', 'kg'], ['v', '內臟脂肪', ''], ['b', '基礎代謝', 'kcal']];

  function api(body) {
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, msg: '連不上網路，請稍後再試' }; });
  }
  function toast(t) { var e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(function () { e.style.display = 'none'; }, 2200); }

  /* 底色：米白底／黑色底，記在這支手機 */
  var TK = 'cb-train-theme';
  function setTheme(t) {
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    var dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    $('thD').classList.toggle('on', dark); $('thL').classList.toggle('on', !dark);
  }
  function initTheme() {
    $('thL').onclick = function () { try { localStorage.setItem(TK, 'light'); } catch (e) {} setTheme('light'); };
    $('thD').onclick = function () { try { localStorage.setItem(TK, 'dark'); } catch (e) {} setTheme('dark'); };
    var t0 = null; try { t0 = localStorage.getItem(TK); } catch (e) {} setTheme(t0);
  }

  /* 每組的感覺：1～10 自覺量表 */
  var pick = null;
  function initRpe() {
    document.body.insertAdjacentHTML('beforeend', '<div class="sheet" id="sh3" style="z-index:11"><div class="panel"><h2 id="sh3T" style="margin-top:0">這一組的感覺</h2><div id="sh3L"></div><button class="ghost" id="sh3X" style="width:100%;margin-top:8px">先不選</button></div></div><datalist id="moveList"></datalist>');
    $('sh3L').onclick = function (e) {
      var b = e.target.closest('button'); if (!b || !pick) return;
      pick.dataset.v = b.dataset.n; paintSet(pick); $('sh3').classList.remove('show');
      var nx = pick.nextElementSibling; pick = null; if (nx && !+nx.dataset.v) nx.focus();
    };
    $('sh3X').onclick = function () { $('sh3').classList.remove('show'); };
    $('sh3').addEventListener('click', function (e) { if (e.target.id === 'sh3') $('sh3').classList.remove('show'); });
  }
  function openRpe(btn) {
    pick = btn; var cur = +btn.dataset.v || 0; $('sh3T').textContent = btn.dataset.t + ' 的感覺';
    $('sh3L').innerHTML = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(function (n) { return '<button class="rl' + (n === cur ? ' on' : '') + '" data-n="' + n + '"><b>' + n + '</b><span>' + RPE[n] + '</span></button>'; }).join('');
    $('sh3').classList.add('show');
  }
  var rpeHelp = function () { return [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(function (n) { return '<div><b>' + n + '</b>　' + RPE[n] + '</div>'; }).join(''); };
  function paintSet(b) { var v = +b.dataset.v || 0; b.classList.toggle('on', !!v); b.innerHTML = '<small>' + esc(b.dataset.t) + '</small>' + (v || '點我'); }
  function rpHtml(n, vals) { var h = ''; for (var i = 0; i < Math.max(0, n); i++) h += '<button class="set" data-t="第 ' + (i + 1) + ' 組" data-v="' + ((vals || [])[i] || 0) + '"></button>'; return h; }
  var paintAll = function (el) { el.querySelectorAll('.set').forEach(paintSet); };
  var readRp = function (row) { return [].map.call(row.querySelectorAll('.set'), function (b) { return +b.dataset.v || 0; }); };
  function fillMoves(list) { $('moveList').innerHTML = Array.from(new Set(MOVES.concat(list || []))).map(function (m) { return '<option value="' + esc(m) + '">'; }).join(''); }

  /* 動作列：動作用打的，重量／次數／組數按加減，每組一個感覺按鈕 */
  var STEP = { kg: 2.5, r: 1, s: 1 };
  function stepRow(v) {
    v = v || {};
    var f = function (k, u) { return '<div class="st"><button data-d="-' + STEP[k] + '" aria-label="減">−</button><input type="number" inputmode="decimal" data-k="' + k + '" value="' + (v[k] || 0) + '" aria-label="' + u + '"><button data-d="' + STEP[k] + '" aria-label="加">＋</button><span>' + u + '</span></div>'; };
    return '<div class="srow"><div class="sh"><input class="mv" list="moveList" aria-label="動作名稱" placeholder="打動作名稱，例如：保加利亞分腿蹲" value="' + esc(v.m || '') + '" autocomplete="off"><button class="x" aria-label="刪除這個動作">×</button></div>' +
      (v.last ? '<div class="meta">上次：' + esc(v.last) + '</div>' : '') + '<div class="sts">' + f('kg', 'kg') + f('r', '下') + f('s', '組') + '</div><div class="rp">' + rpHtml(v.s || 0, v.rpe) + '</div></div>';
  }
  function readSteps(el) {
    return [].map.call(el.querySelectorAll('.srow'), function (r) {
      var g = function (k) { return +r.querySelector('[data-k="' + k + '"]').value || 0; };
      return { m: r.querySelector('.mv').value.trim(), kg: g('kg'), r: g('r'), s: g('s'), rpe: readRp(r) };
    }).filter(function (x) { return x.m && (x.r || x.s); });
  }
  function syncSets(row) { var n = +row.querySelector('[data-k="s"]').value || 0, old = readRp(row), rp = row.querySelector('.rp'); rp.innerHTML = rpHtml(Math.min(n, 30), old); paintAll(rp); }
  function bindSteps(box, addBtn) {
    paintAll(box);
    box.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('set')) { openRpe(b); return; }
      if (b.classList.contains('x')) { if (box.children.length > 1) b.closest('.srow').remove(); return; }
      if (b.dataset.d) { var i = b.parentNode.querySelector('input'); i.value = Math.max(0, Math.round(((+i.value || 0) + +b.dataset.d) * 10) / 10); if (i.dataset.k === 's') syncSets(b.closest('.srow')); }
    };
    box.oninput = function (e) { if (e.target.dataset && e.target.dataset.k === 's') syncSets(e.target.closest('.srow')); };
    if (addBtn) addBtn.onclick = function () { box.insertAdjacentHTML('beforeend', stepRow({ m: '', kg: 0, r: 8, s: 3 })); paintAll(box); };
  }
  function lastRows(lifts) {
    var prev = (lifts || [])[0];
    return prev ? prev.items.map(function (x) { return { m: x.m, kg: x.kg, r: x.r, s: x.s, last: (x.kg ? x.kg + 'kg ' : '') + x.r + '下×' + x.s + '組（' + md(prev.date) + '）' }; }) : [{ m: '', r: 8, s: 3 }];
  }

  /* 顯示 */
  var rpeTxt = function (x) { return x.rpe && x.rpe.some(function (v) { return v; }) ? '（感覺 ' + x.rpe.map(function (v) { return v || '—'; }).join('・') + '）' : ''; };
  var itemsTxt = function (a) { return a.map(function (x) { return esc(x.m) + ' ' + (x.kg ? x.kg + 'kg ' : '') + x.r + '下×' + x.s + '組' + rpeTxt(x); }).join('<br>'); };
  function liftLog(r, opt) {
    opt = opt || {};
    var who = r.by === 'coach' ? '<span class="pill ok">上課・' + (opt.coach ? '你記的' : (opt.who || '馬克') + '幫你記') + '</span>' : '<span class="pill ok">自己練</span>';
    var del = opt.canDel && opt.canDel(r) ? ' <button class="del" data-del="lift" data-id="' + r.id + '">刪除</button>' : '';
    return '<div class="log">' + who + ' <b>' + md(r.date) + '</b>' + del + '<br>' + itemsTxt(r.items) +
      (r.cnote ? '<br><b>教練備註：</b>' + esc(r.cnote) : '') + (r.note ? '<br><span class="meta">' + (opt.coach ? '學生：' : '你寫的：') + '「' + esc(r.note) + '」</span>' : '') + '</div>';
  }
  function progHtml(lifts) {
    var L = (lifts || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id; });
    var best = {}; L.forEach(function (r) { r.items.forEach(function (x) { if (x.kg) (best[x.m] = best[x.m] || []).push(x.kg); }); });
    var ks = Object.keys(best); if (!ks.length) return '<p class="meta">還沒有重量記錄。</p>';
    var mx = Math.max.apply(null, ks.map(function (k) { return Math.max.apply(null, best[k]); }));
    return '<b>重量變化（第一次 → 最近）</b>' + ks.map(function (k) {
      var a = best[k], f = a[0], l = a[a.length - 1], d = Math.round((l - f) * 10) / 10;
      return '<div class="prog"><span>' + esc(k) + '</span><div class="bar"><i style="width:' + Math.round(l / mx * 100) + '%"></i></div><span>' + l + ' kg' + (d > 0 ? ' <span class="meta">+' + d + '</span>' : '') + '</span></div>';
    }).join('');
  }
  function bodyHtml(bodies, canDel) {
    var B = (bodies || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id; });
    if (!B.length) return '<p class="meta">還沒有身體數據。有去量再填就好。</p>';
    var f = B[0], l = B[B.length - 1];
    var big = BF.filter(function (x) { return l[x[0]] != null; }).map(function (x) {
      var k = x[0], first = B.find(function (r) { return r[k] != null; })[k], d = Math.round((l[k] - first) * 10) / 10;
      return '<div class="stat"><span class="meta">' + x[1] + '</span><b>' + l[k] + '<small style="font-size:14px"> ' + x[2] + '</small></b><span class="meta">' + (B.length > 1 && d ? (d > 0 ? '+' : '') + d + ' ' + x[2] + '（從 ' + md(f.date) + '）' : '—') + '</span></div>';
    }).join('');
    return '<div class="stats" style="margin-top:0">' + big + '</div><p class="meta">最近一次：' + md(l.date) + '・共 ' + B.length + ' 次</p>' +
      B.slice().reverse().map(function (r) { return '<div class="log"><b>' + md(r.date) + '</b>　' + BF.filter(function (x) { return r[x[0]] != null; }).map(function (x) { return x[1] + ' ' + r[x[0]] + x[2]; }).join('、') + (canDel ? ' <button class="del" data-del="body" data-id="' + r.id + '">刪除</button>' : '') + '</div>'; }).join('');
  }
  var BODY_FORM = '<div class="two"><div><label for="bDate">量的日期</label><input type="date" id="bDate"></div><div><label for="bW">體重 kg</label><input type="number" inputmode="decimal" id="bW"></div></div>' +
    '<div class="two"><div><label for="bF">體脂率 %</label><input type="number" inputmode="decimal" id="bF"></div><div><label for="bM">骨骼肌量 kg</label><input type="number" inputmode="decimal" id="bM"></div></div>' +
    '<details><summary class="meta" style="margin-top:10px;min-height:32px">還有其他數字可以填（選填）</summary><div class="two"><div><label for="bV">內臟脂肪等級</label><input type="number" inputmode="decimal" id="bV"></div><div><label for="bB">基礎代謝 kcal</label><input type="number" inputmode="numeric" id="bB"></div></div></details>';
  function readBody() { var d = {}, any = 0; [['w', 'bW'], ['f', 'bF'], ['m', 'bM'], ['v', 'bV'], ['b', 'bB']].forEach(function (x) { var v = $(x[1]).value; if (v !== '') { d[x[0]] = +v; any = 1; } }); return any ? d : null; }
  function clearBody() { ['bW', 'bF', 'bM', 'bV', 'bB'].forEach(function (i) { $(i).value = ''; }); $('bDate').value = ymd(new Date()); }
  /* 刪除要按兩次，不跳瀏覽器確認視窗 */
  function twoTap(b) { if (b.classList.contains('sure')) return true; b.classList.add('sure'); var t = b.textContent; b.textContent = '再按一次確定'; setTimeout(function () { b.classList.remove('sure'); b.textContent = t; }, 3000); return false; }

  /* 加密（其他老師帳號用）：AES-GCM；密碼用 PBKDF2 算出「登入用的 auth」和「包鑰匙用的 kek」，kek 不會送出去 */
  var ITER = 210000, te = new TextEncoder(), td = new TextDecoder();
  var b64 = function (u) { var s = ''; u = new Uint8Array(u); for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  var unb64 = function (s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  var b64u = function (u) { return b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  var unb64u = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return unb64(s); };
  var rnd = function (n) { return crypto.getRandomValues(new Uint8Array(n)); };
  var hex = function (u) { return Array.from(u).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); };
  var impK = function (raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); };
  function kdf(pw, salt) {
    return crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']).then(function (base) {
      return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: ITER }, base, 512);
    }).then(function (bits) { bits = new Uint8Array(bits); return impK(bits.slice(32)).then(function (kek) { return { auth: hex(bits.slice(0, 32)), kek: kek }; }); });
  }
  function sealBytes(key, bytes) { var iv = rnd(12); return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, bytes).then(function (ct) { var o = new Uint8Array(12 + ct.byteLength); o.set(iv); o.set(new Uint8Array(ct), 12); return 'E1:' + b64(o); }); }
  function openBytes(key, s) { var u = unb64(String(s).slice(3)); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12)).then(function (b) { return new Uint8Array(b); }); }
  var seal = function (key, obj) { return sealBytes(key, te.encode(JSON.stringify(obj))); };
  var open = function (key, s) { return s ? openBytes(key, s).then(function (b) { return JSON.parse(td.decode(b)); }) : Promise.resolve(null); };
  var cr = { b64: b64, unb64: unb64, b64u: b64u, unb64u: unb64u, rnd: rnd, impK: impK, kdf: kdf, sealBytes: sealBytes, openBytes: openBytes, seal: seal, open: open,
    salt: function () { return b64(rnd(16)); }, code: function (n) { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', u = rnd(n), s = ''; for (var i = 0; i < n; i++) s += A[u[i] % A.length]; return s; } };

  /* 品牌：其他老師的頁面用老師自己的名字、logo、顏色；最下面一行「鈞衡舍提供・我也想要一個」 */
  function applyBrand(br, sub) {
    if (!br) return;
    if (br.color) { var r = document.documentElement.style; r.setProperty('--green', br.color); r.setProperty('--deep', br.color); r.setProperty('--coral', br.color); r.setProperty('--grad', 'linear-gradient(120deg,' + br.color + ' 0%,' + br.color + ' 100%)'); }
    var b = document.querySelector('.brand'); if (!b) return;
    b.innerHTML = (br.logo ? '<span class="lg"><img alt="logo"></span>' : '<span class="lg" style="width:44px;height:44px;font-weight:900;font-size:20px;color:#5D5550"></span>') + '<span><span class="bn"></span><small></small></span>';
    if (br.logo) b.querySelector('img').src = br.logo; else b.querySelector('.lg').textContent = (br.name || '?')[0];
    b.querySelector('.bn').textContent = br.name || '我的記錄'; b.querySelector('small').textContent = sub || '訓練與調整記錄';
  }
  function credit(what, prefix) {
    if (document.getElementById('cbWant')) return;
    var s = document.createElement('script'); s.src = '/want.js'; if (prefix) s.setAttribute('data-prefix', prefix); s.setAttribute('data-what', what || '訓練與調整記錄'); document.body.appendChild(s);
    // 馬克自己的學生（沒有「鈞衡舍提供」）：多一行連到官網；其他老師的頁面只有小字「鈞衡舍提供」（鈞衡舍連到官網）
    if (!prefix && !document.getElementById('cbSite')) { var t = document.createElement('script'); t.src = '/site-link.js'; document.body.appendChild(t); }
  }

  /* 下次回來的時間 */
  var nextStr = function (n) { if (!n || !n.d) return ''; var d = parse(n.d); return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + '日一二三四五六'[d.getDay()] + '）' + (n.t ? ' ' + n.t : ''); };
  var nextUp = function (n) { return !!(n && n.d && n.d >= ymd(new Date())); };
  var calT = function (n) { var p2 = function (x) { return String(x).padStart(2, '0'); }, d = n.d.replace(/-/g, ''); if (!n.t) { var e = parse(n.d); e.setDate(e.getDate() + 1); return [d, ymd(e).replace(/-/g, ''), true]; } var t = n.t.replace(':', '') + '00', h = +n.t.slice(0, 2) + 1; return [d + 'T' + t, d + 'T' + p2(Math.min(h, 23)) + n.t.slice(3) + '00', false]; };
  var gcal = function (n, title, detail) { var c = calT(n); return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) + '&dates=' + c[0] + '/' + c[1] + (c[2] ? '' : '&ctz=Asia/Taipei') + '&details=' + encodeURIComponent(detail || ''); };
  var ics = function (n, title) { return API + '?ics=1&d=' + encodeURIComponent(n.d) + '&t=' + encodeURIComponent(n.t || '') + '&s=' + encodeURIComponent(title); };   // 伺服器給行事曆檔，iPhone 才開得了

  return { cr: cr, applyBrand: applyBrand, credit: credit, api: api, $: $, esc: esc, ymd: ymd, md: md, days: days, toast: toast, initTheme: initTheme, initRpe: initRpe, openRpe: openRpe, rpeHelp: rpeHelp, paintAll: paintAll, rpHtml: rpHtml, readRp: readRp,
    fillMoves: fillMoves, stepRow: stepRow, readSteps: readSteps, bindSteps: bindSteps, lastRows: lastRows, itemsTxt: itemsTxt, liftLog: liftLog, progHtml: progHtml, bodyHtml: bodyHtml,
    BODY_FORM: BODY_FORM, readBody: readBody, clearBody: clearBody, twoTap: twoTap, MOVES: MOVES, nextStr: nextStr, nextUp: nextUp, gcal: gcal, ics: ics };
})();
