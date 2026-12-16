const $ = (selector) => document.querySelector(selector)
const TIPOS = { imagen: 'Imagen', gif: 'GIF', video: 'Vídeo', audio: 'Audio', texto: 'Texto' }
let vista = null, revision = 0, modelo
const fecha = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })
const informar = (texto) => { $('#estado').textContent = texto }

async function pedir(grabo, datos) {
  const r = await chrome.runtime.sendMessage({ grabo, ...datos })
  if (r.error) throw new Error(r.error)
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

function pintarCarpetas() {
  const nav = $('#carpetas')
  const enfocado = document.activeElement?.dataset.carpeta
  const botones = [null, ...modelo.carpetas].map((carpeta) => {
    const b = boton(carpeta ? carpeta + (carpeta === modelo.activa ? ' ✓' : '') : 'Todas', async () => {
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
    b.setAttribute('aria-current', String(vista === carpeta))
    if (carpeta === modelo.activa) b.title = 'Carpeta activa para guardar textos'
    return b
  })
  nav.replaceChildren(...botones)
  if (enfocado !== undefined) botones.find((b) => b.dataset.carpeta === enfocado)?.focus()
  $('#titulo').textContent = vista || 'Biblioteca'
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
  if (r.preview && /^(https?:|data:image\/(jpeg|png|gif|webp|avif|bmp)[;,])/i.test(r.preview)) {
    const imagen = document.createElement('img')
    imagen.alt = ''
    imagen.loading = 'lazy'
    imagen.referrerPolicy = 'no-referrer'
    imagen.className = 'preview'
    imagen.addEventListener('error', () => imagen.remove(), { once: true })
    imagen.src = r.preview
    fila.append(imagen)
  }
  if (r.extracto) {
    const extracto = elemento('p', r.extracto)
    extracto.className = 'extracto'
    if (r.extracto.length > 260) {
      const detalles = document.createElement('details')
      detalles.append(elemento('summary', 'Leer texto'), extracto)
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
  } else if (!r.marcador) {
    const estado = descarga?.state === 'in_progress' ? 'Descargando…' :
      descarga?.state === 'interrupted' ? 'Descarga interrumpida' : 'Archivo sin registro en Chrome'
    datos.append(elemento('p', estado))
  }
  if (r.extracto) acciones.append(boton('Copiar texto', () => navigator.clipboard.writeText(r.extracto)))
  if (modelo.carpetas.length > 1) {
    const mover = document.createElement('select')
    mover.setAttribute('aria-label', 'Mover ' + nombre + ' a otra carpeta')
    mover.append(new Option('Mover a…', ''), ...modelo.carpetas.filter((c) => c !== r.carpeta).map((c) => new Option(c, c)))
    mover.onchange = async () => {
      if (!mover.value) return
      try { await pedir('mover', { clave, nombre: mover.value }) } catch (e) { informar(e.message) }
    }
    acciones.append(mover)
  }
  fila.append(datos, acciones)
  return fila
}

function pintarRecursos() {
  const buscar = $('#buscar').value.trim().toLocaleLowerCase('es')
  const tipo = $('#tipo').value
  const items = modelo.items.filter(([, r]) => (!vista || r.carpeta === vista) && (!tipo || r.tipo === tipo) &&
    [r.nombre, r.titulo, r.fuente, r.extracto, r.carpeta].filter(Boolean).join(' ').toLocaleLowerCase('es').includes(buscar))
  $('#resumen').textContent = items.length === 1 ? '1 recurso' : items.length + ' recursos'
  $('#recursos').replaceChildren(...(items.length ? items.map(tarjeta) : [elemento('li', buscar || tipo
    ? 'No hay coincidencias.' : 'Guarda un recurso desde una página o selecciona texto y elige «Guardar selección en Grabo».')]))
}

async function leer() {
  const turno = ++revision
  const datos = await chrome.storage.local.get()
  const items = Object.entries(datos).filter(([clave]) => clave.startsWith('recurso-')).sort((a, b) => b[1].fecha - a[1].fecha)
  const descargas = await Promise.all(items.filter(([, r]) => r.id !== undefined)
    .map(async ([, r]) => [r.id, (await chrome.downloads.search({ id: r.id }))[0]]))
  if (turno !== revision) return
  modelo = { items, descargas: new Map(descargas), carpetas: datos.carpetas || ['General'], activa: datos.activa || 'General' }
  pintarCarpetas()
  pintarRecursos()
}

$('#nueva').onsubmit = async (e) => {
  e.preventDefault()
  const nombre = $('#nombre').value.trim().normalize('NFC')
  try {
    await pedir('crear', { nombre })
    vista = nombre
    e.target.reset()
    informar('')
    await leer()
  } catch (error) { informar(error.message) }
}
$('#buscar').oninput = $('#tipo').onchange = () => { if (modelo) pintarRecursos() }
const refrescar = () => leer().catch((e) => informar(e.message))
chrome.storage.onChanged.addListener((_, area) => { if (area === 'local') refrescar() })
chrome.downloads.onChanged.addListener((d) => { if (d.state || d.exists) refrescar() })
window.addEventListener('focus', refrescar)
const error = new URLSearchParams(location.search).get('error')
if (error) informar(error)
refrescar()
