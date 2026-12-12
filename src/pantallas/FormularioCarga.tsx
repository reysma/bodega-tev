import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import {
  buscarPorGuia, crearCarga, editarCarga, listarClientes, obtenerCarga, urlVer,
  type Carga, type Cliente, type TipoCarga,
} from '../api'
import { subirFoto } from '../fotos'
import Escaner from '../Escaner'
import { leerDesdeImagen } from '../lectorCodigos'
import { leerTed, nombreTipoDte, normalizarNombre, normalizarRut, type Ted } from '../ted'

interface Foto {
  key?: string // foto ya guardada
  file?: File // foto nueva
  preview: string
}

const hoy = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const num = (s: string) => Number(s.replace(',', '.'))
const MSG_TIMBRE =
  'No se pudo leer el timbre. Acércate para que ocupe todo el cuadro, con buena luz, o escribe el número.'

interface Props {
  tipo: TipoCarga
  id?: string
}

export default function FormularioCarga({ tipo, id }: Props) {
  const editando = !!id
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [clienteId, setClienteId] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [numeroGuia, setNumeroGuia] = useState('')
  const [ordenCompra, setOrdenCompra] = useState('')
  const [proveedor, setProveedor] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [pesoKg, setPesoKg] = useState('')
  const [volumenM3, setVolumenM3] = useState('')
  const [guia, setGuia] = useState<Foto | null>(null)
  const [fotos, setFotos] = useState<Foto[]>([])
  const [errores, setErrores] = useState<string[]>([])
  const [guardando, setGuardando] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [tipoReal, setTipoReal] = useState<TipoCarga>(tipo)
  const blobs = useRef<string[]>([])
  const [escaneando, setEscaneando] = useState(false)
  const [leyendoFoto, setLeyendoFoto] = useState(false)
  const [errorTimbre, setErrorTimbre] = useState('')
  const inputTimbre = useRef<HTMLInputElement>(null)
  const [ted, setTed] = useState<Ted | null>(null)
  const [existente, setExistente] = useState<Carga | null>(null)
  const ultimaBusqueda = useRef('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const cl = await listarClientes()
        if (!vivo) return
        setClientes(cl)
        if (id) {
          const c = await obtenerCarga(id)
          if (!vivo) return
          setTipoReal(c.tipo)
          setClienteId(c.clienteId)
          setFecha(c.fecha ?? hoy())
          setNumeroGuia(c.numeroGuia ?? '')
          setOrdenCompra(c.ordenCompra ?? '')
          setProveedor(c.proveedor ?? '')
          setDescripcion(c.descripcion ?? '')
          setPesoKg(c.pesoKg !== undefined ? String(c.pesoKg) : '')
          setVolumenM3(c.volumenM3 !== undefined ? String(c.volumenM3) : '')
          const ver = (key: string) => urlVer(key).catch(() => '')
          if (c.fotoGuia) setGuia({ key: c.fotoGuia, preview: await ver(c.fotoGuia) })
          const fs = await Promise.all((c.fotosCarga ?? []).map(async (k) => ({ key: k, preview: await ver(k) })))
          if (vivo) setFotos(fs)
        }
      } catch (e) {
        if (vivo) setErrores([(e as Error).message])
      } finally {
        if (vivo) setCargando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [id])

  useEffect(() => () => blobs.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const nueva = (file: File): Foto => {
    const preview = URL.createObjectURL(file)
    blobs.current.push(preview)
    return { file, preview }
  }

  function alElegirGuia(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) setGuia(nueva(f))
    e.target.value = ''
  }
  function alElegirCarga(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f && fotos.length < 2) setFotos((x) => [...x, nueva(f)])
    e.target.value = ''
  }

  async function buscarExistente(g: string) {
    if (!g || g === ultimaBusqueda.current) return
    ultimaBusqueda.current = g
    try {
      const items = await buscarPorGuia(g)
      if (ultimaBusqueda.current === g) setExistente(items.find((c) => c.id !== id) ?? null)
    } catch {
      setExistente(null) // un error de búsqueda no bloquea el formulario
    }
  }

  // Texto leído por la cámara o por un lector USB: timbre SII (XML) o código simple.
  async function procesarLectura(bruto: string) {
    const t = leerTed(bruto)
    const guiaLeida = t ? t.folio : bruto.trim().slice(0, 100)
    if (!guiaLeida) return
    if (t) {
      setTed(t)
      if (t.fecha) setFecha(t.fecha)
    }
    setNumeroGuia(guiaLeida)
    await buscarExistente(guiaLeida)
  }

  // Foto del timbre: se lee a resolución completa (sin comprimir) y sigue el mismo camino que el escáner.
  async function alElegirFotoTimbre(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0]
    e.target.value = '' // permite volver a elegir la misma foto
    if (!archivo) return
    setErrorTimbre('')
    setLeyendoFoto(true)
    try {
      const texto = await leerDesdeImagen(archivo)
      if (texto) await procesarLectura(texto)
      else setErrorTimbre(MSG_TIMBRE)
    } catch {
      setErrorTimbre(MSG_TIMBRE)
    } finally {
      setLeyendoFoto(false)
    }
  }

  function alCambiarGuia(valor: string) {
    setNumeroGuia(valor)
    setExistente(null)
    ultimaBusqueda.current = ''
  }
  function alTeclearGuia(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault() // el lector USB termina con Enter: no debe enviar el formulario
    void procesarLectura(e.currentTarget.value)
  }

  function copiarDeExistente() {
    if (!existente) return
    if (clientes.some((c) => c.id === existente.clienteId)) setClienteId(existente.clienteId)
    if (existente.proveedor) setProveedor(existente.proveedor)
    setExistente(null)
  }

  const clienteTed = ted
    ? clientes.find(
        (c) =>
          (c.rut && ted.rutReceptor && normalizarRut(c.rut) === normalizarRut(ted.rutReceptor)) ||
          (ted.razonSocialReceptor && normalizarNombre(c.nombre) === normalizarNombre(ted.razonSocialReceptor)),
      )
    : undefined

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const errs: string[] = []
    if (!clienteId) errs.push('Elige el cliente de la lista.')
    if (!fecha) errs.push('Indica la fecha de la carga.')
    if (pesoKg.trim() && !(num(pesoKg) >= 0)) errs.push('El peso debe ser un número, por ejemplo 120,5.')
    if (volumenM3.trim() && !(num(volumenM3) >= 0)) errs.push('El volumen debe ser un número, por ejemplo 2,4.')
    if (fotos.length < 1) errs.push('Agrega al menos 1 foto de la carga.')
    setErrores(errs)
    if (errs.length) return

    setGuardando(true)
    try {
      const fotoGuia = guia ? (guia.file ? await subirFoto(guia.file, 'guias') : guia.key) : undefined
      const fotosCarga = await Promise.all(
        fotos.map((f) => (f.file ? subirFoto(f.file, 'carga') : Promise.resolve(f.key!))),
      )
      const datos = {
        tipo: tipoReal,
        clienteId,
        fecha,
        numeroGuia: numeroGuia.trim(),
        ordenCompra: ordenCompra.trim(),
        proveedor: proveedor.trim(),
        descripcion: descripcion.trim(),
        ...(pesoKg.trim() ? { pesoKg: num(pesoKg) } : {}),
        ...(volumenM3.trim() ? { volumenM3: num(volumenM3) } : {}),
        ...(fotoGuia ? { fotoGuia } : {}),
        fotosCarga,
      }
      const r = id ? await editarCarga(id, datos) : await crearCarga(datos)
      window.location.hash = `#/carga/${r.id}`
    } catch (err) {
      setErrores([(err as Error).message])
      setGuardando(false)
    }
  }

  const ruta = tipoReal === 'RECIBIDA' ? 'recibida' : 'despachada'
  const titulo = `${editando ? 'Editar carga' : 'Nueva carga'} ${tipoReal === 'RECIBIDA' ? 'recibida' : 'despachada'}`

  if (cargando) return <p className="estado">Cargando…</p>

  return (
    <section>
      <div className="barra-titulo"><h1>{titulo}</h1></div>
      <form onSubmit={guardar} noValidate>
        <div className="campo">
          <label htmlFor="f-cliente">Cliente</label>
          <select id="f-cliente" data-testid="campo-cliente" value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
            <option value="">Elige un cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div className="campo">
          <label htmlFor="f-fecha">Fecha</label>
          <input id="f-fecha" type="date" data-testid="campo-fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="f-guia">Número de guía</label>
          <div className="campo-guia">
            <input
              id="f-guia" data-testid="campo-numeroGuia" value={numeroGuia}
              autoComplete="off" enterKeyHint="done"
              onChange={(e) => alCambiarGuia(e.target.value)}
              onKeyDown={alTeclearGuia}
              onBlur={(e) => void procesarLectura(e.target.value)}
            />
            <button type="button" className="btn secundario" data-testid="escanear-guia" onClick={() => setEscaneando(true)}>
              Escanear
            </button>
          </div>
          <div className="fila" style={{ marginTop: 8 }}>
            <button
              type="button" className="btn secundario" data-testid="foto-timbre"
              disabled={leyendoFoto} onClick={() => inputTimbre.current?.click()}
            >
              {leyendoFoto ? 'Leyendo foto…' : 'Foto del timbre'}
            </button>
            <input
              ref={inputTimbre} type="file" accept="image/*" capture="environment" hidden
              data-testid="input-foto-timbre" onChange={(e) => void alElegirFotoTimbre(e)}
            />
          </div>
          {errorTimbre && <p role="alert" className="error" data-testid="error-timbre">{errorTimbre}</p>}
        </div>
        {existente && (
          <div className="aviso" data-testid="aviso-guia-existe" style={{ marginBottom: 16 }}>
            <p>
              Esta guía ya está registrada ({existente.tipo === 'RECIBIDA' ? 'recibida' : 'despachada'}
              {existente.fecha ? `, ${existente.fecha}` : ''}
              {existente.proveedor ? `, proveedor ${existente.proveedor}` : ''}).
            </p>
            <div className="fila">
              <button type="button" className="btn secundario" data-testid="copiar-guia" onClick={copiarDeExistente}>
                Copiar cliente y proveedor
              </button>
              <button type="button" className="btn secundario" onClick={() => setExistente(null)}>No, gracias</button>
            </div>
          </div>
        )}
        {ted && (
          <div className="panel panel-ted" data-testid="panel-ted">
            <h2>Datos del timbre</h2>
            <dl className="datos">
              <div><dt>Documento</dt><dd>{nombreTipoDte(ted.tipoDoc)}</dd></div>
              <div><dt>Folio</dt><dd>{ted.folio}</dd></div>
              <div><dt>RUT emisor</dt><dd>{ted.rutEmisor || '—'}</dd></div>
              <div><dt>Receptor</dt><dd>{ted.razonSocialReceptor || '—'}{ted.rutReceptor ? ` (${ted.rutReceptor})` : ''}</dd></div>
              {ted.monto && <div><dt>Monto</dt><dd>{ted.monto}</dd></div>}
              {ted.item1 && <div><dt>Primer ítem</dt><dd>{ted.item1}</dd></div>}
            </dl>
            <div className="fila">
              {ted.rutEmisor && (
                <button type="button" className="btn secundario" data-testid="ted-proveedor" onClick={() => setProveedor(ted.rutEmisor)}>
                  Usar RUT emisor como proveedor
                </button>
              )}
              {clienteTed ? (
                <button type="button" className="btn secundario" data-testid="ted-cliente" onClick={() => setClienteId(clienteTed.id)}>
                  Elegir cliente: {clienteTed.nombre}
                </button>
              ) : (
                <p className="ayuda">Elige el cliente en la lista.</p>
              )}
              {ted.item1 && !descripcion.trim() && (
                <button type="button" className="btn secundario" onClick={() => setDescripcion(ted.item1)}>
                  Usar ítem como descripción
                </button>
              )}
              <button type="button" className="btn secundario" onClick={() => setTed(null)}>Cerrar</button>
            </div>
          </div>
        )}
        <div className="campo">
          <label htmlFor="f-oc">Orden de compra</label>
          <input id="f-oc" data-testid="campo-ordenCompra" value={ordenCompra} onChange={(e) => setOrdenCompra(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="f-prov">Proveedor</label>
          <input id="f-prov" data-testid="campo-proveedor" value={proveedor} onChange={(e) => setProveedor(e.target.value)} />
        </div>
        <div className="campo">
          <label htmlFor="f-desc">Descripción</label>
          <textarea id="f-desc" rows={3} data-testid="campo-descripcion" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
        </div>
        <div className="dos">
          <div className="campo">
            <label htmlFor="f-peso">Peso (kg)</label>
            <input id="f-peso" inputMode="decimal" data-testid="campo-pesoKg" value={pesoKg} onChange={(e) => setPesoKg(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="f-vol">Volumen (m³)</label>
            <input id="f-vol" inputMode="decimal" data-testid="campo-volumenM3" value={volumenM3} onChange={(e) => setVolumenM3(e.target.value)} />
          </div>
        </div>

        <fieldset className="fotos">
          <legend>Foto de la guía (opcional)</legend>
          {guia && (
            <div className="miniatura">
              {guia.preview && <img src={guia.preview} alt="Vista previa de la guía" />}
              {!guia.key && (
                <button type="button" className="btn peligro" onClick={() => setGuia(null)}>Quitar foto de guía</button>
              )}
            </div>
          )}
          <label className="btn secundario subir">
            {guia ? 'Cambiar foto de guía' : 'Tomar foto de guía'}
            <input type="file" accept="image/*" capture="environment" data-testid="foto-guia" onChange={alElegirGuia} />
          </label>
        </fieldset>

        <fieldset className="fotos">
          <legend>Fotos de la carga (1 o 2, al menos 1)</legend>
          <div className="miniaturas">
            {fotos.map((f, i) => (
              <div className="miniatura" key={f.key ?? f.preview}>
                {f.preview && <img src={f.preview} alt={`Vista previa de la carga ${i + 1}`} />}
                <button type="button" className="btn peligro" onClick={() => setFotos((x) => x.filter((_, j) => j !== i))}>
                  Quitar foto {i + 1}
                </button>
              </div>
            ))}
          </div>
          {fotos.length < 2 && (
            <label className="btn secundario subir">
              {fotos.length === 0 ? 'Tomar foto de la carga' : 'Agregar otra foto'}
              <input type="file" accept="image/*" capture="environment" data-testid="foto-carga" onChange={alElegirCarga} />
            </label>
          )}
        </fieldset>

        {errores.length > 0 && (
          <div role="alert" className="error" data-testid="error-form">
            {errores.map((m) => <p key={m}>{m}</p>)}
          </div>
        )}
        <div className="fila fila-pie">
          <button className="btn primario" type="submit" disabled={guardando} data-testid="guardar-carga">
            {guardando ? 'Guardando…' : 'Guardar carga'}
          </button>
          <a className="btn secundario" href={id ? `#/carga/${id}` : `#/${ruta}`}>Cancelar</a>
        </div>
      </form>
      {escaneando && (
        <Escaner
          onCerrar={() => setEscaneando(false)}
          onLeer={(t) => {
            setEscaneando(false)
            void procesarLectura(t)
          }}
        />
      )}
    </section>
  )
}
