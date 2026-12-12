import { useEffect, useState } from 'react'
import { listarCargas, listarClientes, type Carga, type TipoCarga } from '../api'

export default function ListaCargas({ tipo }: { tipo: TipoCarga }) {
  const [items, setItems] = useState<Carga[] | null>(null)
  const [clientes, setClientes] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [intento, setIntento] = useState(0)
  const ruta = tipo === 'RECIBIDA' ? 'recibida' : 'despachada'
  const titulo = tipo === 'RECIBIDA' ? 'Carga recibida' : 'Carga despachada'

  useEffect(() => {
    let vivo = true
    setItems(null)
    setError('')
    Promise.all([listarCargas(tipo), listarClientes().catch(() => [])])
      .then(([c, cl]) => {
        if (!vivo) return
        setClientes(Object.fromEntries(cl.map((x) => [x.id, x.nombre])))
        setItems(c)
      })
      .catch((e: Error) => vivo && setError(e.message))
    return () => {
      vivo = false
    }
  }, [tipo, intento])

  return (
    <section>
      <div className="barra-titulo">
        <h1>{titulo}</h1>
        <a className="btn primario" href={`#/nueva/${ruta}`} data-testid="nueva-carga">Nueva carga</a>
      </div>
      {error && (
        <div role="alert" className="error">
          {error}{' '}
          <button className="btn secundario" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>
        </div>
      )}
      {!items && !error && <p className="estado">Cargando…</p>}
      {items && items.length === 0 && (
        <div className="vacio">
          <h2>Aún no hay cargas {tipo === 'RECIBIDA' ? 'recibidas' : 'despachadas'}</h2>
          <p>Registra la primera: toma las fotos, elige el cliente y guarda.</p>
          <a className="btn primario" href={`#/nueva/${ruta}`}>Registrar primera carga</a>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="lista">
          {items.map((c) => (
            <li key={c.id}>
              <a className="item" href={`#/carga/${c.id}`} data-testid="carga-item">
                <span className="item-guia">Guía {c.numeroGuia || 'sin número'}</span>
                <span className="item-cli">{clientes[c.clienteId] ?? 'Cliente no disponible'}</span>
                <span className="item-meta">
                  {c.fecha ?? ''}{c.pesoKg !== undefined ? ` · ${c.pesoKg} kg` : ''}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
