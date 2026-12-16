import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const M = createRequire(import.meta.url)('../medios.js')

test('mejorSrcset elige la más grande por ancho o densidad', () => {
  assert.equal(M.mejorSrcset('a.jpg 320w, b.jpg 1080w, c.jpg 640w'), 'b.jpg')
  assert.equal(M.mejorSrcset('a.jpg 1x, b.jpg 2x'), 'b.jpg')
  assert.equal(M.mejorSrcset('https://x.com/a,b.jpg 640w, https://x.com/c.jpg 1440w'), 'https://x.com/c.jpg')
  assert.equal(M.mejorSrcset(''), '')
  assert.equal(M.mejorSrcset('https://t/20px-a.jpg?x=1 20w,https://t/960px-a.jpg?x=1 960w'), 'https://t/960px-a.jpg?x=1', 'comas sin espacio (Wikipedia)')
  assert.equal(M.mejorSrcset('a.jpg, b.jpg 2x'), 'b.jpg')
})

test('tipoDe distingue gif, vídeo e imagen', () => {
  assert.equal(M.tipoDe('https://x/a.GIF?x=1', 'img'), 'gif')
  assert.equal(M.tipoDe('https://x/a.jpg', 'img'), 'imagen')
  assert.equal(M.tipoDe('https://x/a.mp4', 'a'), 'video')
  assert.equal(M.tipoDe('https://video.twimg.com/tweet_video/abc.mp4', 'video'), 'gif')
  assert.equal(M.tipoDe('blob:https://x/123', 'video'), 'video')
  assert.equal(M.esStreaming('https://cdn.x/playlist.m3u8?t=1'), true)
  assert.equal(M.esStreaming('https://cdn.x/manifest.mpd'), true)
  assert.equal(M.esStreaming('blob:https://x/1'), true)
  assert.equal(M.esStreaming('https://cdn.x/v.mp4'), false)
})

test('plataforma reconoce las páginas que necesitan el motor', () => {
  assert.equal(M.plataforma('https://www.youtube.com/watch?v=abc')?.nombre, 'YouTube')
  assert.equal(M.plataforma('https://youtube.com/shorts/abc')?.nombre, 'YouTube')
  assert.equal(M.plataforma('https://youtu.be/abc')?.nombre, 'YouTube')
  assert.equal(M.plataforma('https://www.instagram.com/reel/Cx1/')?.nombre, 'Instagram')
  assert.equal(M.plataforma('https://www.instagram.com/usuario/p/Cx1/')?.nombre, 'Instagram')
  assert.equal(M.plataforma('https://www.tiktok.com/@a/video/123')?.nombre, 'TikTok')
  assert.equal(M.plataforma('https://x.com/a/status/123')?.nombre, 'X')
  assert.equal(M.plataforma('https://www.youtube.com/embed/abc123')?.nombre, 'YouTube', 'vídeos incrustados en cualquier web')
  assert.equal(M.plataforma('https://www.youtube-nocookie.com/embed/abc123')?.nombre, 'YouTube')
  assert.equal(M.plataforma('https://player.vimeo.com/video/123')?.nombre, 'Vimeo')
  assert.equal(M.plataforma('https://www.youtube.com/'), null)
  assert.equal(M.plataforma('https://www.instagram.com/usuario/'), null)
  assert.equal(M.plataforma('https://www.instagram.com/reels/audio/28113634171621323/'), null, 'la canción no es el reel')
  assert.equal(M.plataforma('javascript:alert(1)'), null)
  assert.equal(M.plataforma('https://www.pornhub.com/shorties/69bde5922e9f5')?.url, 'https://www.pornhub.com/view_video.php?viewkey=69bde5922e9f5', 'el short que suena, no la lista')
  assert.equal(M.plataforma('https://www.pornhub.com/shorties'), null, 'el feed sin short no es un vídeo')
})

test('esRedLocal: la página no puede hacer que se pidan URLs de la red interna', () => {
  for (const u of ['http://192.168.0.1/reiniciar?x=.jpg', 'http://localhost:8080/a.gif', 'http://127.0.0.1/a.png', 'http://10.0.0.5/a.jpg',
    'http://172.20.1.1/a.jpg', 'http://169.254.169.254/a.jpg', 'http://[::1]/a.jpg', 'http://router/a.jpg']) assert.equal(M.esRedLocal(u, 'example.com'), true, u)
  assert.equal(M.esRedLocal('https://cdn.example.com/a.jpg', 'example.com'), false)
  assert.equal(M.esRedLocal('http://172.32.0.1/a.jpg', 'example.com'), false)
  assert.equal(M.esRedLocal('http://192.168.0.1/foto.jpg', '192.168.0.1'), false, 'misma máquina que la página: permitido')
  assert.equal(M.esRedLocal('data:image/png;base64,AAAA', 'example.com'), false)
  for (const u of ['https://fda.gov/a.jpg', 'https://fcbarcelona.com/a.jpg', 'https://10.example.com/a.jpg', 'https://192.168.example.org/a.jpg'])
    assert.equal(M.esRedLocal(u, 'x.org'), false, `web pública: ${u}`)
  for (const u of ['http://[::ffff:127.0.0.1]/a.jpg', 'http://[::]/a.jpg', 'http://localhost./a.jpg', 'http://100.64.1.1/a.jpg',
    'http://metadata.google.internal/a.jpg', 'http://0x7f.1/a.jpg', 'http://[fd00::1]/a.jpg', 'http://[fe80::1]/a.jpg'])
    assert.equal(M.esRedLocal(u, 'x.org'), true, `red interna: ${u}`)
})

