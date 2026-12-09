// 鈞衡舍滿版名片：把名片資料（vcard）轉成 LINE Flex Message
// 跟 cards/fullbleed-1.txt 的輸出相同，給自己的 LIFF 分享頁（liff-share.html）用
(function (root) {
  const DEFAULT_LINK = 'https://chunbalance.com/'
  const trim = s => String(s == null ? '' : s).trim()
  function renderBtn (btn, vcard, total, pill, vertical) {
    return {
      type: 'box',
      layout: 'vertical',
      flex: 1,
      height: pill ? (vcard.pillHeightPx || '40px') : (vcard.btnHeightPx || '44px'),
      ...(pill ? { cornerRadius: vcard.pillRadius || '10px' } : {}),
      justifyContent: 'center',
      backgroundColor: btn.color || '#3a362f',
      paddingStart: '2px',
      paddingEnd: '2px',
      action: { type: 'uri', label: (btn.text || '按鈕').slice(0, 40), uri: trim(btn.link) || DEFAULT_LINK },
      contents: [{
        type: 'text',
        text: btn.text || '按鈕',
        color: btn.textColor || '#ffffff',
        align: 'center',
        weight: 'bold',
        size: (total >= 3 && !vertical) ? (vcard.btnSize3 || 'xs') : (vcard.btnSize || 'sm'),
        wrap: true,
      }],
    }
  }
  // 輪播最後多一張「我也想做一張」卡：獨立一張，不會撐高其他卡
  function creditBubble (vcard) {
    const c = vcard.credit
    const uri = c.link || DEFAULT_LINK
    const t = (text, size, color, bold) => ({ type: 'text', text, size, color, align: 'center', wrap: true, ...(bold ? { weight: 'bold' } : {}) })
    return {
      type: 'bubble',
      size: vcard.size || 'mega',
      styles: { body: { backgroundColor: c.bg || '#f3f2ee' }, footer: { backgroundColor: c.btnColor || '#6b7355' } },
      body: {
        type: 'box', layout: 'vertical', justifyContent: 'center', spacing: 'sm', paddingAll: '20px',
        action: { type: 'uri', label: 'credit', uri },
        contents: [
          { type: 'image', url: c.logo || 'https://chunbalance.com/images/logo.png', size: 'sm', aspectMode: 'fit', aspectRatio: '1:1' },
          t(c.title || '想要一張這樣的名片？', 'md', '#3a362f', true),
          t(c.line1 || '電子名片製作：鈞衡舍', 'xs', '#8b8478'),
          t(c.line2 || '自己填資料，幾分鐘完成', 'xs', '#8b8478'),
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '0px', height: vcard.btnHeightPx || '44px', justifyContent: 'center',
        action: { type: 'uri', label: '我也想做一張', uri },
        contents: [t(c.btnText || '我也想做一張', 'sm', '#ffffff', true)],
      },
    }
  }
  function renderCard (card, vcard, last) {
    const uri = trim(card.link) || DEFAULT_LINK
    const btns = card.btns || []
    const vertical = (card.btnLayout || vcard.btnLayout) === 'vertical'
    const pill = (card.btnStyle || vcard.btnStyle) === 'pill'
    const row = []
    btns.forEach((btn, i) => {
      if (i && !pill) row.push({ type: 'separator', color: vcard.sepColor || '#ffffff' })
      row.push(renderBtn(btn, vcard, btns.length, pill, vertical))
    })
    const bar = {
      type: 'box',
      layout: vertical ? 'vertical' : 'horizontal',
      spacing: pill ? '8px' : 'none',
      ...(pill ? { paddingAll: '10px', backgroundColor: card.bgColor || '#f3f2ee' } : {}),
      ...(!pill && !vertical ? { height: vcard.btnHeightPx || '44px' } : {}),
      contents: row,
    }
    return {
      type: 'bubble',
      size: vcard.size || 'mega',
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '0px',
        spacing: 'none',
        backgroundColor: pill ? (card.bgColor || '#f3f2ee') : ((btns[btns.length - 1] || {}).color || card.bgColor || '#f3f2ee'),
        contents: [
          {
            type: 'image',
            url: card.image || '',
            size: 'full',
            aspectMode: 'cover',
            aspectRatio: card.ratio || vcard.ratio || '1:1',
            animated: !!card.animated,
            action: { type: 'uri', label: 'open', uri },
          },
          ...(row.length ? [bar] : []),
        ],
      },
    }
  }
  function toFlex (vcard) {
    return {
      type: 'flex',
      altText: vcard.altText || '請在手機上查看數位版名片。',
      contents: { type: 'carousel', contents: [...(vcard.cards || []).map((c, i, all) => renderCard(c, vcard, i === all.length - 1)), ...(vcard.credit ? [creditBubble(vcard)] : [])] },
    }
  }
  // 名片資料 ⇄ 網址參數（JSON → gzip → base64url）
  const b64url = bytes => { let s = ''; bytes.forEach(b => { s += String.fromCharCode(b) }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
  async function encode (vcard) {
    const cs = new CompressionStream('gzip'); const w = cs.writable.getWriter(); w.write(new TextEncoder().encode(JSON.stringify(vcard))); w.close()
    return b64url(new Uint8Array(await new Response(cs.readable).arrayBuffer()))
  }
  async function decode (str) {
    const b = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(b.length)
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i)
    const ds = new DecompressionStream('gzip'); const w = ds.writable.getWriter(); w.write(u); w.close()
    return JSON.parse(await new Response(ds.readable).text())
  }
  root.Fullbleed = { toFlex, encode, decode }
})(typeof window !== 'undefined' ? window : globalThis)
