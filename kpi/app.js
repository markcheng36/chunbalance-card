// 分會小幫手 KPI：連線後台或示範模式。網址帶 ?c=分會代號（沒帶＝大恆）
// 後台網址：部署 Apps Script 後，把 /exec 網址貼在這裡。空白＝示範模式（資料只存在這台裝置）
var API_URL = 'https://chun-hub.a89524005-e3c.workers.dev/kpi';

// 放在分會工具網站（hub/）的框框裡時：不顯示自己的抬頭和底部選單，由外框負責
var EMBED = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();
if (EMBED) document.documentElement.className += ' embed';
var DEMO = !API_URL || /[?&]demo=1/.test(location.search);
var DEMO_KEY = 'daheng-kpi-demo-v1';
// 分會代號：網址 ?c=xxx，沒帶就是大恆。每個分會在這台手機記的東西（密碼、名字）分開放
var CHAPTER = (function () { var m = location.search.match(/[?&]c=([a-z0-9-]{2,20})/i); return m ? m[1].toLowerCase() : 'daheng'; })();
// 傳出去的網址：一律 https://網域/kpi/<頁面>，其他分會帶 ?c=代號（不帶示範參數）
function kpiUrl(page) { return location.origin + location.pathname.replace(/[^\/]*$/, '') + page + (CHAPTER === 'daheng' ? '' : '?c=' + CHAPTER); }
function lsKey(k) { return CHAPTER === 'daheng' ? k : k.replace(/^daheng-/, CHAPTER + '-'); }
var BASE_TITLE = document.title;
var CH_NAME = (function () { try { return localStorage.getItem(lsKey('daheng-kpi-chname')) || ''; } catch (e) { return ''; } })() || (CHAPTER === 'daheng' ? '大恆白金分會' : '');
function setChapterName(n) {
  if (!n) return;
  CH_NAME = n;
  try { localStorage.setItem(lsKey('daheng-kpi-chname'), n); } catch (e) {}
  document.title = n + '｜' + BASE_TITLE;
  var t = document.querySelector('.cobrand .l .t'); if (t) t.textContent = n;
}
if (CH_NAME) document.title = CH_NAME + '｜' + BASE_TITLE;

