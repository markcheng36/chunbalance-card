-- 分會小幫手・個人版：D1 資料表（在 Cloudflare D1 主控台貼上執行一次）
CREATE TABLE IF NOT EXISTS members (u TEXT PRIMARY KEY, name TEXT, nick TEXT, title TEXT, pass TEXT, plans TEXT, cards TEXT, lim INTEGER, until TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS invites (u TEXT, s TEXT, base TEXT, title TEXT, d TEXT, at TEXT, PRIMARY KEY (u, s));
CREATE TABLE IF NOT EXISTS gains (u TEXT PRIMARY KEY, data TEXT, photo TEXT, logo TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS legacy (k TEXT PRIMARY KEY, d TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS backup (id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT, old TEXT, at TEXT);
