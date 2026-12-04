// 把 GIF 轉成 LINE 名片能播的會動 PNG（APNG），超過 300KB 就自動縮小、減色、抽格
// 用到 cards/lib/ 裡的 omggif（讀 GIF）、pako + UPNG（寫 APNG），第一次用才載入
(function (root) {
  const LIMIT = 300 * 1024
  const here = (document.currentScript && document.currentScript.src) || location.href
  const LIB = new URL('lib/', here).href
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = LIB + src; s.onload = ok; s.onerror = () => no(new Error('轉檔工具載入失敗')); document.head.appendChild(s) })
  let ready = null
  const libs = () => ready || (ready = (async () => {
    if (!root.GifReader) await load('omggif.js')
    if (!root.pako) await load('pako.min.js')
    if (!root.UPNG) await load('UPNG.js')
  })())

  // 讀出每一格完整畫面（處理 GIF 的清除方式）
  function decode (u8) {
    const r = new root.GifReader(u8)
    const W = r.width, H = r.height, n = r.numFrames()
    const buf = new Uint8ClampedArray(W * H * 4)
    const frames = [], delays = []
    for (let i = 0; i < n; i++) {
      const f = r.frameInfo(i)
      const keep = f.disposal === 3 ? buf.slice() : null
      r.decodeAndBlitFrameRGBA(i, buf)
      frames.push(buf.slice()); delays.push(Math.max(20, (f.delay || 10) * 10))
      if (f.disposal === 2) {
        for (let y = f.y; y < f.y + f.height && y < H; y++) buf.fill(0, (y * W + f.x) * 4, (y * W + Math.min(W, f.x + f.width)) * 4)
      } else if (keep) buf.set(keep)
    }
    return { W, H, frames, delays }
  }
  // 抽格：每 step 格留一格，時間加總
  function thin (frames, delays, step) {
    if (step <= 1) return { frames, delays }
    const f = [], d = []
    for (let i = 0; i < frames.length; i += step) { f.push(frames[i]); d.push(delays.slice(i, i + step).reduce((a, b) => a + b, 0)) }
    return { frames: f, delays: d }
  }
  function scale (frames, W, H, w, h) {
    const src = document.createElement('canvas'); src.width = W; src.height = H
    const dst = document.createElement('canvas'); dst.width = w; dst.height = h
    const sg = src.getContext('2d'), dg = dst.getContext('2d')
    dg.imageSmoothingQuality = 'high'
    return frames.map(px => {
      sg.putImageData(new ImageData(new Uint8ClampedArray(px), W, H), 0, 0)
      dg.clearRect(0, 0, w, h); dg.drawImage(src, 0, 0, w, h)
      return dg.getImageData(0, 0, w, h).data.buffer
    })
  }
  async function convert (file, progress) {
    await libs()
    const say = m => progress && progress(m)
    say('讀取 GIF…')
    const g = decode(new Uint8Array(await file.arrayBuffer()))
    if (g.frames.length < 2) throw new Error('這個 GIF 不會動，請直接用 JPG 或 PNG')
    const base = Math.max(1, Math.ceil(g.frames.length / 40)) // 最多約 40 格
    const tries = []
    for (const side of [750, 600, 480, 400]) for (const extra of [1, 2]) for (const cnum of [256, 96]) tries.push({ side, cnum, step: base * extra })
    let best = null
    for (const t of tries) {
      const k = Math.min(1, t.side / Math.max(g.W, g.H))
      const w = Math.max(1, Math.round(g.W * k)), h = Math.max(1, Math.round(g.H * k))
      say(`轉檔中（${w}×${h}）…`)
      await new Promise(r => setTimeout(r, 0))
      const { frames, delays } = thin(g.frames, g.delays, t.step)
      const out = root.UPNG.encode(scale(frames, g.W, g.H, w, h), w, h, t.cnum, delays)
      best = { blob: new Blob([out], { type: 'image/png' }), w, h, n: frames.length }
      if (out.byteLength <= LIMIT) return best
    }
    throw new Error('這個 GIF 太大，縮小後還是超過 300KB，請縮短動畫或減少畫面變化')
  }
  root.Gif2Apng = { convert, LIMIT }
})(window)
