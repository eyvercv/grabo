const HOST_BIBLIOTECA = 'com.eyvercv.media_downloader'
const CLAVE_RECURSO = 'recurso-'
const MENU_TEXTO = 'grabo-guardar-texto'
const URL_BIBLIOTECA = chrome.runtime.getURL('biblioteca.html')
const AVISO_MOTOR = 'Actualiza el motor con motor\\instalar.bat y vuelve a intentarlo.'

async function carpetas() {
  return chrome.storage.local.get({ carpetas: ['General'], activa: 'General' })
}

function nombreCarpeta(valor) {
  const nombre = String(valor || '').trim().normalize('NFC')
  if (!nombre || nombre.length > 60 || /^[.]|[.]$|[<>:"/\\|?*\u0000-\u001f]/.test(nombre) ||
      /^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(nombre)) {
    throw new Error('Elige un nombre de carpeta válido (hasta 60 caracteres).')
  }
  return nombre
}

function trabajoNativo(pedido) {
  return new Promise((resolve, reject) => {
    const puerto = chrome.runtime.connectNative(HOST_BIBLIOTECA)
    puerto.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      reject(new Error(AVISO_MOTOR))
    })
    puerto.onMessage.addListener((m) => {
      if (m.id === 0) {
        if (m.version === 2) puerto.postMessage({ id: 1, ...pedido })
        else { reject(new Error(AVISO_MOTOR)); puerto.disconnect() }
        return
      }
      if (m.id !== 1 || m.estado === 'progreso') return
      if (m.estado === 'listo') resolve(m.archivos)
      else reject(new Error(m.error || AVISO_MOTOR))
      puerto.disconnect()
    })
    puerto.postMessage({ id: 0, capacidad: true })
  })
}

async function anotar(datos) {
  const clave = CLAVE_RECURSO + crypto.randomUUID()
  await chrome.storage.local.set({ [clave]: { ...datos, fecha: Date.now() } })
}

async function descargarDirecto(url, filename) {
  return chrome.downloads.download({ url, filename, conflictAction: 'uniquify' })
}

chrome.downloads.onChanged.addListener(async ({ id, state }) => {
  if (state?.current !== 'complete') return
  const [descarga] = await chrome.downloads.search({ id })
  if (descarga?.byExtensionId === chrome.runtime.id && /[/\\]Grabo[/\\]/i.test(descarga.filename)) {
    chrome.downloads.show(id)
  }
})

function urlWeb(valor, pagina) {
  if (typeof valor !== 'string' || valor.length > 8192) return ''
  try {
    const u = new URL(valor)
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password && !MEDIOS.esRedLocal(u.href, pagina.hostname)) return u.href
  } catch {}
  return ''
}

