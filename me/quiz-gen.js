// 「你有多認識我」：從 GAINS 內容自動出三選一題目
// 正確答案取自會員自己的 GAINS；錯誤選項從下面的題庫挑（會員可以再改）
var QG = (function () {
  var POOL = {
    job: ['保險顧問', '室內設計師', '房屋仲介', '會計師', '牙醫師', '花藝師', '婚禮攝影師', '律師', '烘焙師', '理財規劃師', '平面設計師', '營養師', '補習班老師', '美髮設計師', '汽車業務'],
    place: ['台北市信義區', '台北市內湖區', '新北市淡水區', '新北市新店區', '桃園市中壢區', '新竹市東區', '台中市西屯區', '台南市東區', '高雄市左營區', '宜蘭縣羅東鎮'],
    prev: ['銀行行員', '空服員', '餐廳主廚', '國小老師', '工程師', '記者', '業務經理', '護理師', '軍人', '飯店櫃檯'],
    hobby: ['打電動', '釣魚', '烘焙', '爬山', '追劇', '打麻將', '跳舞', '露營', '攝影', '唱 KTV', '種花', '騎單車', '看棒球', '下圍棋', '玩桌遊', '潛水'],
    secret: ['會說三種方言', '小時候是童星', '怕貓怕到不敢摸', '曾經在國外住過五年', '到現在還不會騎腳踏車', '一天要喝五杯咖啡', '收集了上百隻公仔', '學生時代是田徑隊'],
    key: ['運氣好', '家裡有背景', '每天只睡 4 小時', '從來不休假', '只跟熟人做生意', '靠價格最便宜'],
    slogan: ['今天的努力，明天的實力', '用心做好每一件小事', '專業讓你安心', '你的需要，就是我的使命', '一次就上手，越用越順手'],
    service: ['網站架設', '婚紗攝影', '房屋買賣', '保險規劃', '室內設計', '會計記帳', '美甲美睫', '活動企劃', '汽車美容', '寵物美容', '法律諮詢', '外燴餐飲'],
    circle: ['科技新創圈', '房地產圈', '演藝圈', '金融保險圈', '餐飲美食圈', '教育補習圈', '婚禮產業圈'],
    skill: ['日文檢定 N1', '咖啡師證照', '潛水執照', '調酒證照', '中餐丙級證照', '無人機駕照', '急救教練證']
  };
  function clean(v) { return String(v == null ? '' : v).replace(/\*\*/g, '').replace(/^[「『"]|[」』"]$/g, '').trim(); }
  // 選項要短：冒號前、逗號前，最多 max 字
  function short(v, max) {
    max = max || 26; v = clean(v);
    var a = v.split(/[：:]/)[0]; if (a.length >= 3 && a.length < v.length) v = a;
    if (v.length > max) {                      // 一句一句接，接到超過字數就停
      var parts = v.split(/([，,；;。])/), o = '';
      for (var i = 0; i < parts.length; i += 2) { var nx = (o ? o + parts[i - 1] : '') + parts[i]; if (nx.length > max) break; o = nx; }
      if (o.length >= 3) v = o;
    }
    v = v.replace(/[（(][^）)]*$/, '').trim();   // 括號沒關的就拿掉
    if (v.length > max) v = v.slice(0, max - 1) + '…';
    return v;
  }
  function tip(v) { v = clean(v); return v.length > 90 ? v.slice(0, 89) + '…' : v; }
  function list(v) { return (Array.isArray(v) ? v : v ? [v] : []).map(clean).filter(Boolean); }
  function shuffle(a) { a = a.slice(); for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var t = a[k]; a[k] = a[j]; a[j] = t; } return a; }
  function near(a, b) { a = a.replace(/\s/g, ''); b = b.replace(/\s/g, ''); return !a || !b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0; }
  // 從題庫挑 2 個跟答案（和會員自己其他內容）不像的錯誤選項
  function wrong(pool, ans, avoid) {
    var bad = [ans].concat(avoid || []);
    var w = shuffle(POOL[pool] || pool).filter(function (x) { return !bad.some(function (y) { return near(x, y); }); });
    return w.length >= 2 ? w.slice(0, 2) : null;
  }
  function Q(q, a, w, t, src) { return w ? { q: q, a: a, w: w, tip: t || '', on: true, src: src } : null; }

  function make(G, nm) {
    G = G || {}; nm = nm || clean(G.nick) || clean(G.name) || '我';
    var out = [], add = function (x) { if (x && x.a && out.every(function (y) { return y.q !== x.q || y.a !== x.a; })) out.push(x); };
    // 職業／頭銜
    var job = clean(G.title_line) || clean(G.gw_job);
    if (job) { var j1 = short(job.split(/[．・／\/|｜]/)[0], 18); add(Q(nm + '是做什麼的？', j1, wrong('job', j1, [job]), job, 'title_line')); }
    // 地點
    if (clean(G.gw_location)) { var loc = short(G.gw_location, 16); add(Q(nm + '在哪裡？', loc, wrong('place', loc), clean(G.gw_location), 'gw_location')); }
    // 之前的工作
    if (clean(G.gw_exp)) { var ex = short(clean(G.gw_exp).replace(/^前一份工作[：:]\s*/, ''), 20); add(Q(nm + '之前是做什麼的？', ex, wrong('prev', ex), clean(G.gw_exp), 'gw_exp')); }
    // 口號
    var sl = clean(G.gw_dance) || clean(G.slogan).replace(/\n/g, '');
    if (sl) { var s1 = short(sl, 30); add(Q(nm + '的口號是哪一句？', s1, wrong('slogan', s1), '', 'gw_dance')); }
    // 服務／產品
    var svcs = list(G.svc).map(function (x) { return clean(x.split('｜')[1] || x); }).filter(function (x) { return x && x.length <= 16 && !/絕活|招牌/.test(x); });
    var prods = list(G.gw_product).map(function (x) { return short(x.split(/[、,，]/)[0], 16); });
    var allSvc = svcs.concat(prods);
    shuffle(allSvc).slice(0, 2).forEach(function (s) { add(Q(nm + '有提供以下哪一項服務？', s, wrong('service', s, allSvc), '', 'svc')); });
    // 數字（10 年｜IT 經驗 → 「IT 經驗」是多少？）
    list(G.num).slice(0, 2).forEach(function (x) {
      var p = x.split('｜'), n = clean(p[0]), what = clean(p[1]), m = n.match(/(\d[\d,]*)/);
      if (!what || !m) return;
      var v = +m[1].replace(/,/g, ''); if (!v) return;
      var a1 = v < 5 ? v + 2 : v * 2, a2 = v > 3 ? Math.round(v / 2) : v + 5;
      var w1 = n.replace(m[1], String(a1)), w2 = n.replace(m[1], String(a2));
      if (w1 === w2 || w1 === n || w2 === n) return;
      add({ q: '關於' + nm + '：「' + what + '」是多少？', a: n, w: [w1, w2], tip: n + '　' + what, on: true, src: 'num' });
    });
    // 興趣
    var hob = list(G.gw_i).map(function (x) { return short(x, 14); });
    shuffle(hob).slice(0, 2).forEach(function (h) { add(Q(nm + '的興趣是什麼？', h, wrong('hobby', h, hob), '', 'gw_i')); });
    // 不為人知的秘密
    shuffle(list(G.gw_secret)).slice(0, 2).forEach(function (s) { var a = short(s, 22); add(Q('哪一個是' + nm + '不為人知的秘密？', a, wrong('secret', a), tip(s), 'gw_secret')); });
    // 成功的關鍵
    shuffle(list(G.gw_key)).slice(0, 1).forEach(function (s) { var a = short(s, 30); add(Q(nm + '說，自己成功的關鍵是？', a, wrong('key', a), tip(s), 'gw_key')); });
    // 人脈圈
    shuffle(list(G.gw_n)).slice(0, 1).forEach(function (s) { var a = short(s, 22); add(Q(nm + '在哪一個圈子人脈很廣？', a, wrong('circle', a), tip(s), 'gw_n')); });
    // 技能
    shuffle(list(G.gw_s)).slice(0, 1).forEach(function (s) { var a = short(s, 22); add(Q(nm + '有哪一項技能或證照？', a, wrong('skill', a), tip(s), 'gw_s')); });
    // 好的引薦（不適合的引薦當錯誤選項）
    var good = list(G.gw_good)[0], bad = list(G.gw_bad)[0];
    if (good) { var ga = short(good, 30), w = [bad ? short(bad, 30) : '只想比價格、不想改變的人', '什麼都不缺、不需要幫忙的人']; add({ q: '什麼樣的人是' + nm + '的好引薦？', a: ga, w: w, tip: tip(good), on: true, src: 'gw_good' }); }
    return out;
  }
  return { make: make, short: short };
})();
if (typeof module !== 'undefined') module.exports = QG;
