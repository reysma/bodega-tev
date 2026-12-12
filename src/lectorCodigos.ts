// Lectura de códigos (Timbre SII PDF417 y lineales). Usa el BarcodeDetector nativo si soporta pdf417;
// si no, el polyfill "barcode-detector" (zxing-wasm). El .wasm sale de nuestro propio bucket (no de un CDN).
import type { ReadInputBarcodeFormat } from 'zxing-wasm/reader'

const FORMATOS = [
  'pdf417', // Timbre Electrónico SII
  'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'itf', 'codabar',
] as const

const FORMATOS_ZXING: ReadInputBarcodeFormat[] = [
  'PDF417', 'Code128', 'Code39', 'Code93', 'EAN13', 'EAN8', 'UPCA', 'ITF', 'Codabar',
]

export interface Detector {
  detect(fuente: ImageBitmapSource): Promise<{ rawValue: string }[]>
}
interface DetectorNativo {
  new (opciones?: { formats?: string[] }): Detector
  getSupportedFormats(): Promise<string[]>
}

let detectorPendiente: Promise<Detector> | undefined
let wasmPendiente: Promise<void> | undefined
type LocateFile = (ruta: string, prefijo: string) => string
let locateFilePropio: LocateFile | undefined

// Apunta zxing-wasm a nuestro .wasm (Vite lo emite en dist/assets y la Lambda web lo sirve como application/wasm).
function prepararWasm(): Promise<void> {
  wasmPendiente ??= (async () => {
    const [{ prepareZXingModule }, { default: urlWasm }] = await Promise.all([
      import('zxing-wasm/reader'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ])
    locateFilePropio = (ruta, prefijo) => (ruta.endsWith('.wasm') ? urlWasm : prefijo + ruta)
    // fireImmediately=false (por defecto): solo registra el override; el módulo se instancia en la primera lectura.
    prepareZXingModule({ overrides: { locateFile: locateFilePropio } })
  })().catch((e) => {
    wasmPendiente = undefined
    throw e
  })
  return wasmPendiente
}

export function obtenerDetector(): Promise<Detector> {
  detectorPendiente ??= (async () => {
    const Nativo = (globalThis as { BarcodeDetector?: DetectorNativo }).BarcodeDetector
    if (Nativo) {
      try {
        const soportados = await Nativo.getSupportedFormats()
        if (soportados.includes('pdf417')) {
          return new Nativo({ formats: FORMATOS.filter((f) => soportados.includes(f)) })
        }
      } catch {
        // si el nativo falla, se usa el polyfill
      }
    }
    await prepararWasm()
    const { BarcodeDetector, setZXingModuleOverrides } = await import('barcode-detector/ponyfill')
    // El polyfill usa sus propios overrides: sin esto baja el .wasm de jsdelivr (y el CSP lo bloquea).
    setZXingModuleOverrides({ locateFile: locateFilePropio })
    return new BarcodeDetector({ formats: [...FORMATOS] }) as Detector
  })().catch((e) => {
    detectorPendiente = undefined
    throw e
  })
  return detectorPendiente
}

// El TED viene en ISO-8859-1; si los bytes no son UTF-8 válido se decodifican como Windows-1252.
function bytesATexto(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

// Respaldo: zxing-wasm directo, sin reducir la imagen y con búsqueda exhaustiva.
export async function leerConRespaldo(bitmap: ImageBitmap): Promise<string | null> {
  await prepararWasm()
  const { readBarcodesFromImageData } = await import('zxing-wasm/reader')
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0)
  const datos = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
  canvas.width = canvas.height = 0
  const resultados = await readBarcodesFromImageData(datos, {
    formats: FORMATOS_ZXING,
    tryHarder: true,
    tryDownscale: false,
    tryRotate: true,
    tryInvert: true,
    maxNumberOfSymbols: 1,
  })
  const r = resultados.find((x) => x.isValid && x.bytes.length > 0)
  return r ? bytesATexto(r.bytes) : null
}

// Lee un código desde una foto a resolución completa (sin reducirla). Devuelve el texto o null.
export async function leerDesdeImagen(archivo: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
  try {
    try {
      const detector = await obtenerDetector()
      const r = await detector.detect(bitmap)
      const texto = r.find((x) => x.rawValue)?.rawValue
      if (texto) return texto
    } catch {
      // se intenta el respaldo
    }
    return await leerConRespaldo(bitmap)
  } finally {
    bitmap.close()
  }
}
