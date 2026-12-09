// 分會小幫手・個人版：共用小工具（GAINS 編輯、AI 代邀設定）
var API = 'https://script.google.com/macros/s/AKfycbx_56N9SIkSwHRssfQOkgi_HKcTvHjMyGyZckW91BqpF4kGoDAR80EMSjaD0eQZmH9sRA/exec';
var LINE_URL = 'https://line.me/R/ti/p/@chunbalance';
function $(id) { return document.getElementById(id); }
function esc(v) { return String(v == null ? '' : v).replace(/[<>&"]/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; }); }
function param(k) { return (new URLSearchParams(location.search).get(k) || '').toLowerCase(); }
function post(body) {
  return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
    .then(function (r) { return r.json(); }).catch(function () { return { ok: false, msg: '網路有問題，請再試一次' }; });
}
function get(q) {
  return fetch(API + '?' + q + '&t=' + Date.now()).then(function (r) { return r.json(); }).catch(function () { return { ok: false, msg: '網路有問題，請重新整理' }; });
}
function getPw(u) { try { return localStorage.getItem('me-pw-' + u) || ''; } catch (e) { return ''; } }
function setPw(u, p) { try { if (p) localStorage.setItem('me-pw-' + u, p); else localStorage.removeItem('me-pw-' + u); } catch (e) {} }
var _tt;
function toast(t) { var el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(_tt); _tt = setTimeout(function () { el.classList.remove('on'); }, 1800); }
function busy(b, on) { b.disabled = !!on; b.style.opacity = on ? .6 : 1; }
// 登入：同一支手機記住密碼；cb(member)
// act：可以直接帶要做的事（例如 gainsGet），登入＋讀資料一趟完成，cb 收到整個回應
function login(u, what, cb, act) {
  if (!u) { $('app').innerHTML = '<div class="empty">網址少了代號</div>'; return; }
  function ask(err) {
    $('app').innerHTML = '<div class="k">' + esc(u) + '</div><div class="h">' + esc(what) + '</div>' +
      '<div class="card"><label for="pw">密碼（鈞衡舍開通時給你的，這支手機會記住）</label><input id="pw" type="password" autocomplete="current-password">' +
      (err ? '<p class="warn">' + esc(err) + '</p>' : '') + '<button type="button" class="btn" id="go">進入</button>' +
      '<a class="btn line" href="' + LINE_URL + '" target="_blank" rel="noopener">忘記密碼？問官方 LINE「鈞衡舍」</a></div>';
    $('go').onclick = function () { try_($('pw').value.trim()); };
    $('pw').onkeydown = function (e) { if (e.key === 'Enter') $('go').click(); };
  }
  function try_(p) {
    if (!p) return ask('');
    $('app').innerHTML = '<div class="empty">讀取中…</div>';
    post({ act: act || 'login', u: u, pw: p }).then(function (r) {
      if (!r.ok && /密碼|代號/.test(r.msg || '')) { setPw(u, ''); return ask(r.msg); }
      if (!r.ok) { $('app').innerHTML = '<div class="empty">' + esc(r.msg) + '</div>'; return; }
      setPw(u, p); cb(act ? r : r.member);
    });
  }
  try_(getPw(u));
}
