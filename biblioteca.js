const $ = (selector) => document.querySelector(selector)
const TIPOS = { imagen: 'Imagen', gif: 'GIF', video: 'Vídeo', audio: 'Audio', texto: 'Texto', archivo: 'Archivo' }
const urlsDeVista = new Set()
const medida = new Intl.NumberFormat('es', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 2 })
const videosVisibles = new IntersectionObserver((entradas, observador) => {
  for (const { isIntersecting, target } of entradas) {
    if (isIntersecting) {
      observador.unobserve(target)
      target.src = target.dataset.src
    }
  }
})
let vista = null, revision = 0, modelo, tipo = ''
const seleccion = new Set()
const menu = $('#menu')
let origenMenu
const fecha = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })
const informar = (texto) => { $('#estado').textContent = texto }

async function pedir(grabo, datos) {
  const r = await chrome.runtime.sendMessage({ grabo, ...datos })
  if (!r || r.error) throw new Error(r?.error || 'Vuelve a cargar Grabo e inténtalo de nuevo.')
}

function elemento(etiqueta, texto) {
  const el = document.createElement(etiqueta)
  el.textContent = texto || ''
  return el
}

function boton(texto, accion) {
  const b = elemento('button', texto)
  b.type = 'button'
  b.onclick = async () => {
    informar('')
    try { await accion() } catch (e) { informar(e.message) }
  }
  return b
}

function mostrarMenu(origen, opciones) {
  if (menu.matches(':popover-open')) {
    menu.hidePopover()
    if (origenMenu === origen) return
  }
  origenMenu?.setAttribute('aria-expanded', 'false')
  origenMenu = origen
  origen.setAttribute('aria-controls', menu.id)
  origen.setAttribute('aria-expanded', 'true')
  menu.replaceChildren(...opciones.map(([texto, accion, atributo]) => {
    const b = boton(texto, () => { menu.hidePopover(); return accion() })
    if (atributo === 'peligro') b.className = 'peligro'
    if (typeof atributo === 'boolean') b.setAttribute('aria-pressed', String(atributo))
    return b
  }))
  menu.showPopover()
  const r = origen.getBoundingClientRect()
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = Math.max(8, r.bottom + menu.offsetHeight < innerHeight - 8 ? r.bottom + 5 : r.top - menu.offsetHeight - 5) + 'px'
  menu.querySelector('button')?.focus({ preventScroll: true })
}
menu.addEventListener('toggle', (e) => {
  if (e.newState === 'closed') {
    origenMenu?.setAttribute('aria-expanded', 'false')
    if (document.activeElement === document.body) origenMenu?.focus({ preventScroll: true })
  }
})
menu.addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const opciones = Array.from(menu.querySelectorAll('button'))
  const n = opciones.indexOf(document.activeElement)
  const siguiente = e.key === 'Home' ? 0 : e.key === 'End' ? opciones.length - 1 :
    (n + opciones.length + (e.key === 'ArrowDown' ? 1 : -1)) % opciones.length
  opciones[siguiente]?.focus()
})

function confirmar(titulo, detalle) {
  const dialogo = $('#confirmar')
  $('#confirmar-titulo').textContent = titulo
  $('#confirmar-detalle').textContent = detalle
  dialogo.returnValue = ''
  dialogo.showModal()
  return new Promise((resolver) => dialogo.addEventListener('close', () => resolver(dialogo.returnValue === 'aceptar'), { once: true }))
}

const otrasCarpetas = (carpeta) => modelo.carpetas.filter((c) => c !== carpeta)

async function mover(claves, nombre) {
  await pedir('mover', { claves, nombre })
  claves.forEach((clave) => seleccion.delete(clave))
  await leer(true)
  informar(claves.length === 1 ? 'Recurso movido a ' + nombre + '.' : claves.length + ' recursos movidos a ' + nombre + '.')
}

async function quitar(claves) {
  if (!await confirmar(claves.length === 1 ? '¿Quitar este recurso?' : '¿Quitar ' + claves.length + ' recursos?',
    'Las entradas se quitarán de la Biblioteca. Los archivos descargados seguirán en tu equipo.')) return
  await pedir('eliminar', { claves })
  claves.forEach((clave) => seleccion.delete(clave))
  await leer(true)
  informar('Selección quitada de la Biblioteca.')
}

