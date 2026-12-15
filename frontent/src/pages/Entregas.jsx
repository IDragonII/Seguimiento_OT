import { useEffect, useMemo, useState } from 'react'
import { Download, Eye, Pencil, PackageCheck, RotateCcw, Trash2 } from 'lucide-react'
import { api } from '../api/api'
import { invalidarAlertas } from '../api/alertasCache'
import {
  bandaSeccion,
  cerrarHoja,
  crearHoja,
  crearLibro,
  descargarExcel,
  encabezadoReporte,
  fechaDe,
  filaDatos,
  filaEncabezados,
  filaTotales,
} from '../api/excelDiseno'
import Modal from '../components/Modal'

function badgeEstado(nombre) {
  return <span className={`badge badge-${(nombre || '').toLowerCase()}`}>{nombre}</span>
}

function ahoraLocal() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Primer y último día del mes en curso (para el período por defecto del export).
function periodoPorDefecto() {
  const h = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const ultimo = new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate()
  const mm = pad(h.getMonth() + 1)
  return {
    desde: `${h.getFullYear()}-${mm}-01`,
    hasta: `${h.getFullYear()}-${mm}-${pad(ultimo)}`,
  }
}

// Fecha y hora en formato fijo del diseño (dd/mm/yyyy hh:mm), independiente
// del locale del navegador (para no mezclar 12/24 h ni a.m./p.m. en los títulos
// de sección del export).
function fechaCortaHora(valor) {
  if (!valor) return ''
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return String(valor)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Columnas del export "Entregas" con el diseño del reporte (bandas, zebra y
// bordes); el ancho es un piso que el contenido puede agrandar (máx. 48).
const COLUMNAS_EXPORT = [
  { nombre: 'N° Entrega', tipo: 'centro', ancho: 11 },
  { nombre: 'Fecha entrega', tipo: 'fecha', ancho: 18 },
  { nombre: 'Entregada por', ancho: 24 },
  { nombre: 'Observación', ancho: 28 },
  { nombre: 'N° OT', tipo: 'centro', ancho: 9 },
  { nombre: 'Tipo', ancho: 22 },
  { nombre: 'Categoría', ancho: 13 },
  { nombre: 'Cliente', ancho: 28 },
  { nombre: 'Descripción', ancho: 30 },
  { nombre: 'Técnico', ancho: 24 },
  { nombre: 'Estado', ancho: 13 },
  { nombre: 'Ubicación', ancho: 24 },
  { nombre: 'Fecha devolución', tipo: 'fecha', ancho: 18 },
  { nombre: 'Recibida por', ancho: 24 },
  { nombre: 'Pendiente recepción', tipo: 'centro', ancho: 13 },
]

// ISO → valor de input datetime-local (YYYY-MM-DDTHH:mm en hora local).
function aDatetimeLocal(valor) {
  if (!valor) return ''
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function Entregas({ modo = 'entregas' }) {
  const esPorTecnico = modo === 'por-tecnico'
  const [error, setError] = useState('')
  const [mensajeOk, setMensajeOk] = useState('')

  const [entregas, setEntregas] = useState([])
  const [tecnicos, setTecnicos] = useState([])
  const [detalleEntrega, setDetalleEntrega] = useState(null)

  const [form, setForm] = useState({
    fecha: ahoraLocal(),
    observacion: '',
    tecnicoId: '',
    filas: [],
  })
  const [formAbierto, setFormAbierto] = useState(false)
  const [busqueda, setBusqueda] = useState('')
  const [modoReentrega, setModoReentrega] = useState(false)
  const [ordenesDevueltas, setOrdenesDevueltas] = useState(null)

  const [órdenesDisponibles, setÓrdenesDisponibles] = useState([])
  const [tecnicosForm, setTecnicosForm] = useState([])

  const [recepcionModalAbierto, setRecepcionModalAbierto] = useState(false)
  const [entregaParaRecibir, setEntregaParaRecibir] = useState(null)
  const [recepcionSeleccion, setRecepcionSeleccion] = useState([])
  const [recepcionObservacion, setRecepcionObservacion] = useState('')
  const [recepcionUbicaciones, setRecepcionUbicaciones] = useState({})
  const [tecnicoDetalle, setTecnicoDetalle] = useState(null)

  const [exportModalAbierto, setExportModalAbierto] = useState(false)
  const [exportDesde, setExportDesde] = useState('')
  const [exportHasta, setExportHasta] = useState('')
  const [exportError, setExportError] = useState('')

  const [editFecha, setEditFecha] = useState(null)
  const [editFechaValor, setEditFechaValor] = useState('')
  const [editFechaError, setEditFechaError] = useState('')

  const [entregaEliminar, setEntregaEliminar] = useState(null)
  const [eliminarEnviando, setEliminarEnviando] = useState(false)
  const [eliminarError, setEliminarError] = useState('')

  // La edición de fecha está reservada al ADMIN (el backend también lo exige).
  const esAdmin = api.getUsuario()?.rol === 'ADMIN'

  function cargar() {
    if (esPorTecnico) {
      api.get('/entregas/tecnicos').then(setTecnicos).catch((err) => setError(err.message))
    } else {
      api.get('/entregas').then(setEntregas).catch((err) => setError(err.message))
    }
  }

  useEffect(() => {
    cargar()
    if (!esPorTecnico) {
      api.get('/ordenes-trabajo/disponibles').then(data => setÓrdenesDisponibles(data)).catch(() => setÓrdenesDisponibles([]))
      api.get('/usuarios/tecnicos').then(setTecnicosForm).catch(() => setTecnicosForm([]))
    }
  }, [esPorTecnico])

  // Entregas del período elegido en el modal de export (por fecha de entrega).
  const rangoValido = Boolean(exportDesde && exportHasta && exportDesde <= exportHasta)
  const entregasDelPeriodo = useMemo(() => {
    if (!rangoValido) return []
    const inicio = new Date(`${exportDesde}T00:00:00`)
    const fin = new Date(`${exportHasta}T23:59:59.999`)
    return entregas.filter((e) => {
      const f = new Date(e.fechaEntrega)
      return !Number.isNaN(f.getTime()) && f >= inicio && f <= fin
    })
  }, [entregas, exportDesde, exportHasta, rangoValido])
  const otExportar = entregasDelPeriodo.reduce(
    (n, e) => n + (e.detalles?.length || 0),
    0,
  )

  function abrir() {
    setForm({ fecha: ahoraLocal(), observacion: '', tecnicoId: '', filas: [] })
    setBusqueda('')
    setError('')
    setModoReentrega(false)
    setFormAbierto(true)
  }

  // Caso especial: reentregar una OT devuelta (estado DEVUELTO).
  function cambiarModoReentrega() {
    const nuevo = !modoReentrega
    setModoReentrega(nuevo)
    setBusqueda('')
    setError('')
    if (nuevo && ordenesDevueltas === null) {
      api
        .get('/ordenes-trabajo/devueltas')
        .then(setOrdenesDevueltas)
        .catch((err) => {
          setOrdenesDevueltas([])
          setError(err.message || 'No se pudieron cargar las OTs devueltas')
        })
    }
  }

  function cerrar() {
    setFormAbierto(false)
  }

  function abrirExport() {
    const { desde, hasta } = periodoPorDefecto()
    setExportDesde(desde)
    setExportHasta(hasta)
    setExportError('')
    setExportModalAbierto(true)
  }

  function abrirEditFecha(entrega) {
    setEditFecha(entrega)
    setEditFechaValor(aDatetimeLocal(entrega.fechaEntrega))
    setEditFechaError('')
  }

  async function guardarEditFecha(e) {
    e.preventDefault()
    if (!editFechaValor) {
      setEditFechaError('La fecha es obligatoria')
      return
    }
    const id = editFecha.id
    try {
      await api.put(`/entregas/${id}/fecha`, { fecha: editFechaValor })
      setEditFecha(null)
      setMensajeOk(`Fecha de la entrega #${id} actualizada`)
      cargar()
    } catch (err) {
      setEditFechaError(err.message)
    }
  }

  function abrirEliminar(entrega) {
    setEntregaEliminar(entrega)
    setEliminarError('')
    setEliminarEnviando(false)
  }

  function cerrarEliminar() {
    setEntregaEliminar(null)
    setEliminarError('')
    setEliminarEnviando(false)
  }

  async function confirmarEliminar(e) {
    e.preventDefault()
    const entrega = entregaEliminar
    if (!entrega) return
    setEliminarEnviando(true)
    setEliminarError('')
    try {
      await api.del(`/entregas/${entrega.id}`)
      cerrarEliminar()
      setMensajeOk(`Entrega #${entrega.id} eliminada`)
      cargar()
    } catch (err) {
      setEliminarError(err.message || 'No se pudo eliminar la entrega')
      setEliminarEnviando(false)
    }
  }

  async function exportarXlsx() {
    setExportError('')
    if (!rangoValido) {
      setExportError('Periodo inválido: la fecha "Desde" debe ser anterior o igual a la "Hasta".')
      return
    }
    if (otExportar === 0) {
      setExportError('No hay OT para exportar en el período seleccionado.')
      return
    }
    try {
      const wb = await crearLibro()
      const h = crearHoja(wb, 'Entregas', COLUMNAS_EXPORT)
      encabezadoReporte(h, {
        empresa: 'SIGOT',
        detalle: 'Gestión de Órdenes de Trabajo',
        titulo: 'Listado de entregas',
        periodo: `${exportDesde.slice(8)}/${exportDesde.slice(5, 7)}/${exportDesde.slice(0, 4)} al ${exportHasta.slice(8)}/${exportHasta.slice(5, 7)}/${exportHasta.slice(0, 4)}`,
      })
      filaEncabezados(h)

      // Una sección por entrega: banda con su fecha, sus OT y totales.
      let total = 0
      for (const entrega of entregasDelPeriodo) {
        const detalles = entrega.detalles || []
        const nombre = `Entrega #${entrega.id}`
        bandaSeccion(
          h,
          `${nombre} · ${fechaCortaHora(entrega.fechaEntrega)} · ${detalles.length} OT`,
        )
        detalles.forEach((d, k) => {
          filaDatos(
            h,
            [
              entrega.id,
              fechaDe(entrega.fechaEntrega),
              `${entrega.entregadoPor?.nombres || ''} ${entrega.entregadoPor?.apellidos || ''}`.trim(),
              entrega.observacion || '',
              d.ordenTrabajo?.numeroOT ?? null,
              d.ordenTrabajo?.tipoOT?.nombre || '',
              d.ordenTrabajo?.categoria?.nombre || '',
              d.ordenTrabajo?.apellidosNombre || '',
              d.ordenTrabajo?.descripcion || '',
              `${d.tecnico?.nombres || ''} ${d.tecnico?.apellidos || ''}`.trim(),
              d.ordenTrabajo?.estado?.nombre || '',
              d.ordenTrabajo?.ubicacion || '',
              fechaDe(d.fechaDevolucion),
              d.recibidoPor
                ? `${d.recibidoPor.nombres} ${d.recibidoPor.apellidos}`
                : '',
              d.recibible ? 'Sí' : 'No',
            ],
            k,
          )
        })
        filaTotales(h, `Total ${nombre}: ${detalles.length} OT`)
        total += detalles.length
      }
      filaTotales(h, `TOTAL GENERAL: ${total} OT`, false)
      cerrarHoja(h)
      await descargarExcel(wb, `entregas_${exportDesde}_a_${exportHasta}.xlsx`)
      setExportModalAbierto(false)
      setMensajeOk(
        `Exportadas ${total} OT de ${entregasDelPeriodo.length} entrega(s) (${exportDesde} a ${exportHasta})`,
      )
    } catch (err) {
      setExportError(err.message || 'No se pudo generar el archivo')
    }
  }

  function toggleOT(id) {
    const idx = form.filas.findIndex((f) => f.ordenId === id)
    if (idx >= 0) {
      setForm((prev) => ({
        ...prev,
        filas: prev.filas.filter((f) => f.ordenId !== id),
      }))
    } else {
      setForm((prev) => ({
        ...prev,
        filas: [...prev.filas, { ordenId: id, tecnicoId: '' }],
      }))
    }
  }

  function setTecnicoFila(id, tecnicoId) {
    setForm((prev) => ({
      ...prev,
      filas: prev.filas.map((f) =>
        f.ordenId === id ? { ...f, tecnicoId } : f,
      ),
    }))
  }

  async function crearEntrega(e) {
    e.preventDefault()
    setError('')
    setMensajeOk('')
    if (form.filas.length === 0) {
      setError('Seleccione al menos una OT para entregar')
      return
    }
    const sinTecnico = form.filas.filter((f) => !(f.tecnicoId || form.tecnicoId))
    if (sinTecnico.length > 0) {
      setError('Asigna un técnico general o uno individual para cada OT')
      return
    }
    try {
      await api.post('/entregas', {
        observacion: form.observacion,
        fecha: form.fecha,
        detalles: form.filas.map((f) => ({
          ordenId: f.ordenId,
          tecnicoId: Number(f.tecnicoId || form.tecnicoId),
        })),
      })
      setMensajeOk('Entrega registrada correctamente')
      cerrar()
      cargar()
    } catch (err) {
      setError(err.message)
    }
  }

  async function verDetalle(entregaId) {
    try {
      const data = await api.get(`/entregas/${entregaId}`)
      setDetalleEntrega(data)
    } catch (err) {
      setError(err.message)
    }
  }

  async function abrirRecepcionModal(entregaId) {
    setError('')
    setMensajeOk('')
    try {
      const data = await api.get(`/entregas/${entregaId}`)
      setEntregaParaRecibir(data)
      setRecepcionSeleccion([])
      setRecepcionObservacion('')
      setRecepcionUbicaciones({})
      setRecepcionModalAbierto(true)
    } catch (err) {
      setError(err.message)
    }
  }

  function toggleRecepcionSeleccion(detalleId) {
    const estaba = recepcionSeleccion.includes(detalleId)
    setRecepcionSeleccion((prev) =>
      estaba ? prev.filter((id) => id !== detalleId) : [...prev, detalleId],
    )
    if (estaba) {
      setRecepcionUbicaciones((prev) => {
        const copia = { ...prev }
        delete copia[detalleId]
        return copia
      })
    }
  }

  async function confirmarRecepcionMasiva(e) {
    e.preventDefault()
    setError('')
    setMensajeOk('')
    if (recepcionSeleccion.length === 0) {
      setError('Seleccione al menos una OT para recibir')
      return
    }
    const sinUbicacion = recepcionSeleccion.filter(
      (id) => !(recepcionUbicaciones[id] || '').trim(),
    )
    if (sinUbicacion.length > 0) {
      const numeros = entregaParaRecibir.detalles
        .filter((d) => sinUbicacion.includes(d.id))
        .map((d) => `#${d.ordenTrabajo?.numeroOT}`)
        .join(', ')
      setError(`Debe indicar la ubicación de: ${numeros}`)
      return
    }
    try {
      await api.post(`/entregas/${entregaParaRecibir.entrega.id}/recepcion`, {
        detalleIds: recepcionSeleccion,
        observacion: recepcionObservacion || 'Recepción confirmada',
        ubicaciones: Object.fromEntries(
          recepcionSeleccion.map((id) => [id, (recepcionUbicaciones[id] || '').trim()]),
        ),
      })
      setMensajeOk('Recepción confirmada correctamente')
      invalidarAlertas()
      cerrarRecepcionModal()
      cargar()
    } catch (err) {
      setError(err.message)
    }
  }

  function cerrarRecepcionModal() {
    setRecepcionModalAbierto(false)
    setEntregaParaRecibir(null)
    setRecepcionSeleccion([])
    setRecepcionObservacion('')
    setRecepcionUbicaciones({})
  }

  const catalogoOTs = modoReentrega ? (ordenesDevueltas ?? []) : órdenesDisponibles
  // La selección es única para ambos catálogos: se pueden entregar juntas OTs
  // programadas y devueltas, así que al cambiar de modo no se pierde lo elegido.
  const catalogoSeleccion = [...órdenesDisponibles, ...(ordenesDevueltas ?? [])]

  const OTsFiltradas = catalogoOTs.filter((o) => {
    if (!busqueda) return true
    const q = busqueda.toLowerCase()
    return (
      String(o.numeroOT).includes(busqueda) ||
      o.tipoOT?.nombre.toLowerCase().includes(q) ||
      o.apellidosNombre?.toLowerCase().includes(q) ||
      o.descripcion?.toLowerCase().includes(q)
    )
  })

  const OTsDisponibles = OTsFiltradas.filter(
    (o) => !form.filas.some((f) => f.ordenId === o.id)
  )
  const filasResueltas = form.filas.filter((f) => f.tecnicoId || form.tecnicoId)

  if (esPorTecnico) {
    return (
      <>
        <h1 className="page-title">OT por técnico</h1>
        <p className="page-subtitle">Entregas agrupadas por técnico</p>
        {error && <div className="alerta-error">{error}</div>}
        {mensajeOk && <div className="alerta-ok">{mensajeOk}</div>}
        <div className="card">
          <h2>Técnicos y OT entregadas</h2>
          {tecnicos.length === 0 ? (
            <div className="vacio">No hay técnicos con OT entregadas</div>
          ) : (
            <div className="tabla-scroll">
            <table>
              <thead>
                <tr>
                  <th>Técnico</th>
                  <th>Total OT entregadas</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {tecnicos.map((t) => (
                  <tr key={t.id}>
                    <td data-label="Técnico">{t.nombre}</td>
                    <td data-label="Total OT entregadas">{t.total}</td>
                    <td data-label="">
                      <div className="acciones-fila">
                        <button
                          className="btn-icono"
                          type="button"
                          title="Ver detalles"
                          aria-label="Ver detalles"
                          onClick={() => setTecnicoDetalle(t)}
                        >
                          <Eye size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>

        {tecnicoDetalle && (
          <Modal
            titulo={`Detalles — ${tecnicoDetalle.nombre}`}
            onCerrar={() => setTecnicoDetalle(null)}
            ancho={820}
          >
            {tecnicoDetalle.ots.length === 0 ? (
              <div className="vacio">Sin OT entregadas</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>OT</th>
                    <th>Tipo</th>
                    <th>Apellidos y nombre</th>
                    <th>Entrega</th>
                    <th>Estado</th>
                    <th>Ubicación</th>
                  </tr>
                </thead>
                <tbody>
                  {tecnicoDetalle.ots.map((o) => (
                    <tr key={o.id}>
                      <td data-label="OT">#{o.numeroOT}</td>
                      <td data-label="Tipo">{o.tipoOT}</td>
                      <td data-label="Apellidos y nombre">{o.apellidosNombre || '—'}</td>
                      <td data-label="Entrega">
                        {o.fechaEntrega ? new Date(o.fechaEntrega).toLocaleString() : '—'}
                      </td>
                      <td data-label="Estado">{badgeEstado(o.estado)}</td>
                      <td data-label="Ubicación">{o.ubicacion || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Modal>
        )}
      </>
    )
  }

  return (
    <>
      <h1 className="page-title">Entregas</h1>
      <p className="page-subtitle">Entrega de OT a técnicos y recepción de devoluciones</p>
      {error && <div className="alerta-error">{error}</div>}
      {mensajeOk && <div className="alerta-ok">{mensajeOk}</div>}

      {formAbierto && (
        <Modal titulo="Registrar entrega" onCerrar={() => setFormAbierto(false)} ancho={900}>
          <form className="formulario" onSubmit={crearEntrega}>
            <div style={{ display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                  <label>FECHA</label>
                  <input
                    type="datetime-local"
                    value={form.fecha}
                    onChange={(e) => setForm({ ...form, fecha: e.target.value })}
                  />
                  <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 6 }}>
                    Por defecto la fecha y hora actual
                  </div>
                </div>

                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                  <label>TÉCNICO GENERAL</label>
                  <select
                    value={form.tecnicoId}
                    onChange={(e) => setForm({ ...form, tecnicoId: e.target.value })}
                  >
                    <option value="">(sin técnico general)</option>
                    {tecnicosForm.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombres} {t.apellidos}
                      </option>
                    ))}
                  </select>
                  <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 6 }}>
                    Se aplica a todas las OTs seleccionadas
                  </div>
                </div>

                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                  <label>OBSERVACIÓN</label>
                  <textarea
                    rows={4}
                    value={form.observacion}
                    onChange={(e) => setForm({ ...form, observacion: e.target.value })}
                    placeholder="Ej: Ruta norte"
                    style={{ resize: 'vertical' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <label style={{ margin: 0 }}>
                      {modoReentrega
                        ? 'OTS DEVUELTAS PARA REENTREGA (ESTADO DEVUELTO)'
                        : 'OTS A ENTREGAR (ESTADO PROGRAMADO)'}
                    </label>
                    <button
                      type="button"
                      data-reentrega-toggle
                      onClick={cambiarModoReentrega}
                      title={
                        modoReentrega
                          ? 'Volver a la entrega normal'
                          : 'Caso especial: reentregar una OT devuelta'
                      }
                      className={modoReentrega ? 'btn btn-chico' : 'btn btn-secundario btn-chico'}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                    >
                      <RotateCcw size={13} />
                      {modoReentrega ? 'Entrega normal' : 'Reentregar'}
                    </button>
                  </div>
                  <input
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder={
                      modoReentrega
                        ? 'Buscar OT devuelta por número, tipo o cliente…'
                        : 'Buscar por número OT, tipo o descripción…'
                    }
                    style={{ marginTop: 8, marginBottom: 8 }}
                  />
                  <div style={{ maxHeight: 190, overflowY: 'auto' }}>
                    {catalogoOTs.length === 0 && (
                      <div style={{ color: 'var(--muted)', fontSize: 13, padding: '6px 2px' }}>
                        {modoReentrega
                          ? ordenesDevueltas === null
                            ? 'Cargando OTs devueltas…'
                            : 'No hay OT en estado DEVUELTO disponibles para reentrega'
                          : 'No hay OT en estado PROGRAMADO disponibles'}
                      </div>
                    )}
                    {catalogoOTs.length > 0 && OTsDisponibles.length === 0 && (
                      <div style={{ color: 'var(--muted)', fontSize: 13, padding: '6px 2px' }}>
                        {busqueda
                          ? `Sin resultados para "${busqueda}"`
                          : 'Todas las OT disponibles ya están seleccionadas'}
                      </div>
                    )}
                    {OTsDisponibles.map((o) => (
                      <div
                        key={o.id}
                        onClick={() => toggleOT(o.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          fontSize: 13,
                          padding: '7px 6px',
                          borderBottom: '1px solid #f1f5f9',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong>#{o.numeroOT}</strong> — {o.tipoOT?.nombre}
                          {o.apellidosNombre && (
                            <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 6 }}>{` — ${o.apellidosNombre}`}</span>
                          )}
                        </div>
                        <span style={{ color: 'var(--primary)', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                          + Agregar
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                  <label>OTs SELECCIONADAS ({form.filas.length})</label>
                  <div style={{ maxHeight: 190, overflowY: 'auto' }}>
                    {form.filas.length === 0 && (
                      <div style={{ color: 'var(--muted)', fontSize: 13, padding: '6px 2px' }}>
                        Ninguna OT seleccionada aún — haz clic en "+ Agregar"
                      </div>
                    )}
                    {form.filas.map((f) => {
                      const o = catalogoSeleccion.find((x) => x.id === f.ordenId)
                      const general = tecnicosForm.find((t) => String(t.id) === String(form.tecnicoId))
                      return (
                        <div
                          key={f.ordenId}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            padding: '7px 6px',
                            borderBottom: '1px solid #f1f5f9',
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <strong>#{o?.numeroOT}</strong> — {o?.tipoOT?.nombre}
                            {o?.apellidosNombre && (
                              <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 6 }}>{` — ${o.apellidosNombre}`}</span>
                            )}
                          </div>
                          <select
                            value={f.tecnicoId}
                            onChange={(e) => setTecnicoFila(f.ordenId, e.target.value)}
                            style={{ width: 180, padding: '5px 6px', fontSize: 12.5 }}
                            title="Técnico individual (opcional)"
                          >
                            <option value="">
                              {general
                                ? `General: ${general.nombres} ${general.apellidos}`
                                : '(elegir técnico)'}
                            </option>
                            {tecnicosForm.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.nombres} {t.apellidos}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-secundario btn-chico"
                            onClick={() => toggleOT(f.ordenId)}
                            title="Quitar de la selección"
                            style={{ padding: '2px 9px' }}
                          >
                            ✕
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ color: 'var(--muted)', fontSize: 13 }}>
              {form.filas.length} OT seleccionada(s) · {filasResueltas.length} con técnico asignado
              {!form.tecnicoId && form.filas.length > 0 && filasResueltas.length !== form.filas.length && (
                <span style={{ color: 'var(--danger)' }}> · faltan técnicos</span>
              )}
            </div>

            <div className="acciones">
              <button
                className="btn"
                type="submit"
                disabled={
                  form.filas.length === 0 ||
                  filasResueltas.length !== form.filas.length
                }
              >
                Registrar entrega
              </button>
              <button className="btn btn-secundario" type="button" onClick={() => cerrar()}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}

      <div className="card">
        <div className="toolbar">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" type="button" onClick={() => abrir()}>Nueva entrega</button>
            <button
              className="btn btn-secundario"
              type="button"
              onClick={abrirExport}
              title="Exportar entregas del período a Excel (.xlsx)"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Download size={15} />
              Exportar
            </button>
          </div>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            {entregas.length} entrega(s)
          </span>
        </div>
        {entregas.length === 0 ? (
          <div className="vacio">No hay entregas</div>
        ) : (
          <div className="tabla-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Fecha</th>
                <th>Entregada por</th>
                <th>Observación</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {entregas.map((entrega) => {
                const detalles = entrega.detalles || []
                const tienePendientesRecepcion = detalles.some((d) => d.recibible)
                return (
                  <tr key={entrega.id}>
                    <td data-label="#">{entrega.id}</td>
                    <td data-label="Fecha">
                      {new Date(entrega.fechaEntrega).toLocaleString()}
                    </td>
                    <td data-label="Entregada por">
                      {entrega.entregadoPor?.nombres} {entrega.entregadoPor?.apellidos}
                    </td>
                    <td data-label="Observación">{entrega.observacion || '—'}</td>
                    <td data-label="">
                      <div className="acciones-fila">
                        {esAdmin && (
                          <button
                            type="button"
                            className="btn-icono"
                            title="Editar fecha"
                            aria-label="Editar fecha"
                            onClick={() => abrirEditFecha(entrega)}
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                        {esAdmin && (
                          <button
                            type="button"
                            className="btn-icono"
                            title="Eliminar entrega"
                            aria-label="Eliminar entrega"
                            onClick={() => abrirEliminar(entrega)}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                        {tienePendientesRecepcion && (
                          <button
                            type="button"
                            className="btn-icono"
                            title="Registrar recepción"
                            aria-label="Registrar recepción"
                            onClick={() => abrirRecepcionModal(entrega.id)}
                          >
                            <PackageCheck size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-icono"
                          title="Ver detalle"
                          aria-label="Ver detalle"
                          onClick={() => verDetalle(entrega.id)}
                        >
                          <Eye size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {detalleEntrega && (
        <Modal
          titulo={`Detalle — entrega #${detalleEntrega.entrega.id}`}
          onCerrar={() => setDetalleEntrega(null)}
        >
          {detalleEntrega.detalles.length === 0 ? (
            <div className="vacio">Sin detalles</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>OT</th>
                  <th>Técnico</th>
                  <th>Estado</th>
                  <th>Ubicación</th>
                  <th>Devolución</th>
                  <th>Recepción</th>
                </tr>
              </thead>
              <tbody>
                {detalleEntrega.detalles.map((d) => (
                  <tr key={d.id}>
                    <td data-label="OT">#{d.ordenTrabajo?.numeroOT}</td>
                    <td data-label="Técnico">
                      {d.tecnico?.nombres} {d.tecnico?.apellidos}
                    </td>
                    <td data-label="Estado">
                      {badgeEstado(d.ordenTrabajo?.estado?.nombre)}
                    </td>
                    <td data-label="Ubicación">{d.ordenTrabajo?.ubicacion || '—'}</td>
                    <td data-label="Devolución">
                      {d.fechaDevolucion ? new Date(d.fechaDevolucion).toLocaleString() : '—'}
                    </td>
                    <td data-label="Recepción">
                      {d.recibidoPor
                        ? `${d.recibidoPor.nombres} ${d.recibidoPor.apellidos}`
                        : d.recibible
                          ? 'Pendiente'
                          : d.ordenTrabajo?.estado?.nombre === 'ENTREGADO'
                            ? 'Entrega anterior'
                            : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Modal>
      )}

      {recepcionModalAbierto && entregaParaRecibir && (
        <Modal
          titulo={`Confirmar recepción — entrega #${entregaParaRecibir.entrega.id}`}
          onCerrar={cerrarRecepcionModal}
          ancho={700}
        >
          <form className="formulario" onSubmit={confirmarRecepcionMasiva}>
            <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 0 }}>
              Seleccione las OT que se le entregaron e indique la ubicación de cada una.
              Las demás permanecerán sin cambios.
            </p>
            <div style={{ maxHeight: 300, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 8 }}>
              {entregaParaRecibir.detalles.length === 0 && (
                <div style={{ color: 'var(--muted)', fontSize: 13, padding: 8 }}>
                  No hay OT en esta entrega
                </div>
              )}
              {entregaParaRecibir.detalles.map((d) => {
                const recibible = Boolean(d.recibible)
                const yaSeleccionada = recepcionSeleccion.includes(d.id)
                return (
                  <div
                    key={d.id}
                    style={{
                      fontSize: 13,
                      marginBottom: 8,
                      borderBottom: '1px solid #eee',
                      paddingBottom: 6,
                      opacity: recibible ? 1 : 0.5,
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        fontWeight: 400,
                        cursor: recibible ? 'pointer' : 'default',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={yaSeleccionada}
                        disabled={!recibible}
                        onChange={() => toggleRecepcionSeleccion(d.id)}
                        style={{ width: 'auto' }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <strong>#{d.ordenTrabajo?.numeroOT}</strong> — {d.ordenTrabajo?.tipoOT?.nombre}
                        {d.ordenTrabajo?.apellidosNombre && (
                          <span style={{ color: 'var(--muted)', fontSize: 12, marginLeft: 6 }}>{` — ${d.ordenTrabajo.apellidosNombre}`}</span>
                        )}
                      </div>
                      {!recibible && (
                        <span style={{ color: 'var(--muted)', fontSize: 11 }}>
                          {d.recibidoPor
                            ? 'ya recibida'
                            : d.ordenTrabajo?.estado?.nombre === 'ENTREGADO'
                              ? 'entrega anterior'
                              : `estado ${d.ordenTrabajo?.estado?.nombre || '—'}`}
                        </span>
                      )}
                    </label>
                    {yaSeleccionada && (
                      <div style={{ paddingLeft: 34, marginTop: 6 }}>
                        <label style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginBottom: 3 }}>
                          Ubicación de la OT
                        </label>
                        <input
                          value={recepcionUbicaciones[d.id] || ''}
                          onChange={(e) =>
                            setRecepcionUbicaciones((prev) => ({ ...prev, [d.id]: e.target.value }))
                          }
                          placeholder="Ej: Bodega central"
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div style={{ marginTop: 10 }}>
              <label>Observación (opcional)</label>
              <input
                value={recepcionObservacion}
                onChange={(e) => setRecepcionObservacion(e.target.value)}
                placeholder="Ej: Recepción en almacén"
              />
            </div>

            <div className="acciones">
              <button className="btn" type="submit" disabled={recepcionSeleccion.length === 0}>
                Confirmar recepción ({recepcionSeleccion.length})
              </button>
              <button className="btn btn-secundario" type="button" onClick={cerrarRecepcionModal}>
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {exportModalAbierto && (
        <Modal
          titulo="Exportar entregas a Excel"
          onCerrar={() => setExportModalAbierto(false)}
          ancho={560}
        >
          <div className="formulario">
            <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 0 }}>
              Seleccione el período a exportar (por fecha de entrega). El archivo
              incluye el detalle de cada OT entregada en formato .xlsx.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                <label>DESDE</label>
                <input
                  type="date"
                  value={exportDesde}
                  onChange={(e) => {
                    setExportDesde(e.target.value)
                    setExportError('')
                  }}
                />
              </div>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
                <label>HASTA</label>
                <input
                  type="date"
                  value={exportHasta}
                  onChange={(e) => {
                    setExportHasta(e.target.value)
                    setExportError('')
                  }}
                />
              </div>
            </div>

            <div style={{ color: 'var(--muted)', fontSize: 13 }}>
              {!rangoValido
                ? 'Período inválido: "Desde" debe ser anterior o igual a "Hasta".'
                : otExportar === 0
                  ? 'No hay entregas en el período seleccionado.'
                  : `${entregasDelPeriodo.length} entrega(s) · ${otExportar} OT se exportarán`}
            </div>

            {exportError && <div className="alerta-error">{exportError}</div>}

            <div className="acciones">
              <button
                className="btn"
                type="button"
                onClick={exportarXlsx}
                disabled={!rangoValido || otExportar === 0}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Download size={15} />
                Exportar .xlsx
              </button>
              <button
                className="btn btn-secundario"
                type="button"
                onClick={() => setExportModalAbierto(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editFecha && (
        <Modal
          titulo={`Editar fecha — entrega #${editFecha.id}`}
          onCerrar={() => setEditFecha(null)}
          ancho={480}
        >
          <form className="formulario" onSubmit={guardarEditFecha}>
            <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
              <label>FECHA DE ENTREGA</label>
              <input
                type="datetime-local"
                value={editFechaValor}
                onChange={(e) => {
                  setEditFechaValor(e.target.value)
                  setEditFechaError('')
                }}
              />
            </div>
            <div style={{ color: 'var(--muted)', fontSize: 13 }}>
              Corrige la fecha con la que se registró la entrega. No se modifica
              el historial de las OT.
            </div>

            {editFechaError && <div className="alerta-error">{editFechaError}</div>}

            <div className="acciones">
              <button className="btn" type="submit">Guardar fecha</button>
              <button
                className="btn btn-secundario"
                type="button"
                onClick={() => setEditFecha(null)}
              >
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {entregaEliminar && (
        <Modal
          titulo={`Eliminar entrega #${entregaEliminar.id}`}
          onCerrar={cerrarEliminar}
          ancho={520}
        >
          <form className="formulario" onSubmit={confirmarEliminar}>
            <p style={{ marginBottom: 8 }}>
              <strong>
                {new Date(entregaEliminar.fechaEntrega).toLocaleString()}
              </strong>
            </p>
            <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>
              Se eliminará la entrega y sus{' '}
              <strong>{entregaEliminar.detalles?.length || 0} OT</strong>{' '}
              registradas, junto con el historial y las alertas originados por
              ella. Las OT cuya última entrega sea esta volverán al estado{' '}
              <strong>PROGRAMADO</strong> (ubicación "Por entregar").
            </p>
            <p style={{ color: 'var(--muted)', fontSize: 14, marginBottom: 12 }}>
              Esta acción no se puede deshacer.
            </p>

            {eliminarError && (
              <div className="alerta-error" role="alert">
                {eliminarError}
              </div>
            )}

            <div className="acciones">
              <button
                className="btn btn-peligro"
                type="submit"
                disabled={eliminarEnviando}
              >
                {eliminarEnviando ? 'Eliminando…' : 'Eliminar'}
              </button>
              <button
                className="btn btn-secundario"
                type="button"
                onClick={cerrarEliminar}
                disabled={eliminarEnviando}
              >
                Cancelar
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}