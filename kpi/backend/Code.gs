// ===== 大恆分會 KPI＋競賽＋抽獎：Apps Script 後台 =====
// 用法見「設定步驟」。這個檔案＝下面的後台程式＋最後面的共用核心（KPI），整份貼到 Code.gs 即可。
// 只用到試算表權限（和你其他能用的 Apps Script 一樣）。截圖的數字在會員手機上就讀好了。
// 時區：專案設定選「台北」。

var TABLES = {
  groups:   { sheet: '小組', cols: [['name', '小組'], ['pass', '組長密碼']] },
  members:  { sheet: '成員', cols: [['name', '名字'], ['group', '小組'], ['leader', '組長'], ['active', '啟用']] },
  meetings: { sheet: '例會', cols: [['date', '例會日期'], ['deadline', '上傳截止'], ['speakers', '專講人'], ['prizes', '禮物']] },
  uploads:  { sheet: '上傳', cols: [['meeting', '例會日期'], ['name', '名字'], ['group', '小組'], ['refs', '引薦'], ['oto', '一對一'],
              ['status', '狀態'], ['reasons', '原因'], ['at', '上傳時間'], ['ocrDate', '截圖日期'], ['ocrRefs', '讀到引薦'], ['ocrOto', '讀到一對一'],
              ['hasImg', '有截圖'], ['reviewer', '確認者']] },
  bonus:    { sheet: '加分', cols: [['id', 'ID'], ['meeting', '例會日期'], ['group', '小組'], ['name', '名字'], ['item', '項目'], ['count', '數量'], ['by', '登記者'], ['at', '時間']] },
  draws:    { sheet: '抽獎', cols: [['meeting', '例會日期'], ['winners', '中獎（JSON）'], ['at', '時間']] }
};
var STATUS_ZH = { ok: '已計分', pending: '待確認', rejected: '退回' };
var STATUS_EN = { '已計分': 'ok', '待確認': 'pending', '退回': 'rejected' };

function ss_() { return SpreadsheetApp.getActive(); }
function sheet_(name, header) {
  var sh = ss_().getSheetByName(name);
  if (!sh) {
    sh = ss_().insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@');           // 全部當文字，日期才不會被自動轉換
  }
  return sh;
}

function loadSettings_() {
  var sh = sheet_('設定', ['項目', '值', '說明']), v = sh.getDataRange().getDisplayValues(), s = {};
  var map = { '分會名稱': 'chapter', '管理者密碼': 'adminPass', '小組長密碼': 'leaderPass', '截圖資料夾ID': 'folderId' };
  for (var i = 1; i < v.length; i++) if (map[v[i][0]]) s[map[v[i][0]]] = String(v[i][1]).trim();
  return s;
}
function saveSetting_(label, value) {
  var sh = sheet_('設定', ['項目', '值', '說明']), v = sh.getDataRange().getDisplayValues();
  for (var i = 1; i < v.length; i++) if (v[i][0] === label) { sh.getRange(i + 1, 2).setValue(value); return; }
  sh.appendRow([label, value, '']);
}

// ===== 快取：每次都讀 8 張工作表很慢，讀過一次就先放在 Google 的快取裡（10 分鐘）=====
// 網頁改資料 → 程式會同時更新快取；你直接改試算表 → onEdit 會清掉快取，下次重新讀。
var CACHE_KEY = 'kpi-db-v1', CACHE_SEC = 600, CACHE_PART = 90000;
function cacheGet_() {
  try {
    var c = CacheService.getScriptCache(), n = +c.get(CACHE_KEY + ':n');
    if (!n) return null;
    var keys = []; for (var i = 0; i < n; i++) keys.push(CACHE_KEY + ':' + i);
    var got = c.getAll(keys), txt = '';
    for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; txt += got[keys[j]]; }
    return JSON.parse(txt);
  } catch (e) { return null; }
}
function cachePut_(db, st) {
  try {
    db._stamp = st || stamp_();
    var txt = JSON.stringify(db), o = {}, n = 0;
    delete db._stamp;
    for (var i = 0; i < txt.length; i += CACHE_PART) o[CACHE_KEY + ':' + (n++)] = txt.slice(i, i + CACHE_PART);
    if (n > 50) return cacheClear_();          // 太大就不快取
    o[CACHE_KEY + ':n'] = String(n);
    CacheService.getScriptCache().putAll(o, CACHE_SEC);
  } catch (e) {}
}
function cacheClear_() { try { CacheService.getScriptCache().remove(CACHE_KEY + ':n'); } catch (e) {} }
// 直接在試算表上改東西時，清掉快取（簡易觸發，不用另外設定）
function onEdit() { cacheClear_(); }

