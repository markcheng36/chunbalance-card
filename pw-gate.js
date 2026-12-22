// 主網頁的密碼關卡：要進需要密碼的子頁面前，先在主網頁輸入密碼，按「進入」就檢查，對了才打開子頁面。
// pwGate(main, { title, key, check(pw) → Promise<{ok, msg}>, open() })
//  key：這支手機記住密碼的位置（跟子頁面共用，子頁面打開就不用再問）
(function () {
  if (window.pwGate) return;
  var OK = {};   // 這次打開網頁已經確認過的密碼位置
  var css = '.pwg{max-width:420px;margin:0 auto;padding:40px 20px;text-align:center}' +
    '.pwg .ic{font-size:40px;margin-bottom:6px}.pwg .t{font-size:13px;color:#8a8275}.pwg .h2{font-size:24px;font-weight:900;margin:2px 0 18px}' +
    '.pwg input{width:100%;height:52px;border:1.5px solid #e2d9c8;border-radius:14px;padding:0 16px;font-size:17px;margin-bottom:12px;background:#fff;box-sizing:border-box}' +
    '.pwg button{width:100%;height:52px;border:0;border-radius:14px;background:#cf2030;color:#fff;font-size:17px;font-weight:900;cursor:pointer}' +
    '.pwg button:disabled{opacity:.6}.pwg p{font-size:13px;color:#8a8275;margin-top:12px;line-height:1.6}';
  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function set(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
  window.pwGate = function (main, o) {
    var id = o.id || o.key;
    if (OK[id]) return o.open();
    if (!document.getElementById('pwgcss')) { var s = document.createElement('style'); s.id = 'pwgcss'; s.textContent = css; document.head.appendChild(s); }
    main.dataset.src = '';
    function form() {
      main.innerHTML = '<div class="pg"><form class="pwg" autocomplete="on"><div class="ic">🔒</div><div class="t">' + o.title + '</div><div class="h2">請輸入密碼</div>' +
        '<input type="password" autocomplete="current-password" placeholder="密碼" enterkeyhint="go"><button type="submit">進入</button>' +
        '<p>同一支手機輸入一次就會記住</p></form></div>';
      var f = main.querySelector('form'), inp = f.querySelector('input'), b = f.querySelector('button');
      f.onsubmit = function (e) {
        e.preventDefault();
        var p = inp.value.trim(); if (!p) { inp.focus(); return; }
        b.disabled = true; b.textContent = '檢查中…';
        o.check(p).then(function (r) {
          b.disabled = false; b.textContent = '進入';
          if (r.ok) { set(o.key, p); OK[id] = 1; o.open(); return; }
          if (window.pwAlert) pwAlert(r.msg || '密碼錯誤');
        });
      };
    }
    var saved = get(o.key);
    if (!saved) return form();
    main.innerHTML = '<div class="pg"><div class="empty">檢查密碼中…</div></div>';
    o.check(saved).then(function (r) {
      if (r.ok) { OK[id] = 1; o.open(); }
      else { if (!r.net && !r.keep) set(o.key, ''); form(); }
    });
  };
})();
