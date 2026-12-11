// 每個工具頁右下角的「操作說明」小按鈕：連到對應的圖文說明（帶 ?c= 分會代號）
(function () {
  try { if (window.self !== window.top) return; } catch (e) { return; }   // 放在分會網站框框裡時不顯示（外框自己有）
  var path = location.pathname, MAP = [
    [/\/kpi\/leader\.html$/, 'leader.html'], [/\/kpi\/admin\.html$/, 'admin.html'], [/\/kpi\/draw\.html$/, 'draw.html'],
    [/\/kpi\/(index\.html|rank\.html)?$/, 'member.html'], [/\/invite-(bni|cross)\.html$/, 'invite.html'],
    [/\/card-maker\.html$/, 'ecard.html'], [/\/hub\/(index\.html)?$/, ''],
    [/\/me\/(index\.html)?$/, 'personal.html'], [/\/me\/gains-edit\.html$/, 'gains.html'], [/\/me\/invite\.html$/, 'aiinvite.html'], [/\/ai-invite\/edit\.html$/, 'aiinvite.html']
  ], g = null;
  for (var i = 0; i < MAP.length; i++) if (MAP[i][0].test(path)) { g = MAP[i][1]; break; }
  if (g === null) return;
  var m = location.search.match(/[?&]c=([a-z0-9-]{2,20})/i), q = m ? '?c=' + m[1].toLowerCase() : '';
  var mu = location.search.match(/[?&]u=([a-z0-9_-]{1,40})/i); if (mu && /\/(me|ai-invite)\//.test(path)) q = '?u=' + mu[1].toLowerCase();
  var dark = /\/kpi\/draw\.html$/.test(path), bottom = /\/kpi\//.test(path) ? 74 : 16;
  var a = document.createElement('a');
  a.href = '/guide/' + g + q; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '？說明';
  a.setAttribute('aria-label', '操作說明');
  a.style.cssText = 'position:fixed;right:12px;bottom:calc(' + bottom + 'px + env(safe-area-inset-bottom));z-index:50;' +
    'font:800 13px/1 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;padding:9px 12px;border-radius:18px;text-decoration:none;' +
    'box-shadow:0 4px 14px rgba(0,0,0,.15);-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;' +
    (dark ? 'background:rgba(255,255,255,.12);color:#ddd;border:1px solid rgba(255,255,255,.25)' : 'background:#fff;color:#4a4441;border:1px solid #e4dccd');
    if (/\/me\/(index\.html)?$/.test(path)) {   // 個人版首頁：依目前分頁換說明
    var pick = function () { var h = location.hash; a.href = '/guide/' + (/^#gains/.test(h) ? 'gains.html' : /^#invite/.test(h) ? 'aiinvite.html' : /^#card/.test(h) ? 'ecard.html' : 'personal.html') + q; };
    pick(); window.addEventListener('hashchange', pick);
  }
  (document.body ? Promise.resolve() : new Promise(function (r) { document.addEventListener('DOMContentLoaded', r); })).then(function () { document.body.appendChild(a); });
})();
