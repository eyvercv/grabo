(() => {
  const M = MEDIOS
  const host = document.createElement('div')
  host.dataset.graboControles = ''
  const sombra = host.attachShadow({ mode: 'closed' })
  const css = new CSSStyleSheet()
  css.replaceSync(
    ':host{all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important}' +
    '[hidden]{display:none!important} *{box-sizing:border-box}' +
    '.marco{position:absolute;background:rgba(16,12,10,.14);display:flex;justify-content:flex-end;align-items:flex-start;padding:7px;gap:4px;overflow:hidden;border-radius:4px}' +
    'button{font:600 13px system-ui;border:1px solid #ded8d1;background:#fffaf5;color:#24201d;padding:6px 9px;border-radius:7px;cursor:pointer;pointer-events:auto}' +
    'button:hover{background:#ffe8db} button:focus-visible{outline:2px solid #d03908;outline-offset:2px} button[aria-disabled=true]{opacity:.55;cursor:default}' +
    '.icono{display:grid;place-items:center;padding:0;width:29px;height:29px;box-shadow:0 1px 4px #0003}' +
    'svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}' +
    '.menu,.aviso{position:absolute;background:#fffaf5;color:#24201d;box-shadow:0 4px 20px #0003;border:1px solid #ded8d1;border-radius:9px;font:13px system-ui;padding:8px}' +
    '.menu{pointer-events:auto;display:grid;gap:4px;min-width:145px;max-width:210px;max-height:55vh;overflow:auto}' +
    '.menu button{text-align:left;overflow-wrap:anywhere}.aviso{bottom:16px;right:16px;max-width:min(340px,90vw)}' +
    '.menu.voz{width:min(280px, calc(100vw - 12px));max-width:none}.voz input{width:100%;font:inherit;color:inherit;padding:6px;border:1px solid #ded8d1;border-radius:7px;background:#fff}' +
    '.formato{display:flex;gap:5px}.formato button[aria-pressed=true]{background:#ffe8db}.pistas{display:grid;gap:4px}.voz p{margin:3px;color:#6d6159}'
  )
  sombra.adoptedStyleSheets = [css]
  const crear = (nombre, clase) => {
    const el = document.createElement(nombre)
    el.className = clase
    el.hidden = true
    sombra.append(el)
    return el
  }
  const marco = crear('div', 'marco')
  const menu = crear('div', 'menu')
  const aviso = crear('div', 'aviso')
  aviso.setAttribute('role', 'status')
  let actual, media, temporizador, generacion = 0
  const informar = (texto) => {
    aviso.textContent = texto
    aviso.hidden = false
    clearTimeout(temporizador)
    temporizador = setTimeout(() => { aviso.hidden = true }, 6500)
  }
  const pedir = async (datos) => {
    const r = await chrome.runtime.sendMessage(datos)
    if (!r || r.error) throw new Error(r?.error || 'Vuelve a cargar la página para usar Grabo.')
    return r
  }
  const cerrar = () => {
    generacion++
    menu.hidden = marco.hidden = true
    actual = media = null
  }
  function reelDe(el) {
    const enlace = el.closest('a[href]')
    if (!enlace || !/(^|\.)instagram\.com$/.test(enlace.hostname)) return null
    const esReel = /^\/(?:[\w.]+\/)?(?:reels?|tv)\//.test(enlace.pathname) ||
      enlace.querySelector('video, svg[aria-label*="reel" i], svg[aria-label="Clip" i], svg[aria-label="Vídeo" i], svg[aria-label="Video" i]')
    const url = esReel && M.plataforma(enlace.href)?.url
    return url ? { enlace, url } : null
  }

  function detectar(el) {
    if (!el) return null
    const etiqueta = el.localName
    const propio = el.currentSrc || el.src || el.querySelector('source[src]')?.src || ''
    if (etiqueta === 'img') {
      const srcset = [el.srcset, ...Array.from(el.closest('picture')?.querySelectorAll('source') || [], (s) => s.srcset)]
      const url = M.original(M.mejorSrcset(srcset.filter(Boolean).join(', ')) || propio)
      return url && { tipo: M.tipoDe(url, 'img'), url, titulo: el.alt }
    }
    if (etiqueta === 'video' || etiqueta === 'audio') {
      if (!propio && !el.srcObject) return null
      return { tipo: etiqueta, url: propio, publicacion: M.plataforma(location.href)?.url, titulo: el.getAttribute('aria-label') || el.getAttribute('title'), preview: el.poster }
    }
    if (etiqueta === 'iframe') {
      const pl = M.plataforma(el.src)
      return pl && { tipo: 'video', publicacion: pl.url }
    }
    if (etiqueta === 'a') {
      if (/\.(?:mp3|wav|m4a|flac|opus|ogg|aac)(?:[?#]|$)/i.test(el.href)) return { tipo: 'audio', url: el.href }
      if (/\.(?:avif|gif|jpe?g|png|webp|bmp|mp4|webm|mov)(?:[?#]|$)/i.test(el.href)) return { tipo: M.tipoDe(el.href, 'a'), url: el.href }
    }
    const fondo = getComputedStyle(el).backgroundImage.match(/^url\("(.*)"\)$/)?.[1]
    return fondo && { tipo: M.tipoDe(fondo, 'img'), url: fondo }
  }

  async function ejecutar(accion, recurso, carpeta, extras = {}) {
    menu.hidden = true
    if (accion === 'subtitulos') informar('Descargando subtítulos de YouTube…')
    else if (accion === 'transcribir') informar('Preparando audio y transcripción…')
    else informar(accion === 'guardar' ? 'Guardando vista previa…' : 'Preparando el archivo…')
    let preview = recurso.preview
    if (accion === 'guardar' && !preview && actual?.localName === 'video' && actual.videoWidth && actual.videoHeight) {
      try {
        const lienzo = document.createElement('canvas')
        const escala = Math.min(1, 480 / Math.max(actual.videoWidth, actual.videoHeight))
        lienzo.width = Math.max(1, Math.round(actual.videoWidth * escala))
        lienzo.height = Math.max(1, Math.round(actual.videoHeight * escala))
        lienzo.getContext('2d').drawImage(actual, 0, 0, lienzo.width, lienzo.height)
        preview = lienzo.toDataURL('image/jpeg', .8)
      } catch {}
    }
    try {
      const r = await pedir({ grabo: 'medio', accion, ...recurso, preview, carpeta, ...extras })
      informar(r.texto)
    } catch (e) { informar(e.message) }
  }

  function ubicarMenu(boton) {
    const r = boton.getBoundingClientRect()
    menu.hidden = false
    menu.style.left = Math.max(4, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4)) + 'px'
    menu.style.top = Math.max(4, r.bottom + menu.offsetHeight + 4 < innerHeight ? r.bottom + 4 : r.top - menu.offsetHeight - 4) + 'px'
  }

  function opcion(texto, elegir) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = texto
    b.addEventListener('click', (e) => { if (e.isTrusted) elegir() })
    return b
  }

  async function opcionesVoz(boton) {
    const recurso = media
    const turno = ++generacion
    if (!menu.hidden && menu.dataset.accion === 'voz') { menu.hidden = true; return }
    menu.classList.add('voz')
    menu.dataset.accion = 'voz'
    const local = [
      opcion('Transcribir rápido · TXT', () => ejecutar('transcribir', recurso)),
      opcion('Transcribir con más precisión · TXT', () => ejecutar('transcribir', recurso, undefined, { detallada: true })),
    ]
    const youtube = M.plataforma(recurso.publicacion || recurso.url || location.href)?.nombre === 'YouTube'
    const avisoPistas = document.createElement('p')
    menu.replaceChildren(...local)
    if (youtube) {
      avisoPistas.textContent = 'Buscando subtítulos de YouTube…'
      avisoPistas.setAttribute('role', 'status')
      menu.prepend(avisoPistas)
    }
    ubicarMenu(boton)
    menu.querySelector('button')?.focus({ preventScroll: true })
    if (!youtube) return

    try {
      const { pistas } = await pedir({ grabo: 'medio', accion: 'listar-subtitulos', ...recurso })
      if (turno !== generacion || menu.hidden) return
      if (!pistas.length) { avisoPistas.textContent = 'YouTube no ofrece subtítulos para este vídeo.'; return }
      const buscar = document.createElement('input')
      buscar.type = 'search'
      buscar.placeholder = 'Buscar idioma'
      buscar.setAttribute('aria-label', 'Buscar idioma de subtítulos')
      const formatos = document.createElement('div')
      formatos.className = 'formato'
      const lista = document.createElement('div')
      lista.className = 'pistas'
      let formato = 'txt'
      const elegirFormato = (nuevo) => {
        formato = nuevo
        for (const b of formatos.children) b.setAttribute('aria-pressed', String(b.textContent.toLowerCase() === formato))
      }
      formatos.append(opcion('TXT', () => elegirFormato('txt')), opcion('SRT', () => elegirFormato('srt')))
      elegirFormato('txt')
      const orden = { creador: 0, automático: 1, traducido: 2 }
      const nombres = new Intl.DisplayNames(['es'], { type: 'language' })
      for (const pista of pistas) {
        try { pista.etiqueta = nombres.of(pista.idioma || pista.codigo) }
        catch { pista.etiqueta = pista.nombre }
      }
      const prioridad = (pista) => (pista.idioma || pista.codigo).split('-')[0] === navigator.language.split('-')[0] ? 0 : 1
      pistas.sort((a, b) => orden[a.tipo] - orden[b.tipo] || prioridad(a) - prioridad(b) || a.etiqueta.localeCompare(b.etiqueta, 'es'))
      function pintar() {
        const consulta = buscar.value.trim().toLocaleLowerCase('es')
        lista.replaceChildren(...pistas.filter((p) => (p.etiqueta + ' ' + p.nombre + ' ' + p.codigo + ' ' + p.tipo).toLocaleLowerCase('es').includes(consulta))
          .map((p) => opcion(p.etiqueta + ' · ' + p.tipo, () => ejecutar('subtitulos', recurso, undefined, { idioma: p.codigo, formato }))))
      }
      buscar.oninput = pintar
      pintar()
      avisoPistas.textContent = 'Subtítulos de YouTube'
      menu.replaceChildren(avisoPistas, buscar, formatos, ...local, lista)
      ubicarMenu(boton)
      buscar.focus({ preventScroll: true })
    } catch (error) {
      if (turno === generacion && !menu.hidden) avisoPistas.textContent = error.message
    }
  }

  async function opciones(boton, accion) {
    const recurso = media
    const turno = ++generacion
    menu.classList.remove('voz')
    if (!menu.hidden && menu.dataset.accion === accion) { menu.hidden = true; return }
    menu.hidden = true
    try {
      let acciones
      if (accion === 'guardar') {
        const { carpetas, activa } = await pedir({ grabo: 'carpetas' })
        acciones = carpetas.map((c) => [c === activa ? c + ' ✓' : c, accion, c])
      } else {
        acciones = [['Vídeo original', 'descargar'], ['Solo audio · MP3', 'audio']]
      }
      if (turno !== generacion) return
      menu.dataset.accion = accion
      menu.replaceChildren(...acciones.map(([texto, tarea, carpeta]) => opcion(texto, () => ejecutar(tarea, recurso, carpeta))))
      ubicarMenu(boton)
      menu.querySelector('button')?.focus({ preventScroll: true })
    } catch (e) { informar(e.message) }
  }

  const icono = (label, d, click) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'icono'
    b.title = label
    b.setAttribute('aria-label', label)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(svg.namespaceURI, 'path')
    path.setAttribute('d', d)
    svg.append(path)
    b.append(svg)
    b.addEventListener('click', (e) => { if (e.isTrusted && media && b.getAttribute('aria-disabled') !== 'true') click(b) })
    marco.append(b)
    return b
  }
  icono('Guardar en biblioteca', 'M6 3h12v18l-6-4-6 4z', (b) => opciones(b, 'guardar'))
  const voz = icono('Transcribir audio', 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4', (b) => opcionesVoz(b))
  icono('Descargar', 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4', (b) => {
    if (media.tipo === 'video') opciones(b, 'descargar')
    else ejecutar('descargar', media)
  })

  function mostrar(el, recurso, r) {
    if (!host.isConnected) document.documentElement.append(host)
    if (el !== actual) { menu.hidden = true; generacion++ }
    actual = el
    media = recurso
    const tieneAudio = ['video', 'audio'].includes(recurso.tipo)
    voz.setAttribute('aria-disabled', String(!tieneAudio))
    voz.title = tieneAudio ? 'Transcribir audio' : 'Este recurso no tiene audio'
    marco.hidden = false
    marco.style.left = r.left + 'px'
    marco.style.top = r.top + 'px'
    marco.style.width = r.width + 'px'
    marco.style.height = r.height + 'px'
  }

  function cajaVisible(el) {
    const r = el.getBoundingClientRect()
    let left = Math.max(0, r.left), top = Math.max(0, r.top)
    let right = Math.min(innerWidth, r.right), bottom = Math.min(innerHeight, r.bottom)
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const estilo = getComputedStyle(p)
      if (estilo.overflowX === 'visible' && estilo.overflowY === 'visible') continue
      const caja = p.getBoundingClientRect()
      if (estilo.overflowX !== 'visible') { left = Math.max(left, caja.left); right = Math.min(right, caja.right) }
      if (estilo.overflowY !== 'visible') { top = Math.max(top, caja.top); bottom = Math.min(bottom, caja.bottom) }
    }
    return { left, top, width: right - left, height: bottom - top }
  }

  function buscar(els, punto) {
    const vistos = new Set()
    for (const el of els) {
      if (el === host || el === document.body || el === document.documentElement) continue
      const reel = reelDe(el)
      const poster = reel?.enlace.querySelector('img')
      const video = reel?.enlace.querySelector('video')
      const ancla = video || poster || reel?.enlace || el
      if (vistos.has(ancla)) continue
      vistos.add(ancla)
      const recurso = reel ? {
        ...detectar(video), tipo: 'video', publicacion: reel.url, preview: video?.poster || poster?.currentSrc,
        titulo: reel.enlace.getAttribute('aria-label') || video?.getAttribute('title'),
      } : detectar(el)
      if (!recurso) continue
      const r = cajaVisible(ancla)
      if (r.width < 109 || r.height < 43) continue
      if (punto && (punto.clientX < r.left || punto.clientX >= r.left + r.width ||
          punto.clientY < r.top || punto.clientY >= r.top + r.height)) continue
      mostrar(ancla, recurso, r)
      return
    }
    cerrar()
  }

  let cuadro = 0
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || e.target === host || !menu.hidden || e.buttons) return
    cancelAnimationFrame(cuadro)
    cuadro = requestAnimationFrame(() => buscar(document.elementsFromPoint(e.clientX, e.clientY), e))
  }, { passive: true })
  document.addEventListener('focusin', (e) => {
    if (e.target === host) return
    const el = e.target
    buscar([el.querySelector('video,audio,img') || el, el])
  })
  document.addEventListener('pointerdown', (e) => { if (e.target !== host && !menu.hidden) cerrar() })
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && menu.hidden) cerrar() })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar() })
  addEventListener('scroll', (e) => { if (e.target !== host) cerrar() }, true)
  addEventListener('resize', cerrar)
})()
