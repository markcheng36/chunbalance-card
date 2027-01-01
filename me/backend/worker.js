// 分會小幫手・個人版 後台（Cloudflare Workers + D1）
// 跟原本 Google Apps Script（Code_v5）一模一樣的網址參數和動作，只是快很多。
// 綁定：D1 資料庫，變數名稱 DB（資料表見 schema.sql）
//
// 讀取（GET，所有人）：
//   ?m=代號            會員公開資料（工具網站用）
//   ?u=代號&list=1     這位會員的 AI 代邀清單
//   ?u=代號&s=格       一個 AI 代邀頁
//   ?g=代號            GAINS 網頁內容
//   ?q=代號            「你有多認識我」測驗（題目＋顯示用的名字、配色、LINE）
//   ?k=情境 / 無參數    馬克原本的 6 個 AI 代邀（舊版）
//   ?card=名片代號&uid=LINE使用者  這張客戶名片綁定了誰（分享頁用：本人要先加鈞衡舍好友）
//   POST {act:'cardBind', c, code, uid, name}  客戶本人第一次打開綁定連結：密碼對到 card.json 的 ownerKey（sha256）才綁
// 寫入（POST，要密碼）：act = login / inviteSave / inviteDel / gainsGet / gainsSave / quizGet / quizSave / adminList / adminSave / adminDel
//   沒有 act ＝ 舊版 {key, k, d}（key＝chunbalance 的密碼）

const ADMIN = 'chunbalance';       // 會員管理：用這個代號的密碼
const BASES = ['date', 'body', 'bni', 'volunteer', 'market', 'one21'];
const CELL = 45000;

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const out = (o, cache) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache ? 'public, max-age=' + cache : 'no-store', ...CORS } });
const s_ = v => String(v == null ? '' : v).trim();
const now_ = () => new Date(Date.now() + 8 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);   // 台灣時間
const J = (t, d) => { try { return JSON.parse(t); } catch (e) { return d; } };

function mem(r) {
  return { u: r.u, name: r.name || '', nick: r.nick || '', title: r.title || '', pass: r.pass || '',
           plans: J(r.plans, []), cards: J(r.cards, []), limit: +r.lim || 3, until: r.until || '', note: r.note || '' };
}
const pub = m => ({ u: m.u, name: m.name, nick: m.nick, title: m.title, plans: m.plans, cards: m.cards, limit: m.limit, until: m.until });
async function member(db, u) { const r = await db.prepare('SELECT * FROM members WHERE u=?').bind(s_(u).toLowerCase()).first(); return r ? mem(r) : null; }
async function backup(db, what, old, t) {
  await db.batch([
    db.prepare('INSERT INTO backup(what,old,at) VALUES(?,?,?)').bind(what, old || '', t),
    db.prepare('DELETE FROM backup WHERE what=? AND id NOT IN (SELECT id FROM backup WHERE what=? ORDER BY id DESC LIMIT 10)').bind(what, what)
  ]);
}
async function adminAll(db) {
  const [ms, cnt] = await db.batch([
    db.prepare('SELECT * FROM members ORDER BY rowid'),
    db.prepare('SELECT u, COUNT(*) n FROM invites GROUP BY u')
  ]);
  const used = {}; cnt.results.forEach(r => { used[r.u] = r.n; });
  return ms.results.map(r => { const m = mem(r), o = pub(m); o.pass = m.pass; o.note = m.note; o.used = used[m.u] || 0; return o; });
}
async function gainsOf(db, u) {
  const r = await db.prepare('SELECT * FROM gains WHERE u=?').bind(u).first();
  if (!r) return { ok: true, data: null };
  const c = J(r.data, {});
  if (r.photo) c.photo_url = r.photo;
  if (r.logo) c.logo_url = r.logo;
  return { ok: true, data: c, at: r.at || '' };
}

// 「你有多認識我」測驗：題目放 quizzes，名字／配色／LINE 從 GAINS 拿
const QUIZ_WHO = ['name', 'nick', 'title_line', 'brand', 'chapter', 'line_url', 'color_main', 'color_accent'];
async function quizPublic(db, u) {
  const [m, q, g] = await Promise.all([member(db, u), db.prepare('SELECT data, at FROM quizzes WHERE u=?').bind(u).first(), db.prepare('SELECT data, logo FROM gains WHERE u=?').bind(u).first()]);
  if (!m) return { ok: false, msg: '找不到這個代號' };
  const gd = g ? J(g.data, {}) : {}, who = { name: m.name, nick: m.nick, title_line: m.title };
  QUIZ_WHO.forEach(k => { if (s_(gd[k])) who[k] = s_(gd[k]); });
  if (g && g.logo) who.logo_url = g.logo;
  const expired = !!(m.until && m.until.replace(/\//g, '-') < today_());
  return { ok: true, open: (m.plans.includes('quiz') || m.u === ADMIN) && !expired, gains: !!g && (m.plans.includes('gains') || m.u === ADMIN), who, quiz: q ? J(q.data, null) : null, at: q ? q.at : '' };
}

// ===== 客戶名片本人綁定 =====
const CARD_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
async function sha256hex(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function cardInfo(db, c, uid) {
  if (!CARD_RE.test(c)) return { ok: false, msg: '名片代號不對' };
  const r = await db.prepare('SELECT uid FROM card_owner WHERE c=?').bind(c).first();
  return { ok: true, bound: !!r, owner: !!(r && uid && r.uid === uid) };
}
async function cardBind(db, b) {
  const c = s_(b.c).toLowerCase(), code = s_(b.code), uid = s_(b.uid);
  if (!CARD_RE.test(c) || !code || !/^U[0-9a-f]{32}$/.test(uid)) return { ok: false, msg: '綁定資料不對' };
  const res = await fetch('https://chunbalance.com/clients/' + c + '/card.json', { cf: { cacheTtl: 60 } });
  const card = res.ok ? J(await res.text(), null) : null;
  if (!card || !card.ownerKey) return { ok: false, msg: '這張名片還沒開放綁定' };
  if (await sha256hex(code) !== String(card.ownerKey).toLowerCase()) return { ok: false, msg: '綁定碼不對' };
  const old = await db.prepare('SELECT uid FROM card_owner WHERE c=?').bind(c).first();
  if (old && old.uid !== uid) return { ok: false, msg: '這張名片已經綁定別的 LINE 帳號，請聯絡鈞衡舍' };
  await db.prepare('INSERT INTO card_owner(c,uid,name,at) VALUES(?,?,?,?) ON CONFLICT(c) DO UPDATE SET name=excluded.name, at=excluded.at').bind(c, uid, s_(b.name).slice(0, 60), now_()).run();
  return { ok: true };
}

async function doGet(db, p) {
  if (p.get('card')) return cardInfo(db, s_(p.get('card')).toLowerCase(), s_(p.get('uid')));
  if (p.get('m')) { const m = await member(db, p.get('m')); return m ? { ok: true, member: pub(m) } : { ok: false, msg: '找不到這個代號' }; }
  const u = s_(p.get('u')).toLowerCase();
  if (u && p.get('list')) {
    const [m, l] = await Promise.all([member(db, u), db.prepare('SELECT s,base,title,at FROM invites WHERE u=? ORDER BY CAST(s AS INTEGER)').bind(u).all()]);
    return { ok: true, limit: m ? m.limit : 0, list: l.results };
  }
  if (u && p.get('s')) {
    const h = await db.prepare('SELECT * FROM invites WHERE u=? AND s=?').bind(u, s_(p.get('s'))).first();
    return h ? { ok: true, base: h.base, title: h.title, data: J(h.d, null) } : { ok: false, msg: '找不到這個邀約' };
  }
  if (p.get('g')) return gainsOf(db, s_(p.get('g')).toLowerCase());
  if (p.get('q')) return quizPublic(db, s_(p.get('q')).toLowerCase());
  if (p.get('hub')) return hubInfo(db, s_(p.get('hub')).toLowerCase());
  if (p.get('action') === 'check' || p.get('action') === 'use') return inviteLicense(db, p.get('action'), s_(p.get('code')).toUpperCase(), s_(p.get('date')));
  const rows = (await db.prepare('SELECT k,d FROM legacy').all()).results, data = {};
  rows.forEach(r => { data[r.k] = J(r.d, {}); });
  const k = p.get('k') || '';
  return { ok: true, data: k ? (data[k] || null) : data };
}

// ===================================================================
// 分會管理：每個分會＝kpi_db 一筆；方案、到期日、備註放在 settings.meta
// ===================================================================
const CH_PLANS = ['promo', 'draw', 'kpi'];
const pass6 = () => String(100000 + Math.floor(Math.random() * 900000));
const today_ = () => now_().slice(0, 10).replace(/\//g, '-');
function metaOf(id, st) {
  const m = (st && st.meta) || {};
  const plans = Array.isArray(m.plans) ? m.plans.filter(x => CH_PLANS.includes(x)) : (id === 'daheng' ? CH_PLANS.slice() : []);
  return { plans, until: s_(m.until), note: s_(m.note), code: s_(m.code).toUpperCase(), left: m.left === '' || m.left == null ? '' : Math.max(0, +m.left || 0) };
}
const code6 = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)]; return c; };
// 一次性：把原本 Google 試算表「邀請函啟用碼」的資料搬過來（大恆 DHTYXJ 不限；大恩 DE8Z4Z 試用剩 2 次）
async function inviteMigrate(db) {
  const dh = await db.prepare("SELECT json_extract(data,'$.settings.meta.code') c FROM kpi_db WHERE id='daheng'").first();
  if (!dh || dh.c) return;
  await setMeta(db, 'daheng', m => { m.code = 'DHTYXJ'; });
  const hit = await db.prepare("SELECT id, json_extract(data,'$.settings.meta.code') c FROM kpi_db WHERE id='daen' OR json_extract(data,'$.settings.chapter')='大恩白金分會' ORDER BY id='daen' DESC").first();
  if (hit) { if (!hit.c) await setMeta(db, hit.id, m => { m.code = 'DE8Z4Z'; if (m.left === '' || m.left == null) m.left = 2; }); }
  else await chapterSave(db, { code: 'daen', name: '大恩白金分會', plans: [], until: '', note: '從邀請函試算表搬過來：試用 2 次', inviteCode: 'DE8Z4Z', inviteLeft: 2 }, true);
}
async function setMeta(db, id, fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await db.prepare('SELECT data, ver FROM kpi_db WHERE id=?').bind(id).first();
    if (!row) return false;
    const d = J(row.data, null); if (!d) return false;
    d.settings.meta = d.settings.meta || (id === 'daheng' ? { plans: CH_PLANS.slice() } : { plans: [] });
    fn(d.settings.meta);
    const res = await db.prepare('UPDATE kpi_db SET data=?, ver=ver+1 WHERE id=? AND ver=?').bind(JSON.stringify(d), id, row.ver).run();
    if (res.meta.changes) return true;
  }
  return false;
}
// 邀請函／宣傳單的啟用碼：分會有「宣傳」方案＝不限次數；沒有的話看「次數」（試用或次數包）
// 同一組啟用碼、同一個開會日期只扣一次
async function inviteLicense(db, action, code, date) {
  if (!code) return { ok: false, msg: '請輸入啟用碼' };
  await inviteMigrate(db);
  const row = await db.prepare("SELECT id, json_extract(data,'$.settings') st FROM kpi_db WHERE upper(json_extract(data,'$.settings.meta.code'))=?").bind(code).first();
  if (!row) return { ok: false, msg: '找不到這組啟用碼' };
  const st = J(row.st, {}) || {}, mt = metaOf(row.id, st), name = s_(st.chapter);
  const expires = mt.until ? mt.until.replace(/\//g, '-') : null, expired = !!(expires && expires < today_());
  const unlimited = mt.plans.includes('promo');
  const left = unlimited ? null : (mt.left === '' ? 0 : mt.left);
  date = date.replace(/\//g, '-');
  const used = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await db.prepare('SELECT 1 FROM invite_use WHERE code=? AND date=?').bind(code, date).first() : null;
  if (action === 'check') return { ok: true, chapter: name, unlimited, left, expires, expired, paid: !!used };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, msg: '請先選開會日期' };
  if (expired) return { ok: false, msg: '啟用碼已在 ' + expires + ' 到期' };
  if (used) return { ok: true, chapter: name, unlimited, left, expires, charged: false };
  if (!unlimited && !(left > 0)) return { ok: false, msg: '次數已用完，請聯絡鈞衡舍加購' };
  let nl = left;
  if (!unlimited) { nl = left - 1; await setMeta(db, row.id, m => { m.left = Math.max(0, (+m.left || 0) - 1); }); }
  await db.prepare('INSERT OR IGNORE INTO invite_use(code,date,chapter,at) VALUES(?,?,?,?)').bind(code, date, row.id, now_()).run();
  return { ok: true, chapter: name, unlimited, left: nl, expires, charged: true };
}
async function chapterList(db) {
  await inviteMigrate(db);
  const rows = (await db.prepare("SELECT id, json_extract(data,'$.settings') st, json_array_length(json_extract(data,'$.members')) n FROM kpi_db ORDER BY rowid").all()).results;
  return rows.map(r => { const st = J(r.st, {}) || {}; const mt = metaOf(r.id, st);
    return { code: r.id, name: s_(st.chapter), adminPass: s_(st.adminPass), leaderPass: s_(st.leaderPass), members: +r.n || 0, plans: mt.plans, until: mt.until, note: mt.note, inviteCode: mt.code, inviteLeft: mt.left }; });
}
async function hubInfo(db, code) {
  if (!/^[a-z0-9-]{2,20}$/.test(code)) return { ok: false, msg: '分會代號不對' };
  const r = await db.prepare("SELECT json_extract(data,'$.settings') st FROM kpi_db WHERE id=?").bind(code).first();
  if (!r) return { ok: false, msg: '找不到這個分會' };
  const st = J(r.st, {}) || {}, mt = metaOf(code, st);
  const expired = !!(mt.until && mt.until.replace(/\//g, '-') < today_());
  return { ok: true, code, name: s_(st.chapter), plans: expired ? [] : mt.plans, until: mt.until, expired };
}
async function chapterSave(db, x, isNew) {
  const code = s_(x.code).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,19}$/.test(code)) return { ok: false, msg: '代號只能用英文小寫、數字、-（2–20 字）' };
  if (!s_(x.name)) return { ok: false, msg: '請填分會名稱' };
  let ic = s_(x.inviteCode).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!ic) { const o = await db.prepare("SELECT json_extract(data,'$.settings.meta.code') c FROM kpi_db WHERE id=?").bind(code).first(); ic = s_(o && o.c) || code6(); }
  if (ic.length < 4) return { ok: false, msg: '啟用碼至少 4 個字' };
  const dup = await db.prepare("SELECT id FROM kpi_db WHERE upper(json_extract(data,'$.settings.meta.code'))=? AND id<>?").bind(ic, code).first();
  if (dup) return { ok: false, msg: '這組啟用碼已經給別的分會用了' };
  const meta = { plans: (x.plans || []).filter(p => CH_PLANS.includes(p)), until: s_(x.until), note: s_(x.note).slice(0, 300),
                 code: ic, left: x.inviteLeft === '' || x.inviteLeft == null ? '' : Math.max(0, +x.inviteLeft || 0) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await db.prepare('SELECT data, ver FROM kpi_db WHERE id=?').bind(code).first();
    if (isNew) {
      if (row) return { ok: false, msg: '這個代號已經有人用了' };
      const ap = s_(x.adminPass) || pass6();
      const d = { settings: { chapter: s_(x.name), adminPass: ap, leaderPass: pass6(), vicePass: '', meta,
                              rules: { refs: 10, oto: 10, gifts: 2, prize: '', items: KPI.DEF_ITEMS } },
                  groups: ['第 1 組', '第 2 組', '第 3 組'].map(n => ({ name: n, pass: pass6() })), members: [], meetings: [], uploads: [], bonus: [], draws: [] };
      await db.prepare('INSERT INTO kpi_db(id,data,ver) VALUES(?,?,1)').bind(code, JSON.stringify(d)).run();
      return { ok: true };
    }
    if (!row) return { ok: false, msg: '找不到這個分會' };
    const d = J(row.data, null); if (!d) return { ok: false, msg: '分會資料壞掉了' };
    d.settings.chapter = s_(x.name); d.settings.meta = meta;
    if (s_(x.adminPass)) d.settings.adminPass = s_(x.adminPass);
    const res = await db.prepare('UPDATE kpi_db SET data=?, ver=ver+1 WHERE id=? AND ver=?').bind(JSON.stringify(d), code, row.ver).run();
    if (res.meta.changes) return { ok: true };
  }
  return { ok: false, msg: '系統忙碌中，請再按一次' };
}

