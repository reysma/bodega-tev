import { useState, type FormEvent } from 'react'
import { definirNuevaPassword, iniciarSesion, validarPassword } from '../auth'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [nueva, setNueva] = useState('')
  const [reto, setReto] = useState<{ session: string; email: string } | null>(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!email.trim() || !password) {
      setError('Escribe tu correo y tu contraseña para ingresar.')
      return
    }
    setCargando(true)
    try {
      const r = await iniciarSesion(email.trim(), password)
      if (r.tipo === 'nueva-password') setReto({ session: r.session, email: r.email })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCargando(false)
    }
  }

  async function cambiar(e: FormEvent) {
    e.preventDefault()
    if (!reto) return
    setError('')
    if (!validarPassword(nueva)) {
      setError('La contraseña nueva debe tener 12 o más caracteres, con mayúscula, minúscula, número y símbolo.')
      return
    }
    setCargando(true)
    try {
      await definirNuevaPassword(reto.email, reto.session, nueva)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCargando(false)
    }
  }

  return (
    <main className="login">
      <div className="cinta cinta-alta" aria-hidden="true" />
      <div className="login-caja">
        <h1 className="marca">Bodega TEV</h1>
        <p className="sub">Registro de carga recibida y despachada</p>
        {!reto ? (
          <form onSubmit={entrar} noValidate>
            <div className="campo">
              <label htmlFor="email">Correo</label>
              <input id="email" type="email" autoComplete="username" data-testid="login-email"
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="campo">
              <label htmlFor="password">Contraseña</label>
              <input id="password" type="password" autoComplete="current-password" data-testid="login-password"
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {error && <p role="alert" className="error" data-testid="error-form">{error}</p>}
            <button className="btn primario" type="submit" disabled={cargando} data-testid="login-submit">
              {cargando ? 'Ingresando…' : 'Ingresar'}
            </button>
          </form>
        ) : (
          <form onSubmit={cambiar} noValidate>
            <p className="aviso">Es tu primer ingreso. Elige una contraseña nueva para continuar.</p>
            <div className="campo">
              <label htmlFor="nueva">Contraseña nueva</label>
              <input id="nueva" type="password" autoComplete="new-password" data-testid="nueva-password"
                aria-describedby="ayuda-pw" value={nueva} onChange={(e) => setNueva(e.target.value)} />
              <span id="ayuda-pw" className="ayuda">12 o más caracteres, con mayúscula, minúscula, número y símbolo.</span>
            </div>
            {error && <p role="alert" className="error" data-testid="error-form">{error}</p>}
            <button className="btn primario" type="submit" disabled={cargando} data-testid="nueva-password-submit">
              {cargando ? 'Guardando…' : 'Guardar contraseña'}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
