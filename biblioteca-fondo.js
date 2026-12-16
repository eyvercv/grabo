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

let conexion, siguienteTrabajo = 1
const esperando = new Map()

function enviarTrabajo(sesion, id, cliente) {
  const nuevo = ['subtitulos', 'listar-subtitulos'].includes(cliente.pedido.modo)
  if (sesion.version >= (cliente.pedido.modo === 'vista-video' ? 4 : nuevo ? 3 : 2)) sesion.puerto.postMessage({ id, ...cliente.pedido })
  else {
    esperando.delete(id)
    cliente.reject(new Error(AVISO_MOTOR))
  }
}

function dejarMotorEnEspera(sesion) {
  clearTimeout(sesion.inactividad)
  if (!esperando.size) {
    sesion.inactividad = setTimeout(() => {
      if (conexion !== sesion || esperando.size) return
      conexion = null
      sesion.puerto.disconnect()
    }, 60000)
  }
}

function trabajoNativo(pedido) {
  if (!conexion) {
    const puerto = chrome.runtime.connectNative(HOST_BIBLIOTECA)
    const sesion = conexion = { puerto, version: null }
    puerto.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      if (conexion !== sesion) return
      clearTimeout(sesion.inactividad)
      conexion = null
      for (const cliente of esperando.values()) cliente.reject(new Error(AVISO_MOTOR))
      esperando.clear()
    })
    puerto.onMessage.addListener((m) => {
      if (conexion !== sesion) return
      if (m.id === 0) {
        sesion.version = Number(m.version) || 0
        for (const [id, cliente] of esperando) enviarTrabajo(sesion, id, cliente)
      } else if (m.estado !== 'progreso') {
        const cliente = esperando.get(m.id)
        if (cliente) {
          esperando.delete(m.id)
          if (m.estado === 'listo') {
            cliente.resolve(m.preview ?? m.pistas ?? m.archivos?.map((archivo, i) =>
              m.extractos ? { archivo, extracto: m.extractos[i] } : archivo))
          } else cliente.reject(new Error(m.error || AVISO_MOTOR))
        }
      }
      dejarMotorEnEspera(sesion)
    })
    puerto.postMessage({ id: 0, capacidad: true })
  }
  const sesion = conexion
  clearTimeout(sesion.inactividad)
  return new Promise((resolve, reject) => {
    const id = siguienteTrabajo++
    const cliente = { pedido, resolve, reject }
    esperando.set(id, cliente)
    if (sesion.version !== null) enviarTrabajo(sesion, id, cliente)
    dejarMotorEnEspera(sesion)
  })
}

let colaBiblioteca = Promise.resolve()
function enBiblioteca(tarea) {
  const operacion = colaBiblioteca.then(tarea)
  colaBiblioteca = operacion.catch(() => {})
  return operacion
}

function anotar(datos, vista) {
  return enBiblioteca(async () => {
    const opciones = await carpetas()
    const carpeta = opciones.carpetas.includes(datos.carpeta) ? datos.carpeta : opciones.activa
    const clave = CLAVE_RECURSO + crypto.randomUUID()
    if (vista) await datosDeVista('readwrite', (almacen) => almacen.put(vista, clave))
    try {
      await chrome.storage.local.set({ [clave]: { ...datos, carpeta, fecha: Date.now(), ...(vista && { vistaLocal: true }) } })
    } catch (error) {
      if (vista) await datosDeVista('readwrite', (almacen) => almacen.delete(clave)).catch(() => {})
      throw error
    }
  })
}

async function quitarRecursos(recursos) {
  const claves = recursos.map(([clave]) => clave)
  await chrome.storage.local.remove(claves)
  if (recursos.some(([, r]) => r.vistaLocal)) {
    await datosDeVista('readwrite', (almacen) => claves.forEach((clave) => almacen.delete(clave)))
  }
}

async function copiarVista(url, tipo) {
  if (!url) return
  const limite = tipo === 'image' ? 12 * 1024 ** 2 : 32 * 1024 ** 2
  try {
    const r = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) })
    const mime = r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (r.status !== 200 || !r.body || !(mime?.startsWith(tipo + '/') || mime === 'application/octet-stream') ||
        Number(r.headers.get('content-length')) > limite) {
      await r.body?.cancel()
      return
    }
    const lector = r.body.getReader()
    const partes = []
    let peso = 0
    while (true) {
      const { done, value } = await lector.read()
      if (done) return peso ? new Blob(partes, { type: mime === 'application/octet-stream' ? '' : mime }) : undefined
      peso += value.byteLength
      if (peso > limite) {
        await lector.cancel()
        return
      }
      partes.push(value)
    }
  } catch {}
}

function imagenSegura(valor, pagina) {
  return urlWeb(valor, pagina) || (typeof valor === 'string' && valor.length <= 2e6 &&
    /^data:image\/(?:jpeg|png|gif|webp|avif|bmp)[;,]/i.test(valor) ? valor : '')
}