// 工作表的列數指紋：直接在試算表刪整列／新增列（不會觸發 onEdit）也能發現，快取就作廢
function stamp_() {
  return ss_().getSheets().map(function (sh) { return sh.getName() + ':' + sh.getLastRow(); }).join('|');
}
function loadDb_() {
  var hit = cacheGet_(), st = stamp_();
  if (hit && hit._stamp === st) { delete hit._stamp; return hit; }
  var db = readDb_();
  cachePut_(db, st);
  return db;
}
function readDb_() {
  var db = { settings: loadSettings_() };
  Object.keys(TABLES).forEach(function (k) {
    var t = TABLES[k], sh = sheet_(t.sheet, t.cols.map(function (c) { return c[1]; }));
    var v = sh.getDataRange().getDisplayValues(), head = v[0], rows = [];
    var idx = t.cols.map(function (c) { return head.indexOf(c[1]); });
    for (var i = 1; i < v.length; i++) {
      if (!v[i].join('').trim()) continue;
      var o = {};
      t.cols.forEach(function (c, j) { o[c[0]] = idx[j] >= 0 ? String(v[i][idx[j]]).trim() : ''; });
      rows.push(o);
    }
    db[k] = rows;
  });
  db.members.forEach(function (m) { m.leader = /^(Y|是|★|TRUE|1)$/i.test(m.leader); m.active = !/^(N|否|FALSE|0)$/i.test(m.active); });
  db.uploads.forEach(function (u) {
    u.refs = +u.refs || 0; u.oto = +u.oto || 0;
    u.ocrRefs = u.ocrRefs === '' ? null : +u.ocrRefs; u.ocrOto = u.ocrOto === '' ? null : +u.ocrOto;
    u.status = STATUS_EN[u.status] || u.status || 'pending';
    u.hasImg = u.hasImg === '有';
    u.reasons = u.reasons ? u.reasons.split('；') : [];
  });
  db.bonus.forEach(function (b) { b.count = +b.count || 1; });
  db.draws.forEach(function (d) { try { d.winners = JSON.parse(d.winners || '[]'); } catch (e) { d.winners = []; } });
  return db;
}

// before＝改之前的資料（JSON 字串），只重寫有變動的工作表
function saveDb_(db, before) {
  var prev = null;
  try { prev = before ? JSON.parse(before) : null; } catch (e) {}
  Object.keys(TABLES).forEach(function (k) {
    if (prev && JSON.stringify(prev[k]) === JSON.stringify(db[k])) return;
    var t = TABLES[k], sh = sheet_(t.sheet, t.cols.map(function (c) { return c[1]; }));
    var rows = db[k].map(function (o) {
      return t.cols.map(function (c) {
        var v = o[c[0]];
        if (k === 'members' && c[0] === 'leader') return v ? 'Y' : '';
        if (k === 'members' && c[0] === 'active') return v === false ? 'N' : 'Y';
        if (k === 'uploads' && c[0] === 'status') return STATUS_ZH[v] || v;
        if (k === 'uploads' && c[0] === 'hasImg') return v ? '有' : '';
        if (k === 'uploads' && c[0] === 'reasons') return (v || []).join('；');
        if (k === 'draws' && c[0] === 'winners') return JSON.stringify(v || []);
        return v == null ? '' : String(v);
      });
    });
    var head = t.cols.map(function (c) { return c[1]; });   // 標題列補齊（新加的欄位）
    var cur = sh.getRange(1, 1, 1, head.length).getDisplayValues()[0];
    if (cur.join('|') !== head.join('|')) sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    var last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, t.cols.length).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, t.cols.length).setNumberFormat('@').setValues(rows);
  });
  if (prev && prev.settings) {
    if ((prev.settings.chapter || '') !== (db.settings.chapter || '')) saveSetting_('分會名稱', db.settings.chapter || '');
    if ((prev.settings.leaderPass || '') !== (db.settings.leaderPass || '')) saveSetting_('小組長密碼', db.settings.leaderPass || '');
  }
  cachePut_(db);
}

