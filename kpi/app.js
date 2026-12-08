// 大恆 KPI：連線後台（Apps Script）或示範模式
// 後台網址：部署 Apps Script 後，把 /exec 網址貼在這裡。空白＝示範模式（資料只存在這台裝置）
var API_URL = 'https://script.google.com/macros/s/AKfycby26qMP-vzufsohbZF1F2v_uuBifWNyKuRmjSMoLcwspytD-2PPzE0G-LzHAfcVFgHE9A/exec';

var DEMO = !API_URL || /[?&]demo=1/.test(location.search);
var DEMO_KEY = 'daheng-kpi-demo-v1';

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
  var db = { settings: { chapter: '大恆白金分會', adminPass: 'admin', leaderPass: 'leader' },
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
  try { var s = JSON.parse(localStorage.getItem(DEMO_KEY)); if (s && s.members) return s; } catch (e) {}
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
        ok(JSON.parse(JSON.stringify(out.res)));
      }, 120);
    });
  }
  loading(1);
  return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) })
    .then(function (r) { return r.json(); })
    .catch(function () { return { ok: false, error: '連不上系統，請檢查網路後再試一次' }; })
    .then(function (r) { loading(-1); return r; });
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
function getPass() { try { return localStorage.getItem('daheng-kpi-pass') || ''; } catch (e) { return ''; } }
function setPass(p) { try { localStorage.setItem('daheng-kpi-pass', p); } catch (e) {} }
function nav(active) {
  var items = [['index.html', '上傳'], ['rank.html', '排名'], ['leader.html', '小組長'], ['draw.html', '抽獎'], ['admin.html', '後台']];
  var n = document.createElement('nav');
  n.className = 'tabbar';
  n.innerHTML = items.map(function (it) { return '<a href="' + it[0] + location.search + '"' + (it[0] === active ? ' class="on"' : '') + '>' + it[1] + '</a>'; }).join('');
  document.body.appendChild(n);
}
// 登入畫面：密碼對了才呼叫 cb(role, pass, info)；info 裡有 init 的資料（例會、小組、名單）
function gate(title, need, cb0) {
  var p = getPass();
  function cb(role, pass, r) {   // 後台還是舊版（登入沒帶 init 資料）時，自己補問一次
    if (r && r.groups) return cb0(role, pass, r);
    api({ a: 'init' }).then(function (i) { cb0(role, pass, i); });
  }
  function ask(msg) {
    $('app').innerHTML = '<div class="pg"><div class="k">' + esc(title) + '</div><div class="h">請輸入密碼</div>' +
      '<input id="pw" class="field" type="password" autocomplete="current-password" placeholder="密碼">' +
      '<button class="btn" id="pwGo">進入</button><p class="hint" id="pwMsg">' + esc(msg || (DEMO ? '示範密碼：管理者 admin、主持人 leader、第 1 組組長 111111' : '')) + '</p></div>';
    $('pwGo').onclick = function () { tryPass($('pw').value.trim(), $('pwGo')); };
    $('pw').onkeydown = function (e) { if (e.key === 'Enter') tryPass($('pw').value.trim()); };
  }
  function tryPass(x, btn) {
    if (!x) return;
    busy(btn || $('pwGo'));
    api({ a: 'login', pass: x }).then(function (r) {
      if (!r.ok) return ask(r.error);
      if (need === 'admin' && r.role !== 'admin') return ask('這裡要管理者密碼');
      setPass(x); cb(r.role, x, r);
    });
  }
  if (p) api({ a: 'login', pass: p }).then(function (r) { if (r.ok && (need !== 'admin' || r.role === 'admin')) cb(r.role, p, r); else ask(r.ok ? '' : (/密碼/.test(r.error) ? '' : r.error)); });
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
  var cuts = [200, 160, 230], out = { date: '', refs: null, oto: null }, texts = [];
  return ocrWorker().then(function (wk) {
    function pass(k) {
      return wk.recognize(bwCanvas(img, cuts[k])).then(function (r) {
        texts.push(r.data.text);
        var o = KPI.parseOcr(r.data.text);
        if (!out.date) out.date = o.date;
        if (out.refs == null) out.refs = o.refs;
        if (out.oto == null) out.oto = o.oto;
        if ((out.refs == null || out.oto == null || !out.date) && k + 1 < cuts.length) return pass(k + 1);
        window._ocrText = texts.join('\n-----\n');
        return out;
      });
    }
    return pass(0);
  });
}
// 存給小組長看的縮圖（寬 540，約 40 KB）
function thumbOf(img) {
  var w = Math.min(540, img.width), h = Math.round(img.height * w / img.width);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.6);
}
