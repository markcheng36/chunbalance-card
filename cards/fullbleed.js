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
  // 最後一張卡下面的小字：製作者＋製作頁連結
  function creditRow (vcard, card, blank) {
    const c = vcard.credit
    return {
      type: 'box', layout: 'vertical', paddingTop: '7px', paddingBottom: '7px',
      backgroundColor: c.bg || card.bgColor || '#f3f2ee',
      ...(blank ? {} : { action: { type: 'uri', label: 'credit', uri: c.link || DEFAULT_LINK } }),
      contents: [{ type: 'text', text: blank ? '　' : (c.text || '電子名片製作：鈞衡舍'), size: 'xxs', color: c.color || '#8b8478', align: 'center', wrap: true }],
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
          // 輪播裡每張卡高度一樣：最後一張有小字，其他張放同高度的空白列（同卡片底色），按鈕下面才不會被撐出一條按鈕色
          ...(vcard.credit ? [creditRow(vcard, card, !last)] : []),
        ],
      },
    }
  }
  function toFlex (vcard) {
    return {
      type: 'flex',
      altText: vcard.altText || '請在手機上查看數位版名片。',
      contents: { type: 'carousel', contents: (vcard.cards || []).map((c, i, all) => renderCard(c, vcard, i === all.length - 1)) },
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
