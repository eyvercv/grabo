// Sirve panel.html como página normal con un `chrome` simulado que devuelve test/datos.json
// (lo guarda `node test/e2e.mjs --capturas` o un volcado de una web real). Para solapes y capturas.
// Uso: node test/servir.mjs [puerto] [archivo-de-datos.json]
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUERTO = Number(process.argv[2] || 5299)
const DATOS = resolve(process.argv[3] || join(RAIZ, 'test', 'datos.json'))
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' }
const STUB = `<script>
  const ev = { addListener() {} }
  window.chrome = {
    tabs: { query: async () => [{ id: 1 }], get: async () => ({ id: 1 }), onActivated: ev, onUpdated: ev },
    scripting: { executeScript: async () => [{ result: await (await fetch('/datos.json')).json() }] },
    downloads: { download: async () => 1, search: async () => [{ state: 'complete', bytesReceived: 1, totalBytes: 1, filename: 'x.jpg' }] },
  }
</script>`

http.createServer(async (req, res) => {
  const ruta = new URL(req.url, 'http://x').pathname
  try {
    if (ruta === '/datos.json') return res.end(await readFile(DATOS))
    const archivo = join(RAIZ, ruta === '/' ? 'panel.html' : ruta)
    if (!archivo.startsWith(RAIZ)) throw new Error('fuera')
    let cuerpo = await readFile(archivo)
    if (archivo.endsWith('panel.html')) cuerpo = String(cuerpo).replace('<script src="medios.js">', STUB + '<script src="medios.js">')
    res.setHeader('content-type', TIPOS[extname(archivo)] || 'application/octet-stream')
    res.end(cuerpo)
  } catch { res.statusCode = 404; res.end() }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Panel en http://127.0.0.1:${PUERTO}/`))
