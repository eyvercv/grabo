const M = MEDIOS
const HOST = 'com.eyvercv.media_downloader'
const $ = (s) => document.querySelector(s)
const ETIQUETA = { imagen: 'Imagen', gif: 'GIF', video: 'Vídeo' }
// ?tab=<id> fija la pestaña (pruebas); en el panel lateral se sigue a la pestaña activa.
const FIJA = Number(new URLSearchParams(location.search).get('tab')) || null
let datos = null, filtro = 'pantalla', tocado = false, ultimo = 0, espera = null
const elegidos = new Set()

const estado = (t) => { $('#estado').textContent = t; return t }
const enPantalla = (i) => i.foco || i.visible
const visibles = () => datos.items.filter((i) => filtro === 'todo' || (filtro === 'pantalla' ? enPantalla(i) : i.tipo === filtro))

async function pestana() {
  if (FIJA) return chrome.tabs.get(FIJA)
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  return t
}

function vacio(texto) {
  datos = null
  for (const s of ['#motor', '#sec-foco', '#sec-resto']) $(s).hidden = true
  $('#cuenta').textContent = '0 medios'
  $('#vacio-txt').textContent = texto
  $('#vacio').hidden = false
  contar()
}

/** Lee lo que hay en la pestaña. Se repite al cambiar de pestaña, de URL o al volver al panel. */
function escanear(ya) {
  clearTimeout(espera)
  espera = setTimeout(leer, ya ? 0 : 250)
}

let turno = 0
async function leer() {
  ultimo = Date.now()
  const mio = ++turno // al cambiar rápido de pestaña, solo vale la última lectura
  const tab = await pestana().catch(() => null)
  if (!tab?.id) return vacio('No hay ninguna pestaña activa.')
  let nuevo
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['medios.js', 'recolector.js'] })
    nuevo = r.result
  } catch {
    if (mio === turno) vacio('Chrome no deja leer esta página (ajustes, tienda, PDF o pestaña nueva).')
    return
  }
  if (mio !== turno) return
  const clave = `listas-${tab.id}`
  // Nada hacia la red interna: ni siquiera si lo pidió la propia página.
  nuevo.listas = ((await chrome.storage.session.get(clave))[clave] || []).filter((l) => !M.esRedLocal(l.url, nuevo.host))
  if (mio !== turno) return
  nuevo.clave = clave
  // Reproductor que no está a la vista del recolector (iframe de otra web): su lista de vídeo lo delata.
  if (nuevo.listas.length && !nuevo.enlace && !nuevo.items.some((i) => i.stream)) {
    nuevo.items.unshift({ stream: true, tipo: 'video', url: nuevo.pagina, pagina: nuevo.pagina, foco: false, visible: true, ancho: 0, alto: 0 })
  }
  const otraPagina = !datos || datos.pagina !== nuevo.pagina
  datos = nuevo
  if (otraPagina || !tocado) {
    tocado = false
    elegidos.clear()
    // Lo abierto llega elegido: es lo que casi siempre se quiere bajar.
    datos.items.filter((i) => i.foco).slice(0, 20).forEach((i) => elegidos.add(i.url))
  } else for (const u of [...elegidos]) if (!datos.items.some((i) => i.url === u)) elegidos.delete(u)

  const stream = datos.items.find((i) => i.stream && i.foco) || datos.items.find((i) => i.stream)
  const enlace = datos.enlace || (stream && { nombre: datos.host, url: stream.pagina })
  $('#motor').hidden = !enlace
  if (enlace) {
    $('#motor-titulo').textContent = `Vídeo abierto · ${enlace.nombre}`
    $('#motor-url').textContent = enlace.url
    const abierto = stream?.pagina === enlace.url ? stream : { stream: true, tipo: 'video', url: enlace.url, pagina: enlace.url }
    $('#motor-btn').onclick = () => bajar([abierto])
    adelantar(abierto)
  }
  pintar()
}

