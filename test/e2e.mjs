// Prueba de punta a punta con la extensión cargada de verdad (Edge, APIs reales de Chrome):
// una página que imita la vista previa de Instagram + el panel de Grabo apuntando a esa pestaña.
// Uso: PLAYWRIGHT_DIR=<carpeta con node_modules> node test/e2e.mjs [--capturas]
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR.replace(/[\\/]?$/, '/') + 'x.js')('playwright')
const IG = 'https://www.instagram.com'
const html = await readFile(join(RAIZ, 'test', 'instagram.html'))
const png = await readFile(join(RAIZ, 'iconos', 'grabo-128.png'))

const perfil = await mkdtemp(join(tmpdir(), 'grabo-e2e-'))
const ctx = await chromium.launchPersistentContext(perfil, {
  channel: process.env.CANAL || 'msedge', headless: true, acceptDownloads: true, viewport: { width: 1280, height: 720 },
  args: [`--disable-extensions-except=${RAIZ}`, `--load-extension=${RAIZ}`, '--disable-features=DisableLoadExtensionCommandLineSwitch'],
})
try {
  // instagram.com simulado: la página de prueba y una imagen real para cada /img/ (las descargas terminan de verdad).
  await ctx.route(`${IG}/**`, (r) => r.request().url().includes('/img/') ? r.fulfill({ contentType: 'image/png', body: png }) : r.fulfill({ contentType: 'text/html', body: html }))
  await ctx.route(/youtube\.com|twimg\.com|cdn\.x/, (r) => r.fulfill({ status: 204 }))
  const clip = await readFile(join(RAIZ, 'test', 'clip.mp4'))
  await ctx.route(`${IG}/img/clip.mp4`, (r) => r.fulfill({ contentType: 'video/mp4', body: clip }))
  // Motor simulado: anota lo que recibe; los .mp4 los rechaza para comprobar que entonces los baja Chrome.
  const simular = (p) => p.evaluate(() => {
    window.__pedidos = []
    puerto = null // el panel ya pudo dejar conectado el motor real
    chrome.runtime.connectNative = () => {
      let oir
      return { disconnect() {}, onDisconnect: { addListener() {} }, onMessage: { addListener: (f) => { oir = f } }, postMessage(m) {
        if (m.preparar || m.revelar) return
        window.__pedidos.push(m)
        setTimeout(() => { oir({ id: m.id, estado: 'progreso', bytes: 1, total: 2, fase: 'bajando' }); oir(m.url.endsWith('.mp4') ? { id: m.id, estado: 'error', error: 'x' } : { id: m.id, estado: 'listo', archivos: ['C:/v.mp4'] }) }, 20)
      } }
    }
  })
  const pedidosDe = (p) => p.evaluate(() => window.__pedidos)

  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker')
  const ID = new URL(sw.url()).host
  const pagina = await ctx.newPage()
  await pagina.goto(`${IG}/usuario/`)

  const panel = await ctx.newPage()
  await panel.setViewportSize({ width: 400, height: 760 })
  await panel.goto(`chrome-extension://${ID}/panel.html`)
  const tabId = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.instagram.com/*' }))[0].id)
  await panel.goto(`chrome-extension://${ID}/panel.html?tab=${tabId}`)
  await panel.waitForSelector('#grid-foco .tile')
  await simular(panel)

  // Por defecto: lo que está en pantalla, con lo abierto primero y ya elegido.
  assert.equal(await panel.textContent('#filtros .is-active'), 'En pantalla')
  assert.equal(await panel.textContent('#motor-titulo'), 'Vídeo abierto · Instagram')
  assert.equal(await panel.textContent('#motor-url'), `${IG}/p/ABC123/`)
  const foco = await panel.locator('#grid-foco .tile').evaluateAll((ts) => ts.map((t) => t.title))
  console.log('abierto:', foco.map((u) => u.replace(IG, '')).join(' | '))
  assert.match(foco[0], /slide1-1080\.jpg$/, 'primero la foto del carrusel que se ve, en su mayor tamaño')
  assert.ok(foco.some((u) => /Vídeo de Instagram: .*\/p\/ABC123\/$/.test(u)), 'el reel en streaming se ofrece con su enlace')
  assert.ok(!foco.some((u) => u.includes('logo-cookies') || u.includes('avatar')), 'sin aviso de cookies ni avatares')
  const resto = await panel.locator('#grid-resto .tile').evaluateAll((ts) => ts.map((t) => t.title))
  assert.ok(resto.some((u) => u.includes('youtube.com/embed/')), 'el vídeo de YouTube incrustado aparece para el motor')
  assert.ok(!resto.some((u) => !u.startsWith('Al motor') && u.includes('.m3u8')), 'una lista HLS no se descarga como archivo')
  const elegidos = Number((await panel.textContent('#btn-bajar')).match(/\d+/)[0])
  assert.ok(elegidos >= 2, 'lo abierto llega elegido')
  if (process.argv.includes('--capturas')) {
    await panel.screenshot({ path: join(RAIZ, 'test', 'panel-pantalla.png') })
    await writeFile(join(RAIZ, 'test', 'datos.json'), JSON.stringify(await panel.evaluate('datos')))
  }

  // El vídeo, no su portada: el reel en streaming llega elegido y la portada no es un medio aparte.
  const items = await panel.evaluate(() => datos.items)
  assert.ok(items.some((i) => i.stream && i.foco && /ABC123/.test(i.pagina)), 'el reel abierto está en lo abierto')
  assert.ok(!items.some((i) => /reel-portada|portada-clip/.test(i.url)), 'las portadas encima del vídeo no se ofrecen')
  assert.ok(items.some((i) => i.tipo === 'video' && i.url.endsWith('/img/clip.mp4')), 'el vídeo tapado por su portada sí')
  await panel.click('#filtros [data-f="todo"]')
  assert.ok(await panel.locator('.tile video').count() >= 1, 'vista previa de los vídeos con archivo')
  assert.ok(await panel.locator('.play').count() >= 2, 'los vídeos llevan su marca ▶')
  await panel.click('#filtros [data-f="pantalla"]')

  // Playwright guarda las descargas con nombre GUID: se anota el nombre pedido y lo que entra en el ZIP.
  await panel.evaluate(() => {
    const real = chrome.downloads.download.bind(chrome.downloads), crear = ZIP.crear
    window.__nombres = []; window.__zip = []
    chrome.downloads.download = (o) => { window.__nombres.push(o.filename); return real(o) }
    ZIP.crear = (a) => { window.__zip = a.map((x) => [x.nombre, x.datos.size]); return crear(a) }
  })
  const directos = await panel.evaluate(() => datos.items.filter((i) => elegidos.has(i.url) && !i.stream).length)
  assert.ok(directos >= 2, 'varios archivos para el ZIP')
  await panel.click('#btn-bajar')
  await panel.waitForSelector('#bajada:not([hidden])')
  assert.equal(await panel.textContent('#btn-bajar'), 'Descargando…', 'el botón anima mientras baja')
  await panel.waitForSelector('#bajada.ok', { timeout: 15000 })
  const nombres = await panel.evaluate(() => window.__nombres)
  const zip = await panel.evaluate(() => window.__zip)
  console.log('descargas:', nombres.join(' | '), '· zip:', zip.map(([n, t]) => `${n}(${t})`).join(' '), '·', await panel.textContent('#estado'))
  assert.equal(nombres.length, 1, 'un solo archivo: el ZIP')
  assert.match(nombres[0], /^Grabo\/instagram\.com\/grabo-[\d-]+\.zip$/)
  assert.equal(zip.length, directos, 'todo lo elegido dentro del ZIP')
  assert.ok(zip.every(([, t]) => t === png.length), 'cada archivo entero')
  assert.equal(await panel.getAttribute('#barra', 'aria-valuenow'), '100')
  assert.ok((await pedidosDe(panel)).some((p) => p.url === `${IG}/p/ABC123/` && p.calidad === 'max' && p.varios), 'sin respuesta de Instagram, el reel elegido va al motor')

  // Uno solo: descarga directa de Chrome con su barra en vivo.
  await panel.locator('#grid-foco .tile .uno').first().click()
  await panel.waitForFunction(() => /Guardado/.test(document.querySelector('#estado').textContent), null, { timeout: 15000 })
  assert.ok(!(await panel.evaluate(() => window.__nombres.at(-1))).endsWith('.zip'))

  await panel.click('#motor-btn')
  await panel.waitForFunction(() => /1 vídeo en Descargas/.test(document.querySelector('#estado').textContent))
  assert.equal((await pedidosDe(panel)).at(-1).url, `${IG}/p/ABC123/`, 'el reel abierto va al motor')

  // Con la sesión abierta, Instagram da el MP4: el motor recibe el archivo y, si falla, lo baja Chrome.
  await ctx.route(`${IG}/api/v1/media/**`, (r) => {
    assert.match(r.request().url(), /\/media\/17522103\/info\/$/)
    r.fulfill({ json: { items: [{ video_versions: [{ width: 720, url: `${IG}/img/clip.mp4` }] }] } })
  })
  await panel.click('#motor-btn')
  await panel.waitForFunction(() => window.__nombres.at(-1).endsWith('/instagram-ABC123.mp4') && /Guardado/.test(document.querySelector('#estado').textContent), null, { timeout: 15000 })
  assert.match((await pedidosDe(panel)).at(-1).url, /clip\.mp4$/)

  // Elegir por tipo: marca solo eso y lo deja a la vista.
  for (const [que, tipos] of [['video', ['video']], ['imagen', ['imagen']], ['todo', ['gif', 'imagen', 'video']], ['nada', []]]) {
    await panel.click(`#elegir [data-e="${que}"]`)
    assert.deepEqual(await panel.evaluate(() => [...new Set(datos.items.filter((i) => elegidos.has(i.url)).map((i) => i.tipo))].sort()), tipos, `elegir ${que}`)
    assert.equal(await panel.locator('.tile[aria-checked="true"]').count(), await panel.evaluate(() => elegidos.size), 'lo elegido está a la vista')
  }
  // La calidad elegida se recuerda y llega al motor; sin el motor instalado se dice qué hacer.
  await panel.selectOption('#calidad', '720')
  assert.equal(await panel.evaluate(() => localStorage.calidad), '720')
  const sinMotor = await panel.evaluate(async () => {
    puerto = null
    chrome.runtime.connectNative = () => ({ disconnect() {}, postMessage() {}, onMessage: { addListener() {} }, onDisconnect: { addListener: (f) => setTimeout(() => {
      Object.defineProperty(chrome.runtime, 'lastError', { value: { message: 'Specified native messaging host not found.' }, configurable: true }); f(); delete chrome.runtime.lastError
    }) } })
    await bajar([{ stream: true, tipo: 'video', url: 'https://example.com/v', pagina: 'https://example.com/v' }])
    return document.querySelector('#estado').textContent
  })
  assert.match(sinMotor, /instalar\.bat/)

  await panel.click('#filtros [data-f="todo"]')
  assert.equal(await panel.textContent('#titulo-resto'), 'Resto de la página')
  await panel.click('#filtros [data-f="gif"]')
  assert.equal(await panel.locator('.tile').count(), 2, 'filtro GIF')

  const todos = await panel.evaluate(() => datos.items.map((i) => i.url))
  assert.ok(!todos.some((u) => u.includes('icono-fondo')), 'sin iconos de fondo diminutos')
  assert.ok(!todos.some((u) => u.includes('tira-logo')), 'sin tiras decorativas')
  assert.ok(!todos.some((u) => u.includes('/wiki/File:')), 'la página de un archivo de MediaWiki no es una imagen')

  // Sin la vista previa, un aviso de cookies (diálogo lejos del centro) no pasa a ser «lo abierto».
  await pagina.goto(`${IG}/usuario/?sin-modal`)
  await panel.waitForFunction(() => datos && datos.pagina.includes('sin-modal'), null, { timeout: 5000 })
  assert.ok(!(await panel.evaluate(() => datos.items.some((i) => i.foco && i.url.includes('logo-cookies')))), 'el aviso de cookies no es lo abierto')
  await panel.waitForFunction(() => datos.listas[0]?.url === 'https://cdn.x/hls/playlist.m3u8', null, { timeout: 5000 }) // se anota la lista HLS que pidió la página
  assert.equal(await panel.isVisible('#motor'), true, 'y se ofrece aunque su reproductor no esté a la vista')
  await panel.evaluate(async () => { await chrome.storage.session.clear(); await leer() })
  assert.equal(await panel.isVisible('#motor'), false, 'un <video> vacío no ofrece «Bajar vídeo»')

  // Navegar en la pestaña relee el panel sola (sin pulsar nada).
  await pagina.goto(`${IG}/reel/XYZ789/`)
  await panel.waitForFunction(() => /XYZ789/.test(document.querySelector('#motor-url').textContent), null, { timeout: 5000 })
  await ctx.route(IG + '/biblioteca-prueba', (r) => r.fulfill({
    contentType: 'text/html',
    body: '<title>Prueba biblioteca</title><div style="position:absolute;top:65px;left:20px;width:260px;height:135px;overflow:hidden">' +
      '<a href="/reel/ABC123/" aria-label="Reel exacto"><img src="data:image/png;base64,' + png.toString('base64') +
      '" style="position:relative;top:-45px;width:260px;height:180px"></a></div>',
  }))
  const biblioteca = await ctx.newPage()
  biblioteca.setDefaultTimeout(8000)
  await biblioteca.setViewportSize({ width: 390, height: 844 })
  await biblioteca.goto('chrome-extension://' + ID + '/biblioteca.html')
  await biblioteca.locator('#nombre').fill('Notas')
  await biblioteca.getByRole('button', { name: 'Crear', exact: true }).click()
  await biblioteca.getByRole('heading', { name: 'Notas' }).waitFor()
  await pagina.goto(IG + '/biblioteca-prueba')
  await pagina.bringToFront()
  await pagina.mouse.move(140, 120)
  await pagina.mouse.click(192, 86)
  const cdp = await ctx.newCDPSession(pagina)
  const { root } = await cdp.send('DOM.getDocument')
  const { nodeId: host } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-grabo-controles]' })
  const { node } = await cdp.send('DOM.describeNode', { nodeId: host, pierce: true })
  const { nodeIds: [sombra] } = await cdp.send('DOM.pushNodesByBackendIdsToFrontend', {
    backendNodeIds: [node.shadowRoots[0].backendNodeId],
  })
  const marco = await cdp.send('DOM.querySelector', { nodeId: sombra, selector: '.marco' })
  const { model: caja } = await cdp.send('DOM.getBoxModel', marco)
  assert.equal(Math.min(...caja.border.filter((_, i) => i % 2)), 65, 'los botones quedan dentro del reel recortado')
  const descargasAntes = await biblioteca.evaluate(async () => (await chrome.downloads.search({})).length)
  const fin = Date.now() + 5000
  let destino
  do {
    destino = await cdp.send('DOM.querySelector', { nodeId: sombra, selector: '.menu:not([hidden]) button:nth-child(2)' })
    if (!destino.nodeId) await new Promise((listo) => setTimeout(listo, 50))
  } while (!destino.nodeId && Date.now() < fin)
  assert.ok(destino.nodeId, 'el control Guardar abre el menú con las carpetas')
  await cdp.send('DOM.focus', { nodeId: destino.nodeId })
  await pagina.keyboard.press('Enter')
  const fila = biblioteca.locator('#recursos li', { hasText: 'Reel exacto' })
  await fila.getByRole('link', { name: 'Ver origen' }).waitFor({ timeout: 7000 })
  const grabado = await biblioteca.evaluate(async () => {
    const item = Object.entries(await chrome.storage.local.get()).find(([clave]) => clave.startsWith('recurso-'))[1]
    return { carpeta: item.carpeta, fuente: item.fuente, marcador: item.marcador }
  })
  assert.deepEqual(grabado, { carpeta: 'Notas', fuente: IG + '/reel/ABC123/', marcador: true })
  await sw.evaluate(() => guardarSeleccion({
    menuItemId: 'grabo-guardar-texto', selectionText: 'Frase guardada en la biblioteca', pageUrl: 'https://example.org/',
  }, { title: 'Prueba de texto' }))
  await biblioteca.getByText('Frase guardada en la biblioteca', { exact: true }).waitFor()
  const guardados = await biblioteca.evaluate(async () => (await chrome.storage.local.get('activa')).activa)
  assert.equal(guardados, 'Notas')
  assert.equal(await biblioteca.evaluate(async () => (await chrome.downloads.search({})).length), descargasAntes)
  await fila.getByRole('button', { name: 'Acciones de Reel exacto' }).click()
  await biblioteca.getByRole('button', { name: 'Mover a «General»' }).click()
  await fila.waitFor({ state: 'detached' })
  await biblioteca.getByRole('button', { name: 'General', exact: true }).click()
  await fila.waitFor()
  await biblioteca.getByRole('button', { name: 'Notas', exact: true }).click()
  await biblioteca.getByRole('button', { name: 'Todos los tipos' }).click()
  await biblioteca.getByRole('button', { name: 'Texto', exact: true }).click()
  await biblioteca.locator('#buscar').fill('Frase guardada')
  assert.equal(await biblioteca.getByRole('checkbox').count(), 1)
  await biblioteca.getByRole('button', { name: 'Seleccionar toda la carpeta' }).click()
  await biblioteca.getByText('1 seleccionado', { exact: true }).waitFor()
  await biblioteca.getByRole('button', { name: 'Mover a', exact: true }).click()
  await biblioteca.locator('#menu').getByRole('button', { name: 'General', exact: true }).click()
  await biblioteca.getByRole('button', { name: 'Carpeta', exact: true }).click()
  await biblioteca.getByRole('button', { name: 'Eliminar carpeta y sus entradas' }).click()
  await biblioteca.getByRole('button', { name: 'Confirmar' }).click()
  await biblioteca.getByRole('navigation', { name: 'Carpetas' }).getByRole('button', { name: 'Notas' }).waitFor({ state: 'detached' })
  await biblioteca.getByRole('button', { name: 'General', exact: true }).click()
  await biblioteca.getByText('Frase guardada en la biblioteca', { exact: true }).waitFor()
  await biblioteca.locator('#nombre').fill('Archivo')
  await biblioteca.getByRole('button', { name: 'Crear', exact: true }).click()
  await biblioteca.getByRole('heading', { name: 'Archivo' }).waitFor()
  await biblioteca.getByRole('button', { name: 'General', exact: true }).click()
  await biblioteca.getByRole('button', { name: 'Carpeta', exact: true }).click()
  await biblioteca.getByRole('button', { name: 'Mover todo a «Archivo» y eliminar carpeta' }).click()
  await biblioteca.getByRole('button', { name: 'Confirmar' }).click()
  await biblioteca.getByRole('heading', { name: 'Archivo' }).waitFor()
  await biblioteca.getByRole('button', { name: 'General', exact: true }).waitFor({ state: 'detached' })
  await biblioteca.getByRole('button', { name: 'Seleccionar toda la carpeta' }).click()
  await biblioteca.getByText('2 seleccionados', { exact: true }).waitFor()
  await biblioteca.getByRole('button', { name: 'Quitar selección' }).click()
  await biblioteca.getByRole('button', { name: 'Confirmar' }).click()
  await biblioteca.getByRole('checkbox').first().waitFor({ state: 'detached' })
  assert.equal(await biblioteca.evaluate(async () => Object.keys(await chrome.storage.local.get()).filter((k) => k.startsWith('recurso-')).length), 0)

  const youtube = 'https://www.youtube.com/watch?v=arj7oStGLkU'
  await ctx.route(youtube, (r) => r.fulfill({ contentType: 'text/html',
    body: '<video src="data:video/mp4;base64,' + clip.toString('base64') +
      '" style="position:absolute;top:20px;left:20px;width:260px;height:180px"></video>',
  }))
  await sw.evaluate(() => {
    globalThis.trabajoNativo = async (pedido) => {
      globalThis.__subtitulos = pedido
      return pedido.modo === 'listar-subtitulos'
        ? [{ nombre: 'Español', codigo: 'es', tipo: 'traducido' }, { nombre: 'English', codigo: 'en', tipo: 'creador' }]
        : ['C:/Downloads/Grabo/Biblioteca/General/Entrevista [es].srt']
    }
  })
  await pagina.goto(youtube)
  await pagina.bringToFront()
  await pagina.mouse.move(140, 120)
  await pagina.mouse.click(225, 41)
  const documentoVoz = await cdp.send('DOM.getDocument')
  const hostVoz = await cdp.send('DOM.querySelector', { nodeId: documentoVoz.root.nodeId, selector: '[data-grabo-controles]' })
  const nodoVoz = await cdp.send('DOM.describeNode', { nodeId: hostVoz.nodeId, pierce: true })
  const { nodeIds: [sombraVoz] } = await cdp.send('DOM.pushNodesByBackendIdsToFrontend', {
    backendNodeIds: [nodoVoz.node.shadowRoots[0].backendNodeId],
  })
  async function elegirVoz(selector) {
    const hasta = Date.now() + 5000
    do {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: sombraVoz, selector })
      if (nodeId) {
        await cdp.send('DOM.focus', { nodeId })
        await pagina.keyboard.press('Enter')
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    } while (Date.now() < hasta)
    assert.fail('No apareció el selector de subtítulos: ' + selector)
  }
  await elegirVoz('.formato button:nth-child(2)')
  await elegirVoz('.pistas button:nth-child(2)')
  await biblioteca.locator('#buscar').fill('')
  await biblioteca.getByRole('heading', { name: 'Entrevista [es].srt' }).waitFor()
  const pista = await sw.evaluate(() => globalThis.__subtitulos)
  assert.equal(pista.idioma, 'es')
  assert.equal(pista.formato, 'srt')
  await biblioteca.getByRole('button', { name: 'Acciones de Entrevista [es].srt' }).click()
  await biblioteca.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await biblioteca.getByRole('button', { name: 'Confirmar' }).click()
  await biblioteca.getByRole('heading', { name: 'Entrevista [es].srt' }).waitFor({ state: 'detached' })
  // Guarda desde la lógica normal, corta el origen y vuelve a abrir la Biblioteca.
  const mediosPrueba = [
    { titulo: 'Foto local', ruta: 'foto.png', tipo: 'imagen', mime: 'image/png', bytes: [...png] },
    { titulo: 'Video local', ruta: 'video.mp4', tipo: 'video', mime: 'video/mp4', bytes: [...clip] },
  ]
  await sw.evaluate(async (medios) => {
    const real = globalThis.fetch
    globalThis.fetch = (url, opciones) => {
      const medio = medios.find((m) => url === 'https://archivos.example.org/' + m.ruta)
      return medio ? Promise.resolve(new Response(new Uint8Array(medio.bytes), { headers: { 'Content-Type': medio.mime } }))
        : real(url, opciones)
    }
    for (const { titulo, ruta, tipo } of medios) {
      await accionMedio({ accion: 'guardar', tipo, titulo, carpeta: 'Archivo', url: 'https://archivos.example.org/' + ruta },
        { url: 'https://archivos.example.org/', tab: { id: -1 } })
    }
    globalThis.fetch = real
  }, mediosPrueba)
  await ctx.route('https://archivos.example.org/**', (r) => r.abort())
  await biblioteca.close()
  const reabierta = await ctx.newPage()
  await reabierta.bringToFront()
  await reabierta.goto('chrome-extension://' + ID + '/biblioteca.html')
  const fotoGuardada = reabierta.locator('li', { hasText: 'Foto local' })
  await fotoGuardada.locator('img').scrollIntoViewIfNeeded()
  await reabierta.waitForFunction(() => [...document.querySelectorAll('#recursos img')].some((img) => img.src.startsWith('blob:') && img.naturalWidth > 0))
  const videoGuardado = reabierta.locator('li', { hasText: 'Video local' })
  await videoGuardado.locator('video').scrollIntoViewIfNeeded()
  await reabierta.waitForFunction(() => {
    const video = document.querySelector('#recursos video')
    return video?.src.startsWith('blob:') && video.muted && !video.paused && video.currentTime > 0
  })
  await reabierta.locator('#archivo').setInputFiles({ name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('Vista de archivo de texto') })
  await reabierta.getByText('Vista de archivo de texto', { exact: true }).waitFor()
  const claveVideo = await reabierta.evaluate(async () =>
    Object.entries(await chrome.storage.local.get()).find(([, item]) => item.nombre === 'Video local')[0])
  await videoGuardado.getByRole('button', { name: 'Acciones de Video local' }).click()
  await reabierta.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await reabierta.getByRole('button', { name: 'Confirmar' }).click()
  await videoGuardado.waitFor({ state: 'detached' })
  assert.equal(await sw.evaluate((clave) => colaBiblioteca.then(() => datosDeVista('readonly', (a) => a.get(clave))), claveVideo), undefined)
  console.log('E2E OK (extensión real) ·', elegidos, 'elegidos')
} finally {
  await ctx.close()
  await rm(perfil, { recursive: true, force: true })
}
