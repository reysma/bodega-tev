import { useEffect, useState, type FormEvent } from 'react'
import { borrarCliente, crearCliente, editarCliente, listarClientes, type Cliente } from '../api'

const vacio = { nombre: '', rut: '', contacto: '', email: '' }

export default function Clientes() {
  const [items, setItems] = useState<Cliente[] | null>(null)
  const [form, setForm] = useState(vacio)
  const [editando, setEditando] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [guardando, setGuardando] = useState(false)

  const cargar = () =>
    listarClientes().then(setItems).catch((e: Error) => setError(e.message))
  useEffect(() => {
    cargar()
  }, [])

  const set = (k: keyof typeof vacio) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError('')
    setOk('')
    if (!form.nombre.trim()) {
      setError('Escribe el nombre del cliente para poder guardarlo.')
      return
    }
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      setError('El correo no es válido. Revisa que tenga la forma nombre@empresa.cl.')
      return
    }
    setGuardando(true)
    try {
      if (editando) await editarCliente(editando, form)
      else await crearCliente(form)
      setOk('Cliente guardado')
      setForm(vacio)
      setEditando(null)
      await cargar()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  async function borrar(c: Cliente) {
    if (!window.confirm(`¿Borrar al cliente ${c.nombre}? No se puede deshacer.`)) return
    setError('')
    setOk('')
    try {
      await borrarCliente(c.id)
      setOk('Cliente borrado')
      if (editando === c.id) {
        setEditando(null)
        setForm(vacio)
      }
      await cargar()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  function editar(c: Cliente) {
    setEditando(c.id)
    setForm({ nombre: c.nombre, rut: c.rut ?? '', contacto: c.contacto ?? '', email: c.email ?? '' })
    setOk('')
    setError('')
    window.scrollTo({ top: 0 })
  }

  return (
    <section>
      <div className="barra-titulo"><h1>Clientes</h1></div>
      <form className="panel" onSubmit={guardar} noValidate>
        <h2>{editando ? 'Editar cliente' : 'Nuevo cliente'}</h2>
        <div className="campo">
          <label htmlFor="c-nombre">Nombre</label>
          <input id="c-nombre" data-testid="cliente-nombre" value={form.nombre} onChange={set('nombre')} />
        </div>
        <div className="campo">
          <label htmlFor="c-rut">RUT (opcional)</label>
          <input id="c-rut" value={form.rut} onChange={set('rut')} />
        </div>
        <div className="campo">
          <label htmlFor="c-contacto">Contacto (opcional)</label>
          <input id="c-contacto" value={form.contacto} onChange={set('contacto')} />
        </div>
        <div className="campo">
          <label htmlFor="c-email">Correo (opcional)</label>
          <input id="c-email" type="email" value={form.email} onChange={set('email')} />
        </div>
        {error && <p role="alert" className="error" data-testid="error-form">{error}</p>}
        {ok && <p role="status" className="exito">{ok}</p>}
        <div className="fila">
          <button className="btn primario" type="submit" disabled={guardando} data-testid="cliente-guardar">
            {guardando ? 'Guardando…' : 'Guardar cliente'}
          </button>
          {editando && (
            <button type="button" className="btn secundario" onClick={() => { setEditando(null); setForm(vacio) }}>
              Cancelar
            </button>
          )}
        </div>
      </form>
      {!items && !error && <p className="estado">Cargando…</p>}
      {items && items.length === 0 && (
        <div className="vacio"><h2>Aún no hay clientes</h2><p>Crea el primero con el formulario de arriba.</p></div>
      )}
      {items && items.length > 0 && (
        <ul className="lista">
          {items.map((c) => (
            <li key={c.id} className="item fila-item" data-testid="cliente-item">
              <div>
                <span className="item-guia">{c.nombre}</span>
                <span className="item-meta">{[c.rut, c.contacto, c.email].filter(Boolean).join(' · ')}</span>
              </div>
              <div className="fila">
                <button className="btn secundario" onClick={() => editar(c)}>Editar</button>
                <button className="btn peligro" onClick={() => borrar(c)} data-testid="borrar-cliente">Borrar</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