function $(id) { return document.getElementById(id); }
function esc(v) { return String(v == null ? '' : v).replace(/[<>&"]/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; }); }
function md(d) { return d ? d.slice(5, 10).replace('-', '/') : ''; }
var WD = ['日', '一', '二', '三', '四', '五', '六'];
function mdw(d) { if (!d) return ''; var x = new Date(d.slice(0, 10) + 'T00:00:00'); return md(d) + '（' + WD[x.getDay()] + '）'; }

// ===== 示範資料 =====
function demoSeed() {
  var t = new Date(), wed = new Date(t);
  wed.setDate(t.getDate() + ((3 - t.getDay() + 7) % 7));              // 這週三（今天是週三就今天）
  var dates = [];
  for (var i = -3; i <= 2; i++) { var d = new Date(wed); d.setDate(wed.getDate() + i * 7); dates.push(KPI.ymd(d)); }
  var groups = ['第 1 組', '第 2 組', '第 3 組', '第 4 組', '第 5 組'];
  var names = [
    ['陳志明', '吳雅婷', '許家豪', '周怡君', '謝承翰'],
    ['黃建宏', '蔡佩珊', '楊宗翰', '劉雅雯'],
    ['鄭鴻鈞', '王小明', '陳小美', '林大華', '張志豪', '李佳穎'],
    ['林冠宇', '徐詩涵', '何俊傑', '郭欣怡', '曾文彬'],
    ['邱子瑜', '羅志偉', '高婉婷', '葉家銘', '潘美玲', '簡宏達']
  ];
  var members = [];
  names.forEach(function (list, gi) { list.forEach(function (n, i) { members.push({ name: n, group: groups[gi], leader: i === 0, active: true }); }); });
  var db = { settings: { chapter: '大恆白金分會', adminPass: 'admin', vicePass: 'vice', leaderPass: 'leader' },
             groups: groups.map(function (g, i) { var n = String(i + 1); return { name: g, pass: n + n + n + n + n + n }; }), members: members,
             meetings: dates.map(function (d, i) { return { date: d, deadline: KPI.defaultDeadline(d), speakers: i === 3 ? '王小明, 周怡君' : '', prizes: '' }; }),
             uploads: [], bonus: [], draws: [] };
  var seed = 7; function rnd(n) { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); }
  // 前三週全部交了；本週有幾個人還沒交、幾筆待確認
  dates.slice(0, 4).forEach(function (d, wi) {
    members.forEach(function (m) {
      if (wi === 3 && ['鄭鴻鈞', '李佳穎', '蔡佩珊', '何俊傑', '簡宏達', '謝承翰'].indexOf(m.name) >= 0) return;
      var refs = rnd(5), oto = rnd(8);
      var u = { meeting: d, name: m.name, group: m.group, refs: refs, oto: oto, ocrDate: d, ocrRefs: refs, ocrOto: oto,
                at: KPI.addDays(d, -2) + ' 21:' + (10 + rnd(49)), reasons: [], status: 'ok' };
      if (wi === 3 && m.name === '陳小美') { u.ocrRefs = refs; u.refs = refs + 2; u.reasons = ['自己改過數字（原 ' + refs + '／' + oto + '）']; u.status = 'pending'; }
      if (wi === 3 && m.name === '張志豪') { u.reasons = ['截止後才上傳']; u.status = 'pending'; }
      db.uploads.push(u);
    });
  });
  db.bonus.push({ id: 'b1', meeting: dates[1], group: '第 3 組', name: '', item: 'photo', count: 1, by: 'leader', at: '' });
  db.bonus.push({ id: 'b2', meeting: dates[2], group: '第 1 組', name: '吳雅婷', item: 'guest', count: 1, by: 'leader', at: '' });
  return db;
}
function demoDb() {
  try { var s = JSON.parse(localStorage.getItem(DEMO_KEY)); if (s && s.members) { if (!('vicePass' in s.settings)) s.settings.vicePass = 'vice'; return s; } } catch (e) {}
  var db = demoSeed(); localStorage.setItem(DEMO_KEY, JSON.stringify(db)); return db;
}
function demoReset() { localStorage.removeItem(DEMO_KEY); localStorage.removeItem(IMG_KEY); }
var IMG_KEY = 'daheng-kpi-demo-img';
var demoFx = {
  saveImage: function (req) {
    var m = {}; try { m = JSON.parse(localStorage.getItem(IMG_KEY) || '{}'); } catch (e) {}
    m[req.meeting + '|' + req.name] = req.thumb;
    try { localStorage.setItem(IMG_KEY, JSON.stringify(m)); } catch (e) {}
  },
  renameImage: function (from, to) {
    var m = {}; try { m = JSON.parse(localStorage.getItem(IMG_KEY) || '{}'); } catch (e) {}
    Object.keys(m).forEach(function (k) { var p = k.split('|'); if (p[1] === from) { m[p[0] + '|' + to] = m[k]; delete m[k]; } });
    try { localStorage.setItem(IMG_KEY, JSON.stringify(m)); } catch (e) {}
  },
  loadImage: function (meeting, name) {
    try { return (JSON.parse(localStorage.getItem(IMG_KEY) || '{}'))[meeting + '|' + name] || ''; } catch (e) { return ''; }
  }
};
function demoOcrDate(d) { var p = d.split('-'); var CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']; return '星期三, ' + CN[+p[1]] + '月 ' + p[2] + ', ' + p[0]; }

// ===== 呼叫後台 =====
function api(req) {
  if (DEMO) {
    return new Promise(function (ok) {
      setTimeout(function () {
        var db = demoDb(), out = KPI.handle(db, req, new Date(), demoFx);
        if (out.dirty) localStorage.setItem(DEMO_KEY, JSON.stringify(db));
        var res = JSON.parse(JSON.stringify(out.res)); if (res && res.chapter) setChapterName(res.chapter);
        ok(res);
      }, 120);
    });
  }
  loading(1);
  var body = {}; for (var k in req) body[k] = req[k]; body.c = CHAPTER;
  return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
    .then(function (r) { return r.json(); })
    .catch(function () { return { ok: false, error: '連不上系統，請檢查網路後再試一次' }; })
    .then(function (r) { loading(-1); if (r && r.chapter) setChapterName(r.chapter); return r; });
}
// 跟系統講話時，畫面最上面有一條跑動的細線，按了就知道「有在動」
var _loadN = 0;
function loading(d) {
  _loadN = Math.max(0, _loadN + d);
  var b = $('loadbar');
  if (!b) { b = document.createElement('div'); b.id = 'loadbar'; document.body.appendChild(b); }
  b.className = _loadN ? 'on' : '';
}
// 按鈕按下去馬上變「處理中…」，不能重複按
function busy(btn, on) {
  if (!btn) return;
  if (on === false) { btn.disabled = false; if (btn._t != null) btn.textContent = btn._t; return; }
  btn._t = btn.textContent; btn.disabled = true; btn.textContent = '處理中…';
}

// ===== 小工具 =====
function toast(msg) {
  var t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show';
  clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, 2200);
}
function demoBar() {
  if (!DEMO) return;
  var b = document.createElement('div');
  b.className = 'demobar';
  b.innerHTML = '示範模式：資料只存在這台裝置　<button type="button" id="demoReset">重置示範資料</button>';
  document.body.insertBefore(b, document.body.firstChild);
  var armed = false;
  $('demoReset').onclick = function () {
    if (!armed) { armed = true; this.textContent = '再按一次確認重置'; var me = this; setTimeout(function () { armed = false; me.textContent = '重置示範資料'; }, 3000); return; }
    demoReset(); location.reload();
  };
}
// 按兩次才執行（避免誤觸，也不用 confirm 視窗）
function twoTap(btn, label, action) {
  var armed = null;
  btn.addEventListener('click', function () {
    if (armed) { clearTimeout(armed); armed = null; btn.textContent = label; action(); return; }
    btn.textContent = '再按一次確認';
    armed = setTimeout(function () { armed = null; btn.textContent = label; }, 3000);
  });
}
// 暱稱：名字後面加（暱稱），例如「賴又瑄（Amy姊）」
var NICK = {};
function setNicks(list) { (list || []).forEach(function (m) { if (m && m.name) NICK[m.name] = m.nick || ''; }); }
function dn(name) { return NICK[name] ? name + '（' + NICK[name] + '）' : name; }
function getPass() { try { return localStorage.getItem(lsKey('daheng-kpi-pass')) || ''; } catch (e) { return ''; } }
function setPass(p) { try { localStorage.setItem(lsKey('daheng-kpi-pass'), p); } catch (e) {} }
function nav(active) {
  if (EMBED) return;
  var items = [['index.html', '上傳'], ['rank.html', '排名'], ['leader.html', '小組長'], ['draw.html', '抽獎'], ['admin.html', '後台']];
  var n = document.createElement('nav');
  n.className = 'tabbar';
  n.innerHTML = items.map(function (it) { return '<a href="' + it[0] + location.search + '"' + (it[0] === active ? ' class="on"' : '') + '>' + it[1] + '</a>'; }).join('');
  document.body.appendChild(n);
  cobrand();
}
// 聯名抬頭：BNI 分會名 × 鈞衡舍
function cobrand() {
  if (EMBED) return;
  if (document.querySelector('.cobrand')) return;
  var c = document.createElement('div');
  c.className = 'cobrand';
  c.innerHTML = '<div class="l"><span class="bni">BNI</span><span class="t">' + esc(CH_NAME) + '</span></div>' +
    '<div class="r"><img src="../images/logo.png" alt="鈞衡舍 logo"><span class="t2">鈞衡舍 ChunBalance</span></div>';
  var d = document.querySelector('.demobar');
  document.body.insertBefore(c, d ? d.nextSibling : document.body.firstChild);
}
// 登入畫面：密碼對了才呼叫 cb(role, pass, info)；info 裡有 init 的資料（例會、小組、名單）
function isBoss(r) { return r === 'admin' || r === 'vice'; }
function roleName(r, g) { return r === 'admin' ? '管理者' : r === 'vice' ? '副主席' : r === 'group' ? (g || '') + ' 組長' : '主持人'; }
function gate(title, need, cb0) {
  var p = getPass();
  function cb(role, pass, r) {   // 後台還是舊版（登入沒帶 init 資料）時，自己補問一次
    if (r && r.groups) return cb0(role, pass, r);
    api({ a: 'init' }).then(function (i) { cb0(role, pass, i); });
  }
  function ask(msg) {
    $('app').innerHTML = '<div class="pg"><div class="k">' + esc(title) + '</div><div class="h">請輸入密碼</div>' +
      '<form id="pwF" autocomplete="on"><input id="pw" class="field" type="password" autocomplete="current-password" placeholder="密碼" enterkeyhint="go">' +
      '<button type="submit" class="btn" id="pwGo">進入</button></form><p class="hint" id="pwMsg">' + esc(msg || (DEMO ? '示範密碼：管理者 admin、副主席 vice、主持人 leader、第 1 組組長 111111' : '')) + '</p></div>';
    $('pwF').onsubmit = function (e) { e.preventDefault(); tryPass($('pw').value.trim(), $('pwGo')); };
  }
  function tryPass(x, btn) {
    if (!x) return;
    busy(btn || $('pwGo'));
    api({ a: 'login', pass: x }).then(function (r) {
      if (!r.ok) { ask(r.error); if (window.pwAlert) pwAlert(r.error); return; }
      if (need === 'admin' && !isBoss(r.role)) { ask('這裡要管理者或副主席密碼'); if (window.pwAlert) pwAlert('這一頁要管理者或副主席的密碼。'); return; }
      setPass(x); cb(r.role, x, r);
    });
  }
  if (p) api({ a: 'login', pass: p }).then(function (r) { if (r.ok && (need !== 'admin' || isBoss(r.role))) cb(r.role, p, r); else ask(r.ok ? '' : (/密碼/.test(r.error) ? '' : r.error)); });
  else ask();
}

// ===== 在手機上直接讀截圖的字（Tesseract，檔案都放在 kpi/ocr/，第一次約下載 9 MB，之後會快取）=====
var _ocrWorker = null;
function ocrWorker() {
  if (_ocrWorker) return _ocrWorker;
  _ocrWorker = new Promise(function (ok, bad) {
    var sc = document.createElement('script');
    sc.src = 'ocr/tesseract.min.js';
    sc.onload = function () {
      var base = location.href.replace(/[^\/]*$/, '') + 'ocr/';
      Tesseract.createWorker('chi_tra', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true })
        .then(ok, bad);
    };
    sc.onerror = function () { _ocrWorker = null; bad(new Error('load')); };
    document.head.appendChild(sc);
  });
  return _ocrWorker;
}
// 先把圖轉成黑白高對比（紅色大數字才讀得到），再辨識；有數字沒讀到就換一個門檻再讀一次
function bwCanvas(img, cut) {
  var w = Math.min(1080, img.width), h = Math.round(img.height * w / img.width);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h);
  var d = x.getImageData(0, 0, w, h), p = d.data;
  for (var i = 0; i < p.length; i += 4) {
    var v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    p[i] = p[i + 1] = p[i + 2] = v < cut ? 0 : 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}
function ocrImage(img) {
  var cuts = [200, 160, 230], out = { date: '', refs: null, oto: null }, texts = [], listY = -1;
  return ocrWorker().then(function (wk) {
    function pass(k) {
      return wk.recognize(bwCanvas(img, cuts[k])).then(function (r) {
        texts.push(r.data.text);
        if (listY < 0) (r.data.lines || []).forEach(function (ln) {     // 找「本週清單」那一行的位置
          if (listY < 0 && /本週清|週清單|本周清|清單/.test(String(ln.text).replace(/\s+/g, ''))) listY = ln.bbox.y1;
        });
        var o = KPI.parseOcr(r.data.text);
        if (!out.date) out.date = o.date;
        if (out.refs == null) out.refs = o.refs;
        if (out.oto == null) out.oto = o.oto;
        if ((out.refs == null || out.oto == null || !out.date) && k + 1 < cuts.length) return pass(k + 1);
        return null;
      });
    }
    return pass(0).then(function () {
      // 最準的方法：只看本週清單右邊的「紅色大數字」，一列一列讀（不會被圖示、＋號、中文字干擾）
      if (listY < 0) return;
      var crops = redRows(img, listY);
      if (crops.length !== 4) return;
      // 4 列數字排成一行（中間留大空白）一次讀：單獨一個數字反而容易讀錯
      var hh = Math.max.apply(null, crops.map(function (c) { return c.height; })), gap = 80;
      var line = document.createElement('canvas');
      line.height = hh; line.width = crops.reduce(function (a, c) { return a + c.width + gap; }, gap);
      var lg = line.getContext('2d'); lg.fillStyle = '#fff'; lg.fillRect(0, 0, line.width, line.height);
      crops.reduce(function (xx, c) { lg.drawImage(c, xx, 0); return xx + c.width + gap; }, gap);
      function use(nums, tag) {
        texts.push('紅字（' + tag + '）：' + nums.join(' / '));
        if (nums.length === 4 && nums.every(function (n) { return /^\d+$/.test(n); })) { out.refs = +nums[1]; out.oto = +nums[3]; return true; }
        return false;
      }
      return wk.setParameters({ tessedit_pageseg_mode: '7' }).then(function () { return wk.recognize(line); }).then(function (r) {
        if (use(String(r.data.text).replace(/[Oo○〇QD]/g, '0').trim().split(/\s+/), '一行')) return;
        // 備案：每列當成一個字詞、只認數字
        var nums = [];
        return wk.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '8' }).then(function () {
          return crops.reduce(function (pr, c) {
            return pr.then(function () { return wk.recognize(c).then(function (r2) { nums.push(String(r2.data.text).replace(/\D/g, '')); }); });
          }, Promise.resolve());
        }).then(function () { use(nums, '逐列'); });
      }).then(function () { return wk.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' }); },
              function () { return wk.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' }); });
    }).then(function () { window._ocrText = texts.join('\n-----\n'); return out; });
  });
}
// 本週清單下面、畫面右半邊的紅色數字：切成一列一列，去掉比較矮的「＋」，每列做成黑字白底的小圖
function redRows(img, y0) {
  var w = Math.min(1080, img.width), h = Math.round(img.height * w / img.width);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h);
  var X0 = Math.round(w * 0.55), X1 = Math.round(w * 0.98), Y0 = Math.max(0, Math.round(y0)), Y1 = Math.min(h, Y0 + Math.round(w * 0.75));
  var W = X1 - X0, H = Y1 - Y0;
  if (W < 10 || H < 10) return [];
  var p = x.getImageData(X0, Y0, W, H).data, m = new Uint8Array(W * H), rows = new Array(H).fill(0);
  for (var i = 0, j = 0; i < p.length; i += 4, j++) {
    if (p[i] > 140 && p[i] - p[i + 1] > 60 && p[i] - p[i + 2] > 50) { m[j] = 1; rows[(j / W) | 0]++; }
  }
  var bands = [], s = -1, minH = w * 0.025;
  for (var y = 0; y <= H; y++) {
    var on = y < H && rows[y] >= 2;
    if (on && s < 0) s = y;
    if (!on && s >= 0) { if (y - s >= minH) bands.push([s, y]); s = -1; }
  }
  return bands.slice(0, 4).map(function (b) {
    // 每一塊（數字、＋號）的高度；比最高的矮很多的是「＋」，拿掉
    var cols = [], segs = [], t = -1;
    for (var xx = 0; xx < W; xx++) { var n = 0; for (var yy = b[0]; yy < b[1]; yy++) n += m[yy * W + xx]; cols.push(n); }
    for (xx = 0; xx <= W; xx++) {
      var o = xx < W && cols[xx] > 0;
      if (o && t < 0) t = xx;
      if (!o && t >= 0) {
        var top = b[1], bot = b[0];
        for (var x2 = t; x2 < xx; x2++) for (yy = b[0]; yy < b[1]; yy++) if (m[yy * W + x2]) { if (yy < top) top = yy; if (yy > bot) bot = yy; }
        segs.push({ a: t, b: xx, h: bot - top + 1 }); t = -1;
      }
    }
    var maxH = Math.max.apply(null, segs.map(function (g) { return g.h; }).concat([1]));
    var keep = segs.filter(function (g) { return g.h >= maxH * 0.75; });
    if (!keep.length) keep = segs;
    var ax = keep[0].a, bx = keep[keep.length - 1].b, pad = 12, sc = 2;
    var cw = (bx - ax + pad * 2) * sc, ch = (b[1] - b[0] + pad * 2) * sc;
    var o2 = document.createElement('canvas'); o2.width = cw; o2.height = ch;
    var g2 = o2.getContext('2d'); g2.fillStyle = '#fff'; g2.fillRect(0, 0, cw, ch); g2.fillStyle = '#000';
    for (yy = b[0]; yy < b[1]; yy++) for (xx = ax; xx < bx; xx++) if (m[yy * W + xx]) g2.fillRect((xx - ax + pad) * sc, (yy - b[0] + pad) * sc, sc, sc);
    return o2;
  });
}
// 存給小組長看的縮圖（寬 540，約 40 KB）
function thumbOf(img) {
  var w = Math.min(540, img.width), h = Math.round(img.height * w / img.width);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.6);
}

