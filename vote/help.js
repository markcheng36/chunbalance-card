// 活動投票：每頁右上角「？說明」→ 這頁 2–3 句＋5 格流程（這頁亮起來）
(function () {
  var page = (location.pathname.match(/\/vote\/([a-z]+)\.html$/) || [])[1] || 'index'; if (page === 'admin') page = 'setting';
  var FLOW = [['⚙️', '設定', 'setting'], ['📝', '報名', 'signup setting'], ['🙋', '報到', 'index checkin'], ['▶', '開始投票', 'index screen'], ['⏹', '截止', 'screen'], ['🏆', '公布', 'screen']];
  var PAGE = {
    setting: ['⚙️ 設定頁', ['建場次、填表演組；名單用報名表或上傳 Excel', '按「傳給主辦」給主持人', '活動後下載紀錄']],
    checkin: ['🙋 報到櫃台', ['按「掃專屬 QR」對著來賓手機掃，跳出幾張券就發', '沒有 QR：搜名字，點他按「標記到場」']],
    index: ['📱 投票', ['會員選分會＋全名、來賓打全名報到', '到現場給櫃台掃你的專屬 QR', '開始後點一組，再按一次確認']],
    signup: ['📝 報名表', ['填姓名、手機、分會就報名好了', '當天掃 QR、選分會打全名報到']],
    screen: ['📺 大螢幕', ['從投影片點開連結就自動開始投票', '滑鼠移到左下按：截止 → 公布']]
  }[page];
  if (!PAGE) return;
  var css = document.createElement('style');
  css.textContent =
    '#vh-b{position:fixed;top:calc(10px + env(safe-area-inset-top));right:10px;z-index:80;font:800 13px/1 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;padding:8px 12px;border-radius:16px;background:rgba(255,255,255,.92);color:#5c0714;border:1px solid #e9d6b0;box-shadow:0 3px 12px rgba(0,0,0,.15)}' +
    (page === 'index' || page === 'signup' ? '.top{padding-top:52px!important}' : '') + (page === 'screen' ? '#vh-b{right:auto;left:10px;opacity:.45}#vh-b:hover{opacity:1}:fullscreen #vh-b{display:none}' : '') +
    '#vh,#vh *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}' +
    '#vh{position:fixed;inset:0;z-index:70;background:rgba(40,10,10,.45);display:none;align-items:flex-end;justify-content:center}' +
    '#vh.on{display:flex}' +
    '#vh .sh{background:#fffaf2;width:100%;max-width:560px;max-height:88vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom));color:#3a2a22;font:15px/1.6 -apple-system,"PingFang TC","Noto Sans TC",sans-serif}' +
    '#vh h3{font-size:17px;font-weight:900;color:#9d0f23;margin:4px 0 8px;display:flex;align-items:center}' +
    '#vh h3 button{margin-left:auto;font-size:15px;background:#f3e7d2;border:0;border-radius:12px;padding:6px 12px;color:#5c0714;font-weight:800}' +
    '#vh ol{margin:0 0 6px 20px;padding:0}#vh ol li{margin:4px 0;font-size:16px}' +
    '#vh .fl{display:flex;align-items:center;justify-content:space-between;margin-top:14px;padding-top:12px;border-top:1px dashed #e4d3b4}' +
    '#vh .s{flex:1;text-align:center;font-size:12.5px;color:#a8977f;font-weight:700}#vh .s em{display:block;font-style:normal;font-size:20px;opacity:.45}' +
    '#vh .s.me{color:#c8172f}#vh .s.me em{opacity:1}#vh .ar{color:#d8c6a6;font-size:16px}' +
    '#vh .lg{font-size:12px;color:#8a7a6a;margin-top:10px}';
  document.head.appendChild(css);
  var box = document.createElement('div'); box.id = 'vh';
  box.innerHTML = '<div class="sh"><h3>' + PAGE[0] + '<button type="button" id="vh-x">關閉</button></h3><ol>' +
    PAGE[1].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
    '<div class="fl">' + FLOW.map(function (f, i) { var me = (' ' + f[2] + ' ').indexOf(' ' + page + ' ') >= 0; return (i ? '<span class="ar">›</span>' : '') + '<div class="s' + (me ? ' me' : '') + '"><em>' + f[0] + '</em>' + f[1] + '</div>'; }).join('') + '</div></div>';
  var b = document.createElement('button'); b.id = 'vh-b'; b.type = 'button'; b.textContent = '？說明';
  function tog(on) { box.className = on ? 'on' : ''; }
  b.onclick = function () { tog(box.className !== 'on'); };
  box.onclick = function (e) { if (e.target === box || e.target.id === 'vh-x') tog(false); };
  function add() { document.body.appendChild(box); document.body.appendChild(b); }
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