const duracion = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Miniatura de la tarjeta. Un vídeo con archivo se ve en movimiento al pasar el ratón (o siempre, con auto). */
function vista(i, auto = false) {
  const caja = document.createElement('div')
  caja.className = 'thumb'
  const esVideo = i.tipo === 'video' || /\.(mp4|webm|mov|m4v|ogv)([?#]|$)/i.test(i.url)
  const sin = () => Object.assign(document.createElement('span'), { className: 'sin', textContent: ETIQUETA[i.tipo] })
  // Lo que se ve va siempre primero; la marca ▶ queda detrás y sobrevive a los cambios.
  const poner = (el) => (caja.firstChild ? caja.firstChild.replaceWith(el) : caja.append(el))
  const conImagen = (src) => {
    if (!src) return poner(sin())
    const img = document.createElement('img')
    img.src = src; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'
    img.onerror = () => img.replaceWith(sin())
    poner(img)
  }
  if (esVideo && !i.stream) {
    const v = document.createElement('video')
    Object.assign(v, { src: i.url, muted: true, loop: true, playsInline: true, preload: auto || !i.poster ? 'metadata' : 'none', poster: i.poster || '', autoplay: auto })
    v.onerror = () => conImagen(i.poster)
    poner(v)
    if (!auto) {
      caja.onpointerenter = () => v.play().catch(() => {})
      caja.onpointerleave = () => v.pause()
    }
  } else conImagen(esVideo ? i.poster : i.url)
  if (esVideo) {
    const marca = Object.assign(document.createElement('span'), { className: 'play', textContent: '▶\uFE0E' })
    caja.querySelector('video')?.addEventListener('loadedmetadata', (e) => { if (isFinite(e.target.duration)) marca.textContent = `▶\uFE0E ${duracion(e.target.duration)}` })
    caja.append(marca)
  }
  return caja
}

function tarjeta(i) {
  const t = document.createElement('div')
  t.className = 'tile'; t.tabIndex = 0
  t.setAttribute('role', 'checkbox')
  t.setAttribute('aria-checked', elegidos.has(i.url))
  t.setAttribute('aria-label', `${ETIQUETA[i.tipo]} ${i.stream ? i.pagina : M.nombreArchivo(i.url, i.tipo, 0)}`)
  const directo = i.stream && enInstagram() && M.instagram(i.pagina) // baja con la sesión abierta, sin motor
  t.title = directo ? `Vídeo de Instagram: ${i.pagina}` : i.stream ? `Al motor: ${i.pagina}` : i.url
  const alternar = () => {
    tocado = true
    elegidos.has(i.url) ? elegidos.delete(i.url) : elegidos.add(i.url)
    t.setAttribute('aria-checked', elegidos.has(i.url))
    contar()
  }
  t.onclick = alternar
  t.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); alternar() } }

  const info = document.createElement('div')
  info.className = 'info'
  const tipo = Object.assign(document.createElement('b'), { textContent: i.stream && !directo ? 'Motor' : ETIQUETA[i.tipo] })
  if (i.stream && !directo) tipo.className = 'red'
  const medidas = Object.assign(document.createElement('span'), { className: 'muted', textContent: i.ancho && i.alto ? `${i.ancho}×${i.alto}` : '' })
  const uno = Object.assign(document.createElement('button'), { type: 'button', className: 'uno', textContent: '↓', title: 'Descargar solo esta' })
  uno.setAttribute('aria-label', 'Descargar solo esta')
  uno.onclick = (e) => { e.stopPropagation(); bajar([i]) }
  info.append(tipo, medidas, uno)

  t.append(vista(i), info, Object.assign(document.createElement('span'), { className: 'check' }))
  return t
}

function pintar() {
  const lista = visibles()
  const foco = lista.filter((i) => i.foco), resto = lista.filter((i) => !i.foco)
  // Un reproductor en streaming no trae miniatura: si lo abierto es él y una sola imagen, esa es su portada.
  const portadas = foco.filter((i) => i.tipo === 'imagen'), sueltos = foco.filter((i) => i.stream && !i.poster)
  if (portadas.length === 1 && sueltos.length === 1) sueltos[0].poster = portadas[0].url
  $('#grid-foco').replaceChildren(...foco.map(tarjeta))
  $('#grid-resto').replaceChildren(...resto.map(tarjeta))
  $('#titulo-resto').textContent = filtro === 'pantalla' ? 'También en pantalla' : 'Resto de la página'
  $('#sec-foco').hidden = !foco.length
  $('#sec-resto').hidden = !resto.length
  $('#vacio').hidden = !!lista.length
  if (!lista.length) $('#vacio-txt').textContent = filtro === 'pantalla' ? 'Nada a la vista: prueba «Todo».' : 'No hay medios de este tipo aquí.'
  $('#cuenta').textContent = `${datos.items.length} medios`
  $('#elegir [data-e="foco"]').disabled = !datos.items.some((i) => i.foco)
  contar()
}

