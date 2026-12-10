/** @OnlyCurrentDoc */
/**
 * 鈞衡舍 線上預約系統 v18（之前按過「不要動」的整天行程重新問一次；節氣、國定假日這種整天行程預設不要動）
 * v17：整天的行程也算：預設整天關閉，一樣可以在後台改成不要動）
 * v16：行事曆跟上次送來的一模一樣（只是打開看看）就不重算，回「行事曆沒有變動」）
 * v15：沒有要改的也回一句話，捷徑用通知顯示）
 * v14：捷徑可直接複製「場地費結算」那個來改：送純文字、日期 ISO 8601、｜ 分隔都看得懂）
 * v13：iPhone 行事曆同步，先在後台確認再寫入；預約訂閱行事曆。以下為 v12：當天有自己加的時段（開放或每週固定以外的進修），就只用「時段」設定，不套每週固定；客人可查自己的預約；90 分鐘服務；只用這份試算表的權限）
 * 客人頁：https://chunbalance.com/book.html
 * 教練後台：https://chunbalance.com/book-admin.html
 *
 * 試算表分頁（第一次執行會自動建立）：
 *   設定、每週固定、時段調整、預約、需求單、行事曆暫存、行事曆略過
 */

var TZ = 'Asia/Taipei';
var ADMIN_KEY_DEFAULT = "";   // 密碼放在資料庫的「設定」，這裡不寫
var WEEK_NAMES = ['一', '二', '三', '四', '五', '六', '日']; // Utilities 'u'：1=一 … 7=日

var SERVICES = [
  { id: 'b30', name: '身體平衡 30 分鐘', note: '快速有感', price: 1000, min: 30 },
  { id: 'b60', name: '身體平衡 60 分鐘', note: '完整體驗', price: 1800, min: 60 },
  { id: 's60', name: '全身結構調整 60 分鐘', note: '', price: 2500, min: 60 },
  { id: 's90', name: '全身結構調整 90 分鐘', note: '', price: 3000, min: 90 },
  { id: 'pkg', name: '使用多堂方案', note: '已購買 5 堂／10 堂（每堂 60 分鐘）', price: 0, min: 60 }
];

// 服務名稱裡的「NN 分鐘」就是佔用時間，沒寫的當 60 分鐘
function durOf_(name) { var m = String(name || '').match(/(\d+)\s*分鐘/); return m ? parseInt(m[1], 10) : 60; }

var SHEETS = {
  '設定': ['項目', '值', '說明'],
  '每週固定': ['星期', '開放', '開始', '結束'],
  '時段調整': ['日期', '時間', '狀態', '備註'],
  '預約': ['編號', '建立時間', '來源', '日期', '時間', '服務', '價格', '名字', '手機', '狀態', '需求單編號', '加購', '備註'],
  '需求單': ['編號', '建立時間', '方向', '想多說的', '地點', '方便時間', '名字', '手機', '狀態',
            '方案', '價格', '日期', '時間', '加購', '一句話'],
  '行事曆暫存': ['開始', '結束', '標題', '全天', '同步時間'],
  '行事曆略過': ['代碼', '日期', '時間', '標題', '建立時間']
};

var DEFAULT_SETTINGS = [
  ['後台密碼', ADMIN_KEY_DEFAULT, '教練後台網址要帶 ?k=這個密碼'],
  ['每格分鐘', '90', '每個時段多長'],
  ['開放天數', '14', '客人最多能約幾天後'],
  ['最晚幾小時前', '3', '離開始不到幾小時就不能約']
];

/* ========== 試算表 ========== */

function setup() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    var head = SHEETS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    // 全部欄位都用文字格式，避免 0 開頭的手機、時間被改掉
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@');
  });
  var set = ss.getSheetByName('設定');
  // 缺的設定列補上（舊試算表升級也適用）
  var have = set.getLastRow() < 2 ? [] : set.getRange(2, 1, set.getLastRow() - 1, 1).getDisplayValues().map(function (r) { return r[0]; });
  DEFAULT_SETTINGS.forEach(function (row) {
    if (have.indexOf(row[0]) < 0) set.getRange(set.getLastRow() + 1, 1, 1, 3).setValues([row]);
  });
  var wk = ss.getSheetByName('每週固定');
  if (wk.getLastRow() < 2) {
    wk.getRange(2, 1, 7, 4).setValues(WEEK_NAMES.map(function (n) { return ['週' + n, '否', '14:00', '21:00']; }));
  }
  var def = ss.getSheetByName('工作表1') || ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) { setup(); sh = SpreadsheetApp.getActive().getSheetByName(name); }
  return sh;
}

function rows_(name) {
  var sh = sheet_(name), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, SHEETS[name].length).getDisplayValues();
}

function append_(name, row) {
  var sh = sheet_(name), r = sh.getLastRow() + 1;
  var rg = sh.getRange(r, 1, 1, row.length);
  rg.setNumberFormat('@');
  rg.setValues([row.map(function (v) { return v == null ? '' : String(v); })]);
}

function settings_() {
  var s = {};
  rows_('設定').forEach(function (r) { s[r[0]] = r[1]; });
  return {
    key: s['後台密碼'] || ADMIN_KEY_DEFAULT,
    step: parseInt(s['每格分鐘'], 10) || 90,
    days: parseInt(s['開放天數'], 10) || 14,
    lead: parseFloat(s['最晚幾小時前']) || 0
  };
}

