// 「認識鈞衡舍 ChunBalance →」：頁面最下面一行小字，連到鈞衡舍官網。
// 用法：<script src="/site-link.js" defer></script>
//   data-mount="#某個元素"  放進指定的位置；不填：頁面有 <footer> 就放進 footer，沒有就放在頁面最下面
//   data-color="#5D5550"    字的顏色（不填就跟著頁面的字色、半透明）
// 規則（馬克 2027-01-01）：除了天地會客室和武醫，所有頁面都要能連到鈞衡舍官網。
(function () {
  var s = document.currentScript; if (!s) return;
  var color = s.getAttribute('data-color') || '';
  function put() {
    if (document.getElementById('cbSite')) return;
    var p = document.createElement('p'); p.id = 'cbSite';
    p.style.cssText = 'margin:18px auto 14px;padding:0 16px;text-align:center;font-size:13px;line-height:1.6;opacity:.75;' + (color ? 'color:' + color + ';' : '') + '-webkit-user-select:none;user-select:none;-webkit-touch-callout:none';
    var a = document.createElement('a'); a.href = 'https://chunbalance.com/'; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = '認識鈞衡舍 ChunBalance →';
    a.style.cssText = 'color:inherit;text-decoration:underline;text-underline-offset:3px;display:inline-block;min-height:36px;line-height:36px;touch-action:manipulation';
    p.appendChild(a);
    var m = s.getAttribute('data-mount'), box = (m && document.querySelector(m)) || document.querySelector('footer');
    (box || document.body).appendChild(p);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put); else put();
})();
