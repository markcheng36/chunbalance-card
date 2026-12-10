# 產生要貼到 Cloudflare 的單一檔案：worker.js ＋ kpi/core.js ＋ book.gs → chun-hub.js
import os, sys
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(os.path.dirname(here))
w = open(os.path.join(here, 'worker.js'), encoding='utf-8').read()
core = open(os.path.join(root, 'kpi', 'core.js'), encoding='utf-8').read().replace("if (typeof module !== 'undefined') module.exports = KPI;", '')
book = open(os.path.join(here, 'book.gs'), encoding='utf-8').read()
assert '// @@KPI_CORE@@' in w and '// @@BOOK_GS@@' in w
w = w.replace('// @@KPI_CORE@@', core).replace('  // @@BOOK_GS@@', book)
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, 'chun-hub.js')
open(out, 'w', encoding='utf-8').write(w); print('wrote', out, len(w))