// ===== 登記來賓（組長頁、抽獎頁共用）=====
// 來賓名字＋誰帶來的 → 後台記一筆「邀約來賓 +50」到那位會員那一組，也進專講抽獎的來賓組
// opt = { pass, meeting, members:[{name,group}], guests:[...] (可省略), done(r) }
function guestSheet(opt) {
  var st = { name: '', guest: '', guests: opt.guests || null, last: null };
  var wrap = document.createElement('div'); wrap.className = 'sheet';
  var groups = []; opt.members.forEach(function (m) { if (groups.indexOf(m.group) < 0) groups.push(m.group); });
  function draw() {
    var h = '<div class="box" style="max-height:88vh;overflow:auto"><div class="h">登記來賓</div><div class="k">' + mdw(opt.meeting) + ' 例會・帶來的會員自動加「邀約來賓 +50」</div>' +
      '<div class="lab">來賓名字</div><input class="field" id="gN" placeholder="例：王大明" value="' + esc(st.guest) + '" autocomplete="off">' +
      '<div class="lab">誰帶來的？</div>';
    groups.forEach(function (g) {
      if (groups.length > 1) h += '<div class="k" style="margin:6px 0 2px">' + esc(g) + '</div>';
      h += '<div class="chips">' + opt.members.filter(function (m) { return m.group === g; }).map(function (m) {
        return '<span class="chip' + (st.name === m.name ? ' on' : '') + '" data-p="' + esc(m.name) + '">' + esc(dn(m.name)) + '</span>'; }).join('') + '</div>';
    });
    h += '<button class="btn" id="gOk">登記</button>';
    if (st.guests) {
      h += '<div class="lab">這場已登記（' + st.guests.length + ' 位來賓）</div>';
      h += st.guests.length ? st.guests.map(function (x) {
        return '<div class="bl"><span>' + esc(x.guest) + '<span style="opacity:.6">　←　' + esc(dn(x.name)) + '</span></span><button data-gd="' + esc(x.id) + '">刪除</button></div>'; }).join('')
        : '<div class="done">還沒有</div>';
    }
    h += '<button class="btn ghost" id="gNo">完成</button></div>';
    wrap.innerHTML = h;
    var inp = wrap.querySelector('#gN');
    inp.oninput = function () { st.guest = inp.value; };
    wrap.querySelectorAll('[data-p]').forEach(function (c) { c.onclick = function () { st.guest = inp.value; st.name = c.dataset.p; draw(); }; });
    wrap.querySelector('#gNo').onclick = close;
    wrap.querySelector('#gOk').onclick = function () {
      st.guest = inp.value.trim();
      if (!st.guest) return toast('請填來賓名字');
      if (!st.name) return toast('請選帶來賓的會員');
      var btn = this; busy(btn);
      api({ a: 'guestAdd', pass: opt.pass, meeting: opt.meeting, name: st.name, guest: st.guest, group: opt.group || '' }).then(function (r) {
        if (!r.ok) { busy(btn, false); return toast(r.error); }
        toast(st.guest + ' 已登記 ✓（' + dn(st.name) + ' +50）');
        st.last = r; st.guest = ''; st.name = ''; if (st.guests) st.guests = r.guests || [];
        draw();
      });
    };
    wrap.querySelectorAll('[data-gd]').forEach(function (b) {
      twoTap(b, '刪除', function () {
        busy(b);
        api({ a: 'guestDel', pass: opt.pass, meeting: opt.meeting, id: b.dataset.gd, group: opt.group || '' }).then(function (r) {
          if (!r.ok) return toast(r.error);
          st.last = r; st.guests = r.guests || []; draw();
        });
      });
    });
  }
  function close() { wrap.remove(); if (st.last && opt.done) opt.done(st.last); }
  wrap.onclick = function (e) { if (e.target === wrap) close(); };
  draw(); document.body.appendChild(wrap);
  setTimeout(function () { var i = wrap.querySelector('#gN'); if (i) i.focus(); }, 50);
}