async function doPost(db, b) {
  const t = now_();
  if (!b.act) {                                    // 舊版 6 個情境
    const adm = await member(db, ADMIN);                 // 舊版 6 個情境：用馬克（chunbalance）的密碼
    if (!adm || !b.key || b.key !== adm.pass) return { ok: false, msg: '密碼不對' };
    if (!/^[a-z0-9]+$/.test(b.k || '')) return { ok: false, msg: '情境代號不對' };
    const json = JSON.stringify(b.d || {});
    if (json.length > CELL) return { ok: false, msg: '內容太長' };
    const old = await db.prepare('SELECT d FROM legacy WHERE k=?').bind(b.k).first();
    if (old) await backup(db, b.k, old.d, t);
    await db.prepare('INSERT INTO legacy(k,d,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET d=excluded.d, at=excluded.at').bind(b.k, json, t).run();
    return { ok: true, time: t };
  }
  if (b.act === 'cardBind') return cardBind(db, b);
  const m = await member(db, b.u);
  if (!m) return { ok: false, msg: '找不到這個代號' };
  if (!b.pw || s_(b.pw) !== m.pass) return { ok: false, msg: '密碼不對' };

  switch (b.act) {
    case 'login': return { ok: true, member: pub(m) };

    // ===== 會員管理（只有馬克）=====
    case 'adminList':
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      return { ok: true, list: await adminAll(db) };
    case 'adminSave': {
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      const x = b.member || {}, code = s_(x.u).toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(code)) return { ok: false, msg: '代號只能用英文小寫、數字、-（2–30 字）' };
      if (!s_(x.name)) return { ok: false, msg: '請填名字' };
      if (!s_(x.pass)) return { ok: false, msg: '請設密碼' };
      const had = await db.prepare('SELECT u FROM members WHERE u=?').bind(code).first();
      if (b.isNew && had) return { ok: false, msg: '這個代號已經有人用了' };
      const plans = (x.plans || []).map(s_).filter(Boolean);
      const cards = (x.cards || []).filter(c => s_(c.slug)).map(c => ({ slug: s_(c.slug).toLowerCase(), label: s_(c.label) || s_(c.slug) }));
      await db.prepare(`INSERT INTO members(u,name,nick,title,pass,plans,cards,lim,until,note) VALUES(?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(u) DO UPDATE SET name=excluded.name,nick=excluded.nick,title=excluded.title,pass=excluded.pass,plans=excluded.plans,cards=excluded.cards,lim=excluded.lim,until=excluded.until,note=excluded.note`)
        .bind(code, s_(x.name), s_(x.nick), s_(x.title), s_(x.pass), JSON.stringify(plans), JSON.stringify(cards), +x.limit || 3, s_(x.until), s_(x.note)).run();
      return { ok: true, time: t, list: await adminAll(db) };
    }
    case 'adminDel': {
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      const dc = s_(b.code).toLowerCase();
      if (dc === ADMIN) return { ok: false, msg: '不能刪自己' };
      const row = await db.prepare('SELECT * FROM members WHERE u=?').bind(dc).first();
      if (!row) return { ok: false, msg: '找不到這位' };
      await backup(db, '會員（刪除）', JSON.stringify(row), t);
      await db.prepare('DELETE FROM members WHERE u=?').bind(dc).run();
      return { ok: true, list: await adminAll(db) };
    }

    // ===== 分會管理（只有馬克）=====
    case 'chList':
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      return { ok: true, list: await chapterList(db) };
    case 'chSave': {
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      const r = await chapterSave(db, b.ch || {}, !!b.isNew);
      if (!r.ok) return r;
      return { ok: true, time: t, list: await chapterList(db) };
    }
    case 'chDel': {
      if (m.u !== ADMIN) return { ok: false, msg: '只有管理者可以用' };
      const dc = s_(b.code).toLowerCase();
      if (dc === 'daheng') return { ok: false, msg: '大恆不能刪' };
      const row = await db.prepare('SELECT data FROM kpi_db WHERE id=?').bind(dc).first();
      if (!row) return { ok: false, msg: '找不到這個分會' };
      await backup(db, '分會（刪除）' + dc, row.data, t);
      await db.batch([db.prepare('DELETE FROM kpi_db WHERE id=?').bind(dc), db.prepare('DELETE FROM kpi_img WHERE meeting LIKE ?').bind(dc + ':%')]);
      return { ok: true, list: await chapterList(db) };
    }

    // ===== AI 代邀 =====
    case 'inviteSave': {
      if (m.plans.indexOf('invite') < 0) return { ok: false, msg: '還沒開通 AI 代邀' };
      if (BASES.indexOf(b.base) < 0) return { ok: false, msg: '情境不對' };
      const js = JSON.stringify(b.d || {});
      if (js.length > CELL) return { ok: false, msg: '內容太長' };
      const list = (await db.prepare('SELECT s,title,d FROM invites WHERE u=?').bind(m.u).all()).results;
      const hit = b.s ? list.find(y => y.s === s_(b.s)) : null;
      if (!hit) {
        if (list.length >= m.limit) return { ok: false, msg: '已經用了 ' + m.limit + ' 個，要再加請聯繫鈞衡舍' };
        let n = 1; while (list.some(y => y.s === String(n))) n++;
        await db.prepare('INSERT INTO invites(u,s,base,title,d,at) VALUES(?,?,?,?,?,?)').bind(m.u, String(n), b.base, s_(b.title).slice(0, 30), js, t).run();
        return { ok: true, s: String(n), time: t };
      }
      await backup(db, m.u + '/' + hit.s, hit.d, t);
      await db.prepare('UPDATE invites SET base=?, title=?, d=?, at=? WHERE u=? AND s=?').bind(b.base, s_(b.title || hit.title).slice(0, 30), js, t, m.u, hit.s).run();
      return { ok: true, s: hit.s, time: t };
    }
    case 'inviteDel': {
      const h = await db.prepare('SELECT d FROM invites WHERE u=? AND s=?').bind(m.u, s_(b.s)).first();
      if (!h) return { ok: false, msg: '找不到這個邀約' };
      await backup(db, m.u + '/' + s_(b.s) + '（刪除）', h.d, t);
      await db.prepare('DELETE FROM invites WHERE u=? AND s=?').bind(m.u, s_(b.s)).run();
      return { ok: true };
    }

    // ===== 你有多認識我（測驗）=====
    case 'quizGet': {
      const [q, g] = await Promise.all([db.prepare('SELECT data, at FROM quizzes WHERE u=?').bind(m.u).first(), db.prepare('SELECT data FROM gains WHERE u=?').bind(m.u).first()]);
      return { ok: true, member: pub(m), quiz: q ? J(q.data, null) : null, at: q ? q.at : '', gains: g ? J(g.data, {}) : null };
    }
    case 'quizSave': {
      if (m.plans.indexOf('quiz') < 0 && m.u !== ADMIN) return { ok: false, msg: '還沒開通「認識我」測驗' };
      const d = b.data || {};
      if (!Array.isArray(d.qs)) return { ok: false, msg: '題目格式不對' };
      const qj = JSON.stringify(d);
      if (qj.length > CELL) return { ok: false, msg: '題目太多或太長，請刪減一些' };
      const old = await db.prepare('SELECT data FROM quizzes WHERE u=?').bind(m.u).first();
      if (old) await backup(db, m.u + '/測驗', old.data, t);
      await db.prepare('INSERT INTO quizzes(u,data,at) VALUES(?,?,?) ON CONFLICT(u) DO UPDATE SET data=excluded.data, at=excluded.at').bind(m.u, qj, t).run();
      return { ok: true, time: t };
    }

    // ===== GAINS =====
    case 'gainsGet': {
      const r = await gainsOf(db, m.u);
      if (r.data) { r.data.photo_url = r.data.photo_url || ''; r.data.logo_url = r.data.logo_url || ''; }
      return r;
    }
    case 'gainsSave': {
      if (m.plans.indexOf('gains') < 0) return { ok: false, msg: '還沒開通 GAINS 網頁' };
      const c = b.data || {}, photo = String(c.photo_url || ''), logo = String(c.logo_url || '');
      delete c.photo_url; delete c.logo_url;
      const gj = JSON.stringify(c);
      if (gj.length > CELL) return { ok: false, msg: '內容太長，請刪減一些' };
      if (photo.length > CELL * 4) return { ok: false, msg: '照片太大' };
      if (logo.length > CELL * 2) return { ok: false, msg: 'Logo 太大' };
      const old = await db.prepare('SELECT data FROM gains WHERE u=?').bind(m.u).first();
      if (old) await backup(db, m.u + '/GAINS', old.data, t);
      await db.prepare('INSERT INTO gains(u,data,photo,logo,at) VALUES(?,?,?,?,?) ON CONFLICT(u) DO UPDATE SET data=excluded.data, photo=excluded.photo, logo=excluded.logo, at=excluded.at')
        .bind(m.u, gj, photo, logo, t).run();
      return { ok: true, time: t };
    }
  }
  return { ok: false, msg: '不認得的動作' };
}

// ===================================================================
// 大恆分會 KPI＋例會競賽＋抽獎（網址 /kpi；原本 Google Apps Script「大恆KPI系統」）
// 整個分會的資料放成一筆 JSON（kpi_db），邏輯用和網頁同一份的 KPI 核心（kpi/core.js）
// 截圖放 kpi_img；還沒搬過來的舊截圖，第一次有人看時從舊的 Google 後台拿一次存起來
// ===================================================================
const KPI_OLD = 'https://script.google.com/macros/s/AKfycby26qMP-vzufsohbZF1F2v_uuBifWNyKuRmjSMoLcwspytD-2PPzE0G-LzHAfcVFgHE9A/exec';
const KPI_READONLY = { init: 1, login: 1, my: 1, rank: 1, pool: 1, leader: 1, img: 1 };
const taipeiNow = () => new Date(Date.now() + 8 * 3600e3);   // Worker 用 UTC；核心用 getHours() 等，所以先加 8 小時
// 分會代號：網址或資料裡的 c，沒帶就是大恆。截圖的 meeting 欄位：大恆照舊，其他分會加「代號:」在前面
const chapterOf = req => { const c = String(req.c || 'daheng').toLowerCase(); return /^[a-z0-9-]{2,20}$/.test(c) ? c : ''; };
const imgKey = (chapter, meeting) => chapter === 'daheng' ? String(meeting || '') : chapter + ':' + String(meeting || '');
async function kpiRun(db, req) {
  const chapter = chapterOf(req);
  if (!chapter) return { ok: false, error: '分會代號不對' };
  let preImg = null;
  if (req.a === 'img') {
    const r0 = await db.prepare('SELECT data FROM kpi_img WHERE meeting=? AND name=?').bind(imgKey(chapter, req.meeting), String(req.name || '')).first();
    preImg = r0 ? r0.data : null;
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await db.prepare('SELECT data, ver FROM kpi_db WHERE id=?').bind(chapter).first();
    if (!row) return { ok: false, error: '找不到這個分會，請確認網址' };
    const data = J(row.data, null);
    if (!data) return { ok: false, error: '分會資料壞掉了' };
    const queue = [];
    let wantOld = false;
    const FX = {
      saveImage: r => { queue.push(['save', String(r.meeting), String(r.name), String(r.thumb || '')]); },
      renameImage: (from, to) => { queue.push(['rename', from, to]); },
      loadImage: () => { if (preImg == null) { wantOld = true; return ''; } return preImg; }
    };
    const r = KPI.handle(data, req, taipeiNow(), FX);
    if (r.dirty) {
      const res = await db.prepare('UPDATE kpi_db SET data=?, ver=ver+1 WHERE id=? AND ver=?').bind(JSON.stringify(data), chapter, row.ver).run();
      if (!res.meta.changes) continue;                     // 同時有人改，重來一次
    }
    const stamp = now_().slice(0, 16), stmts = [];
    queue.forEach(q => {
      if (q[0] === 'save' && q[3] && q[3].length <= 400000) stmts.push(db.prepare('INSERT INTO kpi_img(meeting,name,at,data) VALUES(?,?,?,?) ON CONFLICT(meeting,name) DO UPDATE SET at=excluded.at, data=excluded.data').bind(imgKey(chapter, q[1]), q[2], stamp, q[3]));
      if (q[0] === 'rename') stmts.push(chapter === 'daheng'
        ? db.prepare("UPDATE kpi_img SET name=? WHERE name=? AND meeting NOT LIKE '%:%'").bind(q[2], q[1])
        : db.prepare('UPDATE kpi_img SET name=? WHERE name=? AND meeting LIKE ?').bind(q[2], q[1], chapter + ':%'));
    });
    if (stmts.length) await db.batch(stmts);
    if (wantOld && chapter === 'daheng' && r.res && r.res.ok) {                    // 舊截圖：去舊後台拿一次
      try {
        const o = await (await fetch(KPI_OLD, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) })).json();
        if (o && o.ok && o.image) {
          r.res.image = o.image;
          await db.prepare('INSERT OR REPLACE INTO kpi_img(meeting,name,at,data) VALUES(?,?,?,?)').bind(String(req.meeting), String(req.name), stamp, o.image).run();
        }
      } catch (e) {}
    }
    return r.res;
  }
  return { ok: false, error: '系統忙碌中，請再按一次' };
}

// @@KPI_CORE@@

