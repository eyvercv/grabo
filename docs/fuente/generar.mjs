// Genera las imágenes de docs/imagenes/ (portada, pantallas, paleta y anuncios) y docs/assets/og.png con las capturas de docs/fuente/capturas/.
// Uso: PLAYWRIGHT_DIR=<carpeta con playwright> node docs/fuente/generar.mjs   (usa el Chrome instalado)
import { writeFile, rm, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const AQUI = dirname(fileURLToPath(import.meta.url))
const DOCS = join(AQUI, '..')
const { chromium } = createRequire((process.env.PLAYWRIGHT_DIR || join(DOCS, '..', '..', 'monad')).replace(/[\\/]?$/, '/') + 'x.js')('playwright')

const URLS = { wikipedia: 'en.wikipedia.org/wiki/Indian_peafowl', youtube: 'youtube.com/watch?v=aqz-KE-bpKQ', gifs: 'commons.wikimedia.org/wiki/Category:Animated_GIF_files' }
const T = {
  en: {
    h: ['What you see,', 'on your disk.'], sub: 'Open a video, a photo or a GIF on any website and save it with one button, in the best quality there is.',
    pie: 'Chrome extension. Free, no account, no ads.',
    casos: [['The open video', 'One button records it in top quality, in up to 16 parts at once.'], ['The open photo', 'It comes first and already ticked, in its largest size.'], ['The GIF on screen', 'It is found inside the page and saved as it is.']],
    pal: ['Dot', 'Link', 'Ink', 'Grey', 'Line', 'Paper', 'White'],
  },
  es: {
    h: ['Lo que ves,', 'a tu disco.'], sub: 'Abre un vídeo, una foto o un GIF en cualquier web y guárdalo con un botón, en la mejor calidad que haya.',
    pie: 'Extensión de Chrome. Gratis, sin cuenta y sin anuncios.',
    casos: [['El vídeo abierto', 'Un botón lo graba en calidad máxima, en hasta 16 trozos a la vez.'], ['La foto abierta', 'Sale la primera y ya marcada, en su tamaño más grande.'], ['El GIF en pantalla', 'Lo encuentra dentro de la página y lo guarda tal cual.']],
    pal: ['Punto', 'Enlace', 'Tinta', 'Gris', 'Línea', 'Papel', 'Blanco'],
  },
  zh: {
    h: ['你所看到的，', '存进硬盘。'], sub: '在任意网站打开视频、图片或 GIF，按一个按钮即可以最高画质保存。',
    pie: 'Chrome 扩展。免费，无需账号，没有广告。',
    casos: [['打开的视频', '按一个按钮，以最高画质、最多 16 段同时下载。'], ['打开的照片', '排在最前并已勾选，取其最大尺寸。'], ['屏幕上的 GIF', '在页面中找到它，并原样保存。']],
    pal: ['圆点', '链接', '墨', '灰', '线', '纸', '白'],
  },
}

const CSS = `
@font-face{font-family:Bricolage;src:url(../../fonts/bricolage-800.woff2);font-weight:800}
@font-face{font-family:Hanken;src:url(../../fonts/hanken.woff2);font-weight:400 700}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{position:relative;overflow:hidden;background:#f5f2f2;color:#1b1a17;font:400 34px/1.45 Hanken,"Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
h1,h2,b.t{font-family:Bricolage,"Microsoft YaHei",sans-serif;font-weight:800;letter-spacing:-.03em;line-height:1}
.zh h1,.zh h2,.zh b.t{letter-spacing:0;line-height:1.15}

.p{color:#5b5351}
.win{position:absolute;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 2px 6px rgba(27,26,23,.12),0 40px 90px rgba(27,26,23,.28)}
.bar{display:flex;align-items:center;gap:10px;height:48px;padding:0 20px;background:#fff;border-bottom:1px solid #e8e5e5;font-size:18px;color:#5b5351}
.bar i{width:13px;height:13px;border-radius:50%;background:#d7d3d2}.bar span{margin-left:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.win img,.panel img{display:block;width:100%}
.panel{position:absolute;border-radius:20px;overflow:hidden;background:#fff;box-shadow:0 2px 6px rgba(27,26,23,.14),0 30px 80px rgba(27,26,23,.34)}`

const punto = (cx, cy, d, color = '#f94a16') => `<svg style="position:absolute;left:${cx - d / 2}px;top:${cy - d / 2}px" width="${d}" height="${d}" viewBox="6 6 88 88"><path fill="${color}" d="M94 50C94 54.16 93.423 58.185 92.344 62L7.656 62C6.577 58.185 6 54.16 6 50C6 25.699 25.699 6 50 6C74.301 6 94 25.699 94 50ZM87.517 73C79.777 85.598 65.87 94 50 94C34.13 94 20.223 85.598 12.483 73Z"/></svg>`
const ventana = (cap, x, y, w, h) => `<div class="win" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><div class="bar"><i></i><i></i><i></i><span>${URLS[cap]}</span></div><img src="capturas/${cap}-pagina.webp"></div>`
const panel = (cap, x, y, w) => `<div class="panel" style="left:${x}px;top:${y}px;width:${w}px"><img src="capturas/${cap}.webp"></div>`
const marca = (alto) => `<img src="../../marca/logo/grabo-sin-margen.svg" style="display:block;height:${alto}px;width:${alto * 4.083}px">`
const pagina = (l, css, cuerpo) => `<!DOCTYPE html><html lang="${l}"><meta charset="utf-8"><style>${CSS}${css}</style><body class="${l}">${cuerpo}</body></html>`

const portada = (l) => pagina(l, `.izq{position:absolute;left:120px;top:0;bottom:0;width:900px;display:flex;flex-direction:column;justify-content:center}h1{font-size:${l === 'zh' ? 136 : 152}px;margin:72px 0 40px;white-space:nowrap}`, `
${punto(1790, 640, 1180)}
${ventana('youtube', 1130, 190, 1010, 850)}${panel('youtube-bajando', 1830, 250, 460)}
<div class="izq">${marca(84)}<h1>${T[l].h.join('<br>')}</h1><p style="max-width:800px">${T[l].sub}</p><p class="p" style="margin-top:56px;font-size:28px">${T[l].pie}</p></div>`)

const pantallas = (l) => pagina(l, `body{background:#fff}.c{position:absolute;top:0;bottom:0;width:690px}h2{font-size:56px;margin-bottom:16px}.c p{font-size:28px;max-width:640px}`,
  ['youtube', 'wikipedia', 'gifs'].map((c, i) => `<div class="c" style="left:${100 + i * 755}px"><div style="position:absolute;top:90px">
<h2>${T[l].casos[i][0]}</h2><p class="p">${T[l].casos[i][1]}</p></div>${ventana(c, 0, 360, 690, 610)}${panel(c === 'youtube' ? 'youtube-bajando' : `${c}-panel`, 330, 500, 330)}</div>`).join(''))

const COLORES = [['#F94A16', '#1b1a17', 3], ['#D03908', '#fff', 1], ['#1B1A17', '#fff', 1.6], ['#5B5351', '#fff', 1], ['#E8E5E5', '#1b1a17', 1], ['#F5F2F2', '#1b1a17', 1], ['#FFFFFF', '#1b1a17', 1.6]]
const paleta = (l) => pagina(l, `body{display:flex}.k{display:flex;flex-direction:column;justify-content:flex-end;padding:28px 24px}.k b{font-size:40px;margin-bottom:10px}.k span{font-size:22px}`,
  COLORES.map(([c, f, n], i) => `<div class="k" style="flex:${n};background:${c};color:${f}"><b class="t">${T[l].pal[i]}</b><span>${c}</span></div>`).join(''))

/** Anuncio: titular arriba y el punto gigante abajo, con la web y el panel delante. */
const anuncio = (w, { l = 'es', titulo, y, vent, pan, d, cy }) => pagina(l, `.a{position:absolute;left:72px;right:72px;top:${y}px}h1{font-size:${titulo}px;margin:48px 0 28px;white-space:nowrap}`, `
${punto(w / 2 + 60, cy, d)}${ventana('youtube', ...vent)}${panel('youtube-bajando', ...pan)}
<div class="a">${marca(64)}<h1>${T[l].h.join('<br>')}</h1><p style="font-size:32px;max-width:880px">${T[l].sub}</p></div>`)
const og = pagina('en', `h1{font-size:92px;margin:44px 0 24px;white-space:nowrap}`, `${punto(1010, 330, 640)}${panel('youtube-bajando', 850, 60, 330)}
<div style="position:absolute;left:72px;top:130px;width:640px">${marca(52)}<h1>${T.en.h.join('<br>')}</h1><p style="font-size:28px;width:600px">${T.en.sub}</p></div>`)

const SALIDAS = [
  ...['en', 'es', 'zh'].flatMap((l) => [[`imagenes/portada-${l}`, 2400, 1260, portada(l)], [`imagenes/pantallas-${l}`, 2400, 1260, pantallas(l)], [`imagenes/paleta-${l}`, 1520, 400, paleta(l)]]),
  ['imagenes/anuncios/cuadrado-1080', 1080, 1080, anuncio(1080, { titulo: 128, y: 72, d: 800, cy: 1000, vent: [72, 660, 720, 600], pan: [640, 620, 360] })],
  ['imagenes/anuncios/vertical-1080x1350', 1080, 1350, anuncio(1080, { titulo: 150, y: 80, d: 1100, cy: 1200, vent: [72, 690, 760, 720], pan: [600, 640, 410] })],
  ['imagenes/anuncios/historia-1080x1920', 1080, 1920, anuncio(1080, { titulo: 164, y: 220, d: 1240, cy: 1450, vent: [72, 940, 780, 720], pan: [570, 870, 440] })],
  ['assets/og', 1280, 640, og],
]

await mkdir(join(DOCS, 'imagenes', 'anuncios'), { recursive: true })
const nav = await chromium.launch({ channel: 'chrome' })
const tmp = join(AQUI, '_tmp.html')
try {
  const p = await nav.newPage()
  for (const [nombre, width, height, html] of SALIDAS) {
    await writeFile(tmp, html)
    await p.setViewportSize({ width, height })
    await p.goto(pathToFileURL(tmp).href)
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]))
    await p.screenshot({ path: join(DOCS, `${nombre}.png`) })
    console.log(nombre)
  }
} finally {
  await nav.close()
  await rm(tmp, { force: true })
}