test('instagram: número de la publicación y sus MP4', () => {
  assert.deepEqual(M.instagram('https://www.instagram.com/reels/DceFNdVM-NG/?x=1'), { codigo: 'DceFNdVM-NG', id: '3971634836467344198' })
  assert.equal(M.instagram('https://www.instagram.com/p/ABC123/').id, '17522103')
  assert.equal(M.instagram('https://x.com/a/status/123'), null)
  const v = (n) => ({ video_versions: [{ width: 480, url: `https://cdn.x/${n}-s.mp4` }, { width: 1080, url: `https://cdn.x/${n}.mp4` }] })
  assert.deepEqual(M.videosInstagram({ items: [v('a')] }), ['https://cdn.x/a.mp4'])
  assert.deepEqual(M.videosInstagram({ items: [{ carousel_media: [v('a'), {}, v('b')] }] }), ['https://cdn.x/a.mp4', 'https://cdn.x/b.mp4'])
  for (const nada of [null, {}, { items: [] }, { items: [{}] }]) assert.deepEqual(M.videosInstagram(nada), [])
})

test('miniaturaYouTube da la portada máxima del vídeo', () => {
  assert.equal(M.miniaturaYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')
  assert.equal(M.miniaturaYouTube('https://youtu.be/dQw4w9WgXcQ'), 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')
  assert.equal(M.miniaturaYouTube('https://example.com/'), '')
})

test('ordenar: primero lo abierto y visible, más cerca del centro, sin duplicados', () => {
  const r = M.ordenar([
    { url: 'resto', foco: false, visible: true, dist: 0, area: 9e5 },
    { url: 'slide2', foco: true, visible: false, dist: 600, area: 4e5 },
    { url: 'slide1', foco: true, visible: true, dist: 10, area: 4e5 },
    { url: 'slide1', foco: false, visible: true, dist: 10, area: 1 },
    { url: 'avatar', foco: true, visible: true, dist: 300, area: 900 },
  ])
  assert.deepEqual(r.map((i) => i.url), ['slide1', 'avatar', 'slide2', 'resto'])
  assert.equal(r[0].foco, true)
})

test('cubre: una portada encima del vídeo sí, una foto al lado no', () => {
  const caja = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })
  const video = caja(0, 0, 600, 520)
  assert.equal(M.cubre(caja(0, 0, 600, 520), video), true)
  assert.equal(M.cubre(caja(-10, -10, 640, 560), video), true)
  assert.equal(M.cubre(caja(600, 0, 600, 520), video), false, 'la foto siguiente del carrusel')
  assert.equal(M.cubre(caja(0, 0, 300, 520), video), false, 'media portada no tapa el vídeo')
})

test('nombreArchivo saca un nombre seguro con extensión', () => {
  assert.equal(M.nombreArchivo('https://cdn.x/p/foto.jpg?sig=1', 'imagen', 0), 'foto.jpg')
  assert.equal(M.nombreArchivo('https://cdn.x/v/abc', 'video', 3), 'abc.mp4')
  assert.equal(M.nombreArchivo('https://cdn.x/', 'gif', 7), 'grabo-7.gif')
  assert.equal(M.nombreArchivo('https://cdn.x/..%2F..%2Fmal%3A%2A.png', 'imagen', 1), '_._mal_.png')
  assert.equal(M.nombreArchivo('https://cdn.x/%E0%A4%A', 'imagen', 2), '_E0_A4_A.jpg')
  assert.equal(M.nombreArchivo('https://x/pago.bat', 'imagen', 1), 'pago.bat.jpg', 'extensiones ejecutables no')
  assert.equal(M.nombreArchivo('https://x/foto%E2%80%AEgpj.exe', 'imagen', 1), 'foto_gpj.exe.jpg', 'sin caracteres bidi')
  assert.equal(M.plataforma('https://pinterest.atacante.com/pin/1'), null, 'Pinterest solo en sus dominios')
  assert.equal(M.plataforma('https://www.pinterest.es/pin/123/')?.nombre, 'Pinterest')
})

test('original: las fotos de X se piden en su tamaño real', () => {
  assert.equal(M.original('https://pbs.twimg.com/media/Abc?format=jpg&name=small'), 'https://pbs.twimg.com/media/Abc?format=jpg&name=orig')
  for (const u of ['https://pbs.twimg.com/profile_images/1/a.jpg', 'https://cdn.x/a.jpg?name=small', 'data:image/png;base64,AA']) assert.equal(M.original(u), u)
})