// ===================================================================
// 鈞衡舍預約系統（網址 /book；原本 Google Apps Script「鈞衡舍預約系統」v18）
// 原本的程式（book.gs）一行不改，下面做一個「假的試算表」給它用：
// 資料放成一筆 JSON（book_db：每個分頁一個二維陣列），跑完有改才寫回
// ===================================================================
function md5Bytes(str) {
  const b = new TextEncoder().encode(str), n = b.length, words = new Uint32Array((((n + 8) >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= b[i] << ((i % 4) * 8);
  words[n >> 2] |= 0x80 << ((n % 4) * 8); words[words.length - 2] = n * 8;
  const K = [], S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < words.length; o += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + words[o + g]) >>> 0; A = D; D = C; C = B;
      const sh = S[(i >> 4) * 4 + (i % 4)]; B = (B + ((F << sh) | (F >>> (32 - sh)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = []; [a0, b0, c0, d0].forEach(w => { for (let i = 0; i < 4; i++) out.push((w >>> (i * 8)) & 255); });
  return out;
}
function makeSheetShim(store) {
  // store.sheets = { 分頁名: [[標題…], [列…], …] }；store.dirty = 有沒有改
  const S = store.sheets;
  const cell = v => v == null ? '' : String(v);
  function sheetObj(name) {
    const rows = () => S[name];
    const sh = {
      getName: () => name,
      getLastRow: () => { const r = rows(); for (let i = r.length - 1; i >= 0; i--) if (r[i].some(x => String(x) !== '')) return i + 1; return 0; },
      getMaxRows: () => Math.max(1000, rows().length),
      getMaxColumns: () => 26,
      setFrozenRows: () => sh,
      deleteRow: r => { rows().splice(r - 1, 1); store.dirty = true; },
      getRange: (r, c, nr, nc) => {
        if (typeof r === 'string') { r = 1; c = 1; nr = rows().length || 1; nc = 26; }
        nr = nr || 1; nc = nc || 1;
        const rg = {
          getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = rows()[r - 1 + i] || []; const o = []; for (let j = 0; j < nc; j++) o.push(cell(row[c - 1 + j])); out.push(o); } return out; },
          setValues: vals => {
            for (let i = 0; i < nr; i++) {
              while (rows().length < r + i) rows().push([]);
              const row = rows()[r - 1 + i];
              for (let j = 0; j < nc; j++) { while (row.length < c + j) row.push(''); row[c - 1 + j] = cell(vals[i] && vals[i][j]); }
            }
            store.dirty = true; return rg;
          },
          setValue: v => rg.setValues([[v]]),
          clearContent: () => { const blank = []; for (let i = 0; i < nr; i++) blank.push(new Array(nc).fill('')); return rg.setValues(blank); },
          setNumberFormat: () => rg, setFontWeight: () => rg
        };
        rg.getDisplayValues = rg.getValues;
        return rg;
      }
    };
    return sh;
  }
  const ss = {
    getSheetByName: n => S[n] ? sheetObj(n) : null,
    insertSheet: n => { S[n] = S[n] || []; store.dirty = true; return sheetObj(n); },
    deleteSheet: sh => { delete S[sh.getName()]; store.dirty = true; },
    getSheets: () => Object.keys(S).map(sheetObj)
  };
  const pad = n => (n < 10 ? '0' : '') + n;
  const Utilities = {
    formatDate: (d, tz, pat) => {
      const t = new Date(new Date(d).getTime() + 8 * 3600e3);   // 台北
      const m = { yyyy: t.getUTCFullYear(), MM: pad(t.getUTCMonth() + 1), dd: pad(t.getUTCDate()), HH: pad(t.getUTCHours()), mm: pad(t.getUTCMinutes()), ss: pad(t.getUTCSeconds()), u: ((t.getUTCDay() + 6) % 7) + 1 };
      return String(pat).replace(/yyyy|MM|dd|HH|mm|ss|u/g, k => m[k]);
    },
    computeDigest: (alg, str) => md5Bytes(str),
    base64Encode: bytes => btoa(String.fromCharCode.apply(null, bytes.map(x => x & 255))),
    DigestAlgorithm: { MD5: 'MD5' }, Charset: { UTF_8: 'UTF-8' }
  };
  const ContentService = {
    MimeType: { JSON: 'application/json; charset=utf-8', TEXT: 'text/plain; charset=utf-8', ICAL: 'text/calendar; charset=utf-8' },
    createTextOutput: text => { const o = { text: String(text), mime: 'text/plain; charset=utf-8' }; o.setMimeType = m => { o.mime = m; return o; }; return o; }
  };
  return { SpreadsheetApp: { getActive: () => ss }, Utilities, ContentService,
           LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
           Logger: { log() {} } };
}
function bookApp(store) {
  const { SpreadsheetApp, Utilities, ContentService, LockService, Logger } = makeSheetShim(store);
  // @@BOOK_GS@@
  return { doGet, doPost };
}
async function bookFetch(db, req) {
  const url = new URL(req.url), parameter = Object.fromEntries(url.searchParams);
  const body = req.method === 'POST' ? await req.text() : '';
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await db.prepare('SELECT data, ver FROM book_db WHERE id=?').bind('main').first();
    const store = { sheets: row ? J(row.data, {}) : {}, dirty: false };
    const app = bookApp(store);
    const o = req.method === 'POST' ? app.doPost({ parameter, postData: { contents: body } }) : app.doGet({ parameter });
    if (store.dirty) {
      const data = JSON.stringify(store.sheets);
      const res = row
        ? await db.prepare('UPDATE book_db SET data=?, ver=ver+1 WHERE id=? AND ver=?').bind(data, 'main', row.ver).run()
        : await db.prepare('INSERT OR IGNORE INTO book_db(id,data,ver) VALUES(?,?,1)').bind('main', data).run();
      if (!res.meta.changes) continue;
    }
    return new Response(o.text, { headers: { 'Content-Type': o.mime, 'Cache-Control': 'no-store', ...CORS } });
  }
  return out({ ok: false, msg: '系統忙碌中，請再按一次' });
}

// ===================================================================
// 活動投票（/vote）：春酒表演票選等。一支手機一票，主持人控制開始／截止／公布
//   GET  ?a=poll&p=代號[&v=手機碼]   投票頁、大螢幕讀狀態（公布後才有票數）
//   POST {a:'vote', p, v, pick, name}
//   POST {a:'admin', p, pw, op:get|save|state|reveal|reset}   主持人（這場的密碼或 chunbalance 密碼）
//   POST {a:'list'|'create'|'del', pw}                          只有馬克（chunbalance 密碼）
// 名單模式（roster）：後台上傳名單 → 報到頁點名字產生專屬 QR → 來賓手機掃碼 {a:'bind', p, t, v} 綁定
//   之後這支手機只能用這個人的名字投票，票算在人身上（voter = 'p:'+名單編號），換手機也不能再投
// ===================================================================
const V_STATES = ['wait', 'open', 'closed'];
const V_FIELDS = ['kind', 'company', 'biz', 'email', 'diet', 'note'];   // 報名表可選欄位：身分、公司、專業別、Email、飲食、備註
const V_FLAGS = { green: '綠燈會員', gold: '金質獎章', dg: '董顧大使' };   // 抽獎資格名單（另外匯入），存在 vote_info.data
function vTixRule(x) { const o = {}; [['base', 1], ['green', 1], ['gold', 1], ['dg', 1]].forEach(([k, d]) => { const n = parseInt(x && x[k], 10); o[k] = isNaN(n) ? d : Math.max(0, Math.min(20, n)); }); return o; }
function vTix(P, info) {   // 抽獎券：每人基本張數＋每個資格各加幾張（張數在設定頁改）
  const r = P.d.tix, parts = [['報到', r.base]]; Object.keys(V_FLAGS).forEach(k => { if (info && info[k] && r[k]) parts.push([V_FLAGS[k], r[k]]); });
  return { n: parts.reduce((m, x) => m + x[1], 0), parts };
}
const vGuest = info => !!(info && /來賓/.test(info.kind || ''));
const vNm = x => s_(x).replace(/\s+/g, '');
const vGrp = x => s_(x).replace(/\s+|分會$/g, '');
const vGrpEq = (a, b) => { a = vGrp(a); b = vGrp(b); return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a)); };
function vInfoEv(x) {   // 報名頁的活動資訊：時間、地點、地址、費用、報名截止、說明
  const o = {}; [['time', 40], ['place', 60], ['addr', 100], ['fee', 60], ['until', 40], ['info', 600]].forEach(([k, n]) => { const v = s_(x && x[k]).trim().slice(0, n); if (v) o[k] = v; });
  return o;
}
function vInfo(x, fields) {
  const o = {}; (fields || V_FIELDS).forEach(k => { const v = s_(x && x[k]).replace(/[\r\n\t]+/g, ' ').trim().slice(0, k === 'note' ? 200 : 60); if (v) o[k] = v; });
  return o;
}
const vid_ = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; for (let i = 0; i < 6; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };
function vClean(d) {
  const o = d || {};
  const opts = (Array.isArray(o.options) ? o.options : []).slice(0, 40).map((x, i) => ({
    id: s_(x.id).slice(0, 12) || ('o' + (i + 1)), name: s_(x.name).slice(0, 40), note: s_(x.note).slice(0, 80) })).filter(x => x.name);
  const ids = {}; opts.forEach((x, i) => { if (ids[x.id]) x.id = 'o' + (i + 1) + vid_().slice(0, 3); ids[x.id] = 1; });
  return { title: s_(o.title).slice(0, 40) || '最佳表演票選', sub: s_(o.sub).slice(0, 60), options: opts,
           needName: o.needName === undefined ? true : !!o.needName, date: s_(o.date).slice(0, 10), state: V_STATES.includes(o.state) ? o.state : 'wait', reveal: !!o.reveal, note: s_(o.note).slice(0, 200), roster: !!o.roster, img: s_(o.img).slice(0, 20), org: s_(o.org).slice(0, 60), hero: s_(o.hero).slice(0, 12), slogan: s_(o.slogan).slice(0, 16),
           selfCheck: o.selfCheck === undefined ? true : !!o.selfCheck, verify: ['name', 'tel', 'grp', 'none'].includes(o.verify) ? o.verify : 'name', tix: vTixRule(o.tix), votes: Math.max(1, Math.min(20, parseInt(o.votes, 10) || 1)),
           ev: vInfoEv(o.ev), signup: !!o.signup, fields: Array.isArray(o.fields) ? V_FIELDS.filter(k => o.fields.includes(k)) : V_FIELDS.slice(), groups: (Array.isArray(o.groups) ? o.groups : []).map(x => s_(x).slice(0, 20)).filter(x => x).slice(0, 60) };
}
async function vPoll(db, id) { const r = await db.prepare('SELECT * FROM vote_poll WHERE id=?').bind(s_(id).toLowerCase()).first(); return r ? { id: r.id, pass: r.pass, at: r.at, d: vClean(J(r.data, {})) } : null; }
async function vCounts(db, id) {
  const r = await db.prepare('SELECT pick, COUNT(*) n FROM vote_ballot WHERE poll=? GROUP BY pick').bind(id).all();
  const c = {}; let total = 0; r.results.forEach(x => { c[x.pick] = x.n; total += x.n; }); return { counts: c, total };
}
async function vMaster(db, pw) { const m = await member(db, ADMIN); return !!(m && pw && s_(pw) === m.pass); }
async function vSave(db, P) { await db.prepare('UPDATE vote_poll SET data=?, at=? WHERE id=?').bind(JSON.stringify(P.d), now_(), P.id).run(); }
const vPerson = (db, poll, v) => db.prepare('SELECT * FROM vote_people WHERE poll=? AND voter=?').bind(poll, v).first();
const tok_ = () => vid_() + vid_();
async function vPeople(db, poll, P) {
  const r = (await db.prepare("SELECT p.pid, p.name, p.grp, p.tel, p.at, p.voter, p.how, p.fail, b.pick, b.at vat, (SELECT group_concat(pick) FROM vote_ballot x WHERE x.poll=p.poll AND x.voter LIKE 'p:'||p.pid||'#%') more, i.data info, q.at arr FROM vote_people p LEFT JOIN vote_ballot b ON b.poll=p.poll AND b.voter='p:'||p.pid LEFT JOIN vote_info i ON i.poll=p.poll AND i.pid=p.pid LEFT JOIN vote_qr q ON q.poll=p.poll AND q.pid=p.pid WHERE p.poll=? ORDER BY CAST(p.pid AS INTEGER)").bind(poll).all()).results;
  if (!P) P = await vPoll(db, poll);
  return r.map(x => { const info = J(x.info, {}) || {}; return { pid: x.pid, name: x.name, grp: x.grp || '', tel: x.tel || '', at: x.voter ? (x.at || '') : '', bound: !!x.voter, how: x.voter ? (x.how || '') : '', fail: x.fail || 0, pick: x.pick || '', picks: x.pick ? [x.pick].concat(x.more ? String(x.more).split(',') : []) : [], vat: x.vat || '', info, guest: vGuest(info), tix: P ? vTix(P, info).n : 0, arr: x.arr || '' }; });
}
async function vQr(db, P, pid) {   // 專屬 QR：報到後產生，櫃台掃了就記「到場」
  let q = await db.prepare('SELECT code, at FROM vote_qr WHERE poll=? AND pid=?').bind(P.id, pid).first();
  if (!q) { q = { code: tok_() + vid_(), at: '' }; await db.prepare('INSERT OR IGNORE INTO vote_qr(poll,pid,code,at) VALUES(?,?,?,?)').bind(P.id, pid, q.code, '').run(); q = await db.prepare('SELECT code, at FROM vote_qr WHERE poll=? AND pid=?').bind(P.id, pid).first(); }
  return q;
}
async function vMe(db, P, who) {   // 報到後回給手機：名字、分會、幾張抽獎券、專屬 QR、到場了沒
  const r = await db.prepare('SELECT data FROM vote_info WHERE poll=? AND pid=?').bind(P.id, who.pid).first(); const info = J(r && r.data, {}) || {};
  const q = await vQr(db, P, who.pid);
  return { name: who.name, grp: who.grp || '', guest: vGuest(info), table: info.table || '', tix: vTix(P, info), qr: q.code, arrived: q.at || '' };
}
async function voteRun(db, b) {
  const a = b.a;
  if (a === 'poll') {
    const P = await vPoll(db, b.p); if (!P) return { ok: false, msg: '找不到這場投票，請確認網址' };
    const { counts, total } = await vCounts(db, P.id);
    const o = { ok: true, id: P.id, title: P.d.title, sub: P.d.sub, options: P.d.options, needName: P.d.needName, state: P.d.state, reveal: P.d.reveal, total };
    if (P.d.reveal) o.counts = counts;
    o.img = P.d.img; o.org = P.d.org; o.hero = P.d.hero; o.slogan = P.d.slogan; o.date = P.d.date; o.roster = P.d.roster; o.selfCheck = P.d.selfCheck; o.verify = P.d.verify; o.signup = P.d.signup; o.groups = P.d.groups; o.fields = P.d.fields; o.ev = P.d.ev; o.votes = P.d.votes;
    if (P.d.roster && P.d.verify === 'name') o.grps = P.d.groups.length ? P.d.groups : (await db.prepare("SELECT DISTINCT grp FROM vote_people WHERE poll=? AND grp<>'' ORDER BY grp").bind(P.id).all()).results.map(x => x.grp).slice(0, 60);
    if (b.v) {
      let key = s_(b.v).slice(0, 40);
      if (P.d.roster) { const me = await vPerson(db, P.id, key); o.me = me ? await vMe(db, P, me) : null; key = me ? 'p:' + me.pid : ''; }
      const ms = key ? (await db.prepare("SELECT pick FROM vote_ballot WHERE poll=? AND (voter=? OR voter LIKE ?) ORDER BY voter").bind(P.id, key, key + '#%').all()).results.map(x => x.pick) : [];
      o.mine = ms[0] || ''; o.mines = ms;
    }
    return o;
  }
  if (a === 'img') {                                                     // 主視覺圖（海報）
    const r = await db.prepare('SELECT data FROM vote_img WHERE poll=?').bind(s_(b.p).toLowerCase()).first();
    return { ok: !!r, data: r ? r.data : '' };
  }
  if (a === 'find') {                                                    // 自助報到：打幾個字找名字（不回傳手機號碼）
    const P = await vPoll(db, b.p); if (!P || !P.d.roster) return { ok: false, msg: '找不到這場投票' };
    const q = s_(b.q).replace(/[%_]/g, '').slice(0, 10); if (!q) return { ok: true, list: [] };
    const r = (await db.prepare("SELECT pid, name, grp, voter FROM vote_people WHERE poll=? AND (name LIKE ? OR grp=?) ORDER BY CAST(pid AS INTEGER) LIMIT 12").bind(P.id, '%' + q + '%', q).all()).results;
    return { ok: true, list: r.map(x => ({ pid: x.pid, name: x.name, grp: x.grp || '', bound: !!x.voter })) };
  }
  if (a === 'who') {                                                     // 自助報到（分會＋姓名）：會員打分會＋全名、來賓只打全名，完全相同才找得到
    const P = await vPoll(db, b.p); if (!P || !P.d.roster) return { ok: false, msg: '找不到這場投票' };
    const name = vNm(b.name).slice(0, 20), guest = b.kind === 'g'; if (!name) return { ok: false, msg: '請輸入你的全名' };
    if (!guest && !s_(b.grp)) return { ok: false, msg: '請先選你的分會' };
    const r = (await db.prepare("SELECT p.pid, p.name, p.grp, p.voter, i.data info FROM vote_people p LEFT JOIN vote_info i ON i.poll=p.poll AND i.pid=p.pid WHERE p.poll=? AND REPLACE(p.name,' ','')=? LIMIT 20").bind(P.id, name).all()).results;
    const list = r.filter(x => guest ? vGuest(J(x.info, {})) : (!vGuest(J(x.info, {})) && vGrpEq(x.grp, b.grp)));
    return { ok: true, list: list.map(x => ({ pid: x.pid, name: x.name, grp: x.grp || '', bound: !!x.voter })) };
  }
  if (a === 'signup') {                                                  // 報名表：報名的人直接進報到名單
    const P = await vPoll(db, b.p); if (!P) return { ok: false, msg: '找不到這個活動' };
    if (!P.d.signup) return { ok: false, msg: '報名已經截止了，有問題請找主辦單位' };
    const name = s_(b.name).replace(/\s+/g, '').slice(0, 20), tel = s_(b.tel).replace(/[^0-9]/g, ''), grp = s_(b.grp).slice(0, 20);
    if (!name) return { ok: false, msg: '請填姓名' };
    if (!/^09\d{8}$/.test(tel)) return { ok: false, msg: '手機號碼要 10 碼，09 開頭' };
    if (P.d.groups.length && !P.d.groups.includes(grp)) return { ok: false, msg: '請選所屬分會' };
    const info = vInfo(b.info, P.d.fields);
    if (P.d.fields.includes('kind') && !['會員', '來賓'].includes(info.kind)) return { ok: false, msg: '請選身分：會員或來賓' };
    if (info.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(info.email)) return { ok: false, msg: 'Email 格式不對' };
    const putInfo = pid => db.prepare('INSERT INTO vote_info(poll,pid,data) VALUES(?,?,?) ON CONFLICT(poll,pid) DO UPDATE SET data=excluded.data').bind(P.id, pid, JSON.stringify(info)).run();
    const old = await db.prepare('SELECT pid FROM vote_people WHERE poll=? AND (tel=? OR (name=? AND grp=?))').bind(P.id, tel, name, grp).first();
    if (old) return { ok: false, msg: '你已經報名過了，一人只能報名一次。要修改資料請找主辦單位' };   // 一人一次：同手機、或同姓名＋同分會
    const c = await db.prepare('SELECT COUNT(*) n, MAX(CAST(pid AS INTEGER)) m FROM vote_people WHERE poll=?').bind(P.id).first();
    if ((c.n || 0) >= 2000) return { ok: false, msg: '報名人數已滿' };
    const pid = String((c.m || 0) + 1);
    await db.prepare("INSERT INTO vote_people(poll,pid,name,grp,tel,token,voter,at,fail,how) VALUES(?,?,?,?,?,'','','',0,'signup')").bind(P.id, pid, name, grp, tel).run(); await putInfo(pid);
    if (!P.d.roster) { P.d.roster = true; await vSave(db, P); }
    return { ok: true, name };
  }
  if (a === 'self') {                                                    // 自助報到：選自己＋末 3 碼（或桌號）確認
    const P = await vPoll(db, b.p); if (!P || !P.d.roster) return { ok: false, msg: '找不到這場投票' };
    if (!P.d.selfCheck) return { ok: false, msg: '這場請到報到處，由工作人員幫你報到' };
    const v = s_(b.v).slice(0, 40); if (v.length < 8) return { ok: false, msg: '手機識別有問題，請重新整理' };
    const me = await vPerson(db, P.id, v); if (me) return { ok: true, me: await vMe(db, P, me) };
    const who = await db.prepare('SELECT * FROM vote_people WHERE poll=? AND pid=?').bind(P.id, s_(b.pid)).first();
    if (!who) return { ok: false, msg: '名單裡找不到這個人' };
    if (P.d.verify === 'name') {                                          // 分會＋姓名：沒有確認碼，所以已經在別支手機報到的人不能自己搬過來（防冒名），要找櫃台
      if (who.voter && who.voter !== v) return { ok: false, staff: true, msg: '「' + who.name + '」已經用另一支手機報到了。如果是你本人換手機，請到報到櫃台處理' };
      await db.prepare("UPDATE vote_people SET voter=?, token='', at=?, how='self', fail=0 WHERE poll=? AND pid=?").bind(v, now_(), P.id, who.pid).run();
      return { ok: true, me: await vMe(db, P, who) };
    }
    if ((who.fail || 0) >= 5) return { ok: false, staff: true, msg: '輸入錯太多次了，請找報到人員協助' };
    const code = s_(b.code).replace(/\s/g, '');
    let good = true;
    if (P.d.verify === 'tel') { if (!who.tel) return { ok: false, staff: true, msg: '名單上沒有你的手機號碼，請找報到人員協助' }; good = code.length === 3 && who.tel.slice(-3) === code; }
    else if (P.d.verify === 'grp') good = !!code && s_(who.grp).toLowerCase() === code.toLowerCase();
    if (!good) { await db.prepare('UPDATE vote_people SET fail=COALESCE(fail,0)+1 WHERE poll=? AND pid=?').bind(P.id, who.pid).run(); return { ok: false, msg: P.d.verify === 'tel' ? '手機末 3 碼不對，請再試一次' : '桌號／組別不對，請再試一次' }; }
    // 已報到過、換了瀏覽器或手機（例如報到用 LINE 掃、投票用相機掃）：末 3 碼對就移到這支手機。票算在人身上，不會多一票
    await db.prepare("UPDATE vote_people SET voter=?, token='', at=CASE WHEN voter='' THEN ? ELSE at END, how=CASE WHEN voter='' THEN 'self' ELSE how END, fail=0 WHERE poll=? AND pid=?").bind(v, now_(), P.id, who.pid).run();
    return { ok: true, me: await vMe(db, P, who) };
  }
  if (a === 'bind') {
    const P = await vPoll(db, b.p); if (!P) return { ok: false, msg: '找不到這場投票' };
    const v = s_(b.v).slice(0, 40), t = s_(b.t);
    if (v.length < 8) return { ok: false, msg: '手機識別有問題，請重新整理再掃一次' };
    const me = await vPerson(db, P.id, v);
    const who = t ? await db.prepare('SELECT * FROM vote_people WHERE poll=? AND token=?').bind(P.id, t).first() : null;
    if (me && (!who || who.pid === me.pid)) return { ok: true, me: await vMe(db, P, me) };
    if (!who) return { ok: false, msg: '這個報到 QR 已經失效，請報到人員重新按一次「報到」' };
    if (me) return { ok: false, msg: '這支手機已經報到為「' + me.name + '」，一支手機只能綁一個人' };
    if (who.voter && who.voter !== v) return { ok: false, msg: '「' + who.name + '」已經用另一支手機報到了，有問題請找報到人員' };
    await db.prepare("UPDATE vote_people SET voter=?, token='', at=?, how='staff' WHERE poll=? AND pid=?").bind(v, now_(), P.id, who.pid).run();
    return { ok: true, me: await vMe(db, P, who) };
  }
  if (a === 'vote') {
    const P = await vPoll(db, b.p); if (!P) return { ok: false, msg: '找不到這場投票' };
    if (P.d.state !== 'open') return { ok: false, msg: P.d.state === 'wait' ? '投票還沒開始，請等主持人宣布' : '投票已經截止了', state: P.d.state };
    let v = s_(b.v).slice(0, 40), name = s_(b.name).slice(0, 20);
    const N = P.d.votes || 1, picks = (Array.isArray(b.picks) ? b.picks : [b.pick]).map(s_).slice(0, N);   // 每人 N 票，可以重複投同一組，一次送出
    if (v.length < 8) return { ok: false, msg: '手機識別有問題，請重新整理再投' };
    if (!picks.length || picks.some(pk => !P.d.options.some(x => x.id === pk))) return { ok: false, msg: '請選一組表演' };
    if (P.d.roster) {
      const me = await vPerson(db, P.id, v);
      if (!me) return { ok: false, needCheckin: true, msg: '請先到報到處報到，掃描專屬 QR 才能投票' };
      v = 'p:' + me.pid; name = me.name;
    } else if (P.d.needName && !name) return { ok: false, msg: '請先填你的名字' };
    const at = now_(), r = await db.prepare('INSERT OR IGNORE INTO vote_ballot(poll,voter,pick,name,at) VALUES(?,?,?,?,?)').bind(P.id, v, picks[0], name, at).run();   // 第一票用原本的 key，擋重複投
    if (!r.meta.changes) { const ms = (await db.prepare("SELECT pick FROM vote_ballot WHERE poll=? AND (voter=? OR voter LIKE ?) ORDER BY voter").bind(P.id, v, v + '#%').all()).results.map(x => x.pick); return { ok: false, already: true, mine: ms[0] || '', mines: ms, msg: P.d.roster ? '「' + name + '」已經投過票了' : '這支手機已經投過票了' }; }
    if (picks.length > 1) await db.batch(picks.slice(1).map((pk, i) => db.prepare('INSERT OR IGNORE INTO vote_ballot(poll,voter,pick,name,at) VALUES(?,?,?,?,?)').bind(P.id, v + '#' + (i + 2), pk, name, at)));
    return { ok: true, mine: picks[0], mines: picks };
  }
  if (a === 'admin') {
    const P = await vPoll(db, b.p); if (!P) return { ok: false, msg: '找不到這場投票代號' };
    if (!(b.pw && s_(b.pw) === P.pass) && !(await vMaster(db, b.pw))) return { ok: false, msg: '密碼不對' };
    const op = b.op || 'get';
    if (op === 'save') {
      const nd = vClean(Object.assign({}, b.d || {}, { state: P.d.state, reveal: P.d.reveal }));
      if (b.d && b.d.roster === undefined) nd.roster = P.d.roster;
      if (b.d && b.d.signup === undefined) nd.signup = P.d.signup;
      if (b.d && b.d.groups === undefined) nd.groups = P.d.groups;
      if (b.d && b.d.fields === undefined) nd.fields = P.d.fields;
      if (b.d && b.d.ev === undefined) nd.ev = P.d.ev;
      if (b.d && b.d.tix === undefined) nd.tix = P.d.tix;
      if (b.d && b.d.votes === undefined) nd.votes = P.d.votes;
      nd.img = P.d.img;
      if (!nd.options.length) return { ok: false, msg: '至少要有一組表演' };
      P.d = nd; await vSave(db, P);
    } else if (op === 'state') {
      if (!V_STATES.includes(b.state)) return { ok: false, msg: '狀態不對' };
      P.d.state = b.state; if (b.state !== 'closed') P.d.reveal = false; await vSave(db, P);
    } else if (op === 'reveal') {
      if (b.on && P.d.state !== 'closed') P.d.state = 'closed';
      P.d.reveal = !!b.on; await vSave(db, P);
    } else if (op === 'roster') {                                       // 上傳名單：rows [{name, grp, tel}]
      const rows = (Array.isArray(b.rows) ? b.rows : []).map(x => ({ name: s_(x.name).slice(0, 20), grp: s_(x.grp).slice(0, 20), tel: s_(x.tel).replace(/[^0-9]/g, '').slice(-10), info: Object.assign(vInfo(x.info), s_(x.table).trim() ? { table: s_(x.table).trim().slice(0, 20) } : {}) })).filter(x => x.name).slice(0, 2000);
      const cur = await vPeople(db, P.id);
      if (b.mode === 'replace') {
        if (cur.some(x => x.bound)) return { ok: false, msg: '已經有人報到了，不能整份取代，只能「加入」' };
        await db.prepare('DELETE FROM vote_people WHERE poll=?').bind(P.id).run(); await db.prepare('DELETE FROM vote_info WHERE poll=?').bind(P.id).run(); await db.prepare('DELETE FROM vote_qr WHERE poll=?').bind(P.id).run(); cur.length = 0;
      }
      const have = {}; cur.forEach(x => { have[vNm(x.name) + '|' + x.grp] = x; if (x.tel) have['t:' + x.tel] = x; });   // 同名同組、或同一支手機（報名表已經報過）都不重複加
      let n = cur.reduce((m, x) => Math.max(m, +x.pid || 0), 0); const st = []; const n0 = n; let upd = 0;
      rows.forEach(x => { const old = have[vNm(x.name) + '|' + x.grp] || (x.tel && have['t:' + x.tel]);
        if (old) {                                                     // 再匯一次（最新報名表）：已經在名單上的人只更新資料，不動報到和抽獎資格
          if (old.pid && Object.keys(x.info).some(k => x.info[k] !== old.info[k])) { upd++; const info = Object.assign({}, old.info, x.info); old.info = info; st.push(db.prepare('INSERT INTO vote_info(poll,pid,data) VALUES(?,?,?) ON CONFLICT(poll,pid) DO UPDATE SET data=excluded.data').bind(P.id, old.pid, JSON.stringify(info))); }
          return; } have[vNm(x.name) + '|' + x.grp] = { info: x.info }; if (x.tel) have['t:' + x.tel] = have[vNm(x.name) + '|' + x.grp]; n++; st.push(db.prepare("INSERT INTO vote_people(poll,pid,name,grp,tel,token,voter,at,fail,how) VALUES(?,?,?,?,?,'','','',0,'')").bind(P.id, String(n), x.name, x.grp, x.tel)); if (Object.keys(x.info).length) st.push(db.prepare('INSERT OR REPLACE INTO vote_info(poll,pid,data) VALUES(?,?,?)').bind(P.id, String(n), JSON.stringify(x.info))); });
      for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
      if (!P.d.roster && (cur.length + n - n0)) { P.d.roster = true; await vSave(db, P); }
      return { ok: true, added: n - n0, updated: upd, people: await vPeople(db, P.id, P) };
    } else if (op === 'flag') {                                         // 抽獎資格名單（綠燈／金質獎章／董顧大使）：整份取代，用分會＋姓名對到報到名單
      const k = s_(b.kind); if (!V_FLAGS[k] && k !== 'table') return { ok: false, msg: '名單種類不對' };
      const rows = (Array.isArray(b.rows) ? b.rows : []).map(x => ({ name: vNm(x.name).slice(0, 20), grp: s_(x.grp).slice(0, 20), table: s_(x.table).replace(/\s+/g, ' ').trim().slice(0, 20) })).filter(x => x.name).slice(0, 2000);
      const cur = await vPeople(db, P.id, P), hit = {}, miss = [], amb = [];
      rows.forEach(x => {
        let m = cur.filter(y => vNm(y.name) === x.name && (!x.grp || vGrpEq(y.grp, x.grp)));
        if (m.length > 1 && !x.grp) m = m.filter(y => !y.guest);
        if (m.length === 1) hit[m[0].pid] = k === 'table' ? x.table : 1; else if (m.length) amb.push(x.name + '（' + m.map(y => (y.grp || '') + (y.guest ? '來賓' : '')).join('／') + '）'); else miss.push((x.grp ? x.grp + ' ' : '') + x.name);   // 同名：帶出每位的分會，請分會確認
      });
      const st = [];
      if (k === 'table') cur.forEach(y => {                             // 桌次：名單上有列到的人才更新（可以分批上傳），桌次空白＝清掉
        if (!(y.pid in hit) || (y.info.table || '') === hit[y.pid]) return; const info = Object.assign({}, y.info); if (hit[y.pid]) info.table = hit[y.pid]; else delete info.table;
        st.push(db.prepare('INSERT INTO vote_info(poll,pid,data) VALUES(?,?,?) ON CONFLICT(poll,pid) DO UPDATE SET data=excluded.data').bind(P.id, y.pid, JSON.stringify(info))); });
      else cur.forEach(y => { const on = !!hit[y.pid]; if (on === !!y.info[k]) return; const info = Object.assign({}, y.info); if (on) info[k] = 'V'; else delete info[k]; st.push(db.prepare('INSERT INTO vote_info(poll,pid,data) VALUES(?,?,?) ON CONFLICT(poll,pid) DO UPDATE SET data=excluded.data').bind(P.id, y.pid, JSON.stringify(info))); });
      for (let i = 0; i < st.length; i += 90) await db.batch(st.slice(i, i + 90));
      return { ok: true, kind: k, matched: Object.keys(hit).length, miss, amb, people: await vPeople(db, P.id, P) };
    } else if (op === 'arrive') {                                       // 櫃台掃專屬 QR（或手動按「到場」）：記到場，回傳是誰、幾張券
      let pid = s_(b.pid);
      if (b.code) { const q = await db.prepare('SELECT pid FROM vote_qr WHERE poll=? AND code=?').bind(P.id, s_(b.code).slice(0, 40)).first(); if (!q) return { ok: false, msg: '這個 QR 不是這場活動的，或已經失效' }; pid = q.pid; }
      const who = await db.prepare('SELECT * FROM vote_people WHERE poll=? AND pid=?').bind(P.id, pid).first(); if (!who) return { ok: false, msg: '名單裡找不到這個人' };
      const q = await vQr(db, P, pid), again = !!q.at;
      if (b.undo) await db.prepare("UPDATE vote_qr SET at='' WHERE poll=? AND pid=?").bind(P.id, pid).run();
      else if (!again) await db.prepare('UPDATE vote_qr SET at=? WHERE poll=? AND pid=?').bind(now_(), P.id, pid).run();
      const me = await vMe(db, P, who);
      return { ok: true, pid, again: again && !b.undo, me: { name: me.name, grp: me.grp, guest: me.guest, tix: me.tix, arrived: me.arrived } };
    } else if (op === 'gifts') {                                        // 贊助禮物：各分會的禮物表（存整份），前端依市價分三類、算應提供／已收到
      if (Array.isArray(b.rows)) {
        const n_ = (x, d) => { const v = parseInt(s_(x).replace(/[^0-9]/g, ''), 10); return isNaN(v) ? d : v; };
        const rows = b.rows.slice(0, 1000).map(x => ({ grp: s_(x.grp).slice(0, 20), who: s_(x.who).slice(0, 40), item: s_(x.item).slice(0, 80), price: Math.min(n_(x.price, 0), 99999999), qty: Math.max(1, Math.min(n_(x.qty, 1), 999)), note: s_(x.note).slice(0, 80) })).filter(x => x.item);
        const by = {}; Object.keys(b.need && b.need.by || {}).slice(0, 60).forEach(k => { by[s_(k).slice(0, 20)] = Math.min(n_(b.need.by[k], 0), 999); });
        const data = { rows, need: { def: Math.min(n_(b.need && b.need.def, 3), 999), by } };
        await db.prepare('INSERT INTO vote_gift(poll,data,at) VALUES(?,?,?) ON CONFLICT(poll) DO UPDATE SET data=excluded.data, at=excluded.at').bind(P.id, JSON.stringify(data), now_()).run();
      }
      const g = await db.prepare('SELECT data, at FROM vote_gift WHERE poll=?').bind(P.id).first();
      return { ok: true, gifts: Object.assign({ rows: [], need: { def: 3, by: {} } }, J(g && g.data, {}) || {}, { at: g ? g.at : '' }) };
    } else if (op === 'img') {                                           // 上傳／移除主視覺圖（前端先壓成 JPEG）
      const data = s_(b.data);
      if (data && (!/^data:image\/(jpeg|png|webp);base64,/.test(data) || data.length > 900000)) return { ok: false, msg: '圖片太大或格式不對' };
      if (data) await db.prepare('INSERT INTO vote_img(poll,data,at) VALUES(?,?,?) ON CONFLICT(poll) DO UPDATE SET data=excluded.data, at=excluded.at').bind(P.id, data, now_()).run();
      else await db.prepare('DELETE FROM vote_img WHERE poll=?').bind(P.id).run();
      P.d.img = data ? String(Date.now()) : ''; await vSave(db, P);
    } else if (op === 'people') {
      return { ok: true, people: await vPeople(db, P.id), state: P.d.state, title: P.d.title, roster: P.d.roster };
    } else if (op === 'checkin') {                                      // 報到：產生這個人的專屬 QR
      const who = await db.prepare('SELECT * FROM vote_people WHERE poll=? AND pid=?').bind(P.id, s_(b.pid)).first();
      if (!who) return { ok: false, msg: '名單裡找不到這個人' };
      if (who.voter) return { ok: true, bound: true, name: who.name };
      const t = tok_(); await db.prepare('UPDATE vote_people SET token=? WHERE poll=? AND pid=?').bind(t, P.id, who.pid).run();
      return { ok: true, token: t, name: who.name };
    } else if (op === 'unbind') {                                       // 換手機：解除綁定（已投的票仍算在這個人身上）
      await db.prepare("UPDATE vote_people SET voter='', token='', at='', fail=0 WHERE poll=? AND pid=?").bind(P.id, s_(b.pid)).run();
      return { ok: true, people: await vPeople(db, P.id) };
    } else if (op === 'delPerson') {
      await db.prepare("DELETE FROM vote_people WHERE poll=? AND pid=? AND voter=''").bind(P.id, s_(b.pid)).run();
      await db.prepare('DELETE FROM vote_info WHERE poll=? AND pid=? AND pid NOT IN (SELECT pid FROM vote_people WHERE poll=?)').bind(P.id, s_(b.pid), P.id).run();
      await db.prepare('DELETE FROM vote_qr WHERE poll=? AND pid=? AND pid NOT IN (SELECT pid FROM vote_people WHERE poll=?)').bind(P.id, s_(b.pid), P.id).run();
      return { ok: true, people: await vPeople(db, P.id) };
    } else if (op === 'reset') {
      const all = (await db.prepare('SELECT voter, pick, name, at FROM vote_ballot WHERE poll=? ORDER BY at').bind(P.id).all()).results;
      if (all.length) await db.prepare('INSERT INTO backup(what,old,at) VALUES(?,?,?)').bind('vote:' + P.id, JSON.stringify({ options: P.d.options, ballots: all }), now_()).run();   // 清空前留一份
      await db.prepare('DELETE FROM vote_ballot WHERE poll=?').bind(P.id).run();
      P.d.state = 'wait'; P.d.reveal = false; await vSave(db, P);
    }
    const { counts, total } = await vCounts(db, P.id);
    const log = (await db.prepare('SELECT name, pick, at, substr(voter,1,6) dev FROM vote_ballot WHERE poll=? ORDER BY at').bind(P.id).all()).results;   // 每一票的紀錄
    const pc = await db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN voter<>'' THEN 1 ELSE 0 END) b FROM vote_people WHERE poll=?").bind(P.id).first();
    return { ok: true, id: P.id, pass: P.pass, d: P.d, counts, total, log, people: { n: pc.n || 0, bound: pc.b || 0 } };
  }
  if (!(await vMaster(db, b.pw))) return { ok: false, msg: '密碼不對（用 chunbalance 的密碼）' };
  if (a === 'list') {
    const r = (await db.prepare('SELECT p.id, p.data, p.pass, p.at, (SELECT COUNT(*) FROM vote_ballot v WHERE v.poll=p.id) n FROM vote_poll p ORDER BY p.at DESC').all()).results;
    return { ok: true, list: r.map(x => { const d = vClean(J(x.data, {})); return { id: x.id, title: d.title, date: d.date, state: d.state, reveal: d.reveal, groups: d.options.length, n: x.n, pass: x.pass, at: x.at }; }) };
  }
  if (a === 'create') {
    let id = s_(b.id).toLowerCase();
    if (id && !/^[a-z0-9-]{3,20}$/.test(id)) return { ok: false, msg: '代號只能用英文小寫、數字、-（3～20 字）' };
    if (!id) id = vid_();
    if (await vPoll(db, id)) return { ok: false, msg: '這個代號已經有人用了' };
    const d = vClean(Object.assign({}, b.d || {}, { state: 'wait', reveal: false }));
    if (!d.options.length) d.options = [1, 2, 3].map(i => ({ id: 'o' + i, name: '第 ' + i + ' 組', note: '' }));
    const pass = pass6();
    await db.prepare('INSERT INTO vote_poll(id,data,pass,at) VALUES(?,?,?,?)').bind(id, JSON.stringify(d), pass, now_()).run();
    return { ok: true, id, pass };
  }
  if (a === 'del') {
    await db.batch([db.prepare('DELETE FROM vote_ballot WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_people WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_info WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_qr WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_gift WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_img WHERE poll=?').bind(s_(b.p)), db.prepare('DELETE FROM vote_poll WHERE id=?').bind(s_(b.p))]);
    return { ok: true };
  }
  return { ok: false, msg: '不支援的動作' };
}

