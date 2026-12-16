importScripts('medios.js', 'biblioteca-medios.js', 'biblioteca-fondo.js')

// El icono (y Alt+Shift+A) abre el panel lateral en vez de un popup.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })

// Listas de vídeo (HLS/DASH) que pide el reproductor de cada pestaña, también dentro de iframes: con ellas
// el motor baja el vídeo de webs que yt-dlp no conoce. Solo se anotan en memoria; se borran al cambiar de página.
// shortcut: en webs que cambian de página sin recargar quedan las anteriores; el motor usa la más reciente.
let cola = Promise.resolve()
chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0) return
  const clave = `listas-${d.tabId}`
  if (d.type === 'main_frame') { cola = cola.then(() => chrome.storage.session.remove(clave)).catch(() => {}); return }
  const tipo = d.responseHeaders?.find((h) => h.name.toLowerCase() === 'content-type')?.value || ''
  if (d.statusCode >= 400 || !(/mpegurl|dash\+xml/i.test(tipo) || /\.(m3u8|mpd)$/i.test(new URL(d.url).pathname))) return
  cola = cola.then(async () => {
    const antes = (await chrome.storage.session.get(clave))[clave] || []
    if (antes.some((l) => l.url === d.url)) return // las listas en directo se repiten cada pocos segundos
    await chrome.storage.session.set({ [clave]: [...antes, { url: d.url, de: d.initiator || '', marco: d.frameId }].slice(-12) })
  }).catch(() => {})
}, { urls: ['<all_urls>'], types: ['main_frame', 'xmlhttprequest', 'media', 'other'] }, ['responseHeaders'])
chrome.tabs.onRemoved.addListener((id) => chrome.storage.session.remove(`listas-${id}`))
