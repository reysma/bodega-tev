import { test, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { TED_FICTICIO } from './ted-datos'

// Genera un PDF417 denso con datos 100% ficticios y comprueba que la web lo lee desde una foto (sin login).
const require = createRequire(import.meta.url)

async function crearPng(texto: string): Promise<string> {
  const { writeBarcode, prepareZXingModule } = await import('zxing-wasm/writer')
  const wasm = require.resolve('zxing-wasm/writer/zxing_writer.wasm')
  const { readFileSync } = await import('node:fs')
  prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer }, fireImmediately: true })
  const r = await writeBarcode(texto, { format: 'PDF417', ecLevel: 4, scale: 2, characterSet: 'ISO8859_1' })
  if (!r.image) throw new Error(r.error || 'no se generó la imagen')
  return Buffer.from(await r.image.arrayBuffer()).toString('base64')
}

const TED_TILDES = TED_FICTICIO.replace('Cliente Ficticio E2E', 'Ñandú Ficticia Ltda').replace('Cajas de prueba', 'Camión de prueba')

for (const [nombre, texto] of [['TED ficticio', TED_FICTICIO], ['TED con tildes', TED_TILDES]] as const) {
  test(`lee el PDF417 (${nombre}) con detect y con el respaldo`, async ({ page }) => {
    const b64 = await crearPng(texto)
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
  })
}
