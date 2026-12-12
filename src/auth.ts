import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { CLIENT_ID, REGION } from './config'

const cliente = new CognitoIdentityProviderClient({ region: REGION })
const CLAVE = 'bodega-tev-tokens'

export interface Sesion {
  email: string
  grupos: string[]
  exp: number
  idToken: string
}

export type ResultadoLogin =
  | { tipo: 'ok' }
  | { tipo: 'nueva-password'; session: string; email: string }

function decodificar(idToken: string): Sesion {
  const parte = idToken.split('.')[1] ?? ''
  const b64 = parte.replace(/-/g, '+').replace(/_/g, '/')
  const bytes = Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
  const p = JSON.parse(new TextDecoder().decode(bytes))
  return {
    email: p.email ?? p['cognito:username'] ?? '',
    grupos: Array.isArray(p['cognito:groups']) ? p['cognito:groups'] : [],
    exp: Number(p.exp) || 0,
    idToken,
  }
}

export function sesionActual(): Sesion | null {
  const t = sessionStorage.getItem(CLAVE)
  if (!t) return null
  try {
    const s = decodificar(t)
    if (s.exp * 1000 <= Date.now()) {
      sessionStorage.removeItem(CLAVE)
      return null
    }
    return s
  } catch {
    sessionStorage.removeItem(CLAVE)
    return null
  }
}

export const esAdmin = (s: Sesion | null) => !!s?.grupos.includes('ADMINS')

function avisar() {
  window.dispatchEvent(new Event('auth-cambio'))
}

export function cerrarSesion() {
  sessionStorage.removeItem(CLAVE)
  avisar()
}

function guardar(idToken: string | undefined) {
  if (!idToken) throw new Error('No se recibió la sesión. Intenta de nuevo.')
  sessionStorage.setItem(CLAVE, idToken)
  avisar()
}

function traducir(e: unknown): Error {
  const n = (e as { name?: string })?.name
  switch (n) {
    case 'NotAuthorizedException':
      return new Error('Correo o contraseña incorrectos. Revisa los datos e intenta de nuevo.')
    case 'UserNotFoundException':
      return new Error('Correo o contraseña incorrectos. Revisa los datos e intenta de nuevo.')
    case 'InvalidPasswordException':
      return new Error('La contraseña no cumple la política: 12 o más caracteres, con mayúscula, minúscula, número y símbolo.')
    case 'InvalidParameterException':
      return new Error('La contraseña no cumple la política: 12 o más caracteres, con mayúscula, minúscula, número y símbolo.')
    case 'TooManyRequestsException':
    case 'LimitExceededException':
      return new Error('Demasiados intentos. Espera un minuto e intenta de nuevo.')
    default:
      return new Error('No se pudo conectar. Revisa tu conexión e intenta de nuevo.')
  }
}

export async function iniciarSesion(email: string, password: string): Promise<ResultadoLogin> {
  try {
    const r = await cliente.send(
      new InitiateAuthCommand({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: CLIENT_ID,
        AuthParameters: { USERNAME: email, PASSWORD: password },
      }),
    )
    if (r.ChallengeName === 'NEW_PASSWORD_REQUIRED' && r.Session) {
      return { tipo: 'nueva-password', session: r.Session, email }
    }
    guardar(r.AuthenticationResult?.IdToken)
    return { tipo: 'ok' }
  } catch (e) {
    throw traducir(e)
  }
}

export async function definirNuevaPassword(email: string, session: string, nueva: string): Promise<void> {
  try {
    const r = await cliente.send(
      new RespondToAuthChallengeCommand({
        ChallengeName: 'NEW_PASSWORD_REQUIRED',
        ClientId: CLIENT_ID,
        Session: session,
        ChallengeResponses: { USERNAME: email, NEW_PASSWORD: nueva },
      }),
    )
    guardar(r.AuthenticationResult?.IdToken)
  } catch (e) {
    throw traducir(e)
  }
}

export const validarPassword = (p: string) =>
  p.length >= 12 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p)