function contar() {
  if (bajando) return
  $('#btn-bajar').textContent = `Descargar (${elegidos.size})`
  $('#btn-bajar').disabled = !elegidos.size || !datos
}

const FALTA_MOTOR = 'falta instalar el motor de vídeo: abre motor\\instalar.bat una vez y repite'

// El motor queda encendido mientras el panel está abierto: arrancar Python y yt-dlp cuesta más de un segundo.
let puerto = null, primerId = 0
const oyentes = new Set()
function conectar() {
  if (puerto) return puerto
  const p = puerto = chrome.runtime.connectNative(HOST)
  p.onMessage.addListener((m) => oyentes.forEach((f) => f(m)))
  p.onDisconnect.addListener(() => {
    const motivo = chrome.runtime.lastError?.message || ''
    if (puerto === p) puerto = null
    oyentes.forEach((f) => f({ caido: motivo }))
  })
  return p
}

/** El motor lee ya la página del vídeo abierto; al pulsar Descargar solo le queda bajarlo. */
const adelantados = new Set()
function adelantar(i) {
  if (bajando) return
  const { url, pagina } = pedido(i)
  if (adelantados.has(url + pagina)) return
  adelantados.add(url + pagina)
  try { conectar().postMessage({ preparar: { url, pagina } }) } catch {}
}

/** Baja vídeos con el motor nativo: Chrome lo arranca al conectar, no hay nada que encender. */
function motor(pedidos, p) {
  return new Promise((listo) => {
    const base = primerId
    primerId += pedidos.length
    const avances = pedidos.map(() => ({ bytes: 0, total: 0 })), pendientes = new Set(pedidos.keys())
    const archivos = [], fallos = []
    const acabar = () => { $('#btn-cancelar').hidden = true; oyentes.delete(oir); listo({ archivos, fallos }) }
    const sumar = (k) => avances.reduce((n, a) => n + a[k], 0)
    const oir = (m) => {
      if (m.caido !== undefined) {
        const error = /not found|forbidden/i.test(m.caido) ? FALTA_MOTOR : 'el motor de vídeo se cerró: abre motor\\instalar.bat para repararlo'
        for (const n of pendientes) fallos.push({ n, error })
        return acabar()
      }
      m = { ...m, id: m.id - base }
      if (!pendientes.has(m.id)) return
      if (m.estado === 'progreso') {
        if (m.fase === 'uniendo') { if (pendientes.size === 1) p.texto('Uniendo vídeo y audio…'); return }
        avances[m.id] = m
      } else {
        pendientes.delete(m.id)
        if (m.estado === 'listo') { archivos.push(...m.archivos); avances[m.id].bytes = avances[m.id].total } else fallos.push({ n: m.id, error: m.error })
        if (!pendientes.size) return acabar()
      }
      p.avance(sumar('bytes'), avances.every((a) => a.total) ? sumar('total') : 0, pedidos.length - pendientes.size)
    }
    oyentes.add(oir)
    let enviar
    try { const pt = conectar(); enviar = (m) => pt.postMessage(m) } catch (e) { return oir({ caido: e.message }) }
    $('#btn-cancelar').onclick = () => { for (const n of pendientes) enviar({ cancelar: base + n }) }
    $('#btn-cancelar').hidden = false
    pedidos.forEach((x, id) => enviar({ id: base + id, ...x }))
  })
}

/** Lo que el motor necesita saber de un vídeo. Se arma antes de empezar: cambiar de pestaña no lo altera. */
function pedido(i) {
  const suya = i.stream && (i.pagina === datos.pagina || datos.items.filter((x) => x.stream).length === 1)
  const listas = suya ? datos.listas : []
  return {
    url: i.stream ? i.pagina : i.url,
    manifiestos: listas.map((l) => l.url),
    pagina: /^https?:/.test(listas.at(-1)?.de) && new URL(listas.at(-1).de).origin !== new URL(datos.pagina).origin ? `${listas.at(-1).de}/` : datos.pagina,
    titulo: i.nombre?.replace(/\.\w+$/, '') || datos.titulo, sitio: datos.host.replace(/^www\./, ''),
    calidad: $('#calidad').value, varios: !!M.plataforma(i.pagina),
  }
}

