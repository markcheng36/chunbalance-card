// 「我也想要一個」入口（初稿）：頁面最下面一行小字，點了加「鈞衡舍」官方 LINE。
// 用法：<script src="/want.js" defer></script>
//   data-what="願望珠寶盒"   LINE 打開後預先帶的字裡的名稱（可不填）
//   data-prefix="鈞衡舍提供"  前面多一段字（其他老師的頁面用）
//   data-mount="#某個元素"    放進指定的位置；不填就放在頁面最下面
//   data-text="整句字"     換掉整句連結文字（例如抽牌頁：想設計自己的卡牌嗎？）
//   data-color="#5D5550"      字的顏色（不填就跟著頁面的字色、半透明）
(function () {
  var s = document.currentScript; if (!s) return;
  var what = s.getAttribute('data-what') || '', text = s.getAttribute('data-text') || '', prefix = s.getAttribute('data-prefix') || '', color = s.getAttribute('data-color') || '';
  var LINE = 'https://line.me/R/ti/p/@chunbalance';
  function put() {
    if (document.getElementById('cbWant')) return;
    var p = document.createElement('p'); p.id = 'cbWant';
    p.style.cssText = 'margin:28px auto 18px;padding:0 16px;text-align:center;font-size:13px;line-height:1.6;opacity:.72;' + (color ? 'color:' + color + ';' : '') + '-webkit-user-select:none;user-select:none;-webkit-touch-callout:none';
    if (prefix) {
      // 「鈞衡舍提供」裡的鈞衡舍連到官網（馬克 2027-01-01：天地會客室、武醫以外都要能到官網）
      var k = prefix.indexOf('鈞衡舍');
      if (k >= 0) {
        if (k) p.appendChild(document.createTextNode(prefix.slice(0, k)));
        var h = document.createElement('a'); h.href = 'https://chunbalance.com/'; h.target = '_blank'; h.rel = 'noopener'; h.textContent = '鈞衡舍';
        h.style.cssText = 'color:inherit;text-decoration:underline;text-underline-offset:3px;touch-action:manipulation';
        p.appendChild(h); p.appendChild(document.createTextNode(prefix.slice(k + 3) + '・'));
      } else p.appendChild(document.createTextNode(prefix + '・'));
    }
    var a = document.createElement('a'); a.href = LINE; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = text || '我也想要一個' + (what ? '「' + what + '」' : '') + ' → 加鈞衡舍 LINE';
    a.style.cssText = 'color:inherit;text-decoration:underline;text-underline-offset:3px;display:inline-block;min-height:36px;line-height:36px;touch-action:manipulation';
    p.appendChild(a);
    var m = s.getAttribute('data-mount'), box = m && document.querySelector(m);
    (box || document.body).appendChild(p);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put); else put();
})();
