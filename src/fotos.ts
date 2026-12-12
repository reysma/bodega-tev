import { urlSubida } from './api'

const LADO_MAX = 1600

export async function comprimir(archivo: File): Promise<Blob> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('No se pudo leer la foto. Toma otra foto o elige una imagen JPG o PNG.')
  }
  const escala = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * escala)
  const h = Math.round(bmp.height * escala)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.8))
  if (!blob) throw new Error('No se pudo comprimir la foto. Intenta con otra.')
  return blob
}

export async function subirFoto(archivo: File, carpeta: 'guias' | 'carga'): Promise<string> {
  const blob = await comprimir(archivo)
  const { url, key } = await urlSubida(carpeta)
  let r: Response
  try {
    r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob })
  } catch {
    throw new Error('No se pudo subir la foto. Revisa tu conexión e intenta de nuevo.')
  }
  if (!r.ok) throw new Error('No se pudo subir la foto. Intenta de nuevo.')
  return key
}