// ===== 方案檢查：分會沒開這個功能、或方案到期，就鎖住這頁（「本週」首頁和後台不鎖）=====
(function planGuard() {
  if (DEMO) return;
  var page = (location.pathname.split('/').pop() || 'index.html').replace(/\?.*$/, '');
  var need = { 'index.html': 'draw', '': 'draw', 'leader.html': 'draw', 'rank.html': 'kpi', 'draw.html': 'draw' }[page];
  var isAdmin = page === 'admin.html';
  if (!need && !isAdmin) return;
  var NAME = { kpi: '小組競賽', draw: '抽獎＋單量統計' };
  fetch(API_URL.replace(/\/kpi$/, '/') + '?hub=' + encodeURIComponent(CHAPTER)).then(function (r) { return r.json(); }).then(function (h) {
    if (!h || !h.ok || !Array.isArray(h.plans)) return;          // 查不到就不擋（連線問題時照常可用）
    var until = String(h.until || '').replace(/\//g, '-');
    if (isAdmin) {
      if (!until) return;
      var days = Math.round((new Date(until + 'T00:00:00') - new Date(new Date().toDateString())) / 864e5);
      if (days > 7) return;
      var b = document.createElement('div');
      b.style.cssText = 'background:#fdf2dc;color:#8a5a0b;border-bottom:1px solid #e0b46a;font-size:14px;font-weight:700;text-align:center;padding:8px 12px;line-height:1.5';
      b.innerHTML = (days < 0 ? '分會小幫手方案已在 ' + esc(until) + ' 到期，抽獎、單量統計和小組競賽已暫停（資料都還在）。' : '分會小幫手方案將在 ' + esc(until) + ' 到期（還有 ' + days + ' 天）。') +
        ' <a href="https://line.me/R/ti/p/@chunbalance" target="_blank" rel="noopener" style="color:#cf2030">找鈞衡舍續約 ›</a>';
      document.body.insertBefore(b, document.body.firstChild);
      return;
    }
    if (h.plans.indexOf(need) >= 0) return;
    var o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:999;background:#f7f3ec;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:inherit;color:#2e2a27';
    o.innerHTML = '<div style="max-width:340px"><div style="font-size:44px">🔒</div>' +
      '<div style="font-size:21px;font-weight:900;margin:8px 0 6px">' + esc(h.name || '') + '<br>「' + NAME[need] + '」' + (h.expired ? '方案已到期' : '還沒開通') + '</div>' +
      '<div style="font-size:15px;color:#8a8178;line-height:1.7">' + (h.expired ? '方案在 ' + esc(until) + ' 到期，資料都還在，續約後馬上恢復。' : '請主席聯絡鈞衡舍開通。') + '</div>' +
      '<a href="../hub/?c=' + encodeURIComponent(CHAPTER) + '" style="display:block;margin-top:18px;padding:12px;border-radius:24px;background:#fff;border:2px solid #2e2a27;color:#2e2a27;font-weight:800;text-decoration:none">回分會首頁（本週）</a>' +
      '<a href="https://line.me/R/ti/p/@chunbalance" target="_blank" rel="noopener" style="display:block;margin-top:10px;padding:12px;border-radius:24px;background:#06c755;color:#fff;font-weight:800;text-decoration:none">加官方 LINE「鈞衡舍」</a></div>';
    (document.body || document.documentElement).appendChild(o);
  }).catch(function () {});
})();
