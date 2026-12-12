import { useEffect, useState } from 'react'
import { borrarCarga, listarClientes, obtenerCarga, urlVer, type Carga } from '../api'

function Foto({ k, alt }: { k: string; alt: string }) {
  const [url, setUrl] = useState('')
  const [fallo, setFallo] = useState(false)
  useEffect(() => {
    urlVer(k).then(setUrl).catch(() => setFallo(true))
  }, [k])
  if (fallo) return <p className="error">No se pudo cargar la foto. Recarga la página.</p>
  return url ? <img className="foto" src={url} alt={alt} /> : <p className="estado">Cargando foto…</p>
}

export default function DetalleCarga({ id, admin }: { id: string; admin: boolean }) {
  const [c, setC] = useState<Carga | null>(null)
  const [cliente, setCliente] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let vivo = true
    obtenerCarga(id)
      .then(async (x) => {
        if (!vivo) return
        setC(x)
        const cl = await listarClientes().catch(() => [])
        if (vivo) setCliente(cl.find((q) => q.id === x.clienteId)?.nombre ?? 'Cliente no disponible')
      })
      .catch((e: Error) => vivo && setError(e.message))
    return () => {
      vivo = false
    }
  }, [id])

  async function borrar() {
    if (!c || !window.confirm('¿Borrar esta carga? No se puede deshacer.')) return
    try {
      await borrarCarga(c.id)
      window.location.hash = c.tipo === 'RECIBIDA' ? '#/recibida' : '#/despachada'
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (error && !c) return <p role="alert" className="error">{error}</p>
  if (!c) return <p className="estado">Cargando…</p>
  const lista = c.tipo === 'RECIBIDA' ? '#/recibida' : '#/despachada'
  const filas: [string, string | undefined][] = [
    ['Cliente', cliente],
    ['Fecha', c.fecha],
    ['Número de guía', c.numeroGuia],
    ['Orden de compra', c.ordenCompra],
    ['Proveedor', c.proveedor],
    ['Descripción', c.descripcion],
    ['Peso', c.pesoKg !== undefined ? `${c.pesoKg} kg` : undefined],
    ['Volumen', c.volumenM3 !== undefined ? `${c.volumenM3} m³` : undefined],
    ['Registrada por', c.creadoPor],
  ]
  return (
    <section>
      <div className="barra-titulo">
        <h1>Carga {c.tipo === 'RECIBIDA' ? 'recibida' : 'despachada'}</h1>
        <a className="btn secundario" href={lista}>Volver a la lista</a>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <dl className="datos">
        {filas.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      {c.fotoGuia && <><h2>Foto de la guía</h2><Foto k={c.fotoGuia} alt="Foto de la guía" /></>}
      <h2>Fotos de la carga</h2>
      {c.fotosCarga?.map((k, i) => <Foto key={k} k={k} alt={`Foto de la carga ${i + 1}`} />)}
      <div className="fila fila-pie">
        <a className="btn primario" href={`#/editar/${c.id}`} data-testid="editar-carga">Editar carga</a>
        {admin && <button className="btn peligro" onClick={borrar} data-testid="borrar-carga">Borrar carga</button>}
      </div>
    </section>
  )
}
