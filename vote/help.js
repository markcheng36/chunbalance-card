// 活動投票：每頁右上角「？說明」→ 這頁怎麼用＋整場流程總覽（標出這頁在哪幾步）
(function () {
  var page = (location.pathname.match(/\/vote\/([a-z]+)\.html$/) || [])[1] || 'index';
  var FLOW = [
    ['活動前', '建立場次、填表演組、主視覺', '馬克', '設定後台', 'admin'],
    ['活動前', '上傳報到名單（姓名、桌號、手機）', '馬克', '設定後台', 'admin'],
    ['活動前', '按「傳給主辦」，把主持人控制台傳給主持人', '馬克', '設定後台', 'admin'],
    ['活動前（可選）', '把投票頁丟到 LINE 群組，讓大家在家先報到', '主辦', '投票頁', 'index'],
    ['進場', '來賓掃入口 QR → 打名字 → 輸入手機末 3 碼完成報到', '來賓', '投票頁', 'index'],
    ['進場', '沒帶手機、換手機、名單外的人，由櫃台處理', '報到人員', '報到控制台', 'checkin'],
    ['表演前', '打開大螢幕，投影出來', '主持人', '主持人控制台 → 大螢幕', 'host screen'],
    ['表演結束', '按「開始投票」，來賓用手機投一票', '主持人＋來賓', '主持人控制台／投票頁', 'host index screen'],
    ['時間到', '按「截止投票」，就不能再投', '主持人', '主持人控制台', 'host'],
    ['揭曉', '按「公布結果」，大螢幕從最後一名開始揭曉', '主持人', '主持人控制台 → 大螢幕', 'host screen'],
    ['活動後', '下載投票紀錄（Excel），每一票都有', '馬克', '設定後台', 'admin']
  ];
  var PAGE = {
    admin: ['⚙️ 設定後台（馬克用）', ['代號空白＋chunbalance 密碼登入，可以看到所有場次、開新的投票。', '點進一場：最上面「這場的所有頁面」是全部網址＋入口 QR。', '「報到名單」貼上 Excel（姓名、桌號、手機），按「加入名單」。', '「標題與表演組」改完一定要按「儲存」。', '最下面「複製傳給主辦的訊息」貼到 LINE 給主持人。', '活動後按「下載投票紀錄」存 Excel。']],
    host: ['🎤 主持人控制台', ['用鈞衡舍給你的代號＋密碼登入。', '先按「打開大螢幕」，把那一頁投影出來。', '表演結束按「開始投票」，大螢幕會出現 QR。', '時間到按「截止投票」（要按兩次，避免按錯）。', '按「公布結果」，大螢幕就會揭曉，不用再做別的。']],
    checkin: ['🙋 報到控制台（櫃台用）', ['上方看已報到／還沒到／已投票人數。', '搜尋名字，點那個人：可以「產生專屬 QR」讓他掃，掃完自動打勾。', '換手機的人：點他 →「解除綁定」，再重新報到（票不會重複）。', '名單外的人：按「＋ 名單外的人」加進來。', '「顯示入口 QR」可以放在報到處讓大家自己掃。']],
    index: ['📱 投票頁（來賓用）', ['第一次打開：打自己名字的一部分 → 點自己 → 輸入手機末 3 碼，就報到好了。', '主持人宣布開始後，點喜歡的表演組，再按一次確認。', '每個人只有一票，投了不能改。', '換手機也沒關係：用新手機再找自己、輸入末 3 碼即可。']],
    screen: ['📺 大螢幕（投影用）', ['這頁只負責顯示，不用操作。', '按右上「全螢幕」讓畫面更大。', '開始投票後會顯示 QR 和即時總票數。', '主持人按「公布結果」後會自動揭曉。']]
  }[page];
  if (!PAGE) return;
  var css = document.createElement('style');
  css.textContent =
    '#vh-b{position:fixed;top:calc(10px + env(safe-area-inset-top));right:10px;z-index:80;font:800 13px/1 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;padding:8px 12px;border-radius:16px;background:rgba(255,255,255,.92);color:#5c0714;border:1px solid #e9d6b0;box-shadow:0 3px 12px rgba(0,0,0,.15)}' +
    (page === 'index' ? '.top{padding-top:52px!important}' : '') + (page === 'screen' ? '#vh-b{right:auto;left:10px;opacity:.45}#vh-b:hover{opacity:1}:fullscreen #vh-b{display:none}' : '') +
    '#vh,#vh *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}' +
    '#vh{position:fixed;inset:0;z-index:70;background:rgba(40,10,10,.45);display:none;align-items:flex-end;justify-content:center}' +
    '#vh.on{display:flex}' +
    '#vh .sh{background:#fffaf2;width:100%;max-width:560px;max-height:88vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom));color:#3a2a22;font:15px/1.6 -apple-system,"PingFang TC","Noto Sans TC",sans-serif}' +
    '#vh h3{font-size:17px;font-weight:900;color:#9d0f23;margin:4px 0 8px;display:flex;align-items:center}' +
    '#vh h3 button{margin-left:auto;font-size:15px;background:#f3e7d2;border:0;border-radius:12px;padding:6px 12px;color:#5c0714;font-weight:800}' +
    '#vh ol{margin:0 0 6px 20px;padding:0}#vh ol li{margin:4px 0}' +
    '#vh .fl{border-left:3px solid #e4d3b4;margin:6px 0 0 10px;padding-left:0}' +
    '#vh .s{position:relative;padding:6px 8px 6px 22px;margin:2px 0;border-radius:10px;font-size:14px;color:#8a7a6a}' +
    '#vh .s:before{content:"";position:absolute;left:-8px;top:12px;width:11px;height:11px;border-radius:50%;background:#e4d3b4;border:2px solid #fffaf2}' +
    '#vh .s b{display:block;font-size:12px;color:#a8977f}' +
    '#vh .s i{font-style:normal;font-size:12px;color:#7e9150;font-weight:700}' +
    '#vh .s.me{background:#fbeede;color:#3a2a22;font-weight:700}#vh .s.me:before{background:#c8172f}#vh .s.me b{color:#c8172f}' +
    '#vh .lg{font-size:12px;color:#8a7a6a;margin-top:10px}';
  document.head.appendChild(css);
  var box = document.createElement('div'); box.id = 'vh';
  box.innerHTML = '<div class="sh"><h3>' + PAGE[0] + '<button type="button" id="vh-x">關閉</button></h3><ol>' +
    PAGE[1].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
    '<h3 style="margin-top:14px">🗺 整場流程總覽</h3><div class="lg">紅色＝這一頁要做的步驟</div><div class="fl">' +
    FLOW.map(function (f) { var me = (' ' + f[4] + ' ').indexOf(' ' + page + ' ') >= 0; return '<div class="s' + (me ? ' me' : '') + '"><b>' + f[0] + '・' + f[2] + '</b>' + f[1] + '<br><i>用：' + f[3] + '</i></div>'; }).join('') +
    '</div></div>';
  var b = document.createElement('button'); b.id = 'vh-b'; b.type = 'button'; b.textContent = '？說明';
  function tog(on) { box.className = on ? 'on' : ''; }
  b.onclick = function () { tog(box.className !== 'on'); };
  box.onclick = function (e) { if (e.target === box || e.target.id === 'vh-x') tog(false); };
  function add() { document.body.appendChild(box); document.body.appendChild(b); }
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
})();
