// 密碼錯誤的阻擋訊息：全站共用。pwAlert('訊息') 跳出視窗，按「重新輸入」關掉並回到密碼欄。
(function () {
  if (window.pwAlert) return;
  var css = '#pwA{position:fixed;inset:0;z-index:99999;background:rgba(30,26,22,.55);display:flex;align-items:center;justify-content:center;padding:24px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}' +
    '#pwA .bx{background:#fff;border-radius:18px;max-width:340px;width:100%;padding:24px 22px 18px;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.25);font-family:-apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;animation:pwAs .35s}' +
    '#pwA .ic{width:54px;height:54px;border-radius:50%;background:#fbecec;color:#cf2030;font-size:28px;font-weight:900;display:flex;align-items:center;justify-content:center;margin:0 auto 10px}' +
    '#pwA b{display:block;font-size:19px;font-weight:900;color:#2e2a27}' +
    '#pwA p{font-size:14.5px;color:#6b6558;line-height:1.6;margin:8px 0 16px}' +
    '#pwA button{width:100%;height:48px;border:0;border-radius:12px;background:#cf2030;color:#fff;font-size:16px;font-weight:800;cursor:pointer}' +
    '@keyframes pwAs{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}';
  window.pwAlert = function (msg) {
    var old = document.getElementById('pwA'); if (old) old.remove();
    if (!document.getElementById('pwAcss')) { var s = document.createElement('style'); s.id = 'pwAcss'; s.textContent = css; document.head.appendChild(s); }
    var t = String(msg || '').trim();
    if (!t || /^(密碼錯誤|密碼不對)[。！!]?$/.test(t)) t = '請確認後再輸入一次。';
    var o = document.createElement('div'); o.id = 'pwA'; o.setAttribute('role', 'alertdialog');
    o.innerHTML = '<div class="bx"><div class="ic">!</div><b>' + (/代號/.test(t) ? '代號或密碼不對，無法進入' : '密碼錯誤，無法進入') + '</b><p></p><button type="button">重新輸入</button></div>';
    o.querySelector('p').textContent = t;
    function close() {
      o.remove();
      var pw = document.querySelector('input[type=password]');
      if (pw) { pw.value = ''; try { pw.focus(); } catch (e) {} }
    }
    o.querySelector('button').addEventListener('click', close);
    document.body.appendChild(o);
    try { o.querySelector('button').focus(); } catch (e) {}
  };
})();
