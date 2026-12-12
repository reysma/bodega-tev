import { useEffect, useState } from 'react'
import { cerrarSesion, esAdmin, sesionActual, type Sesion } from './auth'
import Login from './pantallas/Login'
import ListaCargas from './pantallas/ListaCargas'
import FormularioCarga from './pantallas/FormularioCarga'
import DetalleCarga from './pantallas/DetalleCarga'
import Clientes from './pantallas/Clientes'
import './App.css'

const useHash = () => {
  const [h, setH] = useState(window.location.hash)
  useEffect(() => {
    const f = () => setH(window.location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return h.replace(/^#\/?/, '').split('/').filter(Boolean)
}

function useSesion() {
  const [s, setS] = useState<Sesion | null>(sesionActual)
  useEffect(() => {
    const f = () => setS(sesionActual())
    window.addEventListener('auth-cambio', f)
    // Revisa el vencimiento del token cada 30 s.
    const t = setInterval(f, 30000)
    return () => {
      window.removeEventListener('auth-cambio', f)
      clearInterval(t)
    }
  }, [])
  return s
}

function SinPermiso() {
  useEffect(() => {
    const t = setTimeout(() => { window.location.hash = '#/recibida' }, 2500)
    return () => clearTimeout(t)
  }, [])
  return (
    <div role="alert" className="error">
      <h1>Sin permiso</h1>
      <p>Solo los administradores pueden ver Clientes. Te llevamos a Carga recibida.</p>
      <a className="btn secundario" href="#/recibida">Ir ahora</a>
    </div>
  )
}

export default function App() {
  const sesion = useSesion()
  const [r0, r1] = useHash()

  if (!sesion) return <Login />
  const admin = esAdmin(sesion)

  let pantalla
  if (!r0 || r0 === 'recibida') pantalla = <ListaCargas tipo="RECIBIDA" />
  else if (r0 === 'despachada') pantalla = <ListaCargas tipo="DESPACHADA" />
  else if (r0 === 'clientes') pantalla = admin ? <Clientes /> : <SinPermiso />
  else if (r0 === 'nueva' && r1 === 'despachada') pantalla = <FormularioCarga key="nd" tipo="DESPACHADA" />
  else if (r0 === 'nueva') pantalla = <FormularioCarga key="nr" tipo="RECIBIDA" />
  else if (r0 === 'carga' && r1) pantalla = <DetalleCarga key={r1} id={r1} admin={admin} />
  else if (r0 === 'editar' && r1) pantalla = <FormularioCarga key={'e' + r1} tipo="RECIBIDA" id={r1} />
  else pantalla = <ListaCargas tipo="RECIBIDA" />

  const activo = (...n: string[]) => (n.includes(r0 ?? 'recibida') ? 'page' : undefined)
  const esDesp = r0 === 'despachada' || (r0 === 'nueva' && r1 === 'despachada')

  return (
    <div className="app">
      <header className="cabecera">
        <span className="marca-chica">Bodega TEV</span>
        <span className="usuario">{sesion.email}{admin ? ' · Admin' : ''}</span>
      </header>
      <div className="cinta" aria-hidden="true" />
      <main className="contenido">{pantalla}</main>
      <nav className="nav" aria-label="Principal">
        <a href="#/recibida" data-testid="nav-recibida" aria-current={esDesp ? undefined : activo('recibida', 'nueva', 'carga', 'editar', 'undefined')}>Recibida</a>
        <a href="#/despachada" data-testid="nav-despachada" aria-current={esDesp ? 'page' : undefined}>Despachada</a>
        {admin && <a href="#/clientes" data-testid="nav-clientes" aria-current={activo('clientes')}>Clientes</a>}
        <button onClick={cerrarSesion} data-testid="cerrar-sesion">Salir</button>
      </nav>
    </div>
  )
}