function setSetting_(name, value) {
  var sh = sheet_('設定'), data = rows_('設定');
  for (var i = 0; i < data.length; i++) {
    if (data[i][0] === name) { sh.getRange(i + 2, 2).setNumberFormat('@').setValue(String(value)); return; }
  }
  append_('設定', [name, value, '']);
}

/* ========== 時間 ========== */

function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function addDays_(ds, n) {
  var d = new Date(ds + 'T12:00:00+08:00');
  return Utilities.formatDate(new Date(d.getTime() + n * 86400000), TZ, 'yyyy-MM-dd');
}
function weekday_(ds) { return parseInt(Utilities.formatDate(new Date(ds + 'T12:00:00+08:00'), TZ, 'u'), 10) - 1; } // 0=一 … 6=日
function toMin_(t) { var p = String(t).split(':'); return parseInt(p[0], 10) * 60 + parseInt(p[1], 10); }
function toTime_(m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }
function normTime_(t) { t = String(t || '').trim(); return /^\d{1,2}:\d{2}$/.test(t) ? toTime_(toMin_(t)) : ''; }
function epoch_(ds, t) { return new Date(ds + 'T' + t + ':00+08:00').getTime(); }

function week_() {
  var w = [];
  rows_('每週固定').forEach(function (r, i) {
    if (i < 7) w.push({ open: r[1] === '是', start: normTime_(r[2]) || '14:00', end: normTime_(r[3]) || '21:00' });
  });
  while (w.length < 7) w.push({ open: false, start: '14:00', end: '21:00' });
  return w;
}

// 時段調整的狀態 → 時段狀態
var ADJ_STATE = { '開': 'open', '關': 'closed', '進修': 'study', '進修滿': 'studyFull' };
var STATE_ADJ = { open: '開', closed: '關', study: '進修', studyFull: '進修滿' };

// 這天有沒有自己加的時段（有的話就只看「時段」設定，不套每週固定）：
// 自己開的時段，或是每週固定以外的時間設成進修，都算
function isCustom_(list, tmpl) {
  return (list || []).some(function (a) {
    if (a.time === '自訂') return true;
    if (a.time === '全天' || !a.time) return false;
    return a.status === '開' || ((a.status === '進修' || a.status === '進修滿') && !tmpl[a.time]);
  });
}
// 每週固定排出來的時段
function template_(ds, week, step) {
  var w = week[weekday_(ds)], map = {};
  if (w.open) for (var m = toMin_(w.start); m + step <= toMin_(w.end); m += step) map[toTime_(m)] = 'open';
  return map;
}

// 一天的所有時段（不含已預約判斷）：{ time: 'open'|'closed'|'study'|'studyFull' }，以及整天是否關
function dayPlan_(ds, week, step, adj) {
  var w = week[weekday_(ds)], tmpl = template_(ds, week, step), custom = isCustom_(adj[ds], tmpl), dayOff = false;
  var map = custom ? {} : tmpl;
  (adj[ds] || []).forEach(function (a) {
    if (a.time === '全天') { dayOff = a.status === '關'; return; }
    if (a.time === '自訂') return;
    map[a.time] = ADJ_STATE[a.status] || 'open';
  });
  return { slots: map, dayOff: dayOff, fixed: w.open && !custom, custom: custom };
}

// 時段調整的「時間」欄：全天／自訂 是特別標記，其他是 HH:mm
function adjTime_(x) { return x === '全天' || x === '自訂' ? x : normTime_(x); }

function adjustments_() {
  var adj = {};
  rows_('時段調整').forEach(function (r) {
    if (!r[0]) return;
    (adj[r[0]] = adj[r[0]] || []).push({ time: adjTime_(r[1]), status: r[2], cal: /^行事曆/.test(r[3] || '') });
  });
  return adj;
}

function bookedMap_() {
  var b = {};
  rows_('預約').forEach(function (r) {
    if (r[9] === '已預約') b[r[3] + ' ' + normTime_(r[4])] = { id: r[0], service: r[5], name: r[7], phone: r[8], dur: durOf_(r[5]) };
  });
  return b;
}

// 某天被預約佔住的區間（分鐘）：[{ s, e, b }]
function bookedRanges_(booked, ds) {
  var out = [];
  Object.keys(booked).forEach(function (k) {
    if (k.indexOf(ds + ' ') !== 0) return;
    var s = toMin_(k.slice(11));
    out.push({ s: s, e: s + booked[k].dur, b: booked[k] });
  });
  return out;
}
function overlaps_(ranges, s, e) {
  for (var i = 0; i < ranges.length; i++) if (s < ranges[i].e && ranges[i].s < e) return ranges[i];
  return null;
}

