// Funciones puras compartidas por el recolector (en la página), el panel y los tests de Node.
var MEDIOS = (() => {
  const PLATAFORMAS = [
    ['YouTube', /^(www\.|m\.|music\.)?youtube(-nocookie)?\.com\/(watch\?(.*&)?v=|shorts\/|live\/|embed\/[\w-])|^youtu\.be\/[\w-]/],
    ['Instagram', /^(www\.)?instagram\.com\/([\w.]+\/)?(p|reel|reels|tv)\/(?!audio\/)[\w-]+/],
    ['TikTok', /^(www\.|m\.)?tiktok\.com\/@[^/]+\/(video|photo)\/\d+/],
    ['X', /^(www\.|mobile\.)?(x|twitter)\.com\/\w+\/status\/\d+/],
    ['Facebook', /^(www\.|m\.|web\.)?facebook\.com\/(.+\/videos\/|reel\/|watch\/?\?v=|share\/[rv]\/)/],
    ['Vimeo', /^(www\.)?vimeo\.com\/\d+|^player\.vimeo\.com\/video\/\d+/],
    ['Twitch', /^(www\.)?twitch\.tv\/(videos\/\d+|\w+\/clip\/)|^clips\.twitch\.tv\/\w/],
    ['Reddit', /^(www\.|old\.)?reddit\.com\/r\/\w+\/comments\//],
    ['Pinterest', /^([a-z]{2}\.|www\.)?pinterest\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})\/pin\/\d+/],
    ['Threads', /^(www\.)?threads\.(net|com)\/@[^/]+\/post\//],
    ['Dailymotion', /^(www\.)?dailymotion\.com\/video\//],
    ['Pornhub', /^([\w-]+\.)?pornhub\.(com|org|net)\/(view_video\.php\?(.*&)?viewkey=\w|shorties\/\w+$)/],
  ]
  const EXT = { imagen: 'jpg', gif: 'gif', video: 'mp4', audio: 'mp3' }

  function url(u) { try { return new URL(u) } catch { return null } }

  /** Plataforma cuyo vídeo solo baja entero con yt-dlp (el motor), o null. */
  function plataforma(u) {
    const p = url(u)
    if (!p || !/^https?:$/.test(p.protocol)) return null
    const hit = PLATAFORMAS.find(([, re]) => re.test(p.host + p.pathname + p.search))
    if (!hit) return null
    // /shorties/<clave> es el short que suena, pero yt-dlp lo lee como una lista y bajaría el primero de ella.
    const corto = hit[0] === 'Pornhub' && p.pathname.match(/^\/shorties\/(\w+)$/)
    return { nombre: hit[0], url: corto ? `${p.origin}/view_video.php?viewkey=${corto[1]}` : p.href }
  }

  /** Candidato más grande de un srcset, según el algoritmo de HTML: la URL va hasta el primer espacio
   *  (puede llevar comas dentro) y el descriptor hasta la coma, con o sin espacio detrás. */
  function mejorSrcset(srcset) {
    const s = String(srcset || '')
    let i = 0, mejor = '', max = -1
    while (i < s.length) {
      while (i < s.length && /[\s,]/.test(s[i])) i++
      let j = i
      while (j < s.length && !/\s/.test(s[j])) j++
      let u = s.slice(i, j), d = ''
      i = j
      if (u.endsWith(',')) u = u.replace(/,+$/, '')
      else { const k = s.indexOf(',', i); d = s.slice(i, k < 0 ? s.length : k).trim(); i = k < 0 ? s.length : k + 1 }
      const n = parseFloat(d) || 1
      if (u && n > max) { max = n; mejor = u }
    }
    return mejor
  }

  function tipoDe(u, etiqueta) {
    if (/\.gif([?#]|$)/i.test(u) || /\/tweet_video\//.test(u)) return 'gif'
    if (etiqueta === 'video' || /\.(mp4|webm|mov|m4v|ogv)([?#]|$)/i.test(u)) return 'video'
    return 'imagen'
  }

  /** URL hacia la red interna (router, localhost, metadatos de nube…) que no es la propia página: no se pide nunca. */
  function esRedLocal(u, hostPagina) {
    const p = url(u)
    if (!p || !/^https?:$/.test(p.protocol) || p.hostname === hostPagina) return false
    const h = p.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
    if (h.includes(':')) return /^(::1?|::ffff:.*|f[cd].*|fe[89ab].*)$/.test(h) // IPv6: bucle, mapeadas a IPv4, ULA, enlace local
    const ip = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/) // URL ya normaliza 0x7f.1 y similares a cuatro decimales
    if (ip) {
      const [a, b] = [Number(ip[1]), Number(ip[2])]
      return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
    }
    return !h.includes('.') || /(^|\.)(localhost|internal|local|lan|home\.arpa)$/.test(h)
  }

  /** La versión original de una foto de X; el resto de las URL se queda igual. */
  function original(u) {
    const p = url(u)
    if (p?.hostname !== 'pbs.twimg.com' || !p.pathname.startsWith('/media/') || !p.searchParams.has('name')) return u
    p.searchParams.set('name', 'orig')
    return p.href
  }

  /** Vídeo que no es un archivo (blob de MSE o lista HLS/DASH): solo lo baja entero el motor. */
  function esStreaming(u) {
    return !/^https?:/.test(u) || /\.(m3u8|mpd)([?#]|$)/i.test(u)
  }

  /** Código y número interno de una publicación de Instagram: el código es ese número en base 64. */
  function instagram(u) {
    if (plataforma(u)?.nombre !== 'Instagram') return null
    const codigo = url(u).pathname.match(/\/(?:p|reels?|tv)\/([\w-]+)/)[1]
    const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    // En cuentas privadas el código trae una clave detrás: el número son los 11 primeros caracteres.
    return { codigo, id: String([...codigo.slice(0, 11)].reduce((n, c) => n * 64n + BigInt(ABC.indexOf(c)), 0n)) }
  }

  /** MP4 más grande de cada vídeo de una publicación (varios si es un carrusel). */
  function videosInstagram(datos) {
    const post = datos?.items?.[0]
    return (post?.carousel_media || [post]).map((m) => [...(m?.video_versions || [])].sort((a, b) => b.width - a.width)[0]?.url)
      .filter((u) => url(u)?.protocol === 'https:')
  }

  function miniaturaYouTube(u) {
    if (plataforma(u)?.nombre !== 'YouTube') return ''
    const p = url(u)
    const id = p.searchParams.get('v') || p.pathname.split('/').filter(Boolean).pop()
    return /^[\w-]{6,}$/.test(id) ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : ''
  }

  /** Lo abierto primero, luego lo visible, más cerca del centro y más grande; sin URLs repetidas. */
  function ordenar(items) {
    const vistos = new Set()
    return [...items]
      .sort((a, b) => (b.foco - a.foco) || (b.visible - a.visible) || (a.dist - b.dist) || (b.area - a.area))
      .filter((i) => !vistos.has(i.url) && vistos.add(i.url))
  }

  function nombreArchivo(u, tipo, n) {
    const mime = /^data:image\/(jpeg|png|gif|webp|avif|bmp)[;,]/i.exec(u)?.[1]?.toLowerCase()
    if (mime) return 'grabo-' + n + '.' + (mime === 'jpeg' ? 'jpg' : mime)
    let base = (url(u)?.pathname || '').split('/').filter(Boolean).pop() || ''
    try { base = decodeURIComponent(base) } catch { base = base.replace(/%/g, '_') }
    base = base.replace(/[\\/:*?"<>|%\s\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, '_').replace(/\.{2,}/g, '.').replace(/^\.+/, '').slice(-120)
    if (!base) base = `grabo-${n}`
    // La página decide la URL: solo se respeta una extensión de medio, nunca .exe/.bat/.hta…
    return /\.(jpe?g|png|gif|webp|avif|bmp|mp4|webm|mov|m4v|ogv|mp3|m4a|wav|ogg|opus|flac|aac|aiff)$/i.test(base) ? base : `${base}.${EXT[tipo] || 'bin'}`
  }

  /** La caja a tapa casi toda la caja b (la portada que Instagram o YouTube ponen encima del vídeo). */
  function cubre(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return w > 0 && h > 0 && w * h >= 0.8 * b.width * b.height
  }

  return { plataforma, mejorSrcset, original, tipoDe, esRedLocal, esStreaming, instagram, videosInstagram, miniaturaYouTube, ordenar, nombreArchivo, cubre }
})()
if (typeof module !== 'undefined') module.exports = MEDIOS
