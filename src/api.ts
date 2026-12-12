import { API_URL } from './config'
import { cerrarSesion, sesionActual } from './auth'

export type TipoCarga = 'RECIBIDA' | 'DESPACHADA'

export interface Carga {
  id: string
  tipo: TipoCarga
  clienteId: string
  fecha?: string
  numeroGuia?: string
  ordenCompra?: string
  proveedor?: string
  descripcion?: string
  pesoKg?: number
  volumenM3?: number
  fotoGuia?: string
  fotosCarga: string[]
  creadoPor?: string
  creadoEn?: string
}
export type CargaEntrada = Omit<Carga, 'id' | 'creadoPor' | 'creadoEn'>

export interface Cliente {
  id: string
  nombre: string
  rut?: string
  contacto?: string
  email?: string
}
export type ClienteEntrada = Omit<Cliente, 'id'>

export class ErrorApi extends Error {
  status: number
  constructor(status: number, mensaje: string) {
    super(mensaje)
    this.status = status
  }
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const s = sesionActual()
  if (!s) {
    cerrarSesion()
    throw new ErrorApi(401, 'Tu sesión terminó. Ingresa de nuevo.')
  }
  let r: Response
  try {
    r = await fetch(API_URL + ruta, {
      method: metodo,
      headers: {
        Authorization: s.idToken,
        ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    })
  } catch {
    throw new ErrorApi(0, 'No hay conexión con el servidor. Revisa tu red e intenta de nuevo.')
  }
  if (r.status === 401) {
    cerrarSesion()
    throw new ErrorApi(401, 'Tu sesión terminó. Ingresa de nuevo.')
  }
  const datos = await r.json().catch(() => ({}))
  if (!r.ok) {
    const msg =
      r.status === 403
        ? 'No tienes permiso para esta acción.'
        : r.status === 404
          ? 'No se encontró el registro. Puede que ya se haya borrado.'
          : (datos as { error?: string }).error || 'El servidor no pudo completar la acción. Intenta de nuevo.'
    throw new ErrorApi(r.status, msg)
  }
  return datos as T
}

export const listarCargas = (tipo?: TipoCarga) =>
  pedir<{ items: Carga[] }>('GET', '/cargas' + (tipo ? `?tipo=${tipo}` : '')).then((r) => r.items)
export const buscarPorGuia = (numeroGuia: string) =>
  pedir<{ items: Carga[] }>('GET', `/cargas?numeroGuia=${encodeURIComponent(numeroGuia)}`).then((r) => r.items)
export const obtenerCarga =(id: string) => pedir<Carga>('GET', `/cargas/${encodeURIComponent(id)}`)
export const crearCarga = (c: CargaEntrada) => pedir<Carga>('POST', '/cargas', c)
export const editarCarga = (id: string, c: CargaEntrada) =>
  pedir<Carga>('PUT', `/cargas/${encodeURIComponent(id)}`, c)
export const borrarCarga = (id: string) => pedir<unknown>('DELETE', `/cargas/${encodeURIComponent(id)}`)

export const listarClientes = () => pedir<{ items: Cliente[] }>('GET', '/clientes').then((r) => r.items)
export const crearCliente = (c: ClienteEntrada) => pedir<Cliente>('POST', '/clientes', c)
export const editarCliente = (id: string, c: ClienteEntrada) =>
  pedir<Cliente>('PUT', `/clientes/${encodeURIComponent(id)}`, c)
export const borrarCliente = (id: string) => pedir<unknown>('DELETE', `/clientes/${encodeURIComponent(id)}`)

export const urlSubida = (carpeta: 'guias' | 'carga') =>
  pedir<{ url: string; key: string }>('POST', '/fotos/url-subida', { carpeta, contentType: 'image/jpeg' })
export const urlVer = (key: string) =>
  pedir<{ url: string }>('GET', `/fotos/url-ver?key=${encodeURIComponent(key)}`).then((r) => r.url)
