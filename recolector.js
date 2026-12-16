// Se inyecta en la pestaña después de medios.js; su último valor es lo que recibe el panel.
(() => {
  const M = MEDIOS
  const vw = innerWidth, vh = innerHeight, cx = vw / 2, cy = vh / 2
  const LEJOS = 1e9
  const abs = (u) => { try { return new URL(u, location.href).href } catch { return '' } }
  const caja = (el) => el?.getBoundingClientRect?.() || null
  const seVe = (el) => { const r = caja(el); return !!r && r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' }

  // Lo abierto: un diálogo con medios (vista previa de Instagram, lightbox…) o el bloque del centro de la pantalla.
  function raizFoco() {
    const dialogos = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]')]
      .filter((d) => seVe(d) && d.querySelector('img,video'))
    const centro = document.elementFromPoint(cx, cy)
    // Solo cuenta el diálogo que tapa el centro: avisos de cookies y menús flotantes no son «lo abierto».
    const dialogo = dialogos.find((d) => d.contains(centro))
    if (dialogo) return dialogo
    for (let el = centro; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.matches('article') && el.querySelector('img,video')) return el
      // Un bloque más alto que dos pantallas es la página o la rejilla entera, no algo abierto.
      if (caja(el).height > vh * 2) return null
      if (el.querySelector('img,video')) return el
    }
    return null
  }
  const raiz = raizFoco()

  // Enlace de la publicación que contiene el elemento (para que el motor baje el vídeo entero).
  function enlaceDe(el) {
    for (let p = el, n = 0; p && p !== document.body && n < 10; p = p.parentElement, n++) {
      for (const a of p.querySelectorAll?.('a[href]') || []) { const pl = M.plataforma(a.href); if (pl) return pl.url }
    }
    return M.plataforma(location.href)?.url || ''
  }

  const items = []
  function add(u, tipo, el, extra = {}) {
    u = M.original(abs(u))
    if (!/^(https?:|data:image\/)/.test(u) && !extra.stream) return
    if (u.length > (u.startsWith('data:') ? 2e6 : 8192) || M.esRedLocal(u, location.hostname)) return // enormes o hacia la red interna
    const r = caja(el)
    const w = r?.width || extra.ancho || 0, h = r?.height || extra.alto || 0 // lo que ocupa en pantalla manda
    if (!extra.stream && w && h && ((w < 64 && h < 64) || Math.min(w, h) < 24)) return // iconos y tiras decorativas
    // Oculto (pantalla final de YouTube, artículo tapado por un visor): sale en «Todo», nunca como abierto ni en pantalla.
    const oculto = !extra.stream && !!el && !el.checkVisibility()
    // Dentro de lo abierto, visible = dentro de su recuadro (las otras fotos del carrusel quedan recortadas fuera).
    const marco = raiz && el && raiz.contains(el) ? caja(raiz) : { top: 0, left: 0, bottom: vh, right: vw }
    const visible = !oculto && !!r && r.width > 0 && r.bottom > marco.top && r.right > marco.left && r.top < marco.bottom && r.left < marco.right
    items.push({
      foco: !oculto && !!(raiz && el && raiz.contains(el)), visible,
      dist: r ? Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy) : LEJOS, area: r ? r.width * r.height : 0,
      ...extra,
      url: u, tipo, ancho: extra.ancho || Math.round(r?.width || 0), alto: extra.alto || Math.round(r?.height || 0),
    })
  }

  // Bloque del vídeo (hasta 4 niveles arriba): una foto de otra capa que pasa por encima no es su portada.
  const bloque = (v) => { let p = v; for (let n = 0; n < 4 && p.parentElement && p.parentElement !== document.body; n++) p = p.parentElement; return p }
  const videos = [...document.querySelectorAll('video')].map((v) => ({ r: caja(v), b: bloque(v) })).filter(({ r }) => r?.width && r.height)
  for (const img of document.images) {
    // La portada encima de un vídeo no es lo que se quiere bajar: se baja el vídeo.
    if (videos.some(({ r, b }) => b.contains(img) && M.cubre(caja(img), r))) continue
    const fuentes = [img.srcset, ...[...(img.closest('picture')?.querySelectorAll('source') || [])].map((s) => s.srcset)]
    const u = M.mejorSrcset(fuentes.filter(Boolean).join(', ')) || img.currentSrc || img.src
    const w = img.naturalWidth, h = img.naturalHeight, r = caja(img)
    if ((w && h && w < 64 && h < 64) || (r.width && r.height && r.width < 64 && r.height < 64)) continue // iconos y avatares
    add(u, M.tipoDe(u, 'img'), img, { ancho: w, alto: h })
  }

  for (const v of document.querySelectorAll('video')) {
    const u = v.currentSrc || v.src || v.querySelector('source[src]')?.src || ''
    const poster = v.poster && /^(https?:|data:image\/)/.test(abs(v.poster)) ? abs(v.poster) : ''
    if (u && !M.esStreaming(u)) add(u, M.tipoDe(u, 'video'), v, { ancho: v.videoWidth, alto: v.videoHeight, poster })
    else {
      // Sin fuente y fuera de una plataforma conocida no hay nada que bajar (reproductor vacío o perezoso).
      const pagina = enlaceDe(v) || (u ? location.href : '')
      if (pagina) add(pagina, 'video', v, { stream: true, pagina, poster })
    }
  }

  // Reproductores incrustados (YouTube, Vimeo… dentro de cualquier web): van al motor con su enlace.
  for (const f of document.querySelectorAll('iframe[src]')) {
    const pl = M.plataforma(abs(f.src))
    if (pl) add(pl.url, 'video', f, { stream: true, pagina: pl.url })
  }

  // Fondos CSS: en todo lo abierto y en los estilos en línea del resto.
  const conFondo = new Set(document.querySelectorAll('[style*="background-image"]'))
  if (raiz) for (const el of [...raiz.querySelectorAll('*')].slice(0, 3000)) conFondo.add(el)
  for (const el of conFondo) {
    for (const [, u] of getComputedStyle(el).backgroundImage.matchAll(/url\(["']?(.+?)["']?\)/g)) add(u, M.tipoDe(u, 'img'), el)
  }

  for (const a of document.querySelectorAll('a[href]')) {
    // /wiki/File:x.jpg (MediaWiki) es la página del archivo, no el archivo.
    if (/\.(jpe?g|png|webp|avif|gif|mp4|webm|mov)([?#]|$)/i.test(a.href) && !/\/wiki\/[^/]+:/.test(a.href)) add(a.href, M.tipoDe(a.href, 'a'), a)
  }
  for (const m of document.querySelectorAll('meta[property="og:image"],meta[property="og:video"],meta[property="og:video:secure_url"],meta[name="twitter:image"]')) {
    add(m.content, M.tipoDe(m.content, m.getAttribute('property')?.includes('video') ? 'video' : 'img'), null)
  }

  const portada = M.miniaturaYouTube(location.href)
  // La portada de YouTube queda en «Todo» e «Imágenes», nunca elegida por defecto en lugar del vídeo.
  if (portada) items.push({ url: portada, tipo: 'imagen', ancho: 1280, alto: 720, foco: false, visible: false, dist: LEJOS, area: 0 })

  let enlace = M.plataforma(location.href)
  if (!enlace && raiz) for (const a of raiz.querySelectorAll('a[href]')) { enlace = M.plataforma(a.href); if (enlace) break }

  return { titulo: document.title, pagina: location.href, host: location.hostname, enlace, hayFoco: !!raiz, raiz: raiz ? `${raiz.tagName.toLowerCase()}#${raiz.id}.${String(raiz.className).slice(0, 60)}` : '', items: M.ordenar(items).slice(0, 800) }
})()