// ===== 訓練與調整記錄（chunbalance.com/train/）=====
// 學生：專屬連結 k（猜不到的亂碼）＋ 自己設的 4 位數密碼；只拿得到自己的資料。
// 調身體的記錄，學生只拿得到「回家練習」；部位、手法、呼吸、備註只有老師的後台拿得到。
// 馬克（tid=mark）：用 chunbalance 的密碼登入，資料照一般方式存。
// 其他老師（train_teacher）：馬克開帳號、決定模組（lift 訓練／adj 調整），老師第一次登入一定要改密碼。
//   老師和學生的資料在手機上先加密才送上來（E1:…），伺服器和馬克都只看到亂碼：
//   老師鑰匙用老師密碼（或救援碼）包起來存；每位學生一把學生鑰匙，用老師鑰匙包起來存，
//   學生那份放在專屬連結 # 後面（不會送到伺服器）。日期、是誰記的（上課／自己練）不加密，用來算「還沒填」。
const T_COPY = {
  adj: '身體歪了會代償，久了就這裡緊、那裡痠。\n我們從腳開始，用純徒手、輕柔的方式，找到身體卡住的地方，從結構把身體慢慢調回平衡，再教你回家怎麼維持。',
  lift: '國家級健美教練一對一，帶你把身體練起來，在雙北健身房上課。\n從你現在的狀態開始，把動作做穩，再慢慢加重量。上課的記錄都會放在這裡。'
};
const T_BODY = ['w', 'f', 'm', 'v', 'b'];
const T_ME = 'mark';
const T_MODS = ['lift', 'adj'];
const T_TID = /^[a-z0-9][a-z0-9-]{2,20}$/;
const tCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', u = new Uint8Array(18); crypto.getRandomValues(u); return [...u].map(x => A[x % A.length]).join(''); };
const tDate = v => /^\d{4}-\d{2}-\d{2}$/.test(s_(v)) ? s_(v) : now_().slice(0, 10);
const tArr = (a, n, len) => (Array.isArray(a) ? a : []).map(x => s_(x).slice(0, len || 40)).filter(x => x).slice(0, n || 30);
const tNum = (v, max) => { const n = Math.round((parseFloat(v) || 0) * 10) / 10; return Math.max(0, Math.min(max, n)); };
const tNext = v => { const x = v || {}, d = s_(x.d), t = s_(x.t); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null; return { d, t: /^\d{2}:\d{2}$/.test(t) ? t : '', n: s_(x.n).slice(0, 100) }; };   // 下次回來的時間
const tE = v => { const t = s_(v); return /^E1:[A-Za-z0-9+/=]+$/.test(t) && t.length < 60000 ? t : ''; };   // 加密過的一段
const tLater = m => new Date(Date.now() + 8 * 3600e3 + m * 60e3).toISOString().replace('T', ' ').slice(0, 19);
const tModsOf = v => { const m = (Array.isArray(v) ? v : J(v, null) || T_MODS).filter(x => T_MODS.includes(x)); return m.length ? m : ['lift']; };
function tItems(a) {
  return (Array.isArray(a) ? a : []).slice(0, 30).map(x => {
    const s = Math.round(tNum(x && x.s, 30));
    return { m: s_(x && x.m).slice(0, 40), kg: tNum(x && x.kg, 999), r: Math.round(tNum(x && x.r, 999)), s, rpe: (Array.isArray(x && x.rpe) ? x.rpe : []).slice(0, s).map(v => Math.round(Math.max(0, Math.min(10, +v || 0)))) };
  }).filter(x => x.m && (x.r || x.s));
}
function tBodyData(d) { const o = {}; T_BODY.forEach(k => { const v = d && d[k]; if (v !== '' && v != null && !isNaN(parseFloat(v))) o[k] = tNum(v, 9999); }); return o; }
function tHwn(o, hw) { const r = {}; hw.forEach(h => { const v = s_(o && o[h]).slice(0, 300); if (v) r[h] = v; }); return r; }
function tBrand(x) {
  x = x || {}; const logo = s_(x.logo), link = s_(x.link);
  return { name: s_(x.name).slice(0, 20), logo: /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) && logo.length < 90000 ? logo : '',
    color: /^#[0-9a-fA-F]{6}$/.test(s_(x.color)) ? s_(x.color) : '', link: /^https:\/\/[^\s"'<>]{3,200}$/.test(link) ? link : '' };
}
async function tGet(db, tid, k, d) { const r = await db.prepare('SELECT data FROM train_set WHERE k=?').bind(tid + ':' + k).first(); return r ? J(r.data, d) : d; }
async function tPut(db, tid, k, v) { await db.prepare('INSERT INTO train_set(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data').bind(tid + ':' + k, JSON.stringify(v)).run(); }
async function tCopy(db, tid) { const c = await tGet(db, tid, 'copy', {}); const d = tid === T_ME ? T_COPY : { adj: '', lift: '' }; return { adj: c.adj != null ? c.adj : d.adj, lift: c.lift != null ? c.lift : d.lift }; }
const tLiftRow = (x, enc) => enc ? { id: x.id, date: x.date, by: x.by, enc: x.items } : { id: x.id, date: x.date, by: x.by, items: J(x.items, []), note: x.note || '', cnote: x.cnote || '' };
const tBodyRow = (x, enc) => enc ? { id: x.id, date: x.date, enc: x.data } : Object.assign({ id: x.id, date: x.date }, J(x.data, {}));
async function tLifts(db, sid, enc) { return (await db.prepare('SELECT * FROM train_lift WHERE sid=? ORDER BY date DESC, id DESC').bind(sid).all()).results.map(x => tLiftRow(x, enc)); }
async function tBodies(db, sid, enc) { return (await db.prepare('SELECT * FROM train_body WHERE sid=? ORDER BY date DESC, id DESC').bind(sid).all()).results.map(x => tBodyRow(x, enc)); }
async function tMoves(db, tid, sid) {
  const r = (await (sid ? db.prepare('SELECT items FROM train_lift WHERE sid=?').bind(sid) : db.prepare('SELECT items FROM train_lift WHERE sid IN (SELECT id FROM train_stu WHERE tid=?)').bind(tid)).all()).results;
  const s = new Set(); r.forEach(x => J(x.items, []).forEach(i => i.m && s.add(i.m))); return [...s].slice(0, 300);
}
async function tSelfStu(db) {
  let me = await db.prepare('SELECT * FROM train_stu WHERE self=1 AND tid=?').bind(T_ME).first();
  if (!me) { await db.prepare('INSERT OR IGNORE INTO train_stu(id,tid,name,code,self,at) VALUES(?,?,?,?,1,?)').bind('me', T_ME, '馬克', tCode(), now_()).run(); me = await db.prepare('SELECT * FROM train_stu WHERE id=?').bind('me').first(); }
  return me;
}
const tTeacher = (db, tid) => db.prepare('SELECT * FROM train_teacher WHERE tid=?').bind(s_(tid).toLowerCase()).first();
async function tTenant(db, tid) {   // 學生頁要的：這位老師的品牌、模組、介紹文字
  if (tid === T_ME) return { enc: false, mods: T_MODS, brand: null };
  const T = await tTeacher(db, tid); if (!T) return null;
  return { enc: true, mods: tModsOf(T.mods), brand: tBrand(J(T.brand, {})) };
}
async function tStudent(db, b) {   // 學生登入：連結代號＋4 位數密碼；錯 5 次鎖 15 分鐘
  const k = s_(b.k); if (k.length < 12) return { err: '連結不完整，請用老師給你的專屬連結打開' };
  const s = await db.prepare('SELECT * FROM train_stu WHERE code=? AND self=0').bind(k).first();
  if (!s) return { err: '找不到這個連結，請跟老師要一條新的' };
  if (!s.pin) return { err: '還沒設定密碼', needPin: true };
  if (s.lock && s.lock > now_()) return { err: '密碼錯太多次，先休息 15 分鐘再試', locked: true };
  const pin = s_(b.pin);
  if (!/^\d{4}$/.test(pin) || (await sha256hex(k + ':' + pin)) !== s.pin) {
    const f = (s.fail || 0) + 1;
    await db.prepare('UPDATE train_stu SET fail=?, lock=? WHERE id=?').bind(f >= 5 ? 0 : f, f >= 5 ? tLater(15) : '', s.id).run();
    return { err: f >= 5 ? '密碼錯太多次，先休息 15 分鐘再試' : '密碼不對', wrong: true };
  }
  if (s.fail) await db.prepare('UPDATE train_stu SET fail=0 WHERE id=?').bind(s.id).run();
  const ten = await tTenant(db, s.tid || T_ME); if (!ten) return { err: '這個帳號已經停用了' };
  return { s, ten };
}
async function tMine(db, s, ten) {   // 學生看得到的全部：自己的重訓、身體數据、回家練習（只有回家練習）
  const tid = s.tid || T_ME, o = { ok: true, enc: ten.enc, mods: ten.mods, brand: ten.brand, copy: await tCopy(db, tid) };
  const adj = (await db.prepare('SELECT id, date, hw, hwn FROM train_adj WHERE sid=? ORDER BY date DESC, id DESC').bind(s.id).all()).results;
  o.hasAdj = adj.length > 0; o.lift = await tLifts(db, s.id, ten.enc); o.body = await tBodies(db, s.id, ten.enc);
  if (ten.enc) {
    const sk = await db.prepare('SELECT names FROM train_skey WHERE sid=?').bind(s.id).first();
    o.nameS = sk ? sk.names : ''; o.adj = adj.map(x => ({ id: x.id, date: x.date, enc: x.hw }));   // 只給學生鑰匙鎖的那一段（回家練習）
  } else {
    const def = await tGet(db, tid, 'hwNote', {});
    o.name = s.name; o.moves = await tMoves(db, tid, s.id);
    o.hw = adj.map(x => { const list = J(x.hw, []), n = J(x.hwn, {}); return { date: x.date, hw: list.map(h => ({ h, n: n[h] || def[h] || '' })) }; }).filter(x => x.hw.length);
  }
  const nx = await db.prepare('SELECT data FROM train_next WHERE sid=?').bind(s.id).first();
  o.next = nx ? (ten.enc ? nx.data : J(nx.data, null)) : null;
  if (!ten.mods.includes('lift')) { o.lift = []; }
  if (!ten.mods.includes('adj')) { o.hasAdj = false; o.hw = []; o.adj = []; o.next = null; }
  return o;
}
function tIcs(q) {   // 下次回來的時間 → 行事曆檔（iPhone 按了會跳出「加入行事曆」）；只帶日期、時間、標題，不帶身體資料
  const d = s_(q.get('d')), t = s_(q.get('t')), title = s_(q.get('s')).slice(0, 60) || '下次調整';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return new Response('日期格式不對', { status: 400 });
  const e = x => x.replace(/[\\;,]/g, m => '\\' + m).replace(/[\r\n]+/g, ' '), D = d.replace(/-/g, '');
  let st, en;
  if (/^\d{2}:\d{2}$/.test(t)) { const h = Math.min(+t.slice(0, 2) + 1, 23); st = ';TZID=Asia/Taipei:' + D + 'T' + t.replace(':', '') + '00'; en = ';TZID=Asia/Taipei:' + D + 'T' + String(h).padStart(2, '0') + t.slice(3) + '00'; }
  else { const n = new Date(d + 'T00:00:00Z'); n.setUTCDate(n.getUTCDate() + 1); st = ';VALUE=DATE:' + D; en = ';VALUE=DATE:' + n.toISOString().slice(0, 10).replace(/-/g, ''); }
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//chunbalance//train//ZH', 'CALSCALE:GREGORIAN', 'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', 'UID:' + D + '-' + crypto.randomUUID() + '@chunbalance.com', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'DTSTART' + st, 'DTEND' + en, 'SUMMARY:' + e(title),
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:' + e(title), 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return new Response(body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': "inline; filename=next.ics", 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
}
async function tCtx(db, b) {   // 後台登入：其他老師用帳號＋密碼換來的 auth；馬克用 chunbalance 密碼
  const tid = s_(b.tid).toLowerCase();
  if (tid && tid !== T_ME) {
    const T = await tTeacher(db, tid); if (!T) return { err: '找不到這個老師帳號', wrong: true };
    if (T.lock && T.lock > now_()) return { err: '密碼錯太多次，先休息 15 分鐘再試', wrong: true };
    if (!b.auth || (await sha256hex('train:' + s_(b.auth))) !== T.auth) {
      const f = (T.fail || 0) + 1; await db.prepare('UPDATE train_teacher SET fail=?, lock=? WHERE tid=?').bind(f >= 8 ? 0 : f, f >= 8 ? tLater(15) : '', tid).run();
      return { err: '密碼不對', wrong: true };
    }
    if (T.fail) await db.prepare('UPDATE train_teacher SET fail=0 WHERE tid=?').bind(tid).run();
    return { tid, enc: true, mods: tModsOf(T.mods), T };
  }
  if (!(await vMaster(db, b.pw))) return { err: '密碼不對（用 chunbalance 的密碼）', wrong: true };
  return { tid: T_ME, enc: false, mods: T_MODS };
}
async function tWipe(db, tid) {
  const ids = (await db.prepare('SELECT id FROM train_stu WHERE tid=?').bind(tid).all()).results.map(x => x.id);
  const q = [];
  ids.forEach(id => ['train_lift', 'train_adj', 'train_body', 'train_next', 'train_case'].forEach(t => q.push(db.prepare('DELETE FROM ' + t + ' WHERE sid=?').bind(id))));
  ids.forEach(id => q.push(db.prepare('DELETE FROM train_skey WHERE sid=?').bind(id)));
  q.push(db.prepare('DELETE FROM train_stu WHERE tid=?').bind(tid), db.prepare('DELETE FROM train_set WHERE k LIKE ?').bind(tid + ':%'));
  for (let i = 0; i < q.length; i += 50) await db.batch(q.slice(i, i + 50));
}
async function trainRun(db, b) {
  const a = s_(b.a);
  // ---------- 學生 ----------
  if (a === 'who') {
    const s = await db.prepare('SELECT tid, name, pin FROM train_stu WHERE code=? AND self=0').bind(s_(b.k)).first();
    if (!s) return { ok: false, msg: '找不到這個連結，請跟老師要一條新的' };
    const ten = await tTenant(db, s.tid || T_ME); if (!ten) return { ok: false, msg: '這個帳號已經停用了' };
    return { ok: true, name: ten.enc ? '' : s.name, hasPin: !!s.pin, enc: ten.enc, mods: ten.mods, brand: ten.brand };
  }
  if (a === 'setPin') {
    const k = s_(b.k), pin = s_(b.pin);
    if (!/^\d{4}$/.test(pin)) return { ok: false, msg: '密碼要 4 個數字' };
    const s = await db.prepare('SELECT * FROM train_stu WHERE code=? AND self=0').bind(k).first();
    if (!s) return { ok: false, msg: '找不到這個連結，請跟老師要一條新的' };
    if (s.pin) return { ok: false, msg: '這個連結已經設過密碼了；忘記的話請老師幫你重設' };
    const ten = await tTenant(db, s.tid || T_ME); if (!ten) return { ok: false, msg: '這個帳號已經停用了' };
    await db.prepare("UPDATE train_stu SET pin=?, fail=0, lock='' WHERE id=? AND (pin IS NULL OR pin='')").bind(await sha256hex(k + ':' + pin), s.id).run();
    return await tMine(db, s, ten);
  }
  if (['mine', 'myLift', 'myBody', 'myDel'].includes(a)) {
    const r = await tStudent(db, b); if (r.err) return { ok: false, msg: r.err, wrong: !!r.wrong, locked: !!r.locked, needPin: !!r.needPin };
    const s = r.s, ten = r.ten;
    if (a === 'myLift') {
      if (!ten.mods.includes('lift')) return { ok: false, msg: '這裡沒有開重訓記錄' };
      if (ten.enc) { const e = tE(b.enc); if (!e) return { ok: false, msg: '資料格式不對' }; await db.prepare('INSERT INTO train_lift(sid,date,by,items,note,cnote,at) VALUES(?,?,?,?,?,?,?)').bind(s.id, tDate(b.date), 'stu', e, '', '', now_()).run(); }
      else { const items = tItems(b.items); if (!items.length) return { ok: false, msg: '至少填一個動作' }; await db.prepare('INSERT INTO train_lift(sid,date,by,items,note,cnote,at) VALUES(?,?,?,?,?,?,?)').bind(s.id, tDate(b.date), 'stu', JSON.stringify(items), s_(b.note).slice(0, 500), '', now_()).run(); }
    }
    if (a === 'myBody') {
      let d; if (ten.enc) { d = tE(b.enc); if (!d) return { ok: false, msg: '資料格式不對' }; } else { const x = tBodyData(b.d); if (!Object.keys(x).length) return { ok: false, msg: '至少填一個數字' }; d = JSON.stringify(x); }
      await db.prepare('INSERT INTO train_body(sid,date,data,at) VALUES(?,?,?,?)').bind(s.id, tDate(b.date), d, now_()).run();
    }
    if (a === 'myDel') {   // 學生只能刪自己填的（自己練的記錄、身體數據）
      if (b.t === 'lift') await db.prepare("DELETE FROM train_lift WHERE id=? AND sid=? AND by='stu'").bind(+b.id || 0, s.id).run();
      if (b.t === 'body') await db.prepare('DELETE FROM train_body WHERE id=? AND sid=?').bind(+b.id || 0, s.id).run();
    }
    return await tMine(db, s, ten);
  }
  // ---------- 老師登入前：拿 salt（算密碼用） ----------
  if (a === 'tSalt') {
    const T = await tTeacher(db, b.tid); return T ? { ok: true, salt: T.salt, name: T.name } : { ok: false, msg: '找不到這個老師帳號，請確認網址' };
  }
  // ---------- 馬克管理其他老師（chunbalance 密碼）：只管帳號和模組，看不到任何學生內容 ----------
  if (['mList', 'mAdd', 'mSet', 'mReset', 'mDel'].includes(a)) {
    if (!(await vMaster(db, b.pw))) return { ok: false, msg: '密碼不對（用 chunbalance 的密碼）', wrong: true };
    if (a === 'mList') {
      const r = (await db.prepare('SELECT t.tid, t.name, t.mods, t.must, t.at, (t.wpw IS NOT NULL OR t.wrc IS NOT NULL) hasKey, (SELECT COUNT(*) FROM train_stu s WHERE s.tid=t.tid) n FROM train_teacher t ORDER BY t.at').all()).results;
      return { ok: true, list: r.map(x => ({ tid: x.tid, name: x.name, mods: tModsOf(x.mods), must: !!x.must, hasKey: !!x.hasKey, n: x.n, at: x.at })) };
    }
    const tid = s_(b.tid).toLowerCase();
    if (a === 'mAdd') {
      if (!T_TID.test(tid) || tid === T_ME) return { ok: false, msg: '帳號只能用英文小寫、數字、-（3～21 字）' };
      if (await tTeacher(db, tid)) return { ok: false, msg: '這個帳號已經有人用了' };
      if (!s_(b.salt) || !s_(b.auth)) return { ok: false, msg: '資料不完整' };
      await db.prepare('INSERT INTO train_teacher(tid,name,mods,salt,auth,must,brand,at) VALUES(?,?,?,?,?,1,?,?)').bind(tid, s_(b.name).slice(0, 20), JSON.stringify(tModsOf(b.mods)), s_(b.salt).slice(0, 64), await sha256hex('train:' + s_(b.auth)), JSON.stringify({ name: s_(b.name).slice(0, 20) }), now_()).run();
      return { ok: true, tid };
    }
    const T = await tTeacher(db, tid); if (!T) return { ok: false, msg: '找不到這個老師帳號' };
    if (a === 'mSet') { await db.prepare('UPDATE train_teacher SET mods=?, name=? WHERE tid=?').bind(JSON.stringify(tModsOf(b.mods)), s_(b.name).slice(0, 20) || T.name, tid).run(); return { ok: true }; }
    if (a === 'mReset') {   // 換成新的預設密碼；老師要用救援碼才拿得回原本的資料
      if (!s_(b.salt) || !s_(b.auth)) return { ok: false, msg: '資料不完整' };
      await db.prepare("UPDATE train_teacher SET salt=?, auth=?, must=1, wpw=NULL, fail=0, lock='' WHERE tid=?").bind(s_(b.salt).slice(0, 64), await sha256hex('train:' + s_(b.auth)), tid).run();
      return { ok: true };
    }
    if (a === 'mDel') { await tWipe(db, tid); await db.prepare('DELETE FROM train_teacher WHERE tid=?').bind(tid).run(); return { ok: true }; }
  }
  // ---------- 老師／馬克的後台 ----------
  const C = await tCtx(db, b); if (C.err) return { ok: false, msg: C.err, wrong: !!C.wrong };
  const tid = C.tid;
  if (C.enc) {   // 其他老師帳號自己的設定
    const T = C.T;
    if (a === 'tLogin') return { ok: true, tid, name: T.name, mods: C.mods, must: !!T.must, wpw: T.wpw || '', wrc: T.wrc || '', rcsalt: T.rcsalt || '', brand: tBrand(J(T.brand, {})) };
    if (a === 'tSetPw') {   // 改密碼：新的 salt / auth，和用新密碼包好的老師鑰匙；第一次還要附上救援碼包的那份
      const wpw = tE(b.wpw), wrc = b.wrc ? tE(b.wrc) : (T.wrc || '');
      if (!s_(b.newSalt) || !s_(b.newAuth) || !wpw || !wrc) return { ok: false, msg: '資料不完整' };
      await db.prepare('UPDATE train_teacher SET salt=?, auth=?, must=0, wpw=?, wrc=?, rcsalt=? WHERE tid=?').bind(s_(b.newSalt).slice(0, 64), await sha256hex('train:' + s_(b.newAuth)), wpw, wrc, b.wrc ? s_(b.rcsalt).slice(0, 64) : (T.rcsalt || ''), tid).run();
      return { ok: true };
    }
    if (a === 'tWipe') {   // 沒有救援碼：清空重來（只在重設密碼後、還沒解開鑰匙時可以用）
      if (!T.must) return { ok: false, msg: '只有重設密碼後才能清空' };
      await tWipe(db, tid); await db.prepare('UPDATE train_teacher SET wpw=NULL, wrc=NULL, rcsalt=NULL WHERE tid=?').bind(tid).run(); return { ok: true };
    }
    if (T.must) return { ok: false, msg: '請先改成你自己的密碼', must: true };
    if (a === 'tBrand') { const br = tBrand(b.brand); await db.prepare('UPDATE train_teacher SET brand=? WHERE tid=?').bind(JSON.stringify(br), tid).run(); return { ok: true, brand: br }; }
    if (a === 'pref') { const p = tE(b.pref); if (!p) return { ok: false, msg: '資料格式不對' }; await tPut(db, tid, 'pref', p); return { ok: true }; }
  }
  if (a === 'all') {
    const me = C.enc ? null : await tSelfStu(db);
    const r = (await db.prepare("SELECT s.id, s.name, s.code, s.pin, s.self, s.remind, s.at, k.keyt, (SELECT MAX(date) FROM train_lift l WHERE l.sid=s.id AND l.by='stu') lastSelf, (SELECT MAX(date) FROM train_lift l WHERE l.sid=s.id AND l.by='coach') lastClass, (SELECT COUNT(*) FROM train_lift l WHERE l.sid=s.id) nLift, (SELECT MAX(date) FROM train_adj j WHERE j.sid=s.id) lastAdj FROM train_stu s LEFT JOIN train_skey k ON k.sid=s.id WHERE s.tid=? ORDER BY s.self DESC, s.at").bind(tid).all()).results;
    const o = { ok: true, enc: C.enc, mods: C.mods, me: me ? me.id : '', today: now_().slice(0, 10), copy: await tCopy(db, tid),
      students: r.map(x => ({ id: x.id, name: x.name, keyT: x.keyt || '', code: x.self ? '' : x.code, hasPin: !!x.pin, self: !!x.self, remind: x.remind || '', lastSelf: x.lastSelf || '', lastClass: x.lastClass || '', nLift: x.nLift, lastAdj: x.lastAdj || '' })) };
    if (C.enc) { o.pref = await tGet(db, tid, 'pref', ''); o.brand = tBrand(J(C.T.brand, {})); o.name = C.T.name; o.tid = tid; }
    else { o.hw = await tGet(db, tid, 'hw', []); o.hwNote = await tGet(db, tid, 'hwNote', {}); o.moves = await tMoves(db, tid, ''); o.caseMax = (await db.prepare('SELECT c.data FROM train_case c JOIN train_stu s ON s.id=c.sid WHERE s.tid=?').bind(tid).all()).results.reduce((m, x) => Math.max(m, parseInt(J(x.data, {}).no, 10) || 0), 0); }
    return o;
  }
  if (a === 'caseImport') {   // 舊的個案考核表一次匯入（只有馬克自己的帳號）：每份 = 一位客人＋一筆調整記錄＋個案功課；同名客人、同編號不重複
    if (tid !== T_ME) return { ok: false, msg: '不支援' };
    const L = Array.isArray(b.list) ? b.list.slice(0, 200) : []; let add = 0, skip = 0;
    const GATES = ['合力', '環鬆', '串勁', '收軸', '拆解'];
    for (const x of L) {
      const name = s_(x.name).slice(0, 20), no = s_(x.no).slice(0, 10); if (!name) continue;
      let st = await db.prepare('SELECT id FROM train_stu WHERE tid=? AND name=? AND self=0 ORDER BY at LIMIT 1').bind(tid, name).first();
      if (st && no) { const had = (await db.prepare('SELECT data FROM train_case WHERE sid=?').bind(st.id).all()).results.some(r => J(r.data, {}).no === no); if (had) { skip++; continue; } }
      if (!st) { st = { id: 's' + tCode().slice(0, 10) }; await db.prepare('INSERT INTO train_stu(id,tid,name,code,self,at) VALUES(?,?,?,?,0,?)').bind(st.id, tid, name, tCode(), now_()).run(); }
      const ans = (Array.isArray(x.a) ? x.a : []).slice(0, 10).map(v => s_(v).slice(0, 2000)); while (ans.length < 10) ans.push('');
      const tech = GATES.filter(g => ans[3].includes(g));
      const r = await db.prepare('INSERT INTO train_adj(sid,date,area,did,tech,breath,hw,hwn,note,at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(st.id, tDate(x.date), '[]', '[]', JSON.stringify(tech), '', '[]', '{}', s_(x.t).slice(0, 200), now_()).run();
      await db.prepare('INSERT INTO train_case(aid,sid,data,at) VALUES(?,?,?,?)').bind(r.meta.last_row_id, st.id, JSON.stringify({ c: s_(x.c || name).slice(0, 40), no, t: s_(x.t).slice(0, 40), a: ans }), now_()).run();
      add++;
    }
    return { ok: true, add, skip };
  }
  if (a === 'addStu') {
    const id = 's' + tCode().slice(0, 10), code = tCode();
    if (C.enc) {
      const nT = tE(b.nameT), nS = tE(b.nameS), kT = tE(b.keyT); if (!nT || !nS || !kT) return { ok: false, msg: '資料不完整' };
      await db.batch([db.prepare('INSERT INTO train_stu(id,tid,name,code,self,at) VALUES(?,?,?,?,0,?)').bind(id, tid, nT, code, now_()), db.prepare('INSERT INTO train_skey(sid,keyt,names) VALUES(?,?,?)').bind(id, kT, nS)]);
    } else {
      const name = s_(b.name).slice(0, 20); if (!name) return { ok: false, msg: '請打學生的名字' };
      await db.prepare('INSERT INTO train_stu(id,tid,name,code,self,at) VALUES(?,?,?,?,0,?)').bind(id, tid, name, code, now_()).run();
    }
    return { ok: true, id, code };
  }
  const sid = s_(b.sid);
  const S = sid ? await db.prepare('SELECT * FROM train_stu WHERE id=? AND tid=?').bind(sid, tid).first() : null;
  if (['stu', 'rename', 'resetPin', 'newLink', 'delStu', 'adj', 'lift', 'body', 'del', 'next', 'caseSet'].includes(a) && !S) return { ok: false, msg: '找不到這位學生' };
  if ((a === 'adj' || a === 'next' || a === 'caseSet') && !C.mods.includes('adj')) return { ok: false, msg: '這個帳號沒有開調整記錄' };
  if (a === 'lift' && !C.mods.includes('lift')) return { ok: false, msg: '這個帳號沒有開訓練記錄' };
  if (a === 'stu') {
    const adj = (await db.prepare('SELECT * FROM train_adj WHERE sid=? ORDER BY date DESC, id DESC').bind(sid).all()).results.map(x => C.enc ? { id: x.id, date: x.date, enc: x.hw, priv: x.area }
      : { id: x.id, date: x.date, area: J(x.area, []), did: J(x.did, []), tech: J(x.tech, []), breath: x.breath || '', hw: J(x.hw, []), hwn: J(x.hwn, {}), note: x.note || '' });
    const k = C.enc ? await db.prepare('SELECT keyt FROM train_skey WHERE sid=?').bind(sid).first() : null;
    const nx = await db.prepare('SELECT data FROM train_next WHERE sid=?').bind(sid).first(), cases = {};
    if (tid === T_ME) (await db.prepare('SELECT aid, data FROM train_case WHERE sid=?').bind(sid).all()).results.forEach(x => { cases[x.aid] = J(x.data, {}); });
    return { ok: true, id: S.id, name: S.name, keyT: k ? k.keyt : '', code: S.self ? '' : S.code, hasPin: !!S.pin, self: !!S.self, adj, lift: await tLifts(db, sid, C.enc), body: await tBodies(db, sid, C.enc), next: nx ? (C.enc ? nx.data : J(nx.data, null)) : null, cases };
  }
  if (a === 'rename') {
    if (C.enc) { const nT = tE(b.nameT), nS = tE(b.nameS); if (!nT || !nS) return { ok: false, msg: '資料不完整' }; await db.batch([db.prepare('UPDATE train_stu SET name=? WHERE id=?').bind(nT, sid), db.prepare('UPDATE train_skey SET names=? WHERE sid=?').bind(nS, sid)]); return { ok: true }; }
    const n = s_(b.name).slice(0, 20); if (!n) return { ok: false, msg: '名字不能空白' }; await db.prepare('UPDATE train_stu SET name=? WHERE id=?').bind(n, sid).run(); return { ok: true };
  }
  if (a === 'resetPin') { await db.prepare("UPDATE train_stu SET pin=NULL, fail=0, lock='' WHERE id=?").bind(sid).run(); return { ok: true }; }
  if (a === 'newLink') { const code = tCode(); await db.prepare("UPDATE train_stu SET code=?, pin=NULL, fail=0, lock='' WHERE id=?").bind(code, sid).run(); return { ok: true, code }; }
  if (a === 'delStu') {
    if (S.self) return { ok: false, msg: '你自己的記錄不能刪' };
    await db.batch(['train_lift', 'train_adj', 'train_body', 'train_next', 'train_case'].map(t => db.prepare('DELETE FROM ' + t + ' WHERE sid=?').bind(sid)).concat([db.prepare('DELETE FROM train_skey WHERE sid=?').bind(sid), db.prepare('DELETE FROM train_stu WHERE id=?').bind(sid)]));
    return { ok: true };
  }
  if (a === 'adj') {
    const x = b.d || {};
    if (C.enc) {
      const e = tE(x.enc), p = tE(x.priv); if (!e || !p) return { ok: false, msg: '資料格式不對' };
      await db.prepare('INSERT INTO train_adj(sid,date,area,did,tech,breath,hw,hwn,note,at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(sid, tDate(x.date), p, '', '', '', e, '', '', now_()).run();
      return { ok: true };
    }
    const hw = tArr(x.hw, 20, 40), hwn = tHwn(x.hwn, hw), rec = [tArr(x.area), tArr(x.did), tArr(x.tech)];
    if (!rec[0].length && !rec[1].length && !hw.length && !s_(x.note)) return { ok: false, msg: '至少點一個，或講一句' };
    await db.prepare('INSERT INTO train_adj(sid,date,area,did,tech,breath,hw,hwn,note,at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(sid, tDate(x.date), JSON.stringify(rec[0]), JSON.stringify(rec[1]), JSON.stringify(rec[2]), s_(x.breath).slice(0, 20), JSON.stringify(hw), JSON.stringify(hwn), s_(x.note).slice(0, 1000), now_()).run();
    const list = await tGet(db, tid, 'hw', []); hw.forEach(h => { if (!list.includes(h)) list.push(h); }); await tPut(db, tid, 'hw', list.slice(-80));
    const def = await tGet(db, tid, 'hwNote', {}); tArr(x.saveDef, 20, 40).forEach(h => { if (hwn[h]) def[h] = hwn[h]; }); await tPut(db, tid, 'hwNote', def);
    return { ok: true };
  }
  if (a === 'lift') {
    const by = S.self || b.by === 'stu' ? 'stu' : 'coach';
    if (C.enc) { const e = tE(b.enc); if (!e) return { ok: false, msg: '資料格式不對' }; await db.prepare('INSERT INTO train_lift(sid,date,by,items,note,cnote,at) VALUES(?,?,?,?,?,?,?)').bind(sid, tDate(b.date), by, e, '', '', now_()).run(); return { ok: true }; }
    const items = tItems(b.items); if (!items.length) return { ok: false, msg: '至少一個動作' };
    await db.prepare('INSERT INTO train_lift(sid,date,by,items,note,cnote,at) VALUES(?,?,?,?,?,?,?)').bind(sid, tDate(b.date), by, JSON.stringify(items), by === 'stu' ? s_(b.note).slice(0, 500) : '', by === 'coach' ? s_(b.cnote).slice(0, 500) : '', now_()).run();
    return { ok: true };
  }
  if (a === 'body') {
    let d; if (C.enc) { d = tE(b.enc); if (!d) return { ok: false, msg: '資料格式不對' }; } else { const x = tBodyData(b.d); if (!Object.keys(x).length) return { ok: false, msg: '至少填一個數字' }; d = JSON.stringify(x); }
    await db.prepare('INSERT INTO train_body(sid,date,data,at) VALUES(?,?,?,?)').bind(sid, tDate(b.date), d, now_()).run();
    return { ok: true };
  }
  if (a === 'next') {   // 下次回來的時間（學生看得到）；空的就是清掉
    let d = '';
    if (C.enc) { if (s_(b.enc)) { d = tE(b.enc); if (!d) return { ok: false, msg: '資料格式不對' }; } }
    else if (b.d && s_(b.d.d)) { const x = tNext(b.d); if (!x) return { ok: false, msg: '日期格式不對' }; d = JSON.stringify(x); }
    if (!d) await db.prepare('DELETE FROM train_next WHERE sid=?').bind(sid).run();
    else await db.prepare('INSERT INTO train_next(sid,data,at) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET data=excluded.data, at=excluded.at').bind(sid, d, now_()).run();
    return { ok: true };
  }
  if (a === 'caseSet') {   // 個案功課（結構引導與自我察覺考核表），只有馬克自己的帳號
    if (tid !== T_ME) return { ok: false, msg: '不支援' };
    const aid = +b.aid || 0, r = await db.prepare('SELECT id FROM train_adj WHERE id=? AND sid=?').bind(aid, sid).first(); if (!r) return { ok: false, msg: '找不到這筆調整記錄' };
    const x = b.d || {}, ans = (Array.isArray(x.a) ? x.a : []).slice(0, 10).map(v => s_(v).slice(0, 2000)); while (ans.length < 10) ans.push('');
    await db.prepare('INSERT INTO train_case(aid,sid,data,at) VALUES(?,?,?,?) ON CONFLICT(aid) DO UPDATE SET data=excluded.data, at=excluded.at').bind(aid, sid, JSON.stringify({ c: s_(x.c).slice(0, 40), no: s_(x.no).slice(0, 10), t: s_(x.t).slice(0, 40), a: ans }), now_()).run();
    return { ok: true };
  }
  if (a === 'del') {
    const t = { lift: 'train_lift', adj: 'train_adj', body: 'train_body' }[b.t]; if (!t) return { ok: false, msg: '不支援' };
    await db.prepare('DELETE FROM ' + t + ' WHERE id=? AND sid=?').bind(+b.id || 0, sid).run();
    if (b.t === 'adj') await db.prepare('DELETE FROM train_case WHERE aid=? AND sid=?').bind(+b.id || 0, sid).run();
    return { ok: true };
  }
  if (a === 'copy') { await tPut(db, tid, 'copy', { adj: s_(b.adj).slice(0, 1000), lift: s_(b.lift).slice(0, 1000) }); return { ok: true }; }
  if (a === 'remind') { const ids = tArr(b.ids, 200, 20), d = now_().slice(0, 10); if (ids.length) await db.batch(ids.map(i => db.prepare('UPDATE train_stu SET remind=? WHERE id=? AND tid=?').bind(d, i, tid))); return { ok: true }; }
  return { ok: false, msg: '不支援的動作' };
}

// ===== 願望珠寶盒（/wish）=====
// 願望內容在使用者手機上先用他「自己設的密碼」加密（AES-GCM），這裡只存亂碼、鹽和驗證用的雜湊，看不到內容。
// 流程 1（馬克 12-31 晚上）：任何人都可以自己建立盒子（代號英文＋數字、自己的密碼）。
// 流程 2：馬克在 /wish/admin.html 開一個盒子並給一組預設密碼 → 對方第一次用預設密碼登入，一定要先換成自己的密碼才能放願望。
// 預設密碼只用來「開門換密碼」，不參與加密，所以知道預設密碼的人（包括馬克）也解不開內容。不開放自己註冊。
const WCODE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const WMAX = 900000;
const WREG = /^[a-z0-9]{3,20}$/;
const WRESERVED = ['mark', 'admin', 'chunbalance', 'demo', 'test', 'wish', 'root'];
const wTmp = (code, pw) => sha256hex('wish-tmp:' + code + ':' + s_(pw));
async function wBox(db, code) { return await db.prepare('SELECT * FROM wish_box WHERE code=?').bind(code).first(); }
async function wFail(db, code, n) { await db.prepare('UPDATE wish_box SET fail=?, failat=? WHERE code=?').bind(n, Date.now(), code).run(); }
async function wCheck(db, box, hash) {                // 錯 8 次鎖 15 分鐘
  if ((box.fail || 0) >= 8 && Date.now() - (box.failat || 0) < 15 * 60e3) return { ok: false, msg: '密碼錯太多次，請 15 分鐘後再試' };
  if (!hash) { await wFail(db, box.code, (box.fail || 0) + 1); return { ok: false, msg: '密碼不對', bad: 1 }; }
  if (box.fail) await wFail(db, box.code, 0);
  return { ok: true };
}
async function wAuth(db, box, auth, field) { return wCheck(db, box, !!(auth && box[field] && (await sha256hex(s_(auth))) === box[field])); }
const wPub = b => ({ salt: b.salt, wrap: b.wrap, blob: b.blob, ver: b.ver, at: b.at, hasR: !!b.rverifier });
const wNeed = (b, ks) => ks.every(k => s_(b[k]));
async function wishRun(db, b) {
  const a = s_(b.a), code = s_(b.code).toLowerCase().trim(), t = now_();
  if (a === 'adm') {                                   // 馬克：開盒子、重設、刪除、看清單（看不到內容）
    const adm = await member(db, ADMIN);
    if (!adm || !b.pw || s_(b.pw) !== adm.pass) return { ok: false, msg: '密碼不對', bad: 1 };
    const op = s_(b.op);
    if (op === 'add' || op === 'reset') {
      if (!WCODE.test(code)) return { ok: false, msg: '代號只能用英文小寫、數字、-（2～31 字）' };
      if (s_(b.temp).length < 6) return { ok: false, msg: '預設密碼至少 6 個字' };
      const bx = await wBox(db, code);
      if (op === 'add' && bx) return { ok: false, msg: '這個代號已經有盒子了' };
      if (op === 'reset' && !bx) return { ok: false, msg: '找不到這個盒子' };
      const tmp = await wTmp(code, b.temp);
      if (op === 'add') await db.prepare('INSERT INTO wish_box(code,name,tmp,ver,created,at,fail,failat) VALUES(?,?,?,0,?,?,0,0)').bind(code, s_(b.name).slice(0, 40), tmp, t, t).run();
      else await db.prepare('UPDATE wish_box SET tmp=?, salt=NULL, verifier=NULL, wrap=NULL, rsalt=NULL, rverifier=NULL, rwrap=NULL, blob=NULL, ver=0, at=?, fail=0, failat=0 WHERE code=?').bind(tmp, t, code).run();
    }
    if (op === 'del') await db.prepare('DELETE FROM wish_box WHERE code=?').bind(code).run();
    const rows = (await db.prepare('SELECT code, name, created, at, verifier, rverifier FROM wish_box ORDER BY created').all()).results || [];
    return { ok: true, list: rows.map(x => ({ code: x.code, name: x.name || '', created: x.created, last: x.at, state: x.verifier ? 'active' : 'pending', hasR: !!x.rverifier })) };
  }
  if (a === 'register') {                              // 自己建立盒子：代號（英文＋數字）＋自己的密碼
    if (!WREG.test(code)) return { ok: false, msg: '代號只能用英文字母和數字，3～20 個字' };
    let own = false;                                   // 保留代號（例如 mark）：要輸入鈞衡舍管理密碼才能用
    if (WRESERVED.includes(code)) {
      if (!b.adminpw) return { ok: false, reserved: 1, msg: '這是保留的代號，請輸入鈞衡舍管理密碼' };
      const adm = await member(db, ADMIN);
      if (!adm || s_(b.adminpw) !== adm.pass) return { ok: false, reserved: 1, bad: 1, msg: '管理密碼不對' };
      own = true;
    }
    const ex = await wBox(db, code);
    if (ex && !(own && !ex.verifier)) return { ok: false, msg: '這個代號已經有人用了，換一個試試', taken: 1 };
    const nick = s_(b.name).slice(0, 20);
    const ip = await sha256hex('wish-ip:' + (s_(b._ip) || '-')), d = t.slice(0, 13);   // 只存雜湊，不存 IP 本身；以「每小時」計
    // 同一個網路每小時最多 30 個（行動網路、活動 Wi-Fi 常常很多人共用同一個對外 IP，不要擋到正常的人）
    const c = await db.prepare('SELECT n FROM wish_reg WHERE ip=? AND d=?').bind(ip, d).first();
    if (!own && c && c.n >= 30) return { ok: false, limit: 1, msg: '這個網路剛剛建立了很多盒子（可能很多人一起用同一個 Wi-Fi），先暫停一下。請關掉 Wi-Fi 改用手機網路再按一次「建立盒子」，或過一小時再試。' };
    if (!b.salt && !b.verifier) return { ok: true, free: 1 };          // 只查代號能不能用
    if (!nick) return { ok: false, msg: '請填暱稱' };
    if (!wNeed(b, ['salt', 'verifier', 'wrap', 'blob'])) return { ok: false, msg: '資料不完整' };
    if (s_(b.blob).length > WMAX) return { ok: false, msg: '內容太大' };
    const hr = wNeed(b, ['rsalt', 'rverifier', 'rwrap']);
    if (ex) await db.prepare('DELETE FROM wish_box WHERE code=?').bind(code).run();   // 馬克自己先開好、還沒設密碼的空盒子
    try {
      await db.prepare('INSERT INTO wish_box(code,name,tmp,salt,verifier,wrap,rsalt,rverifier,rwrap,blob,ver,created,at,fail,failat) VALUES(?,?,NULL,?,?,?,?,?,?,?,1,?,?,0,0)')
        .bind(code, nick, s_(b.salt), s_(b.verifier), s_(b.wrap), hr ? s_(b.rsalt) : null, hr ? s_(b.rverifier) : null, hr ? s_(b.rwrap) : null, s_(b.blob), t, t).run();
    } catch (e) { return { ok: false, msg: '這個代號已經有人用了，換一個試試', taken: 1 }; }
    await db.prepare('INSERT INTO wish_reg(ip,d,n) VALUES(?,?,1) ON CONFLICT(ip,d) DO UPDATE SET n=n+1').bind(ip, d).run();
    await db.prepare('DELETE FROM wish_reg WHERE d<?').bind(new Date(Date.now() + 8 * 3600e3 - 2 * 864e5).toISOString().replace('T', ' ').slice(0, 13)).run();
    return { ok: true, ver: 1 };
  }
  if (!WCODE.test(code)) return { ok: false, msg: '找不到這個盒子' };
  const box = await wBox(db, code);
  if (!box) return { ok: false, msg: '找不到這個盒子', none: 1 };
  const active = !!box.verifier;
  if (a === 'info') return { ok: true, state: active ? 'active' : 'pending', salt: active ? box.salt : '', name: box.name || '' };
  if (a === 'first') {                                 // 第一次：預設密碼 → 換成自己的密碼
    if (active) return { ok: false, msg: '這個盒子已經設好密碼了，請用你自己的密碼登入' };
    const r = await wCheck(db, box, !!(b.temp && (await wTmp(code, b.temp)) === box.tmp)); if (!r.ok) return r;
    if (!b.salt && !b.verifier) return { ok: true };   // 只驗證預設密碼
    if (!wNeed(b, ['salt', 'verifier', 'wrap', 'blob'])) return { ok: false, msg: '資料不完整' };
    if (s_(b.blob).length > WMAX) return { ok: false, msg: '內容太大' };
    const hr = wNeed(b, ['rsalt', 'rverifier', 'rwrap']);
    await db.prepare('UPDATE wish_box SET tmp=NULL, salt=?, verifier=?, wrap=?, rsalt=?, rverifier=?, rwrap=?, blob=?, ver=1, at=? WHERE code=?')
      .bind(s_(b.salt), s_(b.verifier), s_(b.wrap), hr ? s_(b.rsalt) : null, hr ? s_(b.rverifier) : null, hr ? s_(b.rwrap) : null, s_(b.blob), t, code).run();
    return { ok: true, ver: 1 };
  }
  if (!active) return { ok: false, msg: '這個盒子還沒設定，請先用預設密碼登入', pending: 1 };
  if (a === 'rinfo') return box.rverifier ? { ok: true, rsalt: box.rsalt } : { ok: false, msg: '這個盒子沒有救援碼，請找馬克重設' };
  if (a === 'recover' || a === 'rreset') {             // 用救援碼：拿回鑰匙 → 設新密碼
    const r = await wAuth(db, box, b.rauth, 'rverifier'); if (!r.ok) return r;
    if (a === 'recover') return { ok: true, rwrap: box.rwrap };
    if (!wNeed(b, ['salt', 'verifier', 'wrap'])) return { ok: false, msg: '資料不完整' };
    await db.prepare('UPDATE wish_box SET salt=?, verifier=?, wrap=?, at=? WHERE code=?').bind(s_(b.salt), s_(b.verifier), s_(b.wrap), t, code).run();
    return { ok: true };
  }
  const r = await wAuth(db, box, b.auth, 'verifier'); if (!r.ok) return r;
  if (a === 'load') return { ok: true, ...wPub(box) };
  if (a === 'save') {
    if (!s_(b.blob) || s_(b.blob).length > WMAX) return { ok: false, msg: '內容太大' };
    const res = await db.prepare('UPDATE wish_box SET blob=?, ver=ver+1, at=? WHERE code=? AND ver=?').bind(s_(b.blob), t, code, +b.ver || 0).run();
    if (!res.meta || !res.meta.changes) { const cur = await wBox(db, code); return { ok: false, conflict: true, ...wPub(cur) }; }
    return { ok: true, ver: (+b.ver || 0) + 1, at: t };
  }
  if (a === 'repass') {
    if (!wNeed(b, ['salt', 'verifier', 'wrap'])) return { ok: false, msg: '資料不完整' };
    await db.prepare('UPDATE wish_box SET salt=?, verifier=?, wrap=?, at=? WHERE code=?').bind(s_(b.salt), s_(b.verifier), s_(b.wrap), t, code).run();
    return { ok: true };
  }
  if (a === 'setr') {                                  // 補發／換一組救援碼
    if (!wNeed(b, ['rsalt', 'rverifier', 'rwrap'])) return { ok: false, msg: '資料不完整' };
    await db.prepare('UPDATE wish_box SET rsalt=?, rverifier=?, rwrap=?, at=? WHERE code=?').bind(s_(b.rsalt), s_(b.rverifier), s_(b.rwrap), t, code).run();
    return { ok: true };
  }
  return { ok: false, msg: '不支援的動作' };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const path = new URL(req.url).pathname.replace(/\/+$/, '');
    try {
      if (path === '/kpi') {
        if (req.method === 'GET') {
          const q = Object.fromEntries(new URL(req.url).searchParams);
          return out(q.a ? await kpiRun(env.DB, q) : { ok: true, msg: '分會小幫手 KPI 後台運作中' });
        }
        const b = J(await req.text(), null);
        if (!b) return out({ ok: false, error: '資料格式不對' });
        return out(await kpiRun(env.DB, b));
      }
      if (path === '/book') return await bookFetch(env.DB, req);
      if (path === '/train') {
        if (req.method !== 'POST') { const q = new URL(req.url).searchParams; if (q.get('ics')) return tIcs(q); return out({ ok: true, msg: '訓練與調整記錄後台運作中' }); }
        const b = J(await req.text(), null);
        return out(b ? await trainRun(env.DB, b) : { ok: false, msg: '資料格式不對' });
      }
      if (path === '/wish') { if (req.method !== 'POST') return out({ ok: true, msg: '願望珠寶盒後台運作中' }); const b = J(await req.text(), null); if (b) b._ip = req.headers.get('CF-Connecting-IP') || ''; return out(b ? await wishRun(env.DB, b) : { ok: false, msg: '資料格式不對' }); }
      if (path === '/vote') {
        if (req.method === 'GET') { const q = Object.fromEntries(new URL(req.url).searchParams); return out(q.a === 'poll' || q.a === 'find' || q.a === 'img' ? await voteRun(env.DB, q) : { ok: true, msg: '活動投票後台運作中' }); }
        const b = J(await req.text(), null);
        return out(b ? await voteRun(env.DB, b) : { ok: false, msg: '資料格式不對' });
      }
      if (req.method === 'GET') return out(await doGet(env.DB, new URL(req.url).searchParams));
      if (req.method === 'POST') {
        const b = J(await req.text(), null);
        if (!b) return out({ ok: false, msg: '資料格式不對' });
        return out(await doPost(env.DB, b));
      }
      return out({ ok: false, msg: '不支援' });
    } catch (e) {
      return out({ ok: false, msg: '後台出錯：' + (e && e.message || e) });
    }
  }
};