async function quitarCarpeta(nombre, destino) {
  const detalle = destino ? 'Los recursos se moverán a «' + destino + '».' :
    'Sus entradas se quitarán de la Biblioteca. Los archivos descargados seguirán en tu equipo.'
  if (!await confirmar('¿Eliminar «' + nombre + '»?', detalle)) return
  await pedir('eliminar-carpeta', { nombre, destino })
  vista = destino || null
  seleccion.clear()
  await leer(true)
  informar('Carpeta eliminada.')
}

const itemsEnCarpeta = () => modelo.items.filter(([, r]) => !vista || r.carpeta === vista)

function pintarSeleccion() {
  const total = seleccion.size
  $('#seleccion-total').textContent = total === 1 ? '1 seleccionado' : total ? total + ' seleccionados' : ''
  $('#seleccionar').disabled = !itemsEnCarpeta().some(([clave]) => !seleccion.has(clave))
  $('#limpiar').hidden = $('#eliminar').hidden = !total
  $('#mover').hidden = !total || !otrasCarpetas(vista).length || modelo.carpetas.length < 2
  for (const check of document.querySelectorAll('.check-recurso')) check.checked = seleccion.has(check.value)
}

function pintarCarpetas() {
  const nav = $('#carpetas')
  const enfocado = document.activeElement?.dataset.carpeta
  const botones = [null, ...modelo.carpetas].map((carpeta) => {
    const b = boton(carpeta ? carpeta + (carpeta === modelo.activa ? ' ✓' : '') : 'Todas', async () => {
      if (vista !== carpeta) seleccion.clear()
      vista = carpeta
      if (carpeta && carpeta !== modelo.activa) await pedir('activar', { nombre: carpeta })
      pintarCarpetas()
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        document.startViewTransition(pintarRecursos)
      } else {
        pintarRecursos()
      }
    })
    b.dataset.carpeta = carpeta || ''
    if (carpeta) b.setAttribute('aria-label', carpeta)
    b.setAttribute('aria-current', String(vista === carpeta))
    if (carpeta === modelo.activa) b.title = 'Carpeta activa para guardar textos'
    return b
  })
  nav.replaceChildren(...botones)
  if (enfocado !== undefined) botones.find((b) => b.dataset.carpeta === enfocado)?.focus()
  $('#titulo').textContent = vista || 'Biblioteca'
  $('#carpeta-opciones').hidden = !vista
  $('#seleccionar').textContent = vista ? 'Seleccionar toda la carpeta' : 'Seleccionar todo'
}

function urlDeVista(blob) {
  const url = URL.createObjectURL(blob)
  urlsDeVista.add(url)
  return url
}

