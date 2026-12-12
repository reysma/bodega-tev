import { test, expect } from '@playwright/test'
import { TED_FICTICIO } from './ted-datos'
import { crearPng } from './pdf417'

// Comprueba que la web lee un PDF417 desde una foto (sin login). El generador está en ./pdf417.
const TED_TILDES = TED_FICTICIO.replace('Cliente Ficticio E2E', 'Ñandú Ficticia Ltda').replace('Cajas de prueba', 'Camión de prueba')

for (const [nombre, texto] of [['TED ficticio', TED_FICTICIO], ['TED con tildes', TED_TILDES]] as const) {
  test(`lee el PDF417 (${nombre}) con detect y con el respaldo`, async ({ page }) => {
    const b64 = await crearPng(texto)
    // El .wasm debe salir de nuestro sitio: ningún pedido al CDN (jsdelivr), que además el CSP bloquea.
    const cdn: string[] = []
    page.on('request', (r) => { if (/jsdelivr/.test(r.url())) cdn.push(r.url()) })
    await page.goto('/')
    const res = await page.evaluate(async (datos) => {
      const m = await import('/src/lectorCodigos.ts')
      const blob = await (await fetch(`data:image/png;base64,${datos}`)).blob()
      return { normal: await m.leerDesdeImagen(blob), respaldo: await (async () => {
        const bmp = await createImageBitmap(blob)
        const t = await m.leerConRespaldo(bmp)
        bmp.close()
        return t
      })() }
    }, b64)
    expect(res.normal).toBe(texto)
    expect(res.respaldo).toBe(texto)
    expect(cdn).toEqual([])
  })
}