async function guardarArchivos(archivos, datos) {
  for (const resultado of archivos) {
    const archivo = resultado.archivo ?? resultado
    await anotar({ ...datos, archivo, extracto: resultado.extracto, nombre: archivo.split(/[\\/]/).pop() })
  }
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
      !['guardar', 'transcribir', 'descargar', 'audio', 'subtitulos', 'listar-subtitulos'].includes(m.accion) ||
      !['imagen', 'gif', 'video', 'audio'].includes(m.tipo)) throw new Error('Recurso no válido.')
  const pagina = new URL(sender.url)
  const reproducible = ['audio', 'video'].includes(m.tipo)
  if (!reproducible && ['audio', 'transcribir'].includes(m.accion)) throw new Error('Este recurso no tiene audio.')
  const directo = reproducible ? urlWeb(m.url, pagina) : imagenSegura(m.url, pagina)
  const publicacion = reproducible && MEDIOS.plataforma(urlWeb(m.publicacion, pagina))?.url
  const plataformaYoutube = [publicacion, directo, pagina.href]
    .map((u) => MEDIOS.plataforma(u)).find((p) => p?.nombre === 'YouTube')
  if (m.accion === 'listar-subtitulos') {
    if (!reproducible || !plataformaYoutube) throw new Error('No se encontró un vídeo de YouTube.')
    return { pistas: await trabajoNativo({ url: plataformaYoutube.url, modo: m.accion }) }
  }
  const stream = reproducible && (!directo || MEDIOS.esStreaming(directo))
  const url = stream ? publicacion || directo || pagina.href : directo
  if (!url) throw new Error('El sitio no ofrece un archivo descargable.')
  const opciones = await carpetas()
  const carpeta = opciones.carpetas.includes(m.carpeta) ? m.carpeta : opciones.activa
  const coleccion = m.accion === 'transcribir' || m.accion === 'subtitulos'
  const fuente = publicacion || pagina.origin + pagina.pathname
  const tituloMedio = typeof m.titulo === 'string' ? m.titulo.trim().slice(0, 160) : ''
  const titulo = tituloMedio || sender.tab.title?.slice(0, 180) || pagina.hostname
  const datos = { carpeta, titulo, fuente, tipo: m.tipo }
  if (m.accion === 'subtitulos') {
    if (!reproducible || !plataformaYoutube) throw new Error('No se encontró un vídeo de YouTube.')
    const archivos = await trabajoNativo({
      url: plataformaYoutube.url, modo: m.accion, carpeta, idioma: m.idioma, formato: m.formato, abrir: true,
    })
    await guardarArchivos(archivos, { ...datos, fuente: plataformaYoutube.url, tipo: 'texto' })
    return { texto: 'Subtítulos guardados en ' + carpeta + '.' }
  }
  if (!stream && m.accion === 'descargar') {
    const destino = 'Grabo/' + pagina.hostname.replace(/^www\./, '')
    await descargarDirecto(url, destino + '/' + MEDIOS.nombreArchivo(url, m.tipo, Date.now()))
    return { texto: 'Descarga iniciada.' }
  }

  let origen = url
  const ig = stream && MEDIOS.instagram(url)
  let tituloPublicacion = ''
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
      tituloPublicacion = r.result?.items?.[0]?.caption?.text?.split(/\r?\n/, 1)[0].trim().slice(0, 160) ||
        tituloMedio || 'Reel ' + ig.codigo
    } catch {}
  }
  const clave = 'listas-' + sender.tab.id
  const listas = stream && !directo && origen === url && (!publicacion || publicacion === MEDIOS.plataforma(pagina.href)?.url)
    ? (await chrome.storage.session.get(clave))[clave] || [] : []
  if (m.accion === 'guardar') {
    const preview = reproducible ? imagenSegura(m.preview, pagina) || MEDIOS.miniaturaYouTube(publicacion) : directo
    const video = m.tipo === 'video'
    const reproducir = reproducible && (!stream || origen !== url) ? origen : ''
    const inline = video && typeof m.url === 'string' && m.url.length <= 2e6 && /^data:video\/(mp4|webm|ogg);base64,/i.test(m.url)
    const [portada, copia] = await Promise.all([
      copiarVista(preview, 'image'),
      copiarVista(inline ? m.url : reproducir, m.tipo),
    ])
    let media = copia
    if (video && !media && (stream || reproducir)) {
      try {
        const clip = await trabajoNativo({ url: origen, pagina: pagina.href, modo: 'vista-video',
          manifiestos: listas.filter((l) => l.marco === sender.frameId).map((l) => urlWeb(l.url, pagina)).filter(Boolean) })
        if (typeof clip === 'string' && /^data:video\/mp4;base64,/.test(clip)) media = await (await fetch(clip)).blob()
      } catch {}
    }
    const nombre = publicacion ? tituloMedio || 'Reel ' + new URL(publicacion).pathname.split('/').filter(Boolean).at(-1)
      : tituloMedio || (directo && !directo.startsWith('data:') ? MEDIOS.nombreArchivo(directo, m.tipo, 1) : titulo)
    await anotar({
      ...datos, nombre, marcador: true, preview: (portada || preview.startsWith('data:')) ? '' : preview,
      recurso: urlWeb(url, pagina), reproducir: reproducir || '',
    }, portada || media ? { portada, media } : undefined)
    return { texto: 'Guardado en ' + carpeta + (video && !media && !reproducir ? '. La vista de video no está disponible.' : '.') }
  }
  const archivos = await trabajoNativo({
    url: origen, pagina: pagina.href, titulo, sitio: pagina.hostname.replace(/^www\./, ''),
    manifiestos: listas.filter((l) => l.marco === sender.frameId).map((l) => urlWeb(l.url, pagina)).filter(Boolean),
    modo: m.accion, abrir: true, detallada: m.detallada === true, titulo_publicacion: tituloPublicacion, ...(coleccion ? { carpeta } : {}),
  })
  if (coleccion) await guardarArchivos(archivos, { ...datos, tipo: 'texto' })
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
    const fuente = new URL(info.frameUrl || info.pageUrl)
    await anotar({
      carpeta, nombre: tab?.title || fuente.hostname, fuente: fuente.origin + fuente.pathname,
      tipo: 'texto', marcador: true, extracto: texto,
    })
  } catch (error) {
    await chrome.tabs.create({ url: URL_BIBLIOTECA + '?error=' + encodeURIComponent(error.message) })
  }
}
chrome.contextMenus.onClicked.addListener(guardarSeleccion)

