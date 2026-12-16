// Prueba con internet: la extensión y el motor reales bajando un vídeo de cada web (antes: motor/instalar.bat).
// Uso: PLAYWRIGHT_DIR=<carpeta con node_modules> node test/sitios.mjs [filtro]
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR.replace(/[\\/]?$/, '/') + 'x.js')('playwright')
const SITIOS = [
  ['youtube', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'],
  ['ted', 'https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity'],
  ['dailymotion', 'https://www.dailymotion.com/video/x2jvvep'],
  ['tiktok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173'],
  ['hlsjs', 'https://hlsjs.video-dev.org/demo/'],
  ['dashjs', 'https://reference.dashif.org/dash.js/latest/samples/getting-started/auto-load-single-video.html'],
  ['plyr', 'https://plyr.io/'],
  ['archive', 'https://archive.org/details/BigBuckBunny_124'],
  ['w3schools', 'https://www.w3schools.com/html/html5_video.asp'],
  ['videojs', 'https://videojs.com/'],
].filter(([n]) => !process.argv[2] || process.argv[2].split(',').includes(n))

const perfil = await mkdtemp(join(tmpdir(), 'grabo-sitios-'))
const ctx = await chromium.launchPersistentContext(perfil, {
  channel: 'msedge', headless: true, viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${RAIZ}`, `--load-extension=${RAIZ}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--autoplay-policy=no-user-gesture-required'],
})
let bien = 0
try {
  const ID = new URL((ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker')).url()).host
  for (const [nombre, url] of SITIOS) {
    const pagina = await ctx.newPage(), panel = await ctx.newPage()
    try {
      await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
      await pagina.waitForTimeout(6000)
      await pagina.evaluate(() => document.querySelector('video')?.play().catch(() => {})).catch(() => {})
      await pagina.waitForTimeout(3000)
      await panel.goto(`chrome-extension://${ID}/panel.html`)
      const id = await panel.evaluate(async (h) => (await chrome.tabs.query({})).find((t) => t.url?.includes(h)).id, new URL(pagina.url()).host)
      await panel.evaluate(() => { localStorage.calidad = '360' })
      await panel.goto(`chrome-extension://${ID}/panel.html?tab=${id}`)
      await panel.waitForFunction(() => datos, null, { timeout: 15000 })
      const r = await panel.evaluate(async () => {
        const i = datos.items.find((x) => x.stream && x.foco) || datos.items.find((x) => x.stream) || datos.items.find((x) => x.tipo === 'video')
        if (!i) return { nada: datos.items.length, listas: datos.listas.length }
        let fin
        oyentes.add((m) => { if (m.estado && m.estado !== 'progreso') fin = m })
        const t = performance.now()
        const corte = setTimeout(() => $('#btn-cancelar').click(), 90000)
        await bajar([i])
        clearTimeout(corte)
        return { fin, s: Math.round((performance.now() - t) / 1000), texto: $('#estado').textContent, stream: !!i.stream, listas: datos.listas.length }
      })
      for (const a of r.fin?.archivos || []) { r.mb = ((await stat(a)).size / 1048576).toFixed(1); await rm(a) }
      if (/^\d+ vídeo|Guardado/.test(r.texto || '')) bien++
      console.log(nombre, JSON.stringify(r))
    } catch (e) { console.log(nombre, 'ERROR', e.message.split('\n')[0]) }
    await panel.close(); await pagina.close()
  }
} finally {
  await ctx.close()
  await rm(perfil, { recursive: true, force: true })
}
console.log(`${bien}/${SITIOS.length} webs`)
