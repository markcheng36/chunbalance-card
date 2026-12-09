// ===== GAINS 從檔案匯入：Word / PPT / PDF / Excel / 圖片，全部在手機裡讀，不上傳 =====
// 讀出一行一行的文字 → 依 BNI 通用版 GAINS 表的標題對到欄位 → 沒讀到的欄位顯示提示文案
var GI = (function () {
  var LIB = location.href.replace(/[^\/]*$/, '') + 'lib/';
  function loadJs(src) {
    return new Promise(function (ok, bad) {
      if (document.querySelector('script[src="' + src + '"]')) return ok();
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('載入失敗')); };
      document.head.appendChild(s);
    });
  }
  // ---------- 讀檔：回傳一行一行的文字 ----------
  function xmlText(xml, paraTag, textTag) {
    var d = new DOMParser().parseFromString(xml, 'application/xml'), out = [];
    var ps = d.getElementsByTagName(paraTag);
    for (var i = 0; i < ps.length; i++) {
      var ts = ps[i].getElementsByTagName(textTag), s = '';
      for (var j = 0; j < ts.length; j++) s += ts[j].textContent;
      out.push(s);
    }
    return out;
  }
  function readDocx(buf) {
    return loadJs(LIB + 'jszip.min.js').then(function () { return JSZip.loadAsync(buf); }).then(function (z) {
      var f = z.file('word/document.xml'); if (!f) throw new Error('不是 Word 檔');
      return f.async('string');
    }).then(function (x) {
      // 表格：同一列的儲存格用「：」接起來（左邊標題、右邊內容）
      var d = new DOMParser().parseFromString(x, 'application/xml'), out = [];
      var body = d.getElementsByTagName('w:body')[0];
      function para(p) { var ts = p.getElementsByTagName('w:t'), s = ''; for (var j = 0; j < ts.length; j++) s += ts[j].textContent; return s; }
      function walk(node) {
        for (var c = node.firstChild; c; c = c.nextSibling) {
          if (c.nodeName === 'w:p') out.push(para(c));
          else if (c.nodeName === 'w:tbl') {
            var rows = c.getElementsByTagName('w:tr');
            for (var r = 0; r < rows.length; r++) {
              if (rows[r].parentNode !== c) continue;
              var cells = [].filter.call(rows[r].childNodes, function (n) { return n.nodeName === 'w:tc'; });
              var texts = cells.map(function (tc) { return [].map.call(tc.getElementsByTagName('w:p'), para).filter(function (s) { return s.trim(); }); });
              if (texts.length === 2 && texts[0].length === 1 && texts[1].length) { out.push(texts[0][0]); texts[1].forEach(function (s) { out.push(s); }); }
              else texts.forEach(function (t) { t.forEach(function (s) { out.push(s); }); });
            }
          } else if (c.nodeName === 'w:sdt' || c.nodeName === 'w:sdtContent') walk(c);
        }
      }
      walk(body);
      return out;
    });
  }
  function readPptx(buf) {
    return loadJs(LIB + 'jszip.min.js').then(function () { return JSZip.loadAsync(buf); }).then(function (z) {
      var names = Object.keys(z.files).filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); })
        .sort(function (a, b) { return +a.match(/\d+/)[0] - +b.match(/\d+/)[0]; });
      if (!names.length) throw new Error('不是 PPT 檔');
      return Promise.all(names.map(function (n) { return z.file(n).async('string'); }));
    }).then(function (xs) { var out = []; xs.forEach(function (x) { out = out.concat(xmlText(x, 'a:p', 'a:t')); }); return out; });
  }
  function readXlsx(buf) {
    return loadJs(LIB + 'jszip.min.js').then(function () { return JSZip.loadAsync(buf); }).then(function (z) {
      var ss = z.file('xl/sharedStrings.xml'), sh = Object.keys(z.files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); }).sort();
      if (!sh.length) throw new Error('不是 Excel 檔');
      return Promise.all([ss ? ss.async('string') : '', Promise.all(sh.map(function (n) { return z.file(n).async('string'); }))]);
    }).then(function (r) {
      var strs = r[0] ? xmlText(r[0], 'si', 't') : [], out = [];
      r[1].forEach(function (x) {
        var d = new DOMParser().parseFromString(x, 'application/xml'), rows = d.getElementsByTagName('row');
        for (var i = 0; i < rows.length; i++) {
          var cs = rows[i].getElementsByTagName('c'), vals = [];
          for (var j = 0; j < cs.length; j++) {
            var t = cs[j].getAttribute('t'), v = cs[j].getElementsByTagName('v')[0], is = cs[j].getElementsByTagName('t')[0];
            var s = t === 's' && v ? strs[+v.textContent] : t === 'inlineStr' && is ? is.textContent : v ? v.textContent : '';
            if (String(s).trim()) vals.push(String(s));
          }
          if (vals.length === 2 && vals[0].length <= 20) { out.push(vals[0]); vals[1].split('\n').forEach(function (s) { out.push(s); }); }
          else vals.forEach(function (s) { s.split('\n').forEach(function (y) { out.push(y); }); });
        }
      });
      return out;
    });
  }
  function readPdf(buf) {
    return loadJs(LIB + 'pdf.min.js').then(function () {
      pdfjsLib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.js';
      return pdfjsLib.getDocument({ data: buf, cMapUrl: LIB + 'cmaps/', cMapPacked: true }).promise;
    }).then(function (pdf) {
      var jobs = [];
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i).then(function (p) { return p.getTextContent(); }));
      return Promise.all(jobs);
    }).then(function (pages) {
      var out = [];
      pages.forEach(function (tc) {
        // 依 y 座標組成一行
        var line = '', y = null;
        tc.items.forEach(function (it) {
          var yy = Math.round(it.transform[5]);
          if (y !== null && Math.abs(yy - y) > 3) { out.push(line); line = ''; }
          line += it.str; y = yy;
          if (it.hasEOL) { out.push(line); line = ''; y = null; }
        });
        if (line) out.push(line);
      });
      // PDF 一行太長會斷成兩行：上一行接近最長、這行不是項目符號開頭，就接回去
      out = out.filter(function (l) { return l.trim(); });
      var max = 0; out.forEach(function (l) { max = Math.max(max, l.trim().length); });
      var j = [];
      out.forEach(function (l) {
        var prev = j[j.length - 1], t = l.trim();
        if (prev && prev.trim().length >= max * 0.75 && t && !/^\s/.test(l) && !(t.length <= 24 && ruleOf(t)) && !/^([•●○◦▪■□◆◇▶►\-–—＊*·・]|\d{1,2}[\.、．)）])/.test(t)) j[j.length - 1] = prev + t;
        else j.push(l);
      });
      return j;
      return out;
    });
  }
  var _ocr = null;
  function readImage(file, onStep) {
    if (!_ocr) _ocr = loadJs('../kpi/ocr/tesseract.min.js').then(function () {
      var base = location.href.replace(/me\/[^\/]*$/, '') + 'kpi/ocr/';
      return Tesseract.createWorker('chi_tra', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true });
    });
    onStep && onStep('第一次辨識圖片要下載辨識檔（約 9 MB），請稍等…');
    return _ocr.then(function (w) { onStep && onStep('辨識圖片上的字…'); return w.recognize(file); }).then(function (r) {
      return r.data.text.split('\n').map(function (s) {
        s = s.replace(/(\S) (?=\S)/g, function (m, a) { return /[\u3400-\u9fff、，：（）／]/.test(a) ? a : m; });
        s = s.replace(/\s*,\s*/g, '，').replace(/([\u3400-\u9fff])\s*:\s*/g, '$1：').replace(/\s*\/\s*/g, '／');
        return s.replace(/^[_‧·]+\s*/, '').replace(/^\d\s+(?=[\u3400-\u9fffA-Za-z])/, '');   // 項目符號被讀成 2、4、9
      });
    });
  }
  function readFile(file, onStep) {
    var n = file.name.toLowerCase();
    if (/\.(doc|ppt|xls|pages|key|numbers)$/.test(n)) return Promise.reject(new Error('這是舊版或 Mac 格式，請先「另存新檔」成 .docx / .pptx / PDF 再匯入'));
    if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/.test(n)) return readImage(file, onStep);
    return file.arrayBuffer().then(function (buf) {
      if (/\.docx$/.test(n)) return readDocx(buf);
      if (/\.pptx$/.test(n)) return readPptx(buf);
      if (/\.xlsx$/.test(n)) return readXlsx(buf);
      if (/\.pdf$/.test(n) || file.type === 'application/pdf') return readPdf(buf).then(function (ls) {
        if (ls.join('').replace(/\s/g, '').length < 20) throw new Error('這份 PDF 讀不到文字（可能是掃描的圖片），請改用截圖匯入，或自己填');
        return ls;
      });
      throw new Error('這種檔案讀不了，請用 Word、PPT、PDF、Excel 或圖片');
    });
  }

  // ---------- 標題 → 欄位（BNI 通用版 GAINS 表）----------
  // 順序有關係：比較長、比較特別的放前面
  var RULES = [
    ['name', /^(姓名|名字|中文名)$/], ['nick', /^(英文名|暱稱|英文名字)$/], ['chapter', /^(分會|所屬分會|BNI分會)$/],
    ['phone', /^(電話|手機|聯絡電話|行動電話)$/], ['line_url', /^LINE( ?ID)?$/i], ['ig_url', /^(IG|Instagram)$/i], ['fb_url', /^(FB|Facebook|臉書)$/i],
    ['gw_secret', /不為人知|秘密/], ['gw_wish', /願望|夢想/], ['gw_key', /成功.{0,2}關鍵/],
    ['gw_personal', /家庭|家人|配偶|孩子|子女|寵物|業餘愛好|業餘|嗜好|休閒活動|休閒|感興趣的活動|居住地|個人資訊|個人資料/],
    ['gw_circle', /人脈圈|Power ?Team|強力團隊|合作夥伴|互補產業|異業/i],
    ['gw_client', /最近.{0,3}客戶|現有客戶|服務過的客戶|代表客戶/],
    ['gw_bad', /不適合(的)?(引薦|客戶|對象)?|不好的引薦|不要的引薦|不接/],
    ['gw_good', /好的引薦|一般引薦|好引薦/],
    ['gw_best', /最適合|理想.{0,2}(客戶|引薦)|夢幻|目標客戶|目標市場|理想的引薦/],
    ['gw_script', /怎麼.{0,4}介紹|如何.{0,4}介紹|介紹我|引薦話術|話術|關鍵字句|介紹詞/],
    ['gw_usp', /獨特|USP|銷售主張|優勢|特色|與眾不同/i],
    ['gw_product', /主要產品|產品|服務項目|主要服務/],
    ['gw_dance', /Dance ?Card|一句話|自我介紹標語/i],
    ['gw_goal_bni', /BNI.{0,4}目標|商業目標|事業目標|^G\b|^目標$|^Goals?$/i],
    ['gw_goal_long', /年.{0,3}目標|長期目標|個人目標|人生目標/],
    ['gw_a', /成就|Accomplishments?|^A\b/i], ['gw_i', /興趣|Interests?|^I\b/i], ['gw_n', /人脈|Networks?|^N\b/i],
    ['gw_s', /技能|專長|證照|Skills?|^S\b/i],
    ['gw_company', /^(公司|公司名稱|公司名|品牌|商號|企業名稱)$/], ['gw_job', /^(職業|職稱|專業|產業別|行業|專業類別)$/],
    ['gw_exp', /經驗|年資|資歷|前一份工作/], ['gw_location', /^(地點|工作地點|地區|服務地區|所在地)$/]
  ];
  var SKIP = /^(GAINS ?表?|GAINS ?(Profile|Exchange)|商業資訊|個人資訊|商業|個人|引薦指南|BNI)$/i;
  function clean(s) { return String(s).replace(/[\ue000-\uf8ff]/g, '').replace(/[\u00a0\u3000\t]+/g, ' ').trim(); }
  function bare(s) { return s.replace(/^[\s\d一二三四五六七八九十０-９]{0,3}[\.、．:)）]\s*/, '').replace(/[（(][^）)]*[）)]/g, '').replace(/[\s:：★●■◆▶►•\-–—＊*#]/g, ''); }
  // strict（「標題：內容」那種）：標題大部分都要是關鍵字，避免「統計程式證照：…」被當成標題
  function ruleOf(h, strict) {
    var b = bare(h); if (!b || b.length > 24) return null;
    var b2 = /[\u3400-\u9fff]/.test(b) ? b.replace(/[A-Za-z]+/g, '') : b;   // 「A 成就 Accomplishments」只看中文
    for (var i = 0; i < RULES.length; i++) {
      var m = b.match(RULES[i][1]); if (!m) continue;
      if (!strict) return RULES[i][0];
      var m2 = b2.match(RULES[i][1]); if (m2 && m2[0].length / b2.length >= 0.5) return RULES[i][0];
    }
    return null;
  }
  function bullet(s) { return s.replace(/^\s*([•●○◦▪■□◆◇▶►\-–—＊*·・✓✔☐☑]|\d{1,2}[\.、．)）]|[（(]\d{1,2}[）)])\s*/, '').trim(); }
  function parse(lines) {
    var got = {}, cur = null, rest = [], pend = '';
    lines.map(clean).filter(Boolean).forEach(function (ln) {
      if (SKIP.test(bare(ln))) return;
      var m = ln.match(/^([^：:]{1,18})[：:]\s*(.*)$/), k;
      if (!(m && ruleOf(m[1], true))) { var m3 = ln.match(/^(\S{1,8})\s+(\S.*)$/); if (m3 && ruleOf(m3[1], true) && !/^[A-Za-z]$/.test(m3[1])) m = m3; }   // PDF 表格：「姓名 鄭鴻鈞」
      if (m && (k = ruleOf(m[1], true))) { cur = k; got[k] = got[k] || []; if (m[2]) got[k].push(k === 'gw_personal' ? clean(m[1]) + '：' + m[2] : m[2]); return; }
      if (ln.length <= 24 && (k = ruleOf(ln, ln.length > 10))) { cur = k; got[k] = got[k] || []; if (k === 'gw_personal' && !/個人/.test(ln)) pend = bare(ln); return; }
      if (pend && cur === 'gw_personal') { ln = pend + '：' + ln; pend = ''; }
      if (cur) got[cur].push(ln); else rest.push(ln);
    });
    for (var k in got) { got[k] = got[k].map(bullet).filter(Boolean); if (!got[k].length) delete got[k]; }
    return { got: got, rest: rest };
  }
  return { readFile: readFile, parse: parse };
})();