const PARALELAS = 8
const mb = (b) => b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`
const SIN_DATOS_MS = 30000, MAX_EN_ZIP = 500 * 1048576 // más grande: lo baja Chrome aparte, sin pasar por la memoria del panel
let bajando = false, ocultar = null

/** Tarjeta de progreso del pie: vista previa, barra y cifras en vivo. */
function barra(lista, titulo) {
  const t0 = performance.now(), caja = $('#bajada')
  clearTimeout(ocultar)
  caja.hidden = false
  caja.className = 'bajada'
  $('#bajada-vista').replaceChildren(vista(lista.find((i) => i.tipo === 'video') || lista[0], true))
  $('#bajada-titulo').textContent = titulo
  $('#btn-bajar').classList.add('cargando')
  $('#btn-bajar').disabled = true
  $('#btn-bajar').textContent = 'Descargando…'
  const pintarBarra = (pct, texto) => {
    caja.classList.toggle('indef', pct == null)
    $('#barra-i').style.width = pct == null ? '' : `${pct}%`
    $('#barra').setAttribute('aria-valuenow', pct ?? 0)
    $('#bajada-detalle').textContent = texto
  }
  pintarBarra(null, 'Empezando…')
  return {
    texto: (t) => pintarBarra(100, t),
    avance(bytes, total, hechos = 0) {
      const vel = bytes / Math.max(0.25, (performance.now() - t0) / 1000)
      const pct = total ? Math.min(100, Math.round((bytes / total) * 100)) : lista.length > 1 ? Math.round((hechos / lista.length) * 100) : null
      pintarBarra(pct, [lista.length > 1 && `${hechos}/${lista.length}`, total ? `${mb(bytes)} de ${mb(total)}` : bytes && mb(bytes), bytes && `${mb(vel)}/s`].filter(Boolean).join(' · '))
    },
    fin(ok, texto) {
      pintarBarra(100, texto)
      caja.classList.add(ok ? 'ok' : 'mal')
      $('#bajada-titulo').textContent = ok ? '✓ Listo' : 'Algo falló'
      $('#btn-bajar').classList.remove('cargando')
      contar()
      clearTimeout(ocultar)
      ocultar = setTimeout(() => { if (!bajando) { caja.hidden = true; $('#bajada-vista').replaceChildren() } }, 6000)
    },
  }
}

/** Sigue una descarga de Chrome hasta que termina, avisando del progreso. */
function seguir(id, p) {
  let ultimos = -1, desde = Date.now()
  return new Promise((listo) => {
    const mirar = async () => {
      try {
        const [d] = await chrome.downloads.search({ id })
        if (!d) return listo({ state: 'interrupted', error: 'cancelada' })
        p?.avance(d.bytesReceived, d.totalBytes > 0 ? d.totalBytes : 0)
        if (d.bytesReceived !== ultimos) { ultimos = d.bytesReceived; desde = Date.now() }
        // Parada sin avanzar: el panel se libera y Chrome la sigue intentando por su cuenta.
        if (d.state === 'in_progress' && Date.now() - desde > SIN_DATOS_MS) listo({ state: 'interrupted', error: 'sin avanzar; sigue en las descargas de Chrome' })
        else if (d.paused) listo({ state: 'interrupted', error: 'en pausa en Chrome' })
        else if (d.state === 'in_progress') setTimeout(mirar, 150)
        else listo(d)
      } catch (e) { listo({ state: 'interrupted', error: e.message }) }
    }
    mirar()
  })
}

const enInstagram = () => /(^|\.)instagram\.com$/.test(datos?.host || '')
const nombreDe = (i, n) => i.nombre || M.nombreArchivo(i.url, i.tipo, n)

// Se ejecuta en la pestaña de Instagram, con la sesión que ya está abierta ahí. El número es el identificador público de su web.
const pedirInstagram = async (id) => {
  const r = await fetch(`/api/v1/media/${id}/info/`, { headers: { 'X-IG-App-ID': '936619743392459' }, signal: AbortSignal.timeout(15000) })
  return r.ok ? r.json() : null
}

/** Cambia los vídeos de Instagram por su MP4. Lo que no se pueda resolver se queda como estaba y va al motor. */
async function resolver(items) {
  const salida = []
  for (const i of items) {
    const ig = i.stream && enInstagram() && M.instagram(i.pagina)
    let urls = []
    if (ig) {
      try {
        const [r] = await chrome.scripting.executeScript({ target: { tabId: (await pestana()).id }, func: pedirInstagram, args: [ig.id] })
        urls = M.videosInstagram(r.result)
      } catch {}
    }
    if (urls.length) urls.forEach((url, n) => salida.push({ url, tipo: 'video', poster: i.poster, nombre: `instagram-${ig.codigo}${urls.length > 1 ? `-${n + 1}` : ''}.mp4` }))
    else salida.push(i)
  }
  return salida
}

const guardar = (url, filename) => chrome.downloads.download({ url, filename, conflictAction: 'uniquify' })

async function uno(i, carpeta, p) {
  const d = await seguir(await guardar(i.url, `${carpeta}/${nombreDe(i, 1)}`), p)
  if (d.state !== 'complete') throw new Error(d.error || 'interrumpida')
  return `Guardado en Descargas/${carpeta}/${d.filename.split(/[\\/]/).pop()}.`
}

/** Varios archivos: se bajan en paralelo dentro del panel y salen en un solo ZIP. */
async function varios(lista, carpeta, p) {
  const recibido = lista.map(() => 0), tamano = lista.map(() => 0), archivos = [], fallidos = []
  let siguiente = 0, hechos = 0
  const sumar = (xs) => xs.reduce((a, b) => a + b, 0)
  const avisar = () => p.avance(sumar(recibido), tamano.every(Boolean) ? sumar(tamano) : 0, hechos)
  async function trabajador() {
    while (siguiente < lista.length) {
      const n = siguiente++, i = lista[n]
      // Un servidor que deja de mandar datos no puede colgar el panel: 30 s callado y se aborta.
      const corte = new AbortController()
      let reloj = setTimeout(() => corte.abort(), SIN_DATOS_MS)
      try {
        const r = await fetch(i.url, { credentials: 'include', signal: corte.signal })
        if (!r.ok || !r.body) throw new Error(r.status)
        if (M.esRedLocal(r.url, datos.host)) throw new Error('redirigido a la red interna')
        tamano[n] = Number(r.headers.get('content-length')) || 0
        if (tamano[n] > MAX_EN_ZIP) throw new Error('grande')
        const lector = r.body.getReader(), trozos = []
        let crc = 0
        for (;;) {
          const { done, value } = await lector.read()
          if (done) break
          clearTimeout(reloj); reloj = setTimeout(() => corte.abort(), SIN_DATOS_MS)
          crc = ZIP.crc32(crc, value); trozos.push(value); recibido[n] += value.length
          if (recibido[n] > MAX_EN_ZIP) throw new Error('grande')
          avisar()
        }
        tamano[n] = recibido[n]
        archivos[n] = { nombre: nombreDe(i, n + 1), crc, datos: new Blob(trozos) }
      } catch (e) {
        recibido[n] = 0
        // lo de la red interna no se reintenta aparte
        if (e.message !== 'redirigido a la red interna') fallidos.push(i)
      } finally { clearTimeout(reloj); corte.abort() }
      hechos++
      avisar()
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALELAS, lista.length) }, trabajador))

  const enZip = archivos.filter(Boolean)
  let texto = ''
  if (enZip.length) {
    const url = URL.createObjectURL(ZIP.crear(enZip))
    const fecha = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19).replace(/[T:]/g, '-') // hora local
    let d
    try { d = await seguir(await guardar(url, `${carpeta}/grabo-${fecha}.zip`)) } finally { URL.revokeObjectURL(url) }
    if (d.state !== 'complete') throw new Error(d.error || 'interrumpida')
    texto = `ZIP con ${enZip.length} archivo${enZip.length === 1 ? '' : 's'} en Descargas/${carpeta}.`
  }
  // Lo que el panel no pudo leer (servidor que exige su página de origen) lo baja Chrome uno a uno.
  let sueltos = 0
  for (const i of fallidos) { try { await guardar(i.url, `${carpeta}/${nombreDe(i, 0)}`); sueltos++ } catch {} }
  if (!enZip.length && !sueltos) throw new Error('no se pudo bajar nada')
  if (fallidos.length) texto += ` ${sueltos} aparte${sueltos < fallidos.length ? ` · ${fallidos.length - sueltos} fallaron` : ''}.`
  return texto.trim()
}

async function bajar(items) {
  if (bajando) return
  bajando = true
  // Sin esta carpeta fijada antes, cambiar de pestaña mientras se resuelve cambiaría el destino.
  const carpeta = `Grabo/${datos.host.replace(/^www\./, '') || 'pagina'}`, deInstagram = enInstagram()
  const avisos = []
  $('#btn-bajar').disabled = true
  try {
    const pedidos = new Map(items.map((i) => [i, pedido(i)]))
    items = await resolver(items)
    const videos = items.filter((i) => i.stream || i.tipo === 'video')
    const directos = items.filter((i) => !videos.includes(i))
    if (videos.length) {
      const p = barra(videos, videos.length > 1 ? `Bajando ${videos.length} vídeos` : 'Bajando vídeo')
      const { archivos, fallos } = await motor(videos.map((i) => pedidos.get(i) || pedido(i)), p)
      // Un vídeo con archivo propio no depende del motor (ni de que el sitio lo acepte): lo baja Chrome.
      const propios = fallos.filter((f) => !videos[f.n].stream && f.error !== 'cancelada')
      directos.push(...propios.map((f) => videos[f.n]))
      const perdidos = fallos.filter((f) => !propios.includes(f))
      if (archivos.length) {
        try { conectar().postMessage({ revelar: archivos[0] }) } catch {}
      }
      if (archivos.length) avisos.push(`${archivos.length} vídeo${archivos.length === 1 ? '' : 's'} en Descargas/${carpeta}.`)
      for (const e of new Set(perdidos.map((f) => f.error))) avisos.push(`No se pudo: ${e}.`)
      if (deInstagram && perdidos.some((f) => M.instagram(videos[f.n].pagina))) avisos.push('Instagram no entregó el vídeo: abre tu sesión en esa pestaña y repite.')
      p.fin(!perdidos.length, avisos.join(' ') || 'Lo baja Chrome…')
    }
    if (directos.length) {
      const p = barra(directos, directos.length > 1 ? `Comprimiendo ${directos.length} archivos en un ZIP` : 'Descargando')
      let ok = true, aviso
      try {
        aviso = directos.length === 1 ? await uno(directos[0], carpeta, p) : await varios(directos, carpeta, p)
      } catch (e) {
        ok = false
        aviso = `La descarga falló (${e.message}).`
      }
      avisos.push(aviso)
      p.fin(ok, aviso)
    }
  } catch (e) { avisos.push(`La descarga falló (${e.message}).`) } finally { bajando = false }
  $('#btn-bajar').classList.remove('cargando')
  estado(avisos.join(' '))
  contar()
}

function filtrar(f) {
  filtro = f
  for (const x of $('#filtros').children) x.classList.toggle('is-active', x.dataset.f === f)
  pintar()
}
$('#filtros').onclick = (e) => {
  const b = e.target.closest('button[data-f]')
  if (b && datos) filtrar(b.dataset.f)
}
// Elegir cambia también el filtro: lo elegido queda siempre a la vista.
$('#elegir').onclick = (e) => {
  const que = e.target.closest('button[data-e]')?.dataset.e
  if (!que || !datos) return
  tocado = true
  elegidos.clear()
  datos.items.filter((i) => que === 'todo' || (que === 'foco' ? i.foco : i.tipo === que)).forEach((i) => elegidos.add(i.url))
  filtrar(que === 'foco' ? 'pantalla' : que === 'nada' ? filtro : que)
}
$('#calidad').value = localStorage.calidad || 'max'
$('#calidad').onchange = (e) => { localStorage.calidad = e.target.value }
$('#btn-bajar').onclick = () => bajar(datos.items.filter((i) => elegidos.has(i.url)))
$('#btn-leer').onclick = () => escanear(true)

chrome.tabs.onActivated.addListener(() => escanear())
chrome.tabs.onUpdated.addListener((id, cambio, tab) => {
  if ((FIJA ? id === FIJA : tab.active) && (cambio.url || cambio.status === 'complete')) escanear()
})
// Al volver al panel se relee: refleja lo que se ve en ese momento (reel o foto del carrusel actual).
document.addEventListener('pointerenter', () => { if (Date.now() - ultimo > 1000) escanear() })
window.addEventListener('focus', () => escanear())
// El vídeo empezó a sonar después de leer la página: aparece solo.
chrome.storage.session.onChanged.addListener((c) => { if (datos && c[datos.clave] && !datos.listas.length) escanear() })

escanear(true)