async function pintarVista(fila, clave, r, nombre, acciones) {
  const local = r.vistaLocal ? await datosDeVista('readonly', (almacen) => almacen.get(clave)).catch(() => null) : null
  if (!fila.isConnected) return
  const portada = local?.portada ? urlDeVista(local.portada) :
    /^(https?:|data:image\/(jpeg|png|gif|webp|avif|bmp)[;,])/i.test(r.preview) ? r.preview : ''
  const copia = local?.media ? urlDeVista(local.media) : ''
  const video = r.tipo === 'video'
  const origen = r.reproducir || (r.tipo === 'video' && /\.(mp4|webm|mov|m4v|ogv)([?#]|$)/i.test(r.recurso) ? r.recurso : '')
  const remoto = /^https?:\/\//i.test(origen) ? origen : ''

  function imagen(src) {
    const img = elemento('img')
    img.alt = ''
    img.loading = 'lazy'
    img.referrerPolicy = 'no-referrer'
    img.className = 'preview'
    img.addEventListener('error', () => img.remove(), { once: true })
    img.src = src
    return img
  }

  if ((video || r.tipo === 'audio') && (copia || remoto)) {
    const medio = elemento(video ? 'video' : 'audio')
    medio.className = video ? 'preview' : 'audio-preview'
    medio.controls = true
    medio.preload = 'metadata'
    medio.setAttribute('aria-label', nombre)
    if (video) {
      medio.muted = medio.defaultMuted = true
      medio.autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches
      medio.loop = medio.playsInline = true
      if (portada) medio.poster = portada
      medio.dataset.src = copia || remoto
      videosVisibles.observe(medio)
    } else medio.src = copia || remoto
    medio.onerror = () => {
      if (remoto && copia && medio.src === copia) medio.src = remoto
      else if (portada) medio.replaceWith(imagen(portada))
      else medio.remove()
    }
    fila.prepend(medio)
  } else if (portada || (copia && ['imagen', 'gif'].includes(r.tipo))) {
    fila.prepend(imagen(portada || copia))
  }
  if (r.importado && copia) {
    const guardar = elemento('a', 'Descargar archivo')
    guardar.href = copia
    guardar.download = nombre
    acciones.prepend(guardar)
  }
}

function tarjeta([clave, r]) {
  const fila = elemento('li')
  const datos = elemento('div')
  const acciones = elemento('div')
  acciones.className = 'acciones'
  const descarga = modelo.descargas.get(r.id)
  const nombre = descarga?.filename?.split(/[\\/]/).pop() || r.nombre
  const etiqueta = elemento('p', [TIPOS[r.tipo], r.carpeta].join(' · '))
  etiqueta.className = 'etiqueta'
  datos.append(etiqueta, elemento('h2', nombre), elemento('p', fecha.format(r.fecha)))
  if (r.importado) {
    const detalle = [r.formato, medida.format(r.bytes / 1000000)].filter(Boolean).join(' · ')
    datos.append(elemento('p', detalle))
  }
  if (r.extracto) {
    const extracto = elemento('p', r.extracto)
    extracto.className = 'extracto'
    if (r.extracto.length > 260) {
      const detalles = document.createElement('details')
      const resumen = elemento('summary', 'Leer texto')
      detalles.append(resumen, extracto)
      datos.append(elemento('p', r.extracto.slice(0, 140).trimEnd() + '…'))
      datos.append(detalles)
    } else {
      datos.append(extracto)
    }
  }
  try {
    const u = new URL(r.fuente)
    if (/^https?:$/.test(u.protocol)) {
      const esRecurso = r.marcador && r.tipo !== 'texto' && r.recurso && /^https?:\/\//.test(r.recurso) && !/^https?:\/\/(www\.)?instagram\.com\//i.test(r.fuente)
      const fuente = elemento('a', esRecurso ? 'Ver recurso' : 'Ver origen')
      fuente.title = u.hostname
      fuente.href = esRecurso ? r.recurso : u.href
      fuente.target = '_blank'
      fuente.rel = 'noreferrer'
      datos.append(fuente)
    }
  } catch {}
  if (descarga?.state === 'complete' && descarga.exists) {
    acciones.append(boton('Mostrar en carpeta', () => chrome.downloads.show(r.id)))
  } else if (r.archivo) {
    acciones.append(boton('Mostrar en carpeta', () => pedir('mostrar', { clave })))
  } else if (!r.marcador && !r.importado) {
    const estado = descarga?.state === 'in_progress' ? 'Descargando…' :
      descarga?.state === 'interrupted' ? 'Descarga interrumpida' : 'Archivo sin registro en Chrome'
    datos.append(elemento('p', estado))
  }
  if (r.extracto && !r.archivo && !r.importado) acciones.append(boton('Copiar texto', () => navigator.clipboard.writeText(r.extracto)))
  const opciones = boton('Acciones', () => mostrarMenu(opciones, [
    ...otrasCarpetas(r.carpeta).map((c) => ['Mover a «' + c + '»', () => mover([clave], c)]),
    ['Quitar de la biblioteca', () => quitar([clave]), 'peligro'],
  ]))
  opciones.className = 'desplegar'
  opciones.setAttribute('aria-label', 'Acciones de ' + nombre)
  acciones.append(opciones)
  const check = document.createElement('input')
  check.type = 'checkbox'
  check.className = 'check-recurso'
  check.value = clave
  check.setAttribute('aria-label', 'Seleccionar ' + nombre)
  check.onchange = () => {
    if (check.checked) seleccion.add(clave)
    else seleccion.delete(clave)
    pintarSeleccion()
  }
  fila.append(datos, acciones, check)
  queueMicrotask(() => pintarVista(fila, clave, r, nombre, acciones))
  return fila
}

function pintarRecursos() {
  const buscar = $('#buscar').value.trim().toLocaleLowerCase('es')
  const items = itemsEnCarpeta().filter(([, r]) => (!tipo || r.tipo === tipo) &&
    [r.nombre, r.titulo, r.fuente, r.extracto, r.carpeta].filter(Boolean).join(' ').toLocaleLowerCase('es').includes(buscar))
  $('#resumen').textContent = items.length === 1 ? '1 recurso' : items.length + ' recursos'
  videosVisibles.disconnect()
  for (const url of urlsDeVista) URL.revokeObjectURL(url)
  urlsDeVista.clear()
  $('#recursos').replaceChildren(...(items.length ? items.map(tarjeta) : [elemento('li', buscar || tipo
    ? 'No hay coincidencias.' : 'Guarda un recurso desde una página o selecciona texto y elige «Guardar selección en Grabo».')]))
  pintarSeleccion()
}

async function leer(forzar = false) {
  const turno = ++revision
  const datos = await chrome.storage.local.get()
  const items = Object.entries(datos).filter(([clave]) => clave.startsWith('recurso-')).sort((a, b) => b[1].fecha - a[1].fecha)
  const descargas = await Promise.all(items.filter(([, r]) => r.id !== undefined)
    .map(async ([, r]) => [r.id, (await chrome.downloads.search({ id: r.id }))[0]]))
  if (turno !== revision) return
  const siguiente = { items, descargas: new Map(descargas), carpetas: datos.carpetas || ['General'], activa: datos.activa || 'General' }
  const firma = JSON.stringify([items, descargas, siguiente.carpetas, siguiente.activa])
  if (!forzar && modelo?.firma === firma) return
  modelo = { ...siguiente, firma }
  if (vista && !modelo.carpetas.includes(vista)) vista = null
  const vigentes = new Set(itemsEnCarpeta().map(([clave]) => clave))
  for (const clave of seleccion) if (!vigentes.has(clave)) seleccion.delete(clave)
  pintarCarpetas()
  pintarRecursos()
}

$('#nueva').onsubmit = async (e) => {
  e.preventDefault()
  const nombre = $('#nombre').value.trim().normalize('NFC')
  try {
    await pedir('crear', { nombre })
    vista = nombre
    seleccion.clear()
    e.target.reset()
    informar('')
    await leer(true)
  } catch (error) { informar(error.message) }
}
$('#agregar').onclick = () => $('#archivo').click()
$('#archivo').onchange = async (e) => {
  const [archivo] = e.target.files
  e.target.value = ''
  if (!archivo || !modelo) return
  const carpeta = vista || modelo.activa
  const clave = 'recurso-' + crypto.randomUUID()
  const mime = archivo.type
  const tipo = mime === 'image/gif' ? 'gif' : mime.startsWith('image/') ? 'imagen' :
    mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' :
    mime.startsWith('text/') || /\.(txt|md|csv|json|srt|vtt|log)$/i.test(archivo.name) ? 'texto' : 'archivo'
  $('#agregar').disabled = true
  try {
    const extracto = tipo === 'texto' ? (await archivo.slice(0, 2000).text()).trim() : ''
    await datosDeVista('readwrite', (almacen) => almacen.put({ media: archivo }, clave))
    try {
      await pedir('importar', { clave, carpeta, tipo, nombre: archivo.name, formato: mime, bytes: archivo.size, extracto })
    } catch (error) {
      await datosDeVista('readwrite', (almacen) => almacen.delete(clave)).catch(() => {})
      throw error
    }
    informar('Guardado en ' + carpeta + '.')
  } catch (error) { informar(error.message) }
  finally { $('#agregar').disabled = false }
}
$('#buscar').oninput = () => { if (modelo) pintarRecursos() }
$('#tipo').onclick = (e) => {
  const origen = e.currentTarget
  mostrarMenu(origen, Object.entries({ '': 'Todos los tipos', ...TIPOS }).map(([valor, etiqueta]) => [
    etiqueta, () => { tipo = valor; origen.textContent = etiqueta; pintarRecursos() }, tipo === valor,
  ]))
}
$('#carpeta-opciones').onclick = (e) => {
  const carpeta = vista
  mostrarMenu(e.currentTarget, [
    ['Eliminar carpeta y sus entradas', () => quitarCarpeta(carpeta), 'peligro'],
    ...otrasCarpetas(carpeta).map((destino) => ['Mover todo a «' + destino + '» y eliminar carpeta', () => quitarCarpeta(carpeta, destino)]),
  ])
}
$('#seleccionar').onclick = () => { itemsEnCarpeta().forEach(([clave]) => seleccion.add(clave)); pintarSeleccion() }
$('#limpiar').onclick = () => { seleccion.clear(); pintarSeleccion() }
$('#mover').onclick = (e) => {
  const claves = [...seleccion]
  mostrarMenu(e.currentTarget, otrasCarpetas(vista).map((c) => [c, () => mover(claves, c)]))
}
$('#eliminar').onclick = () => quitar([...seleccion]).catch((e) => informar(e.message))
const refrescar = () => leer().catch((e) => informar(e.message))
chrome.storage.onChanged.addListener((_, area) => { if (area === 'local') refrescar() })
chrome.downloads.onChanged.addListener((d) => { if (d.state || d.exists) refrescar() })
window.addEventListener('focus', () => { if (modelo?.descargas.size) refrescar() })
const error = new URLSearchParams(location.search).get('error')
if (error) informar(error)
refrescar()
