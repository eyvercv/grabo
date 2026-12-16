// Genera iconos/grabo-{16,32,48,128}.png desde iconos/grabo.svg con el Chrome instalado.
// Uso: PLAYWRIGHT_DIR=<carpeta con node_modules> node test/iconos.mjs
import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR.replace(/[\\/]?$/, '/') + 'x.js')('playwright')
const svg = await readFile(join(RAIZ, 'iconos', 'grabo.svg'), 'utf8')
const navegador = await chromium.launch({ channel: 'chrome' })
const pagina = await navegador.newPage()
for (const n of [16, 32, 48, 128]) {
  await pagina.setViewportSize({ width: n, height: n })
  await pagina.setContent(`<style>*{margin:0}svg{width:${n}px;height:${n}px;display:block}</style>${svg}`)
  await pagina.screenshot({ path: join(RAIZ, 'iconos', `grabo-${n}.png`), omitBackground: true })
}
await navegador.close()
console.log('iconos listos')
