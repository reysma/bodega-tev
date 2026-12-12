import { createRequire } from 'node:module'

// Genera un PDF417 denso (PNG en base64) con datos 100% ficticios.
const require = createRequire(import.meta.url)

export async function crearPng(texto: string): Promise<string> {
  const { writeBarcode, prepareZXingModule } = await import('zxing-wasm/writer')
  const wasm = require.resolve('zxing-wasm/writer/zxing_writer.wasm')
  const { readFileSync } = await import('node:fs')
  prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer }, fireImmediately: true })
  const r = await writeBarcode(texto, { format: 'PDF417', ecLevel: 4, scale: 2, characterSet: 'ISO8859_1' })
  if (!r.image) throw new Error(r.error || 'no se generó la imagen')
  return Buffer.from(await r.image.arrayBuffer()).toString('base64')
}
