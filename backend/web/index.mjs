// Lambda "bodega-tev-web": sirve los archivos de la web desde el bucket privado (solo s3:GetObject).
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'

const s3 = new S3Client({})
const BUCKET = process.env.BUCKET_WEB

const TIPOS = {
  html: 'text/html; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  map: 'application/json; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
}
const TEXTO = new Set(['html', 'js', 'mjs', 'css', 'json', 'webmanifest', 'svg', 'txt', 'map'])

// Cabeceras de seguridad. El CSP deja hablar solo con: este sitio, la API de datos, Cognito y el bucket de fotos.
const REGION = process.env.AWS_REGION || 'us-east-2'
const HOST_FOTOS = process.env.BUCKET_FOTOS ? `https://${process.env.BUCKET_FOTOS}.s3.${REGION}.amazonaws.com` : ''
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'", // 'wasm-unsafe-eval': lector de códigos (zxing-wasm)
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // React usa style="" en algunos elementos
  "font-src https://fonts.gstatic.com",
  `img-src 'self' data: blob: ${HOST_FOTOS}`.trim(),
  "media-src 'self' blob:",
  `connect-src 'self' ${process.env.URL_API ?? ''} https://cognito-idp.${REGION}.amazonaws.com ${HOST_FOTOS}`.replace(/\s+/g, ' ').trim(),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
const SEGURIDAD = {
  'content-security-policy': CSP,
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
}

const respuesta = (statusCode, body, headers = {}, isBase64Encoded = false) => ({
  statusCode, body, isBase64Encoded,
  headers: { ...SEGURIDAD, ...headers },
})

async function leer(key) {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }))
    return Buffer.from(await r.Body.transformToByteArray())
  } catch (e) {
    // Sin s3:ListBucket, una clave inexistente responde AccessDenied (403) en vez de NoSuchKey.
    if (e.name === 'NoSuchKey' || e.name === 'AccessDenied' || e.$metadata?.httpStatusCode === 403 || e.$metadata?.httpStatusCode === 404) return null
    throw e
  }
}

export const handler = async (event) => {
  const metodo = event.requestContext?.http?.method
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    return respuesta(405, 'Método no permitido', { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' })
  }

  let ruta
  try { ruta = decodeURIComponent(event.rawPath || '/') } catch { return respuesta(400, 'Ruta inválida', { 'content-type': 'text/plain; charset=utf-8' }) }
  if (ruta.includes('..') || ruta.includes('\\') || ruta.includes('\0')) {
    return respuesta(400, 'Ruta inválida', { 'content-type': 'text/plain; charset=utf-8' })
  }

  let key = ruta.replace(/^\/+/, '')
  if (key === '' || key.endsWith('/')) key += 'index.html'

  let cuerpo = await leer(key)
  const tieneExtension = /\.[A-Za-z0-9]+$/.test(key)
  if (!cuerpo && !tieneExtension) {
    key = 'index.html' // respaldo de la SPA
    cuerpo = await leer(key)
  }
  if (!cuerpo) return respuesta(404, 'No encontrado', { 'content-type': 'text/plain; charset=utf-8' })

  const ext = key.split('.').pop().toLowerCase()
  const cache = key === 'index.html' ? 'no-cache'
    : key.startsWith('assets/') ? 'public,max-age=31536000,immutable'
    : 'public,max-age=3600'
  const headers = { 'content-type': TIPOS[ext] || 'application/octet-stream', 'cache-control': cache }
  const esTexto = TEXTO.has(ext)
  if (metodo === 'HEAD') return respuesta(200, '', headers)
  return respuesta(200, esTexto ? cuerpo.toString('utf-8') : cuerpo.toString('base64'), headers, !esTexto)
}
