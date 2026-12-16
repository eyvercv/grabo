// Capturas reales para el README: Grabo cargado en Edge sobre webs públicas (página + panel).
// Uso: PLAYWRIGHT_DIR=<carpeta con node_modules> node test/capturas.mjs <carpeta-salida> [wikipedia|youtube|gifs]
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const SALIDA = resolve(process.argv[2] || join(RAIZ, 'test', 'capturas'))
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR.replace(/[\\/]?$/, '/') + 'x.js')('playwright')
const SITIOS = [
  // Visor de imágenes abierto sobre el artículo: Grabo debe poner esa foto primero.
  { nombre: 'wikipedia', url: 'https://en.wikipedia.org/wiki/Indian_peafowl', preparar: async (p) => {
    await p.waitForLoadState('load'); await p.waitForTimeout(2000) // antes, el clic abre la ficha del archivo y no el visor
    await p.locator('figure a.mw-file-description img').first().click()
    await p.waitForSelector('.mw-mmv-image img', { timeout: 15000 }); await p.waitForTimeout(6000)
  } },
  { nombre: 'youtube', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', preparar: async (p) => {
    await p.waitForTimeout(6000)
    await p.evaluate(() => { const c = document.querySelector('#country-code'); if (c) c.style.display = 'none' })
  } },
  { nombre: 'gifs', url: 'https://commons.wikimedia.org/wiki/Category:Animated_GIF_files', preparar: async (p) => p.waitForTimeout(3000) },
]

await mkdir(SALIDA, { recursive: true })
const perfil = await mkdtemp(join(tmpdir(), 'grabo-cap-'))
const ctx = await chromium.launchPersistentContext(perfil, {
  channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'es-ES',
  args: [`--disable-extensions-except=${RAIZ}`, `--load-extension=${RAIZ}`, '--disable-features=DisableLoadExtensionCommandLineSwitch'],
})
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker')
  const ID = new URL(sw.url()).host
  for (const s of SITIOS.filter((x) => !process.argv[3] || x.nombre === process.argv[3])) {
    const pagina = await ctx.newPage()
    await pagina.goto(s.url, { waitUntil: 'domcontentloaded' })
    await s.preparar(pagina).catch((e) => console.log(s.nombre, 'preparar:', e.message.split('\n')[0]))
    await pagina.screenshot({ path: join(SALIDA, `${s.nombre}-pagina.png`) })
    const panel = await ctx.newPage()
    await panel.setViewportSize({ width: 420, height: 800 })
    await panel.goto(`chrome-extension://${ID}/panel.html`)
    const tabId = await panel.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u)).id, new URL(s.url).origin)
    await panel.goto(`chrome-extension://${ID}/panel.html?tab=${tabId}`)
    await panel.waitForSelector('#grid-foco .tile, #grid-resto .tile, #vacio:not([hidden])', { timeout: 15000 })
    await panel.waitForFunction(() => [...document.querySelectorAll('#grid-foco img')].every((i) => i.complete), null, { timeout: 40000 }).catch(() => {})
    await panel.waitForTimeout(3000) // miniaturas (JPEG progresivos)
    await panel.screenshot({ path: join(SALIDA, `${s.nombre}-panel.png`) })
    if (s.nombre === 'youtube') { // una descarga real a medias, y se cancela (necesita el motor instalado)
      await panel.click('#motor-btn')
      await panel.waitForFunction(() => /^[2-9]\d%/.test(document.querySelector('#barra-i').style.width), null, { timeout: 120000, polling: 50 })
        .then(() => panel.screenshot({ path: join(SALIDA, 'youtube-bajando.png') }))
        .catch(async () => console.log('descarga:', await panel.textContent('.pie')))
      await panel.click('#btn-cancelar').catch(() => {})
      await panel.waitForTimeout(2000)
    }
    const datos = await panel.evaluate('datos')
    await writeFile(join(SALIDA, `${s.nombre}-datos.json`), JSON.stringify(datos))
    console.log(s.nombre, '·', datos?.items.length, 'medios ·', datos?.items.filter((i) => i.foco).length, 'abiertos ·', datos?.enlace?.nombre || 'sin vídeo')
    await panel.close(); await pagina.close()
  }
} finally {
  await ctx.close()
  await rm(perfil, { recursive: true, force: true })
}