async function accionMedio(m, sender) {
  if (!sender.tab || !/^https?:/.test(sender.url || '') ||
      !['guardar', 'transcribir', 'descargar', 'audio'].includes(m.accion) ||
      !['imagen', 'gif', 'video', 'audio'].includes(m.tipo)) throw new Error('Recurso no válido.')
  const pagina = new URL(sender.url)
  const reproducible = ['audio', 'video'].includes(m.tipo)
  if (!reproducible && ['audio', 'transcribir'].includes(m.accion)) throw new Error('Este recurso no tiene audio.')
  const directo = urlWeb(m.url, pagina) || (!reproducible && typeof m.url === 'string' && m.url.length <= 2e6 &&
    /^data:image\/(?:jpeg|png|gif|webp|avif|bmp)[;,]/i.test(m.url) ? m.url : '')
  const publicacion = reproducible && MEDIOS.plataforma(urlWeb(m.publicacion, pagina))?.url
  const stream = reproducible && (!directo || MEDIOS.esStreaming(directo))
  const url = stream ? publicacion || directo || pagina.href : directo
  if (!url) throw new Error('El sitio no ofrece un archivo descargable.')
  const opciones = await carpetas()
  const carpeta = opciones.carpetas.includes(m.carpeta) ? m.carpeta : opciones.activa
  const coleccion = ['guardar', 'transcribir'].includes(m.accion)
  const titulo = sender.tab.title?.slice(0, 180) || pagina.hostname
  const datos = { carpeta, titulo, fuente: pagina.origin + pagina.pathname, tipo: m.tipo }
  if (!stream && !['audio', 'transcribir'].includes(m.accion)) {
    const destino = coleccion ? 'Grabo/Biblioteca/' + carpeta : 'Grabo/' + pagina.hostname.replace(/^www\./, '')
    const nombre = MEDIOS.nombreArchivo(url, m.tipo, Date.now())
    const id = await descargarDirecto(url, destino + '/' + nombre)
    if (coleccion) await anotar({ ...datos, nombre, id })
    return { texto: coleccion ? 'Guardando en ' + carpeta + '…' : 'Descarga iniciada.' }
  }

  let origen = url
  const ig = stream && MEDIOS.instagram(url)
  if (ig && /(^|\.)instagram\.com$/.test(pagina.hostname)) {
    try {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
        func: async (id) => {
          const resp = await fetch('/api/v1/media/' + id + '/info/', {
            headers: { 'X-IG-App-ID': '936619743392459' }, signal: AbortSignal.timeout(15000),
          })
          return resp.ok ? resp.json() : null
        },
        args: [ig.id],
      })
      origen = urlWeb(MEDIOS.videosInstagram(r.result)[0], pagina) || origen
    } catch {}
  }
  const clave = 'listas-' + sender.tab.id
  const listas = stream && !directo && origen === url && (!publicacion || publicacion === MEDIOS.plataforma(pagina.href)?.url)
    ? (await chrome.storage.session.get(clave))[clave] || [] : []
  const archivos = await trabajoNativo({
    url: origen, pagina: pagina.href, titulo, sitio: pagina.hostname.replace(/^www\./, ''),
    manifiestos: listas.filter((l) => l.marco === sender.frameId).map((l) => urlWeb(l.url, pagina)).filter(Boolean),
    modo: m.accion, abrir: true, ...(coleccion ? { carpeta } : {}),
  })
  if (coleccion) {
    for (const archivo of archivos) {
      await anotar({ ...datos, archivo, nombre: archivo.split(/[\\/]/).pop(), tipo: m.accion === 'transcribir' ? 'texto' : m.tipo })
    }
  }
  return { texto: coleccion ? 'Guardado en ' + carpeta + '.' : 'Descarga terminada.' }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
    id: MENU_TEXTO, title: 'Guardar selección en Grabo', contexts: ['selection'],
    documentUrlPatterns: ['http://*/*', 'https://*/*'],
  }))
})
async function guardarSeleccion(info, tab) {
  if (info.menuItemId !== MENU_TEXTO || !info.selectionText?.trim()) return
  try {
    const { activa: carpeta } = await carpetas()
    const texto = info.selectionText.trim()
    const nombre = 'texto-' + Date.now() + '.txt'
    const id = await descargarDirecto('data:text/plain;charset=utf-8,' + encodeURIComponent(texto), 'Grabo/Biblioteca/' + carpeta + '/' + nombre)
    const fuente = new URL(info.frameUrl || info.pageUrl)
    await anotar({ carpeta, id, nombre, titulo: tab?.title || fuente.hostname, fuente: fuente.origin + fuente.pathname, tipo: 'texto', extracto: texto.slice(0, 600) })
  } catch (error) {
    await chrome.tabs.create({ url: URL_BIBLIOTECA + '?error=' + encodeURIComponent(error.message) })
  }
}
chrome.contextMenus.onClicked.addListener(guardarSeleccion)

let colaCarpetas = Promise.resolve()
async function gestionarBiblioteca(m, sender) {
  if (m.grabo === 'carpetas') return carpetas()
  if (m.grabo === 'medio') return accionMedio(m, sender)
  if (sender.url?.split('?')[0] !== URL_BIBLIOTECA) throw new Error('Acción no disponible aquí.')
  if (m.grabo === 'mostrar') {
    const recurso = (await chrome.storage.local.get(m.clave))[m.clave]
    if (!m.clave.startsWith(CLAVE_RECURSO) || !recurso?.archivo) throw new Error('Archivo no disponible.')
    await trabajoNativo({ revelar: recurso.archivo })
    return {}
  }
  const operacion = colaCarpetas.then(async () => {
    const opciones = await carpetas()
    if (m.grabo === 'crear') {
      const nombre = nombreCarpeta(m.nombre)
      if (opciones.carpetas.some((c) => c.toLowerCase() === nombre.toLowerCase())) throw new Error('Esa carpeta ya existe.')
      await chrome.storage.local.set({ carpetas: [...opciones.carpetas, nombre], activa: nombre })
    } else if (m.grabo === 'activar' && opciones.carpetas.includes(m.nombre)) {
      await chrome.storage.local.set({ activa: m.nombre })
    }
    return {}
  })
  colaCarpetas = operacion.catch(() => {})
  return operacion
}

chrome.runtime.onMessage.addListener((m, sender, responder) => {
  if (!m?.grabo) return
  gestionarBiblioteca(m, sender).then(responder, (e) => responder({ error: e.message }))
  return true
})
