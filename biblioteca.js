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
      pintarRecursos()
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
  datos.append(elemento('h2', nombre), elemento('p', [TIPOS[r.tipo], r.carpeta, fecha.format(r.fecha)].join(' · ')))
  if (r.extracto) {
    const extracto = elemento('p', r.extracto)
    extracto.className = 'extracto'
    datos.append(extracto)
  }
  try {
    const u = new URL(r.fuente)
    if (/^https?:$/.test(u.protocol)) {
      const fuente = elemento('a', r.titulo || u.hostname)
      fuente.href = u.href
      fuente.target = '_blank'
      fuente.rel = 'noreferrer'
      datos.append(fuente)
    }
  } catch {}
  if (descarga?.state === 'complete' && descarga.exists) {
    acciones.append(boton('Mostrar en carpeta', () => chrome.downloads.show(r.id)))
  } else if (r.archivo) {
    acciones.append(boton('Mostrar en carpeta', () => pedir('mostrar', { clave })))
  } else {
    const estado = descarga?.state === 'in_progress' ? 'Descargando…' :
      descarga?.state === 'interrupted' ? 'Descarga interrumpida' : 'Archivo sin registro en Chrome'
    datos.append(elemento('p', estado))
  }
  fila.append(datos, acciones)
  return fila
}

function pintarRecursos() {
  const buscar = $('#buscar').value.trim().toLocaleLowerCase('es')
  const tipo = $('#tipo').value
  const items = modelo.items.filter(([, r]) => (!vista || r.carpeta === vista) && (!tipo || r.tipo === tipo) &&
    [r.nombre, r.titulo, r.fuente, r.extracto].filter(Boolean).join(' ').toLocaleLowerCase('es').includes(buscar))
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
