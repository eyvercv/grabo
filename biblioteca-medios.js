let dbVistas
function datosDeVista(modo, operar) {
  dbVistas ??= new Promise((resolve, reject) => {
    const apertura = indexedDB.open('grabo-biblioteca', 1)
    apertura.onupgradeneeded = () => apertura.result.createObjectStore('vistas')
    apertura.onsuccess = () => resolve(apertura.result)
    apertura.onerror = () => reject(apertura.error)
  })
  return dbVistas.then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('vistas', modo)
    const pedido = operar(tx.objectStore('vistas'))
    tx.oncomplete = () => resolve(pedido?.result)
    tx.onabort = () => reject(tx.error)
  }))
}