// 客人看得到的時段
function availableDays_() {
  var st = settings_(), week = week_(), adj = adjustments_(), booked = bookedMap_();
  var limit = Date.now() + st.lead * 3600000, ds = today_(), out = [];
  for (var i = 0; i < st.days; i++, ds = addDays_(ds, 1)) {
    var p = dayPlan_(ds, week, st.step, adj), list = [], blocked = [], br = bookedRanges_(booked, ds), busy = [];
    if (!p.dayOff) {
      Object.keys(p.slots).sort().forEach(function (t) {
        var m = toMin_(t);
        if (p.slots[t] !== 'open') busy.push([m, m + st.step]);
        if (overlaps_(br, m, m + st.step) || epoch_(ds, t) < limit) return;
        if (p.slots[t] === 'open') list.push(t);
        else if (p.slots[t] === 'study') blocked.push({ time: t, label: '進修' });
        else if (p.slots[t] === 'studyFull') blocked.push({ time: t, label: '滿' });
      });
    }
    // busy：不能接著做下去的時間（已被約、關閉、進修），長時間的服務用來判斷時間夠不夠；不含任何客人資料
    br.forEach(function (r) { busy.push([r.s, r.e]); });
    out.push({ date: ds, w: WEEK_NAMES[weekday_(ds)], slots: list, blocked: blocked, busy: busy });
  }
  return out;
}

// dur：這次要做多久（分鐘），要整段都沒被佔住才算可以約
function isAvailable_(ds, t, dur) {
  var days = availableDays_(), s = toMin_(t), e = s + (dur || 0);
  for (var i = 0; i < days.length; i++) {
    if (days[i].date !== ds) continue;
    if (days[i].slots.indexOf(t) < 0) return false;
    return !days[i].busy.some(function (r) { return s < r[1] && r[0] < e; });
  }
  return false;
}