// ===== 截圖：存在「截圖」工作表（不用雲端硬碟權限，Google 才不會封鎖）=====
// 每人每場一列，縮圖的文字切成好幾格（每格上限 5 萬字）
var IMG_SHEET = '截圖', IMG_CHUNK = 45000;
function imgSheet_() { return sheet_(IMG_SHEET, ['例會日期', '名字', '更新時間', '圖（分段）']); }
function imgRow_(sh, meeting, name) {
  var n = sh.getLastRow();
  if (n < 2) return 0;
  var v = sh.getRange(2, 1, n - 1, 2).getDisplayValues();
  for (var i = 0; i < v.length; i++) if (v[i][0] === meeting && v[i][1] === name) return i + 2;
  return 0;
}
var FX = {
  saveImage: function (req) {
    var data = String(req.thumb || '');
    if (!data || data.length > 400000) return;
    var parts = [];
    for (var i = 0; i < data.length; i += IMG_CHUNK) parts.push(data.slice(i, i + IMG_CHUNK));
    var sh = imgSheet_(), row = imgRow_(sh, req.meeting, req.name) || sh.getLastRow() + 1;
    var stamp = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
    sh.getRange(row, 1, 1, sh.getMaxColumns()).clearContent();
    var vals = [String(req.meeting), String(req.name), stamp].concat(parts);
    if (sh.getMaxColumns() < vals.length) sh.insertColumnsAfter(sh.getMaxColumns(), vals.length - sh.getMaxColumns());
    sh.getRange(row, 1, 1, vals.length).setNumberFormat('@').setValues([vals]);
  },
  loadImage: function (meeting, name) {
    var sh = imgSheet_(), row = imgRow_(sh, meeting, name);
    if (!row) return '';
    return sh.getRange(row, 4, 1, sh.getMaxColumns() - 3).getValues()[0].join('');
  }
};

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.a) return out_({ ok: true, msg: '大恆 KPI 後台運作中' });
  return run_(p);
}
function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: '資料格式不對' }); }
  if (req && req.events && req.destination != null) { try { lineWebhook_(req); } catch (x) {} return out_({ ok: true }); }   // LINE 小幫手
  return run_(req);
}
function run_(req) {
  var readOnly = { init: 1, login: 1, my: 1, rank: 1, pool: 1, leader: 1, img: 1 };   // adminGet 可能會補產生組長密碼，所以不算唯讀
  var lock = LockService.getScriptLock();
  if (!readOnly[req.a]) { if (!lock.tryLock(20000)) return out_({ ok: false, error: '系統忙碌中，請再按一次' }); }
  try {
    var fresh = !readOnly[req.a] || req.a === 'adminGet';   // 要寫入、或後台管理畫面：一律讀最新的，不用快取
    var db = fresh ? readDb_() : loadDb_();
    var before = readOnly[req.a] ? '' : JSON.stringify(db);
    var r = KPI.handle(db, req, new Date(), FX);
    if (r.dirty) saveDb_(db, before);
    return out_(r.res);
  } catch (err) {
    return out_({ ok: false, error: '系統錯誤：' + err.message });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// ===== 第一次執行：建好所有工作表 =====
function setup() {
  var rnd = function () { return Math.random().toString(36).slice(2, 8); };
  var s = loadSettings_();
  if (!s.chapter) saveSetting_('分會名稱', '大恆白金分會');
  if (!s.adminPass) saveSetting_('管理者密碼', 'admin-' + rnd());
  if (!s.leaderPass) saveSetting_('小組長密碼', 'leader-' + rnd());
  var db = loadDb_();
  if (!db.groups.length) db.groups = [1, 2, 3, 4, 5].map(function (n) { return { name: '第 ' + n + ' 組' }; });
  if (!db.meetings.length) {
    var d = new Date(); d.setDate(d.getDate() + ((3 - d.getDay() + 7) % 7));   // 下一個星期三
    var day = KPI.ymd(d);
    db.meetings = [{ date: day, deadline: KPI.defaultDeadline(day), speakers: '', prizes: '專講人禮物 1, 專講人禮物 2' }];
  }
  saveDb_(db);
  imgSheet_();
  cacheClear_();
  Logger.log('完成！密碼在「設定」工作表。');
}

// ===== 自動上傳提醒（LINE 小幫手）=====
// 設定頁要填：LINE權杖（Messaging API 的 Channel access token）。其他的會自動產生。
// 提醒方式：群組＝發到分會 LINE 群組；組長＝私訊各組組長自己那組的名單
var SITE_URL = 'https://chunbalance.com/kpi/';
function settingsMap_() {
  var sh = sheet_('設定', ['項目', '值', '說明']), v = sh.getDataRange().getDisplayValues(), o = {};
  for (var i = 1; i < v.length; i++) if (v[i][0]) o[v[i][0]] = String(v[i][1]).trim();
  return o;
}
function lineApi_(path, payload) {
  var tok = settingsMap_()['LINE權杖'];
  if (!tok) throw new Error('設定頁還沒填 LINE權杖');
  var r = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/' + path, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + tok }, payload: JSON.stringify(payload) });
  if (r.getResponseCode() !== 200) throw new Error('LINE 回應 ' + r.getResponseCode() + '：' + r.getContentText());
}
function lineReply_(token, text) { lineApi_('reply', { replyToken: token, messages: [{ type: 'text', text: text }] }); }
function linePush_(to, text) { lineApi_('push', { to: to, messages: [{ type: 'text', text: text }] }); }

// LINE 傳進來的訊息：
//  在分會群組打「綁定 綁定碼」→ 記住這個群組
//  組長私訊小幫手「自己那組的組長密碼」→ 記住這位組長
function lineWebhook_(body) {
  var cfg = settingsMap_(), db = readDb_();
  (body.events || []).forEach(function (ev) {
    if (ev.type !== 'message' || !ev.message || ev.message.type !== 'text') return;
    var t = String(ev.message.text).replace(/\s+/g, ' ').trim(), src = ev.source || {};
    var m = t.match(/^綁定\s*(\S+)$/);
    if (m && src.type === 'group' && cfg['LINE綁定碼'] && m[1] === cfg['LINE綁定碼']) {
      saveSetting_('LINE群組ID', src.groupId);
      lineReply_(ev.replyToken, '✅ 已綁定！之後每週截止日會在這裡提醒還沒上傳 KPI 截圖的夥伴。\n（可以把剛剛那則綁定訊息收回）');
      return;
    }
    if (src.type === 'user') {
      var g = null;
      db.groups.forEach(function (x) { if (x.pass && x.pass === t) g = x.name; });
      if (g) {
        saveSetting_('組長LINE:' + g, src.userId);
        lineReply_(ev.replyToken, '✅ ' + g + '組長綁定完成！截止日會私訊你這組還沒交的名單。');
      } else if (/^\d{6}$/.test(t)) {
        lineReply_(ev.replyToken, '密碼不對喔，請傳後台給你的 6 位數組長密碼。');
      }
    }
  });
}

// 誰還沒交（以目前這場例會為準）
function missingNow_() {
  var db = readDb_(), now = new Date(), mt = KPI.currentMeeting(db, now);
  if (!mt) return null;
  var deadline = mt.deadline || KPI.defaultDeadline(mt.date), byGroup = {}, total = 0;
  db.members.forEach(function (m) {
    if (m.active === false) return;
    var sent = db.uploads.some(function (u) { return u.meeting === mt.date && u.name === m.name && u.status !== 'rejected'; });
    if (sent) return;
    (byGroup[m.group] = byGroup[m.group] || []).push(m.name); total++;
  });
  return { meeting: mt.date, deadline: deadline, byGroup: byGroup, total: total, groups: db.groups.map(function (g) { return g.name; }) };
}
function md_(d) { var w = '日一二三四五六'.charAt(new Date(d.slice(0, 10) + 'T00:00:00').getDay()); return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) + '（' + w + '）'; }

// 每小時跑一次：到了「提醒時間」就發
function remindTick() {
  var cfg = settingsMap_(), x = missingNow_();
  if (!x || !x.total) return;
  var now = new Date(), today = Utilities.formatDate(now, 'Asia/Taipei', 'yyyy-MM-dd'), hour = +Utilities.formatDate(now, 'Asia/Taipei', 'H');
  var hours = String(cfg['提醒時間'] || '12,20').split(/[,，、\s]+/).map(Number);
  if (x.deadline.slice(0, 10) !== today || hours.indexOf(hour) < 0) return;
  var key = today + ' ' + hour;
  if (cfg['上次提醒'] === key) return;                       // 同一個時段只發一次
  sendReminder_(x, cfg);
  saveSetting_('上次提醒', key);
}
function sendReminder_(x, cfg) {
  var head = '⏰ ' + md_(x.meeting) + ' 例會的 KPI 截圖，' + (x.deadline.slice(0, 10) === Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd') ? '今天 ' : md_(x.deadline) + ' ') + x.deadline.slice(11) + ' 截止！';
  var mode = cfg['提醒方式'] || '群組', sent = 0;
  if (mode !== '組長' && cfg['LINE群組ID']) {
    var lines = x.groups.filter(function (g) { return x.byGroup[g]; }).map(function (g) { return g + '：' + x.byGroup[g].join('、'); });
    linePush_(cfg['LINE群組ID'], head + '\n\n還沒交（' + x.total + ' 人）\n' + lines.join('\n') + '\n\n👉 1 分鐘上傳：' + SITE_URL);
    sent++;
  }
  if (mode !== '群組') x.groups.forEach(function (g) {
    var uid = cfg['組長LINE:' + g], names = x.byGroup[g];
    if (!uid || !names) return;
    linePush_(uid, head + '\n\n' + g + '還沒交（' + names.length + ' 人）：' + names.join('、') + '\n\n提醒他們 👉 ' + SITE_URL + 'leader.html');
    sent++;
  });
  return sent;
}
// 手動測試：現在馬上發一次（不管時間）
function remindTest() {
  var x = missingNow_();
  if (!x || !x.total) { Logger.log('目前沒有人還沒交，不用發'); return; }
  Logger.log('發出 ' + sendReminder_(x, settingsMap_()) + ' 則');
}
// 第一次：建立每小時的排程＋補齊設定欄位
function setupReminder() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'remindTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('remindTick').timeBased().everyHours(1).create();
  var cfg = settingsMap_();
  if (!cfg['LINE權杖']) saveSetting_('LINE權杖', '');
  if (!cfg['LINE綁定碼']) saveSetting_('LINE綁定碼', String(100000 + Math.floor(Math.random() * 900000)));
  if (!cfg['提醒時間']) saveSetting_('提醒時間', '12,20');
  if (!cfg['提醒方式']) saveSetting_('提醒方式', '群組');
  Logger.log('排程建好了。綁定碼：' + settingsMap_()['LINE綁定碼']);
}
// ===== 共用核心（和網頁 kpi/core.js 同一份）=====
// 大恆分會 KPI＋競賽＋抽獎：共用核心邏輯
// 這個檔案同時用在：網頁的示範模式（瀏覽器）和 Apps Script 後台（Code.gs 會貼上同一份）
// 資料庫 db = { settings:{}, groups:[], members:[], meetings:[], uploads:[], bonus:[], draws:[] }

var KPI = (function () {
  var PTS = { refs: 10, oto: 10 };
  var BONUS_ITEMS = [
    { key: 'guest', label: '邀約來賓', pts: 50, who: 'person' },
    { key: 'green', label: '綠燈會員', pts: 30, who: 'person' },
    { key: 'convert', label: '來賓成功轉換', pts: 100, who: 'person' },
    { key: 'photo', label: '全員到齊拍照', pts: 10, who: 'group', monthCap: 50 },
    { key: 'party', label: '小組組聚（出席 ≥80%）', pts: 30, who: 'group', monthCap: 30 }
  ];
  var CN_MONTH = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12 };
  var EN_MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function defaultDeadline(meeting) { return addDays(meeting, -1) + ' 23:59'; }
  function nowStr(now) { return ymd(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()); }
  function num(v) { v = parseInt(v, 10); return isNaN(v) || v < 0 ? 0 : v; }
  function clean(s) { return String(s == null ? '' : s).trim(); }

  // ===== 讀截圖文字（Google OCR 或其他 OCR 的結果）=====
  // 回傳 { date:'YYYY-MM-DD'|'', refs:數字|null, oto:數字|null }
  function parseOcr(text) {
    text = String(text || '').replace(/\r/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    // 手機上的文字辨識常在中文字之間多出空白：「本 週 清單」→「本週清單」
    text = text.replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1');
    var out = { date: '', refs: null, oto: null };
    // 下一個會議：星期三, 十二月 02, 2026 ／ 12月2日 ／ December 02, 2026 ／ 2026/12/02
    var m = text.match(/(十[一二]?|[一二三四五六七八九])\s*月\s*(\d{1,2})\s*[日,，]?\s*,?\s*(\d{4})/);
    if (m) out.date = m[3] + '-' + pad(CN_MONTH[m[1]]) + '-' + pad(+m[2]);
    if (!out.date) { m = text.match(/(\d{4})\s*[\/\-年.]\s*(\d{1,2})\s*[\/\-月.]\s*(\d{1,2})/); if (m) out.date = m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]); }
    if (!out.date) { m = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?[\s\S]{0,12}?(\d{4})/); if (m) out.date = m[3] + '-' + pad(+m[1]) + '-' + pad(+m[2]); }
    if (!out.date) { m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i); if (m) out.date = m[3] + '-' + pad(EN_MONTH[m[1].toLowerCase()]) + '-' + pad(+m[2]); }

    // 只看「本週清單」那一段，避免抓到下面 6／12 個月的累計數字
    var start = text.search(/本週清單|本周清單|本週清单|This\s*Week/i);
    var sec = start >= 0 ? text.slice(start) : text;
    var end = sec.search(/\d+\s*個月|一生|個月|Lifetime/);
    if (end > 0) sec = sec.slice(0, end);
    var LABELS = [
      { k: 'tyfcb', re: /交易金額|交易金额|TYFCB/ },
      { k: 'refs', re: /引薦|引荐|Referral/i },
      { k: 'ceu', re: /教育單位|教育单位|CEU/i },
      { k: 'oto', re: /一對一|一对一|1\s*-?\s*(?:to|2)\s*-?\s*1|One\s*-?\s*to\s*-?\s*One/i }
    ];
    var lines = sec.split('\n').map(clean).filter(Boolean);
    var labelOrder = [], nums = [], found = {};
    lines.forEach(function (line) {
      var lab = null;
      for (var i = 0; i < LABELS.length; i++) if (LABELS[i].re.test(line)) { lab = LABELS[i].k; break; }
      var nm = line.replace(/1\s*-?\s*(?:to|2)\s*-?\s*1/ig, '').match(/(\d+)\s*\+?\s*$/);
      if (lab && nm) { found[lab] = +nm[1]; return; }
      if (lab) { labelOrder.push(lab); return; }
      var only = line.match(/^(\d+)\s*\+?$/);
      if (only) nums.push(+only[1]);
    });
    // BNI App 的本週清單固定 4 列、每列數字後面有「+」：剛好 4 列就照順序對（標籤字讀錯也沒關係）
    var plus = [];
    lines.slice(start >= 0 ? 1 : 0).forEach(function (line) { var pm = line.match(/(\d+)\s*[+＋,，.、]?\s*$/); if (pm) plus.push(+pm[1]); });
    if (plus.length === 4) { found.tyfcb = plus[0]; found.refs = plus[1]; found.ceu = plus[2]; found.oto = plus[3]; }
    // 標籤和數字分開成兩串時，照順序配對
    if (labelOrder.length && nums.length) {
      var all = ['tyfcb', 'refs', 'ceu', 'oto'];
      var order = labelOrder.length >= nums.length ? labelOrder : all.filter(function (k) { return found[k] == null; });
      for (var j = 0; j < order.length && j < nums.length; j++) if (found[order[j]] == null) found[order[j]] = nums[j];
    }
    if (found.refs != null) out.refs = found.refs;
    if (found.oto != null) out.oto = found.oto;
    return out;
  }

  // ===== 基本查詢 =====
  function activeMembers(db) { return db.members.filter(function (m) { return m.active !== false; }); }
  function memberOf(db, name) { for (var i = 0; i < db.members.length; i++) if (db.members[i].name === name) return db.members[i]; return null; }
  function groupSize(db, g) { return activeMembers(db).filter(function (m) { return m.group === g; }).length; }
  function meetingObj(db, date) { for (var i = 0; i < db.meetings.length; i++) if (db.meetings[i].date === date) return db.meetings[i]; return null; }
  function sortedMeetings(db) { return db.meetings.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }); }
  // 目前的例會：今天或之後最近的一場；都過了就最後一場
  function currentMeeting(db, now) {
    var t = ymd(now), list = sortedMeetings(db);
    for (var i = 0; i < list.length; i++) if (list[i].date >= t) return list[i];
    return list[list.length - 1] || null;
  }
  function deadlineOf(mt) { return mt ? (mt.deadline || defaultDeadline(mt.date)) : ''; }
  function uploadOf(db, meeting, name) {
    for (var i = 0; i < db.uploads.length; i++) if (db.uploads[i].meeting === meeting && db.uploads[i].name === name) return db.uploads[i];
    return null;
  }
  function counted(u) { return u && u.status === 'ok'; }
  function personalPts(u) { return counted(u) ? num(u.refs) * PTS.refs + num(u.oto) * PTS.oto : 0; }
  function bonusItem(key) { for (var i = 0; i < BONUS_ITEMS.length; i++) if (BONUS_ITEMS[i].key === key) return BONUS_ITEMS[i]; return null; }
  function speakersOf(mt) { return mt && mt.speakers ? String(mt.speakers).split(/[,，、\n]+/).map(clean).filter(Boolean) : []; }

  // ===== 送出前的判斷 =====
  function judge(db, p, now) {
    var mt = meetingObj(db, p.meeting), reasons = [];
    var ocr = p.ocr || {};
    if (!ocr.date) reasons.push('讀不到會議日期');
    else if (ocr.date !== p.meeting) reasons.push('截圖日期不符（' + ocr.date.slice(5).replace('-', '/') + '）');
    if (ocr.refs == null || ocr.oto == null) reasons.push('讀不到數字');
    else if (num(p.refs) !== ocr.refs || num(p.oto) !== ocr.oto) reasons.push('自己改過數字（原 ' + ocr.refs + '／' + ocr.oto + '）');
    if (mt && nowStr(now) > deadlineOf(mt)) reasons.push('截止後才上傳');
    return reasons;
  }

  // ===== 計分 =====
  // scope: { meeting:'YYYY-MM-DD' } 或 { month:'YYYY-MM' }
  function score(db, scope) {
    var dates = scope.meeting ? [scope.meeting] : db.meetings.map(function (m) { return m.date; }).filter(function (d) { return d.slice(0, 7) === scope.month; });
    var inScope = function (d) { return dates.indexOf(d) >= 0 || (!scope.meeting && d && d.slice(0, 7) === scope.month); };
    var rows = db.groups.map(function (g) {
      var members = activeMembers(db).filter(function (m) { return m.group === g.name; });
      var personal = 0, refs = 0, oto = 0, submitted = 0, bonusP = 0, bonusG = 0, gb = {}, people = {};
      members.forEach(function (m) {
        var pp = people[m.name] = { name: m.name, leader: !!m.leader, refs: 0, oto: 0, extra: 0, pts: 0, sent: 0, pending: 0 };
        dates.forEach(function (d) {
          var u = uploadOf(db, d, m.name);
          if (u && u.status !== 'rejected') { submitted++; pp.sent++; }
          if (u && u.status === 'pending') pp.pending++;
          if (counted(u)) { personal += personalPts(u); refs += num(u.refs); oto += num(u.oto); pp.refs += num(u.refs); pp.oto += num(u.oto); pp.pts += personalPts(u); }
        });
      });
      db.bonus.forEach(function (b) {
        if (b.group !== g.name || !inScope(b.meeting)) return;
        var it = bonusItem(b.item); if (!it) return;
        var pts = it.pts * (num(b.count) || 1);
        if (it.who === 'person') { bonusP += pts; if (people[b.name]) { people[b.name].extra += pts; people[b.name].pts += pts; } }
        else gb[it.key] = (gb[it.key] || 0) + pts;
      });
      Object.keys(gb).forEach(function (k) {
        var it = bonusItem(k);
        bonusG += scope.month && it.monthCap ? Math.min(gb[k], it.monthCap) : gb[k];
      });
      var size = members.length;
      var avg = size ? (personal + bonusP) / size : 0;
      return { group: g.name, size: size, personal: personal + bonusP, refs: refs, oto: oto, submitted: submitted,
               expected: size * dates.length, avg: Math.round(avg * 10) / 10, bonus: bonusG,
               total: Math.round((avg + bonusG) * 10) / 10,
               people: Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return b.pts - a.pts; }) };
    });
    rows.sort(function (a, b) { return b.total - a.total; });
    return rows;
  }

  // ===== 抽獎獎池 =====
  function pool(db, meeting, opt) {
    opt = opt || {};
    var mt = meetingObj(db, meeting), sp = opt.speakers || speakersOf(mt);
    var won = (opt.winners || []).map(function (w) { return w.name; });
    var entries = [], pending = 0;
    activeMembers(db).forEach(function (m) {
      var u = uploadOf(db, meeting, m.name);
      if (u && u.status === 'pending') pending++;
      if (!counted(u) || num(u.refs) <= 0) return;
      if (opt.excludeSpeakers !== false && sp.indexOf(m.name) >= 0) return;
      if (opt.onePrize !== false && won.indexOf(m.name) >= 0) return;
      entries.push({ name: m.name, group: m.group, tickets: num(u.refs) });
    });
    return { entries: entries, pending: pending, speakers: sp };
  }

  // ===== API =====
  // admin＝管理者；leader＝主持人（看全部小組、抽獎）；group＝某一組的組長（只看自己那組）
  function role(db, pass) {
    if (!pass) return '';
    if (pass === db.settings.adminPass) return 'admin';
    if (pass === db.settings.leaderPass) return 'leader';
    if (groupByPass(db, pass)) return 'group';
    return '';
  }
  function groupByPass(db, pass) {
    pass = clean(pass);
    for (var i = 0; i < db.groups.length; i++) if (pass && clean(db.groups[i].pass) === pass) return db.groups[i].name;
    return '';
  }
  // 每組都要有自己的密碼（6 位數字，不重複）
  function ensureGroupPass(db) {
    var used = {}, changed = false;
    used[db.settings.adminPass] = used[db.settings.leaderPass] = 1;
    db.groups.forEach(function (g) {
      g.pass = clean(g.pass);
      if (g.pass && !used[g.pass]) { used[g.pass] = 1; return; }
      do { g.pass = String(100000 + Math.floor(Math.random() * 900000)); } while (used[g.pass]);
      used[g.pass] = 1; changed = true;
    });
    return changed;
  }
  function publicMembers(db) {
    return activeMembers(db).map(function (m) { return { name: m.name, group: m.group, leader: !!m.leader }; });
  }
  function err(msg) { return { ok: false, error: msg }; }

  // fx：後台各自提供的存圖功能 saveImage(req) / loadImage(meeting, name)，示範模式和 Apps Script 不同
  function handle(db, req, now, fx) {
    var a = req.a, r = role(db, req.pass), mt, u;
    var dirty = false;
    var myG = r === 'group' ? groupByPass(db, req.pass) : '';   // 組長只能看、改自己那一組
    if (myG) req.group = myG;
    var who = myG ? myG + ' 組長' : r;
    function mine(g) { return !myG || g === myG; }
    function initData() {
      var m0 = currentMeeting(db, now);
      return { ok: true, chapter: db.settings.chapter || '大恆白金分會', groups: db.groups.map(function (g) { return g.name; }),
               members: publicMembers(db), meeting: m0 ? { date: m0.date, deadline: deadlineOf(m0) } : null,
               meetings: sortedMeetings(db).map(function (m) { return m.date; }), now: nowStr(now) };
    }
    function adminData() {
      var m0 = currentMeeting(db, now);
      return { ok: true, groups: db.groups, members: db.members, meetings: sortedMeetings(db).map(function (m) {
                 return { date: m.date, deadline: deadlineOf(m), speakers: m.speakers || '', prizes: m.prizes || '' }; }),
               settings: { chapter: db.settings.chapter || '', leaderPass: db.settings.leaderPass || '' }, items: BONUS_ITEMS,
               cur: m0 ? m0.date : '' };
    }
    function leaderData() {   // 小組長畫面要的資料（req.group 空白＝全部）
      var g = req.group || '', list = [];
      activeMembers(db).filter(function (x) { return !g || x.group === g; }).forEach(function (x) {
        var uu = uploadOf(db, req.meeting, x.name);
        list.push({ name: x.name, group: x.group, leader: !!x.leader,
                    status: uu ? uu.status : 'missing', refs: uu ? uu.refs : null, oto: uu ? uu.oto : null,
                    reasons: uu ? uu.reasons || [] : [], at: uu ? uu.at : '', hasImg: !!(uu && uu.hasImg) });
      });
      return { ok: true, role: r, group: myG, list: list, deadline: deadlineOf(meetingObj(db, req.meeting)),
               bonus: db.bonus.filter(function (b) { return b.meeting === req.meeting && (!g || b.group === g); }) };
    }
    var res = (function () {
      switch (a) {
        case 'init':
          return initData();
        case 'login':      // 登入時順便回傳 init 的資料，少跑一趟
          if (!r) return err('密碼不對');
          var li = initData(); li.role = r; li.group = myG; return li;
        case 'my':
          u = uploadOf(db, req.meeting || (currentMeeting(db, now) || {}).date, req.name);
          return { ok: true, upload: u ? { refs: u.refs, oto: u.oto, status: u.status, reasons: u.reasons || [], at: u.at } : null };
        case 'img':
          if (!r) return err('密碼不對');
          if (myG && !mine((memberOf(db, req.name) || {}).group)) return err('這位不是你這組的');
          return { ok: true, image: fx && fx.loadImage ? fx.loadImage(req.meeting, req.name) : '' };
        case 'submit': {
          var m = memberOf(db, req.name);
          if (!m) return err('名單裡找不到這個名字');
          mt = meetingObj(db, req.meeting);
          if (!mt) return err('找不到這場例會');
          var reasons = judge(db, req, now);
          u = uploadOf(db, req.meeting, req.name);
          if (!u) { u = { meeting: req.meeting, name: req.name }; db.uploads.push(u); }
          u.group = m.group; u.refs = num(req.refs); u.oto = num(req.oto);
          u.ocrDate = (req.ocr || {}).date || ''; u.ocrRefs = (req.ocr || {}).refs; u.ocrOto = (req.ocr || {}).oto;
          if (req.thumb && fx && fx.saveImage) { fx.saveImage(req); u.hasImg = true; }
          u.at = nowStr(now); u.reasons = reasons; u.status = reasons.length ? 'pending' : 'ok'; u.reviewer = '';
          dirty = true;
          return { ok: true, status: u.status, reasons: reasons, pts: u.refs * PTS.refs + u.oto * PTS.oto };
        }
        case 'rank': {
          var scope = req.month ? { month: req.month } : { meeting: req.meeting || (currentMeeting(db, now) || {}).date };
          return { ok: true, scope: scope, rows: score(db, scope) };
        }
        case 'leader':
          if (!r) return err('密碼不對');
          return leaderData();
        case 'review': {
          if (!r) return err('密碼不對');
          u = uploadOf(db, req.meeting, req.name);
          if (!u) return err('找不到這筆上傳');
          if (!mine(u.group)) return err('這位不是你這組的');
          u.status = req.decision === 'ok' ? 'ok' : 'rejected'; u.reviewer = who; dirty = true;
          var lr = leaderData(); lr.status = u.status; return lr;   // 順便回傳最新名單
        }
        case 'bonusAdd': {
          if (!r) return err('密碼不對');
          var it = bonusItem(req.item);
          if (!it) return err('沒有這個項目');
          if (it.who === 'person' && !memberOf(db, req.name)) return err('請選會員');
          var grp = it.who === 'person' ? memberOf(db, req.name).group : (myG || req.addGroup || req.group);
          if (!mine(grp)) return err('只能幫自己這組加分');
          db.bonus.push({ id: 'b' + now.getTime() + Math.floor(Math.random() * 1000), meeting: req.meeting, group: grp,
                          name: it.who === 'person' ? req.name : '', item: it.key, count: num(req.count) || 1, by: who, at: nowStr(now) });
          dirty = true;
          return leaderData();
        }
        case 'bonusDel': {
          if (!r) return err('密碼不對');
          var before = db.bonus.length;
          db.bonus = db.bonus.filter(function (b) { return b.id !== req.id || !mine(b.group); });
          dirty = db.bonus.length !== before;
          return leaderData();
        }
        case 'pool': {
          mt = meetingObj(db, req.meeting);
          var d = null;
          db.draws.forEach(function (x) { if (x.meeting === req.meeting) d = x; });
          var winners = d ? d.winners : [];
          var p = pool(db, req.meeting, { speakers: req.speakers, excludeSpeakers: req.excludeSpeakers, onePrize: req.onePrize, winners: winners });
          return { ok: true, entries: p.entries, pending: p.pending, speakers: speakersOf(mt),
                   prizes: mt && mt.prizes ? String(mt.prizes).split(/[,，、\n]+/).map(clean).filter(Boolean) : [],
                   winners: winners, members: publicMembers(db) };
        }
        case 'drawSave': {
          if (!r) return err('密碼不對');
          var found = null;
          db.draws.forEach(function (x) { if (x.meeting === req.meeting) found = x; });
          if (!found) { found = { meeting: req.meeting }; db.draws.push(found); }
          found.winners = (req.winners || []).map(function (w) { return { name: clean(w.name), prize: clean(w.prize), tickets: num(w.tickets), pool: num(w.pool) }; });
          found.at = nowStr(now); dirty = true;
          return { ok: true };
        }
        case 'adminGet':
          if (r !== 'admin') return err('密碼不對');
          if (ensureGroupPass(db)) dirty = true;
          return adminData();
        case 'adminSave': {
          if (r !== 'admin') return err('密碼不對');
          if (req.groups) db.groups = req.groups.map(function (g) { return { name: clean(g.name), pass: clean(g.pass) }; }).filter(function (g) { return g.name; });
          if (req.members) {
            var seen = {};
            db.members = req.members.map(function (x) { return { name: clean(x.name), group: clean(x.group), leader: !!x.leader, active: x.active !== false }; })
              .filter(function (x) { if (!x.name || seen[x.name]) return false; seen[x.name] = 1; return true; });
          }
          if (req.meetings) db.meetings = req.meetings.map(function (x) {
            return { date: clean(x.date), deadline: clean(x.deadline) || defaultDeadline(clean(x.date)), speakers: clean(x.speakers), prizes: clean(x.prizes) };
          }).filter(function (x) { return /^\d{4}-\d\d-\d\d$/.test(x.date); });
          if (req.settings) {
            if (req.settings.chapter != null) db.settings.chapter = clean(req.settings.chapter);
            if (req.settings.leaderPass) db.settings.leaderPass = clean(req.settings.leaderPass);
          }
          ensureGroupPass(db);
          dirty = true;
          return adminData();   // 存完直接回傳最新資料，不用再讀一次
        }
      }
      return err('不認得的動作：' + a);
    })();
    return { res: res, dirty: dirty };
  }

  return { parseOcr: parseOcr, handle: handle, score: score, pool: pool, judge: judge, BONUS_ITEMS: BONUS_ITEMS,
           ymd: ymd, addDays: addDays, defaultDeadline: defaultDeadline, currentMeeting: currentMeeting };
})();
if (typeof module !== 'undefined') module.exports = KPI;
