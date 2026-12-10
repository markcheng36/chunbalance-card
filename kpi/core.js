// 分會小幫手 KPI＋競賽＋抽獎：共用核心邏輯（每個分會一份 db，規則放在 db.settings.rules，沒設就用大恆的預設）
// 這個檔案同時用在：網頁的示範模式（瀏覽器）和 Apps Script 後台（Code.gs 會貼上同一份）
// 資料庫 db = { settings:{}, groups:[], members:[], meetings:[], uploads:[], bonus:[], draws:[] }

var KPI = (function () {
  var DEF_PTS = { refs: 10, oto: 10 }, DEF_GIFTS = 2, DEF_PRIZE = '每月第一名 現金 2,000 元';
  var DEF_ITEMS = [
    { key: 'guest', label: '邀約來賓', pts: 50, who: 'person' },
    { key: 'green', label: '綠燈會員', pts: 20, who: 'person', weekly: true },
    { key: 'convert', label: '來賓成功轉換', pts: 100, who: 'person' },
    { key: 'photo', label: '全員到齊拍照', pts: 10, who: 'group', monthCap: 50 },
    { key: 'party', label: '小組組聚（出席 ≥80%）', pts: 30, who: 'group', monthCap: 30 }
  ];
  var PTS = DEF_PTS, BONUS_ITEMS = DEF_ITEMS, GIFTS = DEF_GIFTS, PRIZE = DEF_PRIZE;
  // 讀這個分會自己的規則（沒設的用預設）；每次處理前都先叫一次
  function useRules(db) {
    var r = (db && db.settings && db.settings.rules) || {};
    PTS = { refs: r.refs != null ? num(r.refs) : DEF_PTS.refs, oto: r.oto != null ? num(r.oto) : DEF_PTS.oto };
    GIFTS = r.gifts != null ? Math.min(5, Math.max(1, num(r.gifts))) : DEF_GIFTS;
    PRIZE = r.prize != null ? clean(r.prize) : DEF_PRIZE;
    var src = r.items && r.items.length ? r.items : DEF_ITEMS;
    BONUS_ITEMS = src.map(function (it) {
      var o = { key: clean(it.key), label: clean(it.label), pts: num(it.pts), who: it.who === 'group' ? 'group' : 'person' };
      if (num(it.monthCap)) o.monthCap = num(it.monthCap);
      if (it.off) o.off = true;
      // 整月每週都加：當月登記一次，那個月每一次例會都加分（綠燈會員預設是）
      if (it.weekly != null ? it.weekly : o.key === 'green') o.weekly = true;
      // 舊規則（還沒有「計法」欄位時存的綠燈 30 分）→ 改成每週 20 分（Mark 2026-12-10）
      if (o.key === 'green' && it.weekly == null && o.pts === 30) o.pts = 20;
      return o;
    }).filter(function (it) { return it.key && it.label; });
    if (!BONUS_ITEMS.some(function (it) { return it.key === 'guest'; })) BONUS_ITEMS.unshift({ key: 'guest', label: '邀約來賓', pts: 0, who: 'person', off: true });
    return rulesOut();
  }
  function rulesOut() { return { refs: PTS.refs, oto: PTS.oto, gifts: GIFTS, prize: PRIZE, items: BONUS_ITEMS }; }
  // 後台送來的規則：整理乾淨再存
  function cleanRules(x) {
    x = x || {};
    var seen = {}, items = (x.items || []).map(function (it, i) {
      var key = clean(it.key) || ('x' + Date.now().toString(36) + i);
      var o = { key: key, label: clean(it.label).slice(0, 30), pts: Math.min(9999, num(it.pts)), who: it.who === 'group' ? 'group' : 'person' };
      if (num(it.monthCap)) o.monthCap = Math.min(9999, num(it.monthCap));
      if (it.off) o.off = true;
      o.weekly = !!it.weekly;
      return o;
    }).filter(function (it) { if (!it.label || seen[it.key]) return false; seen[it.key] = 1; return true; });
    return { refs: Math.min(999, num(x.refs)), oto: Math.min(999, num(x.oto)), gifts: Math.min(5, Math.max(1, num(x.gifts) || DEF_GIFTS)), prize: clean(x.prize).slice(0, 40), items: items };
  }
  var CN_MONTH = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '十一': 11, '十二': 12 };
  var EN_MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function defaultDeadline(meeting) { return meeting + ' 07:00'; }   // 例會當天早上 7 點前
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
    lines.slice(start >= 0 ? 1 : 0).forEach(function (line) { var pm = line.replace(/\s*十\s*$/, '+').match(/(\d+)\s*[+＋,，.、]?\s*$/); if (pm) plus.push(+pm[1]); });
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
  // 截止時間過了、組長還沒確認的 → 自動計分（組長之後還是可以按「不算」）
  // 「截止後才上傳」的不自動算，一定要組長決定
  function autoApprove(db, now) {
    var t = nowStr(now);
    db.uploads.forEach(function (u) {
      if (u.status !== 'pending') return;
      if ((u.reasons || []).some(function (r) { return /截止後/.test(r); })) return;
      var mt = meetingObj(db, u.meeting);
      if (mt && t > deadlineOf(mt)) { u.status = 'ok'; u.auto = true; if (!u.reviewer) u.reviewer = '自動計分'; }
    });
  }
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
  // upto：月統計時「整月每週都加」的項目只算到這次例會為止（還沒開的週不先加）
  function score(db, scope, upto) {
    useRules(db);
    var dates = scope.meeting ? [scope.meeting] : db.meetings.map(function (m) { return m.date; }).filter(function (d) { return d.slice(0, 7) === scope.month; });
    var inScope = function (d) { return dates.indexOf(d) >= 0 || (!scope.meeting && d && d.slice(0, 7) === scope.month); };
    var rows = db.groups.map(function (g) {
      var members = activeMembers(db).filter(function (m) { return m.group === g.name; });
      var personal = 0, refs = 0, oto = 0, submitted = 0, bonusP = 0, bonusG = 0, gb = {}, people = {};
      members.forEach(function (m) {
        var pp = people[m.name] = { name: m.name, nick: m.nick || '', leader: !!m.leader, refs: 0, oto: 0, extra: 0, pts: 0, sent: 0, pending: 0 };
        dates.forEach(function (d) {
          var u = uploadOf(db, d, m.name);
          if (u && u.status !== 'rejected') { submitted++; pp.sent++; }
          if (u && u.status === 'pending') pp.pending++;
          if (counted(u)) { personal += personalPts(u); refs += num(u.refs); oto += num(u.oto); pp.refs += num(u.refs); pp.oto += num(u.oto); pp.pts += personalPts(u); }
        });
      });
      var wk = {};
      db.bonus.forEach(function (b) {
        var it = bonusItem(b.item); if (!it || b.group !== g.name) return;
        var pts;
        if (it.weekly) {
          // 當月有登記過就算；同一人同一月只算一次，乘上當月例會週數
          var mon = String(b.meeting || '').slice(0, 7), mk = it.key + '|' + b.name + '|' + mon;
          if (!mon || wk[mk]) return;
          var weeks = dates.filter(function (d) { return d.slice(0, 7) === mon && (scope.meeting || !upto || d <= upto); }).length;
          if (!weeks) return;
          wk[mk] = 1; pts = it.pts * weeks;
        } else {
          if (!inScope(b.meeting)) return;
          pts = it.pts * (num(b.count) || 1);
        }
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

  // 這場例會登記的來賓（加分表裡「邀約來賓」且有填來賓名字的）
  function guestsOf(db, meeting) {
    return db.bonus.filter(function (b) { return b.meeting === meeting && b.item === 'guest' && clean(b.guest); })
      .map(function (b) { return { id: b.id, guest: clean(b.guest), name: b.name, group: b.group }; });
  }

  // ===== API =====
  // admin＝管理者；vice＝副主席（權限和管理者一樣）；leader＝主持人（看全部小組、抽獎）；group＝某一組的組長（只看自己那組）
  function role(db, pass) {
    if (!pass) return '';
    if (pass === db.settings.adminPass) return 'admin';
    if (db.settings.vicePass && pass === db.settings.vicePass) return 'vice';
    if (pass === db.settings.leaderPass) return 'leader';
    if (groupByPass(db, pass)) return 'group';
    return '';
  }
  function isBoss(r) { return r === 'admin' || r === 'vice'; }
  function groupByPass(db, pass) {
    pass = clean(pass);
    for (var i = 0; i < db.groups.length; i++) if (pass && clean(db.groups[i].pass) === pass) return db.groups[i].name;
    return '';
  }
  // 每組都要有自己的密碼（6 位數字，不重複）
  function ensureGroupPass(db) {
    var used = {}, changed = false;
    used[db.settings.adminPass] = used[db.settings.leaderPass] = 1;
    if (db.settings.vicePass) used[db.settings.vicePass] = 1;
    db.groups.forEach(function (g) {
      g.pass = clean(g.pass);
      if (g.pass && !used[g.pass]) { used[g.pass] = 1; return; }
      do { g.pass = String(100000 + Math.floor(Math.random() * 900000)); } while (used[g.pass]);
      used[g.pass] = 1; changed = true;
    });
    return changed;
  }
  function publicMembers(db) {
    return activeMembers(db).map(function (m) { return { name: m.name, nick: m.nick || '', group: m.group, leader: !!m.leader }; });
  }
  function err(msg) { return { ok: false, error: msg }; }

  // fx：後台各自提供的存圖功能 saveImage(req) / loadImage(meeting, name)，示範模式和 Apps Script 不同
  function handle(db, req, now, fx) {
    var a = req.a, r = role(db, req.pass), mt, u;
    useRules(db);
    var dirty = false;
    autoApprove(db, now);
    var myG = r === 'group' ? groupByPass(db, req.pass) : '';   // 組長只能看、改自己那一組
    if (myG) req.group = myG;
    var who = myG ? myG + ' 組長' : r === 'vice' ? '副主席' : r === 'admin' ? '管理者' : r === 'leader' ? '主持人' : r;
    var boss = isBoss(r);
    function mine(g) { return !myG || g === myG; }
    function initData() {
      var m0 = currentMeeting(db, now);
      return { ok: true, chapter: db.settings.chapter || '', rules: rulesOut(), groups: db.groups.map(function (g) { return g.name; }),
               members: publicMembers(db), meeting: m0 ? { date: m0.date, deadline: deadlineOf(m0) } : null,
               meetings: sortedMeetings(db).map(function (m) { return m.date; }), now: nowStr(now) };
    }
    function adminData() {
      var m0 = currentMeeting(db, now);
      return { ok: true, groups: db.groups, members: db.members, meetings: sortedMeetings(db).map(function (m) {
                 return { date: m.date, deadline: deadlineOf(m), speakers: m.speakers || '', prizes: m.prizes || '' }; }),
               settings: { chapter: db.settings.chapter || '', leaderPass: db.settings.leaderPass || '', vicePass: db.settings.vicePass || '' }, items: BONUS_ITEMS, rules: rulesOut(),
               cur: m0 ? m0.date : '', green: greenByMonth() };
    }
    // 每個月的綠燈名單 { 'YYYY-MM': [名字] }
    function greenByMonth() {
      var out = {};
      db.bonus.forEach(function (b) { if (b.item !== 'green') return; var mon = String(b.meeting || '').slice(0, 7); (out[mon] = out[mon] || []); if (out[mon].indexOf(b.name) < 0) out[mon].push(b.name); });
      return out;
    }
    function leaderData() {   // 小組長畫面要的資料（req.group 空白＝全部）
      var g = req.group || '', list = [];
      activeMembers(db).filter(function (x) { return !g || x.group === g; }).forEach(function (x) {
        var uu = uploadOf(db, req.meeting, x.name);
        list.push({ name: x.name, group: x.group, leader: !!x.leader,
                    status: uu ? uu.status : 'missing', refs: uu ? uu.refs : null, oto: uu ? uu.oto : null,
                    reasons: uu ? uu.reasons || [] : [], at: uu ? uu.at : '', hasImg: !!(uu && uu.hasImg),
                    auto: !!(uu && (uu.auto || uu.reviewer === '自動計分')) });
      });
      return { ok: true, role: r, group: myG, boss: boss, list: list, rules: rulesOut(), deadline: deadlineOf(meetingObj(db, req.meeting)),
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
          mt = meetingObj(db, req.meeting || (currentMeeting(db, now) || {}).date);
          return { ok: true, upload: u ? { refs: u.refs, oto: u.oto, status: u.status, reasons: u.reasons || [], at: u.at,
                                           auto: !!u.auto || u.reviewer === '自動計分' } : null,
                   leaders: activeMembers(db).filter(function (x) { return x.leader && memberOf(db, req.name) && x.group === memberOf(db, req.name).group; }).map(function (x) { return x.name; }) };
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
          return { ok: true, scope: scope, rows: score(db, scope, (currentMeeting(db, now) || {}).date), rules: rulesOut() };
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
          if (!boss) return err('加分只有副主席或管理者可以登記');
          var it = bonusItem(req.item);
          if (!it || it.off) return err('沒有這個項目');
          if (it.who === 'person' && !memberOf(db, req.name)) return err('請選會員');
          var grp = it.who === 'person' ? memberOf(db, req.name).group : (myG || req.addGroup || req.group);
          if (!mine(grp)) return err('只能幫自己這組加分');
          db.bonus.push({ id: 'b' + now.getTime() + Math.floor(Math.random() * 1000), meeting: req.meeting, group: grp,
                          name: it.who === 'person' ? req.name : '', item: it.key, count: num(req.count) || 1, by: who, at: nowStr(now) });
          dirty = true;
          return leaderData();
        }
        // 來賓登記：來賓名字＋誰帶來的 → 同時記一筆「邀約來賓」加分到那位會員那一組
        // 主持人、組長（自己那組）、副主席、管理者都可以登記
        case 'guestAdd': {
          if (!r) return err('密碼不對');
          var gm = memberOf(db, req.name), gn = clean(req.guest);
          if (!gn) return err('請填來賓名字');
          if (!gm) return err('請選帶來賓的會員');
          if (!mine(gm.group)) return err('只能登記自己這組帶來的來賓');
          if (!meetingObj(db, req.meeting)) return err('找不到這場例會');
          db.bonus.push({ id: 'b' + now.getTime() + Math.floor(Math.random() * 1000), meeting: req.meeting, group: gm.group,
                          name: gm.name, item: 'guest', count: 1, guest: gn, by: who, at: nowStr(now) });
          dirty = true;
          var ga = leaderData(); ga.guests = guestsOf(db, req.meeting); return ga;
        }
        case 'guestDel': {
          if (!r) return err('密碼不對');
          var gb0 = db.bonus.length;
          db.bonus = db.bonus.filter(function (b) { return b.id !== req.id || b.item !== 'guest' || !mine(b.group); });
          dirty = db.bonus.length !== gb0;
          var gd = leaderData(); gd.guests = guestsOf(db, req.meeting); return gd;
        }
        case 'bonusDel': {
          if (!boss) return err('加分只有副主席或管理者可以刪除');
          var before = db.bonus.length;
          db.bonus = db.bonus.filter(function (b) { return b.id !== req.id || !mine(b.group); });
          dirty = db.bonus.length !== before;
          return leaderData();
        }
        // 補登／調整：來不及上傳、或數字要改的，由副主席／管理者直接登記（算分也算籤）
        case 'fix': {
          if (!boss) return err('補登只有副主席或管理者可以操作');
          if (!meetingObj(db, req.meeting)) return err('找不到這場例會');
          (req.items || []).forEach(function (x) {
            var m = memberOf(db, x.name);
            if (!m) return;
            var uu = uploadOf(db, req.meeting, x.name);
            if (x.clear) { if (uu) { db.uploads = db.uploads.filter(function (y) { return y !== uu; }); dirty = true; } return; }
            if (!uu) { uu = { meeting: req.meeting, name: x.name }; db.uploads.push(uu); }
            uu.group = m.group; uu.refs = num(x.refs); uu.oto = num(x.oto);
            uu.status = 'ok'; uu.reviewer = who; uu.reasons = [who + '補登']; uu.at = nowStr(now); uu.auto = false;
            dirty = true;
          });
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
                   winners: winners, members: publicMembers(db), guests: guestsOf(db, req.meeting) };
        }
        case 'drawSave': {
          if (!r) return err('密碼不對');
          var found = null;
          db.draws.forEach(function (x) { if (x.meeting === req.meeting) found = x; });
          if (!found) { found = { meeting: req.meeting }; db.draws.push(found); }
          found.winners = (req.winners || []).map(function (w) { return { name: clean(w.name), prize: clean(w.prize), tickets: num(w.tickets), pool: num(w.pool),
                                                               kind: w.kind === 'guest' || w.kind === 'host' ? w.kind : '', note: clean(w.note) }; });
          found.at = nowStr(now); dirty = true;
          return { ok: true };
        }
        // 綠燈名單：整個月換成這份名單（上傳 BNI 紅綠燈報表後由網頁抓出綠燈的人）
        case 'greenSet': {
          if (!boss) return err('只有副主席或管理者可以設定綠燈名單');
          var mon = clean(req.month);
          if (!/^\d{4}-\d\d$/.test(mon)) return err('月份不對');
          var first = sortedMeetings(db).filter(function (m) { return m.date.slice(0, 7) === mon; })[0];
          if (!first) return err(mon.slice(5) + ' 月還沒有例會，請先到「例會設定」加例會');
          var gi = bonusItem('green');
          if (!gi) return err('競賽規則裡沒有「綠燈會員」這一項');
          db.bonus = db.bonus.filter(function (b) { return !(b.item === 'green' && String(b.meeting || '').slice(0, 7) === mon); });
          var miss = [];
          (req.names || []).forEach(function (n, i) {
            var m = memberOf(db, clean(n));
            if (!m) { miss.push(clean(n)); return; }
            db.bonus.push({ id: 'g' + now.getTime() + i, meeting: first.date, group: m.group, name: m.name, item: 'green', count: 1, by: who, at: nowStr(now) });
          });
          dirty = true;
          var ad = adminData(); ad.missing = miss; return ad;
        }
        case 'adminGet':
          if (!boss) return err('密碼不對');
          if (ensureGroupPass(db)) dirty = true;
          return adminData();
        case 'adminSave': {
          if (!boss) return err('密碼不對');
          // 改名：上傳、加分、專講人、中獎紀錄、截圖都跟著改
          (req.renames || []).forEach(function (rn) {
            var from = clean(rn.from), to = clean(rn.to);
            if (!from || !to || from === to) return;
            db.uploads.forEach(function (x) { if (x.name === from) x.name = to; });
            db.bonus.forEach(function (x) { if (x.name === from) x.name = to; });
            db.draws.forEach(function (x) { (x.winners || []).forEach(function (w) { if (w.name === from) w.name = to; }); });
            db.meetings.forEach(function (x) { x.speakers = speakersOf(x).map(function (n) { return n === from ? to : n; }).join(', '); });
            if (fx && fx.renameImage) fx.renameImage(from, to);
          });
          if (req.groups) db.groups = req.groups.map(function (g) { return { name: clean(g.name), pass: clean(g.pass) }; }).filter(function (g) { return g.name; });
          if (req.members) {
            var seen = {};
            db.members = req.members.map(function (x) { return { name: clean(x.name), nick: clean(x.nick), group: clean(x.group), leader: !!x.leader, active: x.active !== false }; })
              .filter(function (x) { if (!x.name || seen[x.name]) return false; seen[x.name] = 1; return true; });
          }
          if (req.meetings) db.meetings = req.meetings.map(function (x) {
            return { date: clean(x.date), deadline: clean(x.deadline) || defaultDeadline(clean(x.date)), speakers: clean(x.speakers), prizes: clean(x.prizes) };
          }).filter(function (x) { return /^\d{4}-\d\d-\d\d$/.test(x.date); });
          if (req.settings) {
            if (req.settings.chapter != null) db.settings.chapter = clean(req.settings.chapter);
            if (req.settings.leaderPass) db.settings.leaderPass = clean(req.settings.leaderPass);
            if (req.settings.vicePass != null) {
              var vp = clean(req.settings.vicePass);
              if (vp && (vp === db.settings.adminPass || vp === db.settings.leaderPass || groupByPass(db, vp))) return err('副主席密碼和別的密碼重複了，換一個');
              db.settings.vicePass = vp;
            }
          }
          if (req.rules) { db.settings.rules = cleanRules(req.rules); useRules(db); }
          ensureGroupPass(db);
          dirty = true;
          return adminData();   // 存完直接回傳最新資料，不用再讀一次
        }
      }
      return err('不認得的動作：' + a);
    })();
    return { res: res, dirty: dirty };
  }

  return { parseOcr: parseOcr, handle: handle, score: score, pool: pool, judge: judge, BONUS_ITEMS: DEF_ITEMS, DEF_ITEMS: DEF_ITEMS,
           useRules: useRules, cleanRules: cleanRules, DEF_PRIZE: DEF_PRIZE,
           ymd: ymd, addDays: addDays, defaultDeadline: defaultDeadline, currentMeeting: currentMeeting };
})();
if (typeof module !== 'undefined') module.exports = KPI;