/* ========== 網頁 API ========== */

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var p = e.parameter || {}, a = p.a || '';
    if (a === 'slots') return out_({ ok: true, services: SERVICES, days: availableDays_() });
    if (a === 'plan') return out_(getPlan_(p.id));
    if (a === 'admin') { checkKey_(p.k); return out_(adminData_(p.from, p.n)); }
    if (a === 'calPreview') { checkKey_(p.k); return out_(calPreview_()); }
    if (a === 'ics') { checkKey_(p.k); return ics_(); }
    return out_({ ok: true, msg: '鈞衡舍預約系統運作中' });
  } catch (err) {
    return out_({ ok: false, msg: String(err.message || err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var q = e.parameter || {};
    // iPhone 捷徑：網址帶 ?a=calSync&k=密碼，本文是純文字（每行一個行程）；回純文字：有要確認的回「有 N 格時段要確認」，沒有的回「行事曆已同步（收到 N 個行程），沒有要改的時段」
    if (q.a === 'calSync') {
      checkKey_(q.k);
      var res = calSync_({ raw: true, text: e.postData ? e.postData.contents : '' });
      return ContentService.createTextOutput(res.msg).setMimeType(ContentService.MimeType.TEXT);
    }
    var d = JSON.parse(e.postData.contents || '{}'), a = d.a;
    if (a === 'book') return out_(book_(d));
    if (a === 'request') return out_(request_(d));
    if (a === 'acceptPlan') return out_(acceptPlan_(d));
    if (a === 'mine') return out_(mine_(d));
    checkKey_(d.k);
    if (a === 'toggleSlot') return out_(toggleSlot_(d));
    if (a === 'setSlot') return out_(setSlot_(d));
    if (a === 'studyRange') return out_(studyRange_(d));
    if (a === 'toggleDay') return out_(toggleDay_(d));
    if (a === 'addSlot') return out_(addSlot_(d));
    if (a === 'resetDay') return out_(resetDay_(d));
    if (a === 'setWeek') return out_(setWeek_(d));
    if (a === 'setSettings') return out_(setSettings_(d));
    if (a === 'sendPlan') return out_(sendPlan_(d));
    if (a === 'cancel') return out_(cancel_(d));
    if (a === 'closeRequest') return out_(closeRequest_(d));
    if (a === 'calSync') return out_(calSync_(d));
    if (a === 'calApply') return out_(calApply_(d));
    return out_({ ok: false, msg: '不明的動作' });
  } catch (err) {
    return out_({ ok: false, msg: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function checkKey_(k) { if (!k || k !== settings_().key) throw new Error('密碼不對'); }

function newId_(prefix) {
  return prefix + Utilities.formatDate(new Date(), TZ, 'MMdd') + Math.random().toString(36).slice(2, 6);
}

function cleanPhone_(p) {
  p = String(p || '').replace(/[\s-]/g, '');
  if (!/^09\d{8}$/.test(p)) throw new Error('手機請填 09 開頭的 10 碼');
  return p;
}
function cleanName_(n) {
  n = String(n || '').trim();
  if (!n) throw new Error('請填名字');
  return n.slice(0, 30);
}

/* ---- 客人 ---- */

function book_(d) {
  var name = cleanName_(d.name), phone = cleanPhone_(d.phone), t = normTime_(d.time);
  var svc = SERVICES.filter(function (s) { return s.id === d.service; })[0];
  if (!svc) throw new Error('請選服務');
  if (!d.date || !t || !isAvailable_(d.date, t)) throw new Error('這個時段剛被約走了，請換一個');
  if (!isAvailable_(d.date, t, svc.min)) throw new Error('這個時段接下來不夠 ' + svc.min + ' 分鐘，請換一個時間');
  var id = newId_('B');
  append_('預約', [id, now_(), d.first ? '第一次來' : '直接預約', d.date, t, svc.name, svc.price || '扣堂', name, phone, '已預約', '', '', '']);
  return { ok: true, id: id, date: d.date, time: t };
}

// 客人查自己的預約：手機和名字都要對，只回日期、時間、服務
function mine_(d) {
  var phone = cleanPhone_(d.phone), name = cleanName_(d.name).replace(/\s+/g, '').toLowerCase(), td = today_();
  var list = rows_('預約').filter(function (r) {
    return r[9] === '已預約' && r[3] >= td && r[8] === phone && String(r[7]).replace(/\s+/g, '').toLowerCase() === name;
  }).map(function (r) {
    return { date: r[3], w: WEEK_NAMES[weekday_(r[3])], time: normTime_(r[4]), service: r[5] };
  }).sort(function (x, y) { return (x.date + x.time) < (y.date + y.time) ? -1 : 1; });
  return { ok: true, list: list };
}

function request_(d) {
  var name = cleanName_(d.name), phone = cleanPhone_(d.phone), id = newId_('R');
  append_('需求單', [id, now_(), (d.dirs || []).join('、'), String(d.text || '').slice(0, 300), d.place || '',
    (d.when || []).join('、'), name, phone, '待回覆', '', '', '', '', '', '']);
  return { ok: true, id: id };
}

function findRow_(name, id) {
  var data = rows_(name);
  for (var i = 0; i < data.length; i++) if (data[i][0] === id) return { row: i + 2, v: data[i] };
  return null;
}

function getPlan_(id) {
  var f = id && findRow_('需求單', id);
  if (!f || !f.v[9]) return { ok: false, msg: '找不到這張方案卡' };
  var v = f.v;
  return { ok: true, id: v[0], name: v[6], dirs: v[2], text: v[3], plan: v[9], price: v[10], date: v[11],
    w: v[11] ? WEEK_NAMES[weekday_(v[11])] : '', time: v[12], addon: v[13], note: v[14],
    status: v[8], taken: v[8] === '已預約' };
}

function acceptPlan_(d) {
  var f = findRow_('需求單', d.id);
  if (!f || !f.v[9]) throw new Error('找不到這張方案卡');
  var v = f.v;
  if (v[8] === '已預約') return { ok: true, already: true, date: v[11], time: v[12] };
  if (!isAvailable_(v[11], v[12], durOf_(v[9]))) throw new Error('這個時段已經被約走了，請加官方 LINE 跟教練另約時間');
  var id = newId_('B');
  append_('預約', [id, now_(), '方案卡', v[11], v[12], v[9], v[10], v[6], v[7], '已預約', v[0], v[13], v[14]]);
  sheet_('需求單').getRange(f.row, 9).setValue('已預約');
  return { ok: true, id: id, date: v[11], time: v[12] };
}

/* ---- 教練後台 ---- */

// from：從哪天開始（yyyy-MM-dd，預設今天）；n：幾天（後台月曆一次拿一個月）
function adminData_(from, n) {
  var st = settings_(), week = week_(), adj = adjustments_(), booked = bookedMap_(), days = [];
  var ds = /^\d{4}-\d{2}-\d{2}$/.test(from || '') ? from : today_();
  n = Math.min(Math.max(parseInt(n, 10) || st.days, 1), 62);
  for (var i = 0; i < n; i++, ds = addDays_(ds, 1)) {
    var p = dayPlan_(ds, week, st.step, adj), slots = [], br = bookedRanges_(booked, ds);
    Object.keys(p.slots).sort().forEach(function (t) {
      var b = booked[ds + ' ' + t], m = toMin_(t), c = b ? null : overlaps_(br, m, m + st.step);
      if (c) { // 被前面比較長的預約佔住（例如 90 分鐘）
        slots.push({ time: t, state: 'booked', cont: true, name: c.b.name, phone: c.b.phone, service: c.b.service, id: c.b.id });
        return;
      }
      var cal = !b && (adj[ds] || []).some(function (a) { return a.time === t && a.cal; });
      slots.push({ time: t, state: b ? 'booked' : p.slots[t], cal: cal, name: b ? b.name : '', phone: b ? b.phone : '', service: b ? b.service : '', id: b ? b.id : '' });
    });
    // 被關掉的時段以外，還有人約在範本以外的時間也要顯示
    Object.keys(booked).forEach(function (k) {
      if (k.indexOf(ds + ' ') === 0 && !p.slots[k.slice(11)]) {
        var b = booked[k];
        slots.push({ time: k.slice(11), state: 'booked', name: b.name, phone: b.phone, service: b.service, id: b.id });
      }
    });
    slots.sort(function (x, y) { return x.time < y.time ? -1 : 1; });
    days.push({ date: ds, w: WEEK_NAMES[weekday_(ds)], dayOff: p.dayOff, fixed: p.fixed, custom: p.custom, slots: slots });
  }
  var reqs = rows_('需求單').filter(function (r) { return r[8] === '待回覆' || r[8] === '已回方案'; }).map(function (r) {
    return { id: r[0], at: r[1], dirs: r[2], text: r[3], place: r[4], when: r[5], name: r[6], phone: r[7], status: r[8],
      plan: r[9], price: r[10], date: r[11], time: r[12], addon: r[13], note: r[14] };
  }).reverse();
  var td = today_(), upcoming = rows_('預約').filter(function (r) { return r[9] === '已預約' && r[3] >= td; }).map(function (r) {
    return { id: r[0], date: r[3], w: WEEK_NAMES[weekday_(r[3])], time: normTime_(r[4]), service: r[5], name: r[7], phone: r[8] };
  }).sort(function (x, y) { return (x.date + x.time) < (y.date + y.time) ? -1 : 1; });
  return { ok: true, today: td, settings: { step: st.step, days: st.days, lead: st.lead }, week: week, days: days,
    upcoming: upcoming, requests: reqs, services: SERVICES, available: availableDays_() };
}

function setAdj_(ds, t, status) {
  var sh = sheet_('時段調整'), data = rows_('時段調整');
  for (var i = data.length - 1; i >= 0; i--) {
    if (data[i][0] === ds && adjTime_(data[i][1]) === t) sh.deleteRow(i + 2);
  }
  if (status) append_('時段調整', [ds, t, status, now_()]);
}

// 這個時段在「基本設定」裡是不是開的：自訂的日子沒有基本時段，其他日子看每週固定
function inBase_(ds, t) {
  var tmpl = template_(ds, week_(), settings_().step);
  if (isCustom_(adjustments_()[ds], tmpl)) return false;
  return !!tmpl[t];
}
// 一旦這天自己加開時段，就標記成「自訂」，之後關掉時段也不會跑回每週固定
function markCustom_(ds) {
  var has = (adjustments_()[ds] || []).some(function (a) { return a.time === '自訂'; });
  if (!has) append_('時段調整', [ds, '自訂', '是', now_()]);
}

function toggleSlot_(d) {
  var t = normTime_(d.time);
  if (bookedMap_()[d.date + ' ' + t]) throw new Error('已經有人約了，要先取消預約');
  var st = settings_(), p = dayPlan_(d.date, week_(), st.step, adjustments_());
  var fromTemplate = inBase_(d.date, t);
  var nowOpen = p.slots[t] === 'open';
  if (nowOpen) setAdj_(d.date, t, fromTemplate ? '關' : '');
  else { setAdj_(d.date, t, fromTemplate ? '' : '開'); if (!fromTemplate) markCustom_(d.date); }
  return { ok: true };
}

// 把一個時段設成 open / closed / study（客人看到「進修」）/ studyFull（客人看到「滿」）
function setSlot_(d) {
  var t = normTime_(d.time);
  if (!d.date || !t || !STATE_ADJ[d.state]) throw new Error('時段資料不對');
  if (bookedMap_()[d.date + ' ' + t]) throw new Error('已經有人約了，要先取消預約');
  var fromTemplate = inBase_(d.date, t);
  var status = STATE_ADJ[d.state];
  if (d.state === 'open' && fromTemplate) status = '';
  if (d.state === 'closed' && !fromTemplate) status = '';
  setAdj_(d.date, t, status);
  if (status === '開') markCustom_(d.date);
  return { ok: true };
}

// 一段日期（可只選某個時間區間）一次設成進修，或取消進修
// d: { from, to, start?, end?, state: 'study' | 'studyFull' | 'clear' }
function studyRange_(d) {
  var re = /^\d{4}-\d{2}-\d{2}$/, from = d.from, to = d.to || d.from;
  if (!re.test(from || '') || !re.test(to || '')) throw new Error('日期不對');
  if (to < from) { var x = from; from = to; to = x; }
  if (['study', 'studyFull', 'clear'].indexOf(d.state) < 0) throw new Error('狀態不對');
  var allDay = !d.start || !d.end, sMin = allDay ? 0 : toMin_(normTime_(d.start)), eMin = allDay ? 0 : toMin_(normTime_(d.end));
  if (!allDay && eMin <= sMin) throw new Error('結束時間要晚於開始時間');
  var st = settings_(), week = week_(), adj = adjustments_(), booked = bookedMap_();
  var hit = {}, add = [], count = 0, skipped = 0, n = 0;
  for (var ds = from; ds <= to && n < 93; ds = addDays_(ds, 1), n++) {
    var p = dayPlan_(ds, week, st.step, adj), times = {};
    Object.keys(p.slots).forEach(function (t) {
      var m = toMin_(t);
      if (allDay || (m >= sMin && m < eMin)) times[t] = p.slots[t];
    });
    if (d.state !== 'clear') {
      // 這段時間還沒有時段（例如那天沒開）也要整段標成進修，客人才看得到
      var w = week[weekday_(ds)], a0 = allDay ? toMin_(w.start) : sMin, a1 = allDay ? toMin_(w.end) : eMin;
      if (!allDay || !Object.keys(times).length) {
        for (var m = a0; m < a1; m += st.step) if (!times[toTime_(m)]) times[toTime_(m)] = 'new';
      }
    }
    Object.keys(times).forEach(function (t) {
      if (booked[ds + ' ' + t]) { skipped++; return; }
      if (d.state === 'clear') {
        if (times[t] !== 'study' && times[t] !== 'studyFull') return;
      }
      hit[ds + '|' + t] = true; count++;
      if (d.state !== 'clear') add.push([ds, t, STATE_ADJ[d.state], now_()]);
    });
  }
  // 一次重寫「時段調整」：拿掉被改到的，再加上新的
  var sh = sheet_('時段調整'), data = rows_('時段調整');
  var keep = data.filter(function (r) { return !hit[r[0] + '|' + adjTime_(r[1])]; });
  var all = keep.concat(add);
  if (all.length) sh.getRange(2, 1, all.length, 4).setNumberFormat('@').setValues(all);
  if (data.length > all.length) {
    var blank = []; for (var i = all.length; i < data.length; i++) blank.push(['', '', '', '']);
    sh.getRange(2 + all.length, 1, blank.length, 4).setValues(blank);
  }
  return { ok: true, count: count, skipped: skipped };
}

function toggleDay_(d) {
  setAdj_(d.date, '全天', d.off ? '關' : '');
  return { ok: true };
}

function addSlot_(d) {
  var t = normTime_(d.time);
  if (!d.date || !t) throw new Error('時間格式不對');
  setAdj_(d.date, t, '開');
  setAdj_(d.date, '全天', '');
  markCustom_(d.date);
  return { ok: true };
}

// 這天改回每週固定：拿掉這天自己加的時段和「自訂」標記（每週固定時段上的關閉、進修設定保留）
function resetDay_(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) throw new Error('日期不對');
  var sh = sheet_('時段調整'), data = rows_('時段調整'), tmpl = template_(d.date, week_(), settings_().step);
  for (var i = data.length - 1; i >= 0; i--) {
    var t = adjTime_(data[i][1]);
    if (data[i][0] !== d.date || t === '全天') continue;
    if (t === '自訂' || data[i][2] === '開' || !tmpl[t]) sh.deleteRow(i + 2);
  }
  return { ok: true };
}

function setWeek_(d) {
  var sh = sheet_('每週固定');
  var vals = (d.week || []).slice(0, 7).map(function (w, i) {
    return ['週' + WEEK_NAMES[i], w.open ? '是' : '否', normTime_(w.start) || '14:00', normTime_(w.end) || '21:00'];
  });
  if (vals.length === 7) sh.getRange(2, 1, 7, 4).setNumberFormat('@').setValues(vals);
  return { ok: true };
}

function setSettings_(d) {
  if (d.step) setSetting_('每格分鐘', parseInt(d.step, 10));
  if (d.days) setSetting_('開放天數', parseInt(d.days, 10));
  if (d.lead != null) setSetting_('最晚幾小時前', parseFloat(d.lead));
  return { ok: true };
}

function sendPlan_(d) {
  var f = findRow_('需求單', d.id);
  if (!f) throw new Error('找不到需求單');
  var t = normTime_(d.time);
  if (!d.plan || !d.date || !t) throw new Error('方案和時間都要填');
  sheet_('需求單').getRange(f.row, 9, 1, 7).setNumberFormat('@')
    .setValues([['已回方案', d.plan, String(d.price || ''), d.date, t, d.addon || '', String(d.note || '').slice(0, 100)]]);
  return { ok: true, id: d.id };
}

function cancel_(d) {
  var f = findRow_('預約', d.id);
  if (!f) throw new Error('找不到預約');
  sheet_('預約').getRange(f.row, 10).setValue('取消');
  return { ok: true };
}

function closeRequest_(d) {
  var f = findRow_('需求單', d.id);
  if (!f) throw new Error('找不到需求單');
  sheet_('需求單').getRange(f.row, 9).setValue('已處理');
  return { ok: true };
}


/* ========== iPhone 行事曆同步（v13） ==========
 * 1. iPhone 捷徑把未來的行程送來（a=calSync），只存進「行事曆暫存」，不改任何時段
 * 2. 後台「行事曆同步」頁讀 calPreview：列出要關的時段（有行程）和要重開的時段（之前因行程關的，行程不見了）
 * 3. 教練在後台勾選、微調，按兩下確認，才用 calApply 寫進「時段調整」（備註寫「行事曆」）
 * 沒勾的會記在「行事曆略過」，同一個行程下次不會再問
 */

var CAL_DAYS = 60;

// 行事曆內建的節氣、節日：整天行程預設「不要動」
var HOLIDAY_NAMES = ['立春','雨水','驚蟄','春分','清明','穀雨','立夏','小滿','芒種','夏至','小暑','大暑','立秋','處暑','白露','秋分','寒露','霜降','立冬','小雪','大雪','冬至','小寒','大寒',
  '元旦','中華民國開國紀念日','除夕','春節','農曆新年','初一','初二','初三','元宵節','和平紀念日','228和平紀念日','兒童節','婦幼節','清明節','民族掃墓節','勞動節','母親節','端午節','七夕','中元節',
  '中秋節','父親節','教師節','國慶日','國慶紀念日','光復節','臺灣光復節','台灣光復節','行憲紀念日','聖誕節','耶誕節','重陽節','情人節','萬聖節','補假','調整放假'];
function isHoliday_(title) { return HOLIDAY_NAMES.indexOf(String(title || '').trim()) >= 0; }

// 捷徑送來的文字：每行「開始|結束|標題|全天」，日期格式 yyyy-MM-dd HH:mm
function parseCalDate_(x) {
  x = String(x || '').trim();
  // ISO 8601 有時區（例如 2026-12-01T11:00:00+08:00 或 Z）：換成台灣時間
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:?\d{2})$/.test(x)) {
    var dt = new Date(x.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    if (!isNaN(dt.getTime())) return { ds: Utilities.formatDate(dt, TZ, 'yyyy-MM-dd'), t: Utilities.formatDate(dt, TZ, 'HH:mm') };
  }
  var m = x.match(/^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?(?:[T\s]*(?:上午|下午)?\s*(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  var h = m[4] ? parseInt(m[4], 10) : 0;
  if (/下午/.test(x) && h < 12) h += 12;
  if (/上午/.test(x) && h === 12) h = 0;
  var ds = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  return { ds: ds, t: toTime_(h * 60 + (m[5] ? parseInt(m[5], 10) : 0)) };
}

function calSync_(d) {
  var lines = String(d.text || '').split(/\r?\n/), rows = [], at = now_(), bad = 0;
  lines.forEach(function (ln) {
    if (!ln.trim()) return;
    var p = ln.split(/[|｜]/).map(function (v) { return v.trim(); });
    if (p.length < 2) { bad++; return; }
    var s = parseCalDate_(p[0]), e = parseCalDate_(p[1]);
    if (!s || !e) { bad++; return; }
    var allDay = p.length >= 4 && /^(1|true|yes|是|y)$/i.test(String(p[p.length - 1]).trim());
    // 沒有「全天」欄：從 00:00 開始、到 00:00 或 23:59 結束、超過一天的一半，就當成整天的行程
    if (p.length < 4 && s.t === '00:00' && (e.t === '00:00' || e.t === '23:59') && (s.ds !== e.ds || e.t === '23:59')) allDay = true;
    var title = p.length >= 4 ? p.slice(2, p.length - 1).join('|') : (p[2] || '');
    rows.push([s.ds + ' ' + s.t, e.ds + ' ' + e.t, String(title).trim().slice(0, 60) || '（無標題）', allDay ? '是' : '否', at]);
  });
  // 跟上次送來的一樣（只是打開行事曆看看、沒編輯）：不重寫，也不打開後台
  var sig = rows.map(function (r) { return r.slice(0, 4).join('|'); }).sort().join('\n');
  var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, sig, Utilities.Charset.UTF_8));
  var old = (rows_('設定').filter(function (r) { return r[0] === '行事曆內容碼'; })[0] || [])[1] || '';
  if (d.raw && old === hash) {
    var left = calPreview_().items.length;
    return { ok: true, same: true, count: rows.length, pending: 0,
      msg: '行事曆沒有變動' + (left ? '（後台還有 ' + left + ' 格沒處理）' : '') };
  }
  setSetting_('行事曆內容碼', hash);
  var sh = sheet_('行事曆暫存'), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 5).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, 5).setNumberFormat('@').setValues(rows);
  setSetting_('行事曆同步時間', at);
  // pending：有幾格要確認，捷徑用它決定要不要打開後台
  var pending = calPreview_().items.length;
  return { ok: true, count: rows.length, bad: bad, pending: pending,
    msg: pending ? '有 ' + pending + ' 格時段要確認' : '行事曆已同步（收到 ' + rows.length + ' 個行程），沒有要改的時段' };
}

function calEvents_() {
  return rows_('行事曆暫存').filter(function (r) { return r[0] && r[1]; }).map(function (r) {
    var s = r[0].split(' '), e = r[1].split(' ');
    return { s: epoch_(s[0], s[1]), e: epoch_(e[0], e[1]), sd: s[0], ed: e[0], title: r[2], allDay: r[3] === '是' };
  });
}

function calSkipped_() {
  var k = {};
  rows_('行事曆略過').forEach(function (r) { k[r[0]] = true; });
  return k;
}

function calPreview_() {
  var st = settings_(), week = week_(), adj = adjustments_(), booked = bookedMap_();
  var ev = calEvents_(), skip = calSkipped_(), now = Date.now(), ds = today_(), items = [];
  var syncAt = (rows_('設定').filter(function (r) { return r[0] === '行事曆同步時間'; })[0] || [])[1] || '';
  for (var i = 0; i < CAL_DAYS; i++, ds = addDays_(ds, 1)) {
    var p = dayPlan_(ds, week, st.step, adj), br = bookedRanges_(booked, ds), list = adj[ds] || [];
    var dayStart = epoch_(ds, '00:00'), dayEnd = dayStart + 86400000;
    var allDayEv = ev.filter(function (x) { return x.allDay && x.s < dayEnd && dayStart < x.e; });
    var timed = ev.filter(function (x) { return !x.allDay && x.s < dayEnd && dayStart < x.e; });
    // 整天的行程（馬克 2026-12-01：整天排定也要算）：預設整天關閉，後台可改成不要動
    var dayCal = list.some(function (a) { return a.time === '全天' && a.cal; });
    if (allDayEv.length && !p.dayOff) {
      var t0 = allDayEv.map(function (x) { return x.title; }).join('、');
      var onlyHoliday = allDayEv.every(function (x) { return isHoliday_(x.title); });
      // 代碼用 dayOff2：v16 以前按過「不要動」的整天行程（當時預設不動）重新問一次
      items.push({ key: ds + '|全天|dayOff2|' + t0, date: ds, time: '全天', act: 'dayOff',
        why: (onlyHoliday ? '節日：' : '整天行程：') + t0, def: !onlyHoliday });
    } else if (!allDayEv.length && p.dayOff && dayCal) {
      items.push({ key: ds + '|全天|dayOn|', date: ds, time: '全天', act: 'dayOn', why: '整天行程已經不在了', def: true });
    }
    if (p.dayOff) continue;
    Object.keys(p.slots).sort().forEach(function (t) {
      var m = toMin_(t), s = epoch_(ds, t), e = s + st.step * 60000, state = p.slots[t];
      if (e <= now || booked[ds + ' ' + t] || overlaps_(br, m, m + st.step)) return;
      var hit = timed.filter(function (x) { return x.s < e && s < x.e; });
      var calClosed = list.some(function (a) { return a.time === t && a.cal && a.status === '關'; });
      if (state === 'open' && hit.length) {
        var why = hit.map(function (x) { return x.title + '（' + fmtRange_(x, ds) + '）'; }).join('、');
        items.push({ key: ds + '|' + t + '|close|' + hit.map(function (x) { return x.title; }).join('、'), date: ds, time: t, act: 'close', why: why, def: true });
      } else if (state === 'closed' && calClosed && !hit.length) {
        items.push({ key: ds + '|' + t + '|open|', date: ds, time: t, act: 'open', why: '原本的行程已經刪掉或改時間', def: true });
      }
    });
  }
  items.forEach(function (x) { x.w = WEEK_NAMES[weekday_(x.date)]; x.skipped = !!skip[x.key]; });
  return { ok: true, syncAt: syncAt, events: ev.length, step: st.step, items: items.filter(function (x) { return !x.skipped; }) };
}

function fmtRange_(x, ds) {
  var s = Utilities.formatDate(new Date(x.s), TZ, 'HH:mm'), e = Utilities.formatDate(new Date(x.e), TZ, 'HH:mm');
  if (x.sd !== ds || x.ed !== ds) {
    s = Utilities.formatDate(new Date(x.s), TZ, 'M/d HH:mm'); e = Utilities.formatDate(new Date(x.e), TZ, 'M/d HH:mm');
  }
  return s + '–' + e;
}

// d.apply：[{ date, time, act }] 要寫入的；d.skip：[{ key, date, time, why }] 不要動、以後別再問的
function calApply_(d) {
  var st = settings_(), week = week_(), adj = adjustments_(), booked = bookedMap_(), at = now_();
  var sh = sheet_('時段調整'), data = rows_('時段調整'), drop = {}, add = [], done = 0, skipped = 0;
  (d.apply || []).forEach(function (x) {
    var ds = x.date, t = x.time === '全天' ? '全天' : normTime_(x.time);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ds || '') || !t) return;
    if (t !== '全天' && booked[ds + ' ' + t]) { skipped++; return; }
    var k = ds + '|' + t;
    if (x.act === 'close') { drop[k] = true; add.push([ds, t, '關', '行事曆 ' + at]); }
    else if (x.act === 'dayOff') { drop[k] = true; add.push([ds, '全天', '關', '行事曆 ' + at]); }
    else if (x.act === 'dayOn') { drop[k] = true; }
    else if (x.act === 'open') {
      var tmpl = template_(ds, week, st.step), base = !isCustom_(adj[ds], tmpl) && !!tmpl[t];
      drop[k] = true;
      if (!base) add.push([ds, t, '開', at]);
    } else return;
    done++;
  });
  var keep = data.filter(function (r) { return !drop[r[0] + '|' + adjTime_(r[1])]; });
  var all = keep.concat(add);
  if (all.length) sh.getRange(2, 1, all.length, 4).setNumberFormat('@').setValues(all);
  if (data.length > all.length) {
    var blank = []; for (var i = all.length; i < data.length; i++) blank.push(['', '', '', '']);
    sh.getRange(2 + all.length, 1, blank.length, 4).setValues(blank);
  }
  var have = calSkipped_(), sk = [];
  (d.skip || []).forEach(function (x) {
    if (x.key && !have[x.key]) { have[x.key] = true; sk.push([String(x.key).slice(0, 200), x.date || '', x.time || '', String(x.why || '').slice(0, 100), at]); }
  });
  if (sk.length) {
    var s2 = sheet_('行事曆略過');
    s2.getRange(s2.getLastRow() + 1, 1, sk.length, 5).setNumberFormat('@').setValues(sk);
  }
  return { ok: true, count: done, skipped: skipped, remembered: sk.length };
}

/* ========== 預約 → 訂閱行事曆（iPhone 行事曆「加入訂閱行事曆」） ========== */

function icsText_(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsTime_(ds, t, addMin) {
  return Utilities.formatDate(new Date(epoch_(ds, t) + (addMin || 0) * 60000), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
}

function ics_() {
  var from = addDays_(today_(), -30), stamp = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChunBalance//Booking//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:鈞衡舍預約', 'X-WR-TIMEZONE:Asia/Taipei', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'];
  rows_('預約').forEach(function (r) {
    var t = normTime_(r[4]);
    if (r[9] !== '已預約' || !r[3] || r[3] < from || !t) return;
    L.push('BEGIN:VEVENT', 'UID:' + r[0] + '@chunbalance.com', 'DTSTAMP:' + stamp,
      'DTSTART:' + icsTime_(r[3], t), 'DTEND:' + icsTime_(r[3], t, durOf_(r[5])),
      'SUMMARY:' + icsText_('預約｜' + r[7] + '｜' + r[5]),
      'DESCRIPTION:' + icsText_('手機 ' + r[8] + '\n來源 ' + r[2] + '\n編號 ' + r[0] + (r[12] ? '\n' + r[12] : '')),
      'END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return ContentService.createTextOutput(L.join('\r\n')).setMimeType(ContentService.MimeType.ICAL);
}