async function gestionarBiblioteca(m, sender) {
  if (m.grabo === 'carpetas') return carpetas()
  if (m.grabo === 'medio') return accionMedio(m, sender)
  if (sender.url?.split('?')[0] !== URL_BIBLIOTECA) throw new Error('Acción no disponible aquí.')
  if (m.grabo === 'importar') {
    const { clave, nombre, tipo, formato, bytes, extracto, carpeta } = m
    if (!/^recurso-[0-9a-f-]{36}$/.test(clave) || typeof nombre !== 'string' || nombre.length > 255 ||
        !['imagen', 'gif', 'video', 'audio', 'texto', 'archivo'].includes(tipo)) throw new Error('Archivo no válido.')
    await enBiblioteca(async () => {
      const opciones = await carpetas()
      if (!opciones.carpetas.includes(carpeta)) throw new Error('La carpeta de destino ya no existe.')
      await chrome.storage.local.set({
        [clave]: { nombre, tipo, formato, bytes, extracto, carpeta, fecha: Date.now(), vistaLocal: true, importado: true },
      })
    })
    return {}
  }
  if (m.grabo === 'mostrar') {
    const recurso = (await chrome.storage.local.get(m.clave))[m.clave]
    if (!m.clave.startsWith(CLAVE_RECURSO) || !recurso?.archivo) throw new Error('Archivo no disponible.')
    await trabajoNativo({ revelar: recurso.archivo })
    return {}
  }
  return enBiblioteca(async () => {
    const opciones = await carpetas()
    if (m.grabo === 'crear') {
      const nombre = nombreCarpeta(m.nombre)
      if (opciones.carpetas.some((c) => c.toLowerCase() === nombre.toLowerCase())) throw new Error('Esa carpeta ya existe.')
      await chrome.storage.local.set({ carpetas: [...opciones.carpetas, nombre], activa: nombre })
    } else if (m.grabo === 'activar' && opciones.carpetas.includes(m.nombre)) {
      await chrome.storage.local.set({ activa: m.nombre })
    } else if (m.grabo === 'mover' || m.grabo === 'eliminar') {
      if (!Array.isArray(m.claves) || m.claves.some((clave) => typeof clave !== 'string' || !clave.startsWith(CLAVE_RECURSO))) {
        throw new Error('Selección no válida.')
      }
      const recursos = Object.entries(await chrome.storage.local.get(m.claves))
      if (m.grabo === 'eliminar') {
        await quitarRecursos(recursos)
      } else {
        if (!opciones.carpetas.includes(m.nombre)) throw new Error('La carpeta de destino ya no existe.')
        await chrome.storage.local.set(Object.fromEntries(recursos.map(([clave, r]) => [clave, { ...r, carpeta: m.nombre }])))
      }
    } else if (m.grabo === 'eliminar-carpeta' && opciones.carpetas.includes(m.nombre)) {
      const restantes = opciones.carpetas.filter((nombre) => nombre !== m.nombre)
      if (m.destino && !restantes.includes(m.destino)) throw new Error('La carpeta de destino ya no existe.')
      if (!restantes.length) restantes.push('General')
      const activa = restantes.includes(opciones.activa) ? opciones.activa : m.destino || restantes[0]
      const recursos = Object.entries(await chrome.storage.local.get()).filter(([clave, r]) => clave.startsWith(CLAVE_RECURSO) && r.carpeta === m.nombre)
      if (!m.destino) await quitarRecursos(recursos)
      const cambios = m.destino ? Object.fromEntries(recursos.map(([clave, r]) => [clave, { ...r, carpeta: m.destino }])) : {}
      await chrome.storage.local.set({ ...cambios, carpetas: restantes, activa })
    }
    return {}
  })
}

chrome.runtime.onMessage.addListener((m, sender, responder) => {
  if (!m?.grabo) return
  gestionarBiblioteca(m, sender).then(responder, (e) => responder({ error: e.message }))
  return true
})
