import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const Z = createRequire(import.meta.url)('../zip.js')
const enc = (s) => new TextEncoder().encode(s)

test('crc32 estándar y por trozos', () => {
  assert.equal(Z.crc32(0, enc('123456789')), 0xcbf43926)
  assert.equal(Z.crc32(Z.crc32(0, enc('1234')), enc('56789')), 0xcbf43926)
})

test('unicos numera los nombres repetidos sin perder la extensión', () => {
  assert.deepEqual(Z.unicos(['a.jpg', 'A.jpg', 'a.jpg', 'b', 'b']), ['a.jpg', 'A-2.jpg', 'a-3.jpg', 'b', 'b-2'])
})

test('crear se niega a pasar de 4 GB en vez de escribir un ZIP corrupto', () => {
  assert.throws(() => Z.crear([{ nombre: 'a.mp4', crc: 0, datos: { size: 2 ** 32 } }]), /4 GB/)
})

test('crear arma un ZIP legible: cabeceras, directorio central y fin', async () => {
  const a = enc('hola'), b = enc('vídeo')
  const zip = new Uint8Array(await Z.crear([
    { nombre: 'x.jpg', crc: Z.crc32(0, a), datos: a },
    { nombre: 'x.jpg', crc: Z.crc32(0, b), datos: new Blob([b]) },
  ]).arrayBuffer())
  const v = new DataView(zip.buffer)
  assert.equal(v.getUint32(0, true), 0x04034b50)
  const fin = zip.length - 22
  assert.equal(v.getUint32(fin, true), 0x06054b50)
  assert.equal(v.getUint16(fin + 10, true), 2, 'dos entradas')
  const central = v.getUint32(fin + 16, true)
  assert.equal(v.getUint32(central, true), 0x02014b50)
  assert.equal(central, 30 + 5 + a.length + 30 + 7 + b.length, 'el directorio central empieza tras los dos archivos')
  const texto = new TextDecoder().decode(zip)
  assert.ok(texto.includes('x-2.jpg'), 'el segundo nombre no pisa al primero')
})
