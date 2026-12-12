// Timbre Electrónico SII (PDF417): el texto leído es un XML <TED><DD>...</DD>...</TED>.
export interface Ted {
  rutEmisor: string // RE
  tipoDoc: string // TD
  folio: string // F
  fecha?: string // FE (AAAA-MM-DD, solo si es válida)
  rutReceptor: string // RR
  razonSocialReceptor: string // RSR
  monto: string // MNT
  item1: string // IT1
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decodificar = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTIDADES[e]).trim()

function etiqueta(xml: string, nombre: string): string {
  const m = xml.match(new RegExp(`<${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</${nombre}>`))
  return m ? decodificar(m[1]) : ''
}

/** Devuelve los datos del TED, o null si el texto no es un TED válido (sin folio). */
export function leerTed(texto: string): Ted | null {
  if (!/<TED[\s>]/.test(texto) || !/<DD[\s>]/.test(texto)) return null
  const dd = texto.match(/<DD[\s>][\s\S]*?<\/DD>/)?.[0] ?? texto
  const folio = etiqueta(dd, 'F')
  if (!folio) return null
  const fe = etiqueta(dd, 'FE')
  return {
    rutEmisor: etiqueta(dd, 'RE'),
    tipoDoc: etiqueta(dd, 'TD'),
    folio,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(fe) ? fe : undefined,
    rutReceptor: etiqueta(dd, 'RR'),
    razonSocialReceptor: etiqueta(dd, 'RSR'),
    monto: etiqueta(dd, 'MNT'),
    item1: etiqueta(dd, 'IT1'),
  }
}

const TIPOS: Record<string, string> = {
  '33': 'Factura',
  '34': 'Factura exenta',
  '52': 'Guía de despacho',
  '56': 'Nota de débito',
  '61': 'Nota de crédito',
}
export const nombreTipoDte = (td: string) => TIPOS[td] ?? (td ? `Documento tipo ${td}` : 'Documento')

/** Sin puntos, guion ni espacios, dígito verificador en mayúscula. */
export const normalizarRut = (r: string) => r.replace(/[.\-\s]/g, '').toUpperCase()

/** Minúsculas y sin tildes, para comparar nombres. */
export const normalizarNombre = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
