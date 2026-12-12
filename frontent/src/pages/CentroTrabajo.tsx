import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  History,
  LayoutGrid,
  List,
  MapPin,
  PackageCheck,
  Search,
  Undo2,
  User,
} from 'lucide-react'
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
import type { ColumnaExport, ValorCelda } from '../api/excelDiseno'
import { api } from '../api/api'
import { obtenerAlertas } from '../api/alertasCache'
import Modal from '../components/Modal'
import PaginacionPanel from '../components/panel/PaginacionPanel'
import { ESTADOS_OT, coloresDe } from '../components/panel/estadosOT'

interface UsuarioRef {
  id: number
  nombres?: string
  apellidos?: string
  email?: string
}

interface OTInfo {
  id: number
  numeroOT?: number
  tipoOT?: { id?: number; nombre?: string }
  estado?: { nombre?: string }
  apellidosNombre?: string | null
  descripcion?: string | null
  categoria?: { id?: number; nombre?: string } | null
  materiales?: {
    id?: number
    cantidad?: number
    material?: { id?: number; nombre?: string; unidadMedida?: string | null }
  }[]
  ubicacion?: string
  fechaRegistro?: string
}

interface DetalleMisOT {
  id: number
  entrega?: {
    id?: number
    fechaEntrega?: string
    observacion?: string
    entregadoPor?: UsuarioRef | null
  }
  ordenTrabajo?: OTInfo
  tecnico?: UsuarioRef
  recibidoPor?: UsuarioRef | null
  fechaDevolucion?: string | null
  observacion?: string | null
  fechaCreacion?: string
}

interface TipoOT {
  id: number
  nombre: string
}

interface MovHistorial {
  id: number
  accion: string
  fecha: string
  observacion?: string | null
  usuario?: UsuarioRef
  estadoAnterior?: { nombre?: string } | null
  estadoNuevo?: { nombre?: string } | null
}

type Categoria = 'poder' | 'historial'

// Entregas (grupos) por página: la página se calcula sobre los GRUPOS para
// nunca partir una entrega entre dos páginas (rompería el chevron de colapso).
const POR_PAGINA_GRUPOS = 10

// Columnas del export "Mis OT" con el diseño del reporte (bandas, zebra y
// bordes); el ancho es un piso que el contenido puede agrandar (máx. 48).
const COLUMNAS_EXPORT: ColumnaExport[] = [
  { nombre: 'N° OT', tipo: 'centro', ancho: 9 },
  { nombre: 'Tipo', ancho: 22 },
  { nombre: 'Categoría', ancho: 13 },
  { nombre: 'Cliente', ancho: 28 },
  { nombre: 'Descripción', ancho: 30 },
  { nombre: 'Estado', ancho: 13 },
  { nombre: 'Ubicación', ancho: 24 },
  { nombre: 'Técnico', ancho: 24 },
  { nombre: 'Fecha entrega', tipo: 'fecha', ancho: 18 },
  { nombre: 'Entregada por', ancho: 24 },
  { nombre: 'Observación entrega', ancho: 28 },
  { nombre: 'Fecha devolución', tipo: 'fecha', ancho: 18 },
  { nombre: 'Recibida por', ancho: 24 },
  { nombre: 'Pendiente recepción', tipo: 'centro', ancho: 13 },
  { nombre: 'Situación', tipo: 'centro', ancho: 13 },
]

const CATEGORIAS: { key: Categoria; nombre: string }[] = [
  { key: 'poder', nombre: 'En mi poder' },
  { key: 'historial', nombre: 'Historial' },
]

const ACCIONES: Record<string, string> = {
  REGISTRO: 'Registro de la OT',
  MATERIALES: 'Actualización de materiales',
  ENTREGA: 'Entrega al técnico',
  SOLICITUD_DEVOLUCION: 'Solicitud de devolución',
  CONFIRMACION_RECEPCION: 'Confirmación de recepción',
  PROGRAMACION_EJECUCION: 'Programación para ejecución',
  ALERTA_VENCIMIENTO: 'Alerta de vencimiento',
}

/**
 * Solo 2 categorías: en poder del técnico, o fuera de él (historial).
 * El historial es completo: OT recibidas por administración Y devoluciones
 * solicitadas aún pendientes de recepción.
 */
function categoriaDe(d: DetalleMisOT): Categoria {
  if (d.recibidoPor || d.fechaDevolucion) return 'historial'
  return 'poder'
}

function anclaDe(d: DetalleMisOT): string | null {
  const fecha = d.entrega?.fechaEntrega
  if (fecha) return fecha.slice(0, 10)
  return null
}

function fechaCorta(iso?: string | null): string | undefined {
  if (!iso) return undefined
  const [a, m, dia] = iso.slice(0, 10).split('-').map(Number)
  if (!a || !m || !dia) return undefined
  return new Date(a, m - 1, dia).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function fechaHora(iso?: string | null): string | undefined {
  if (!iso) return undefined
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return undefined
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function nombreDe(u?: UsuarioRef | null): string | undefined {
  if (!u) return undefined
  const nombre = [u.nombres, u.apellidos].filter(Boolean).join(' ').trim()
  return nombre || u.email
}

type TonoUbicacion = 'pendiente' | 'tecnico' | 'otro' | 'vacio'

/**
 * Interpreta el campo `ubicacion` (texto libre que el backend escribe como
 * "Por entregar", "Con técnico <nombre>" o un texto real al recibir la OT)
 * para mostrarlo como un chip con sentido, destacando el nombre del técnico.
 */
function ubicacionInfo(
  ubicacion?: string | null,
  tecnico?: UsuarioRef | null,
): { texto: string; tono: TonoUbicacion } {
  const v = (ubicacion || '').trim()
  if (!v) return { texto: 'Sin ubicación registrada', tono: 'vacio' }
  if (/^por entregar$/i.test(v)) return { texto: 'Por entregar', tono: 'pendiente' }
  if (/^con t[eé]cnico/i.test(v)) {
    const nombre = nombreDe(tecnico)
    if (nombre) return { texto: `Con ${nombre}`, tono: 'tecnico' }
    return { texto: v.replace(/^con t[eé]cnico\s*/i, 'Con '), tono: 'tecnico' }
  }
  return { texto: v, tono: 'otro' }
}

function tiempoDesde(iso?: string | null): string | undefined {
  if (!iso) return undefined
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 0) return 'Ahora mismo'
  const minutos = Math.floor(ms / 60000)
  if (minutos < 60) return 'Hace unos minutos'
  const horas = Math.floor(ms / 360000)
  if (horas < 24) return `Hace ${horas} h`
  const dias = Math.floor(ms / 86400000)
  return dias === 1 ? 'Hace 1 día' : `Hace ${dias} días`
}

function ordenDe(d: DetalleMisOT): string {
  return d.entrega?.fechaEntrega || d.fechaCreacion || ''
}

/** Clave de día en hora local (YYYY-MM-DD) para agrupar por fecha de entrega. */
function diaDeFecha(f: Date): string {
  const a = f.getFullYear()
  const m = String(f.getMonth() + 1).padStart(2, '0')
  const dia = String(f.getDate()).padStart(2, '0')
  return `${a}-${m}-${dia}`
}

function diaLocal(iso?: string | null): string | null {
  if (!iso) return null
  const f = new Date(iso)
  if (Number.isNaN(f.getTime())) return null
  return diaDeFecha(f)
}

function etiquetaDeDia(clave: string, hoyDia: string, ayerDia: string): string {
  if (clave === 'sin-fecha') return 'Sin fecha de entrega'
  if (clave === hoyDia) return 'Hoy'
  if (clave === ayerDia) return 'Ayer'
  const [a, m, d] = clave.split('-').map(Number)
  return new Date(a, m - 1, d).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/** Primer y último día del mes en curso (período por defecto del export). */
function periodoPorDefecto(): { desde: string; hasta: string } {
  const h = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const ultimo = new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate()
  const mm = pad(h.getMonth() + 1)
  return {
    desde: `${h.getFullYear()}-${mm}-01`,
    hasta: `${h.getFullYear()}-${mm}-${pad(ultimo)}`,
  }
}

interface GrupoEntrega {
  clave: string
  titulo: string
  /** fechaEntrega más reciente del grupo (para ordenar de nuevo a antiguo). */
  orden: string
  items: DetalleMisOT[]
}

/**
 * Agrupa por ENTREGA (no por fecha): cada grupo es una entrega registrada en
 * el módulo Entregas, con las OT que salieron juntas en ella. Así, si en un
 * mismo día hubo 2 entregas quedan 2 grupos separados. Orden: entrega más
 * reciente primero; dentro de cada grupo se conserva el orden del usuario.
 */
function agruparPorEntrega(
  lista: DetalleMisOT[],
  hoyDia: string,
  ayerDia: string,
): GrupoEntrega[] {
  const mapa = new Map<string, DetalleMisOT[]>()
  for (const d of lista) {
    const clave = d.entrega?.id != null ? `entrega-${d.entrega.id}` : 'sin-entrega'
    const arr = mapa.get(clave)
    if (arr) arr.push(d)
    else mapa.set(clave, [d])
  }
  return [...mapa.entries()]
    .map(([clave, items]) => {
      const fechas = items
        .map((d) => d.entrega?.fechaEntrega)
        .filter((f): f is string => Boolean(f))
        .sort()
      const fecha = fechas.length > 0 ? fechas[fechas.length - 1] : ''
      const dia = diaLocal(fecha)
      const hora = fecha
        ? new Date(fecha).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        : ''
      const titulo = dia
        ? `${etiquetaDeDia(dia, hoyDia, ayerDia)}${hora ? ` · ${hora}` : ''}`
        : 'Sin entrega'
      return { clave, titulo, orden: fecha, items }
    })
    .sort((a, b) => {
      if (!a.orden) return 1
      if (!b.orden) return -1
      return b.orden.localeCompare(a.orden)
    })
}

function Fila({ label, valor }: { label: string; valor?: string | null }) {
  if (!valor) return null
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[#EEF1F5] py-2 last:border-b-0">
      <dt className="shrink-0 text-xs font-semibold uppercase tracking-wide text-[#718096]">
        {label}
      </dt>
      <dd className="text-right text-sm text-[#18283E]">{valor}</dd>
    </div>
  )
}

function Dato({
  icono: Icono,
  label,
  children,
}: {
  icono: typeof ClipboardList
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-[#EEF1F5] bg-[#F8FAFC] px-3 py-2">
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#718096]">
        <Icono size={12} className="shrink-0 text-[#3478C7]" aria-hidden="true" />
        {label}
      </div>
      <div className="mt-1 text-sm font-medium text-[#18283E]">{children}</div>
    </div>
  )
}

function ChipUbicacion({
  ubicacion,
  tecnico,
}: {
  ubicacion?: string | null
  tecnico?: UsuarioRef | null
}) {
  const info = ubicacionInfo(ubicacion, tecnico)
  const estilo = {
    pendiente: { bg: '#FEF3C7', fg: '#9A5B0B' },
    tecnico: { bg: '#E3EFFC', fg: '#2C6BB5' },
    otro: { bg: '#E7F5EF', fg: '#1F7A5A' },
    vacio: { bg: '#EDF1F6', fg: '#718096' },
  }[info.tono]
  const Icono = info.tono === 'pendiente' ? Clock : MapPin
  return (
    <span
      data-ubicacion-chip={info.tono}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ backgroundColor: estilo.bg, color: estilo.fg }}
    >
      <Icono size={12} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{info.texto}</span>
    </span>
  )
}

/**
 * Chip con el nombre del técnico responsable (para el TÉCNICO_JEFE: visible
 * en cada fila/ficha aunque la OT ya haya vuelto a la oficina).
 */
function ChipTecnico({ nombre }: { nombre?: string }) {
  if (!nombre) return null
  return (
    <span
      data-chip-tecnico
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#E3EFFC] px-2.5 py-1 text-xs font-semibold text-[#2C6BB5]"
    >
      <User size={12} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{nombre}</span>
    </span>
  )
}

function Indicador({
  id,
  icono: Icono,
  valor,
  etiqueta,
  color,
}: {
  id: string
  icono: typeof ClipboardList
  valor: number
  etiqueta: string
  color: string
}) {
  return (
    <div data-indicador={id} className="flex items-center gap-2.5 px-4 first:pl-0 last:pr-0">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: `${color}1A` }}
      >
        <Icono size={17} color={color} aria-hidden="true" />
      </span>
      <div>
        <div className="text-lg font-bold leading-none text-[#18283E]">{valor}</div>
        <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-wide text-[#718096]">
          {etiqueta}
        </div>
      </div>
    </div>
  )
}

function BadgeEstado({ estado }: { estado: string }) {
  const col = coloresDe(estado)
  return (
    <span
      className="inline-block shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
      style={{ backgroundColor: col.borde }}
    >
      {estado || 'SIN ESTADO'}
    </span>
  )
}

function PuntoAtencion({ visible }: { visible: boolean }) {
  if (!visible) return null
  return (
    <span
      data-alerta-pendiente
      title="Alerta de vencimiento pendiente"
      className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#D97706]"
    />
  )
}

function EncabezadoGrupo({
  titulo,
  cantidad,
  variante,
  colapsado,
  onAlternar,
}: {
  titulo: string
  cantidad: number
  variante: 'lista' | 'fichas'
  colapsado: boolean
  onAlternar: () => void
}) {
  const base =
    variante === 'lista'
      ? 'flex w-full items-center justify-between gap-3 appearance-none border-x-0 border-t-0 border-b border-solid border-[#EEF1F5] bg-[#F6F8FB] px-4 py-2 text-left'
      : 'flex w-full items-center justify-between gap-3 appearance-none rounded-lg border border-solid border-[#E4E8EE] bg-[#F6F8FB] px-4 py-2 text-left'
  return (
    <button
      type="button"
      data-grupo={titulo}
      data-colapsado={colapsado}
      aria-expanded={!colapsado}
      onClick={onAlternar}
      title={colapsado ? 'Desplegar grupo' : 'Ocultar grupo'}
      className={`${base} transition hover:bg-[#EDF3F9] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#3478C7]/40`}
    >
      <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#18283E]">
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[#3478C7]">
          {colapsado ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </span>
        <CalendarDays size={13} className="text-[#3478C7]" aria-hidden="true" />
        {titulo}
      </span>
      <span className="text-[11px] font-semibold text-[#718096]">
        {cantidad} OT{cantidad === 1 ? '' : 's'}
      </span>
    </button>
  )
}

function FormDevolucion({
  detalle,
  onCancelar,
  onConfirmado,
}: {
  detalle: DetalleMisOT
  onCancelar: () => void
  onConfirmado: () => void
}) {
  const [observacion, setObservacion] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function enviar() {
    setEnviando(true)
    setError('')
    try {
      await api.post(`/entregas/detalle/${detalle.id}/solicitar-devolucion`, {
        observacion,
      })
      onConfirmado()
    } catch (err) {
      setError((err as Error).message || 'No se pudo solicitar la devolución')
      setEnviando(false)
    }
  }

  return (
    <Modal
      titulo={`Solicitar devolución — OT #${detalle.ordenTrabajo?.numeroOT ?? ''}`}
      ancho={460}
      onCerrar={onCancelar}
    >
      <div data-devolucion-form className="space-y-3">
        <p className="text-sm text-[#55657A]">
          Al solicitar la devolución, la OT quedará en espera de recepción por parte de la
          administración.
        </p>
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#718096]">
            Observación (opcional)
          </span>
          <textarea
            data-devolucion-obs
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            rows={3}
            placeholder="Motivo o estado de la OT…"
            className="mt-1 w-full rounded-lg border border-[#E4E8EE] px-3 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7] focus:ring-2 focus:ring-[#3478C7]/25"
          />
        </label>
        {error && (
          <div
            data-devolucion-error
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" data-devolucion-cancelar className="btn-secundario" onClick={onCancelar}>
            Cancelar
          </button>
          <button
            type="button"
            data-devolucion-enviar
            className="btn"
            disabled={enviando}
            onClick={enviar}
          >
            {enviando ? 'Enviando…' : 'Solicitar devolución'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Expediente({
  detalle,
  onCerrar,
  onSolicitar,
}: {
  detalle: DetalleMisOT
  onCerrar: () => void
  onSolicitar: () => void
}) {
  const [hist, setHist] = useState<{
    otId: number
    lista: MovHistorial[] | null
    error: string
  }>({ otId: 0, lista: null, error: '' })

  const ot = detalle.ordenTrabajo
  const otId = ot?.id ?? null
  const estado = ot?.estado?.nombre ?? ''
  const col = coloresDe(estado)
  const cat = categoriaDe(detalle)

  // El TÉCNICO_JEFE es solo lectura en las OT de otros técnicos: la acción
  // de devolución solo se ofrece cuando la OT está en poder del usuario.
  const sesion = api.getUsuario()
  const esSuya = sesion?.rol !== 'TECNICO_JEFE' || detalle.tecnico?.id === sesion?.id

  useEffect(() => {
    if (!otId) return
    let vivo = true
    api
      .get(`/ordenes-trabajo/${otId}/historial`)
      .then((lista: MovHistorial[]) => {
        if (vivo) setHist({ otId, lista, error: '' })
      })
      .catch((err: Error) => {
        if (vivo)
          setHist({
            otId,
            lista: null,
            error: err.message || 'No se pudo cargar el historial',
          })
      })
    return () => {
      vivo = false
    }
  }, [otId])

  const historial = hist.otId === otId ? hist.lista : null
  const histError = hist.otId === otId ? hist.error : ''

  const recepcion = historial?.find((m) => m.accion === 'CONFIRMACION_RECEPCION')

  return (
    <Modal titulo={`OT #${ot?.numeroOT ?? ''}`} ancho={640} onCerrar={onCerrar}>
      <div data-expediente-modal>
        <div
          className="mb-4 flex items-center justify-between rounded-lg px-3 py-2"
          style={{ backgroundColor: col.fondo }}
        >
          <span className="text-sm font-semibold" style={{ color: col.texto }}>
            {ot?.tipoOT?.nombre || 'Sin tipo'}
          </span>
          <BadgeEstado estado={estado} />
        </div>

        {ot?.apellidosNombre && (
          <div className="mb-4 flex items-center gap-3 rounded-lg border border-[#EEF1F5] bg-[#F8FAFC] px-3 py-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3478C7]/10">
              <User size={16} className="text-[#3478C7]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#718096]">
                Cliente
              </div>
              <div className="truncate text-sm font-bold text-[#18283E]">
                {ot.apellidosNombre}
              </div>
            </div>
          </div>
        )}

        <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-[#18283E]">
          Datos clave
        </h3>
        <div className="mb-4 grid gap-2 sm:grid-cols-2">
          <Dato icono={MapPin} label="Ubicación">
            <ChipUbicacion ubicacion={ot?.ubicacion} tecnico={detalle.tecnico} />
          </Dato>
          <Dato icono={User} label="Técnico responsable">
            {nombreDe(detalle.tecnico) || '—'}
          </Dato>
          <Dato icono={CalendarDays} label="Fecha de entrega">
            {fechaHora(detalle.entrega?.fechaEntrega) || '—'}
          </Dato>
          <Dato icono={Clock} label="Tiempo transcurrido">
            {tiempoDesde(detalle.entrega?.fechaEntrega) || '—'}
          </Dato>
        </div>

        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-[#18283E]">
          Información operativa
        </h3>
        <dl className="mb-4">
          <Fila label="Categoría" valor={ot?.categoria?.nombre} />
          <Fila label="Descripción" valor={ot?.descripcion} />
          <Fila
            label="Materiales"
            valor={
              ot?.materiales && ot.materiales.length > 0
                ? ot.materiales
                    .map(
                      (m) =>
                        `${m.material?.nombre ?? '—'} × ${m.cantidad ?? '—'}${
                          m.material?.unidadMedida ? ` ${m.material.unidadMedida}` : ''
                        }`
                    )
                    .join(', ')
                : undefined
            }
          />
          <Fila label="Fecha de registro" valor={fechaCorta(ot?.fechaRegistro)} />
          <Fila label="Observación de entrega" valor={detalle.entrega?.observacion} />
        </dl>

        <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-[#18283E]">
          Seguimiento
        </h3>
        <dl className="mb-3">
          {detalle.fechaDevolucion && (
            <Fila
              label="Solicitud de devolución"
              valor={fechaHora(detalle.fechaDevolucion)}
            />
          )}
          {detalle.fechaDevolucion && <Fila label="Observación de la solicitud" valor={detalle.observacion} />}
          {detalle.recibidoPor && (
            <Fila
              label="Recepción administrativa"
              valor={`Confirmada por ${nombreDe(detalle.recibidoPor) ?? '—'}`}
            />
          )}
          {detalle.recibidoPor && recepcion && (
            <Fila label="Fecha de recepción" valor={fechaHora(recepcion.fecha)} />
          )}
        </dl>

        <div className="rounded-lg border border-[#E4E8EE] bg-[#F8FAFC] p-3">
          <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#18283E]">
            <History size={14} className="text-[#3478C7]" aria-hidden="true" />
            Movimientos de la OT
          </h4>
          {historial === null && !histError && (
            <p className="text-xs text-[#718096]">Cargando movimientos…</p>
          )}
          {histError && <p className="text-xs text-red-600">{histError}</p>}
          {historial?.length === 0 && (
            <p className="text-xs text-[#718096]">Sin movimientos registrados.</p>
          )}
          {historial && historial.length > 0 && (
            <div className="space-y-0">
              {historial.map((m) => (
                <div key={m.id} className="historial-item">
                  <div className="accion">{ACCIONES[m.accion] ?? m.accion}</div>
                  <div className="meta">
                    {fechaHora(m.fecha)} · {nombreDe(m.usuario) ?? '—'}
                    {m.estadoAnterior?.nombre && m.estadoNuevo?.nombre && (
                      <> · {m.estadoAnterior.nombre} → {m.estadoNuevo.nombre}</>
                    )}
                  </div>
                  {m.observacion && (
                    <p className="mt-1 text-xs text-[#718096]">{m.observacion}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-3 border-t border-[#EEF1F5] pt-4">
          {cat === 'poder' && esSuya && (
            <button type="button" data-accion-devolucion className="btn" onClick={onSolicitar}>
              <Undo2 size={15} aria-hidden="true" />
              Solicitar devolución
            </button>
          )}
          {cat === 'historial' && (
            <p
              className={`text-xs font-medium ${
                detalle.fechaDevolucion && !detalle.recibidoPor
                  ? 'text-[#9A5B0B]'
                  : 'text-[#55657A]'
              }`}
            >
              {detalle.fechaDevolucion && !detalle.recibidoPor
                ? 'Solicitud enviada — pendiente de recepción administrativa.'
                : 'Ciclo finalizado — recepción confirmada por la administración.'}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default function CentroTrabajo() {
  const [items, setItems] = useState<DetalleMisOT[] | null>(null)
  const [error, setError] = useState('')
  const [tipos, setTipos] = useState<TipoOT[]>([])
  const [alertasOt, setAlertasOt] = useState<Set<number>>(new Set())
  const [usuario] = useState<{
    id?: number
    nombres?: string
    apellidos?: string
    rol?: string
  } | null>(() => {
    try {
      return api.getUsuario()
    } catch {
      return null
    }
  })
  // El TÉCNICO_JEFE ve la bandeja global de todos los técnicos.
  const esJefe = usuario?.rol === 'TECNICO_JEFE'

  const [categoria, setCategoria] = useState<Categoria>('poder')
  const [busqueda, setBusqueda] = useState('')
  const [tipoId, setTipoId] = useState('')
  const [estadoFiltro, setEstadoFiltro] = useState('')
  const [tecnicoFiltro, setTecnicoFiltro] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [orden, setOrden] = useState('reciente')
  const [vista, setVista] = useState<'lista' | 'fichas'>('fichas')
  const [pagina, setPagina] = useState(0)
  // Por defecto los grupos de entrega arrancan OCULTOS: solo se despliegan
  // los que el técnico abre explícitamente (Set de claves expandidas).
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set())

  function alternarGrupo(clave: string) {
    setExpandidos((prev) => {
      const sig = new Set(prev)
      if (sig.has(clave)) sig.delete(clave)
      else sig.add(clave)
      return sig
    })
  }

  const [seleccion, setSeleccion] = useState<DetalleMisOT | null>(null)
  const [formDevolucion, setFormDevolucion] = useState(false)
  const [hoy] = useState(() => new Date())

  // Export .xlsx del período (por fecha de entrega), igual que el admin.
  const [exportModalAbierto, setExportModalAbierto] = useState(false)
  const [exportDesde, setExportDesde] = useState('')
  const [exportHasta, setExportHasta] = useState('')
  const [exportError, setExportError] = useState('')

  function recargar(): Promise<DetalleMisOT[]> {
    return api.get('/entregas/mis-ot').then((lista: DetalleMisOT[]) => {
      setItems(lista)
      return lista
    })
  }

  useEffect(() => {
    recargar().catch((err: Error) => setError(err.message || 'No se pudieron cargar tus órdenes'))
    api
      .get('/tipos-ot')
      .then((lista: TipoOT[]) => setTipos(lista))
      .catch(() => setTipos([]))
    obtenerAlertas()
      .then((lista: { alerta?: { ordenTrabajo?: { id?: number } } }[]) =>
        setAlertasOt(
          new Set(
            lista
              .map((a) => a.alerta?.ordenTrabajo?.id)
              .filter((id): id is number => typeof id === 'number'),
          ),
        ),
      )
      .catch(() => setAlertasOt(new Set()))
  }, [])

  const estadoDe = (d: DetalleMisOT) => d.ordenTrabajo?.estado?.nombre ?? ''

  const conteo = (cat: Categoria) =>
    items?.filter((d) => categoriaDe(d) === cat).length ?? 0

  // Devoluciones solicitadas aún sin recepción (siguen contándose como
  // indicador aunque ya no son una pestaña aparte: viven en Historial).
  const devolucionesPendientes =
    items?.filter((d) => d.fechaDevolucion && !d.recibidoPor).length ?? 0

  const enCategoria = (items ?? []).filter((d) => categoriaDe(d) === categoria)

  // Técnicos únicos presentes en la bandeja (para el filtro del jefe).
  const tecnicosBandeja = (() => {
    const mapa = new Map<number, string>()
    for (const d of items ?? []) {
      if (d.tecnico?.id != null && !mapa.has(d.tecnico.id)) {
        mapa.set(d.tecnico.id, nombreDe(d.tecnico) ?? `Técnico ${d.tecnico.id}`)
      }
    }
    return [...mapa.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  })()

  const filtradas = enCategoria.filter((d) => {
    const num = String(d.ordenTrabajo?.numeroOT ?? '')
    if (busqueda && !num.includes(busqueda.trim())) return false
    if (tipoId && String(d.ordenTrabajo?.tipoOT?.id ?? '') !== tipoId) return false
    if (estadoFiltro && estadoDe(d) !== estadoFiltro) return false
    if (tecnicoFiltro && String(d.tecnico?.id ?? '') !== tecnicoFiltro) return false
    if (desde || hasta) {
      const ancla = anclaDe(d)
      if (!ancla) return false
      if (desde && ancla < desde) return false
      if (hasta && ancla > hasta) return false
    }
    return true
  })

  const visibles = [...filtradas].sort((a, b) => {
    switch (orden) {
      case 'antiguo':
        return ordenDe(a).localeCompare(ordenDe(b))
      case 'num-asc':
        return (a.ordenTrabajo?.numeroOT ?? 0) - (b.ordenTrabajo?.numeroOT ?? 0)
      case 'num-desc':
        return (b.ordenTrabajo?.numeroOT ?? 0) - (a.ordenTrabajo?.numeroOT ?? 0)
      case 'tiempo':
        return ordenDe(a).localeCompare(ordenDe(b))
      default:
        return ordenDe(b).localeCompare(ordenDe(a))
    }
  })

  async function confirmarDevolucion() {
    if (!seleccion) return
    try {
      const lista = await recargar()
      const fresco = lista.find((d) => d.id === seleccion.id)
      if (fresco) setSeleccion(fresco)
      setFormDevolucion(false)
    } catch (err) {
      setError((err as Error).message || 'No se pudo actualizar la OT')
      setFormDevolucion(false)
    }
  }

  const nombreTecnico = [usuario?.nombres, usuario?.apellidos].filter(Boolean).join(' ')
  const hoyLargo = hoy.toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const hoyTexto = hoyLargo.charAt(0).toUpperCase() + hoyLargo.slice(1)

  const hayFiltros = Boolean(busqueda || tipoId || estadoFiltro || tecnicoFiltro || desde || hasta)
  const vaciaCategoria = enCategoria.length === 0
  const vaciaFiltrada = !vaciaCategoria && visibles.length === 0

  const hoyDia = diaDeFecha(hoy)
  const ayerDia = diaDeFecha(new Date(hoy.getTime() - 86400000))
  const grupos = agruparPorEntrega(visibles, hoyDia, ayerDia)

  // Solo se pintan las entregas de la página actual (los conteos, indicadores
  // y el export siguen trabajando con el listado completo).
  const totalPaginasGrupos = Math.max(1, Math.ceil(grupos.length / POR_PAGINA_GRUPOS))
  const paginaGrupos = Math.min(pagina, totalPaginasGrupos - 1)
  const gruposPagina = grupos.slice(
    paginaGrupos * POR_PAGINA_GRUPOS,
    paginaGrupos * POR_PAGINA_GRUPOS + POR_PAGINA_GRUPOS,
  )

  // OT del período elegido en el modal de export (por fecha de entrega).
  // A diferencia de la toolbar, el export NO respeta búsqueda/tipo/estado:
  // exporta todo lo asignado en el rango (poder + historial).
  const rangoExportValido = Boolean(
    exportDesde && exportHasta && exportDesde <= exportHasta,
  )
  const itemsDelPeriodo = useMemo(() => {
    if (!rangoExportValido) return []
    const inicio = new Date(`${exportDesde}T00:00:00`)
    const fin = new Date(`${exportHasta}T23:59:59.999`)
    return (items ?? []).filter((d) => {
      const ancla = anclaDe(d)
      if (!ancla) return false
      const f = new Date(`${ancla}T12:00:00`)
      return !Number.isNaN(f.getTime()) && f >= inicio && f <= fin
    })
  }, [items, exportDesde, exportHasta, rangoExportValido])

  function abrirExport() {
    const { desde, hasta } = periodoPorDefecto()
    setExportDesde(desde)
    setExportHasta(hasta)
    setExportError('')
    setExportModalAbierto(true)
  }

  async function exportarXlsx() {
    setExportError('')
    if (!rangoExportValido) {
      setExportError(
        'Período inválido: la fecha "Desde" debe ser anterior o igual a la "Hasta".',
      )
      return
    }
    if (itemsDelPeriodo.length === 0) {
      setExportError('No hay OT para exportar en el período seleccionado.')
      return
    }
    try {
      const wb = await crearLibro()
      const h = crearHoja(wb, 'Mis OT', COLUMNAS_EXPORT)
      encabezadoReporte(h, {
        empresa: 'SIGOT',
        detalle: 'Gestión de Órdenes de Trabajo',
        titulo: 'Mis órdenes de trabajo',
        periodo: `${exportDesde.slice(8)}/${exportDesde.slice(5, 7)}/${exportDesde.slice(0, 4)} al ${exportHasta.slice(8)}/${exportHasta.slice(5, 7)}/${exportHasta.slice(0, 4)}`,
      })
      filaEncabezados(h)

      // Una sección por entrega (mismo agrupado que la vista): banda con la
      // fecha de entrega, sus OT y una fila de totales por entrega.
      const secciones = new Map<
        string,
        { nombre: string; titulo: string; valores: ValorCelda[][] }
      >()
      for (const d of itemsDelPeriodo) {
        const id = d.entrega?.id
        const clave = id != null ? `entrega-${id}` : 'sin-entrega'
        let sec = secciones.get(clave)
        if (!sec) {
          const nombre = id != null ? `Entrega #${id}` : 'Sin entrega'
          const fecha = fechaHora(d.entrega?.fechaEntrega)
          sec = { nombre, titulo: `${nombre}${fecha ? ` · ${fecha}` : ''}`, valores: [] }
          secciones.set(clave, sec)
        }
        const ot = d.ordenTrabajo
        sec.valores.push([
          ot?.numeroOT ?? null,
          ot?.tipoOT?.nombre || '',
          ot?.categoria?.nombre || '',
          ot?.apellidosNombre || '',
          ot?.descripcion || '',
          ot?.estado?.nombre || '',
          ot?.ubicacion || '',
          nombreDe(d.tecnico) || '',
          fechaDe(d.entrega?.fechaEntrega),
          nombreDe(d.entrega?.entregadoPor) || '',
          d.entrega?.observacion || '',
          fechaDe(d.fechaDevolucion),
          nombreDe(d.recibidoPor) || '',
          d.fechaDevolucion && !d.recibidoPor ? 'Sí' : 'No',
          categoriaDe(d) === 'poder' ? 'En mi poder' : 'Historial',
        ])
      }

      let total = 0
      for (const sec of secciones.values()) {
        bandaSeccion(h, `${sec.titulo} · ${sec.valores.length} OT`)
        sec.valores.forEach((valores, k) => filaDatos(h, valores, k))
        filaTotales(h, `Total ${sec.nombre}: ${sec.valores.length} OT`)
        total += sec.valores.length
      }
      filaTotales(h, `TOTAL GENERAL: ${total} OT`, false)
      cerrarHoja(h)
      await descargarExcel(wb, `mis-ordenes_${exportDesde}_a_${exportHasta}.xlsx`)
      setExportModalAbierto(false)
    } catch (err) {
      setExportError((err as Error).message || 'No se pudo generar el archivo')
    }
  }

  return (
    <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8 xl:px-10">
      <div className="w-full space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E4E8EE] bg-white px-5 py-4 shadow-[0_4px_18px_rgba(24,40,62,0.07)]">
          <div className="min-w-[240px]">
            <h1 className="text-2xl font-bold text-[#18283E]">Centro de trabajo</h1>
            <p className="mt-0.5 text-sm text-[#718096]">
              {esJefe
                ? 'Supervisa todas las entregas y los técnicos responsables'
                : 'Gestiona tus órdenes asignadas y controla tus actividades'}
            </p>
            <p className="mt-1.5 text-xs text-[#A0AEC0]">
              Bienvenido a tu espacio de operaciones
              {nombreTecnico ? `, ${nombreTecnico}` : ''}. Hoy es {hoyTexto}.
            </p>
          </div>
          <div data-indicadores className="flex flex-wrap items-center gap-y-3 divide-x divide-[#E4E8EE] max-md:divide-x-0">
            <Indicador
              id="TOTAL"
              icono={ClipboardList}
              valor={items?.length ?? 0}
              etiqueta="Órdenes asignadas"
              color="#3478C7"
            />
            <Indicador
              id="PODER"
              icono={PackageCheck}
              valor={conteo('poder')}
              etiqueta="Bajo responsabilidad"
              color="#27976B"
            />
            <Indicador
              id="SOLICITADAS"
              icono={Undo2}
              valor={devolucionesPendientes}
              etiqueta="Devoluciones por recibir"
              color="#D97706"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {items === null && !error && (
          <div className="rounded-xl border border-[#E4E8EE] bg-white p-8 text-center text-sm text-[#718096]">
            Cargando tus órdenes…
          </div>
        )}

        {items !== null && items.length === 0 && (
          <div className="rounded-xl border border-dashed border-[#CBD5E0] bg-white p-10 text-center">
            <ClipboardList size={40} strokeWidth={1.5} className="mx-auto text-[#A0AEC0]" />
            <p className="mt-3 text-sm font-medium text-[#55657A]">
              {esJefe
                ? 'No hay entregas registradas.'
                : 'No tienes órdenes de trabajo asignadas.'}
            </p>
          </div>
        )}

        {items !== null && items.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div data-categorias className="flex flex-wrap gap-1 rounded-lg bg-[#EDF1F6] p-1">
                {CATEGORIAS.map((c) => {
                  const activa = categoria === c.key
                  return (
                    <button
                      key={c.key}
                      type="button"
                      data-categoria={c.key}
                      aria-pressed={activa}
                      onClick={() => {
                        setCategoria(c.key)
                        setPagina(0)
                      }}
                      className={
                        activa
                          ? 'appearance-none rounded-md border-0 bg-white px-3.5 py-1.5 text-sm font-semibold text-[#18283E] shadow-sm'
                          : 'appearance-none rounded-md border-0 bg-transparent px-3.5 py-1.5 text-sm font-medium text-[#718096] hover:text-[#18283E]'
                      }
                    >
                      {esJefe && c.key === 'poder'
                        ? 'En poder de técnicos'
                        : c.nombre}{' '}
                      ({conteo(c.key)})
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E4E8EE] bg-white px-4 py-3 md:flex md:flex-wrap md:items-center">
              <div className="relative col-span-2 min-w-[170px] md:flex-1">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#A0AEC0]"
                  aria-hidden="true"
                />
                <input
                  data-buscador
                  type="search"
                  value={busqueda}
                  onChange={(e) => {
                    setBusqueda(e.target.value)
                    setPagina(0)
                  }}
                  placeholder="Buscar por Nº de OT"
                  className="w-full rounded-lg border border-[#E4E8EE] py-2 pl-9 pr-3 text-sm text-[#18283E] outline-none focus:border-[#3478C7] focus:ring-2 focus:ring-[#3478C7]/25"
                />
              </div>

              <select
                data-filtro-tipo
                value={tipoId}
                onChange={(e) => {
                  setTipoId(e.target.value)
                  setPagina(0)
                }}
                className="w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7] md:w-auto"
              >
                <option value="">Todos los tipos</option>
                {tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>

              <select
                data-filtro-estado
                value={estadoFiltro}
                onChange={(e) => {
                  setEstadoFiltro(e.target.value)
                  setPagina(0)
                }}
                className="w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7] md:w-auto"
              >
                <option value="">Todos los estados</option>
                {ESTADOS_OT.map((e) => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </select>

              {esJefe && tecnicosBandeja.length > 1 && (
                <select
                  data-filtro-tecnico
                  value={tecnicoFiltro}
                  onChange={(e) => {
                    setTecnicoFiltro(e.target.value)
                    setPagina(0)
                  }}
                  className="w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7] md:w-auto"
                >
                  <option value="">Todos los técnicos</option>
                  {tecnicosBandeja.map((t) => (
                    <option key={t.id} value={String(t.id)}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              )}

              <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[#718096] md:flex-row md:items-center md:gap-1.5">
                Desde
                <input
                  data-filtro-desde
                  type="date"
                  value={desde}
                  onChange={(e) => {
                    setDesde(e.target.value)
                    setPagina(0)
                  }}
                  className="w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2 py-1.5 text-xs text-[#18283E] outline-none focus:border-[#3478C7] md:w-auto"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[#718096] md:flex-row md:items-center md:gap-1.5">
                Hasta
                <input
                  data-filtro-hasta
                  type="date"
                  value={hasta}
                  onChange={(e) => {
                    setHasta(e.target.value)
                    setPagina(0)
                  }}
                  className="w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2 py-1.5 text-xs text-[#18283E] outline-none focus:border-[#3478C7] md:w-auto"
                />
              </label>

              <select
                data-orden
                value={orden}
                onChange={(e) => {
                  setOrden(e.target.value)
                  setPagina(0)
                }}
                className="col-span-2 w-full min-w-0 rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7] md:col-span-1 md:w-auto"
              >
                <option value="reciente">Más reciente</option>
                <option value="antiguo">Más antigua</option>
                <option value="num-asc">Nº de OT ↑</option>
                <option value="num-desc">Nº de OT ↓</option>
                <option value="tiempo">Mayor tiempo transcurrido</option>
              </select>

              <div className="col-span-2 flex items-center justify-between gap-2 md:col-span-1 md:ml-auto">
                <div className="flex overflow-hidden rounded-lg border border-[#E4E8EE]">
                  <button
                    type="button"
                    data-vista="lista"
                    aria-pressed={vista === 'lista'}
                    onClick={() => setVista('lista')}
                    className={`flex appearance-none items-center gap-1.5 border-0 px-2.5 py-2 text-xs font-semibold ${
                      vista === 'lista'
                        ? 'bg-[#18283E] text-white'
                        : 'bg-white text-[#718096] hover:bg-[#EDF4FC]'
                    }`}
                  >
                    <List size={14} aria-hidden="true" />
                    Lista
                  </button>
                  <button
                    type="button"
                    data-vista="fichas"
                    aria-pressed={vista === 'fichas'}
                    onClick={() => setVista('fichas')}
                    className={`flex appearance-none items-center gap-1.5 border-0 px-2.5 py-2 text-xs font-semibold ${
                      vista === 'fichas'
                        ? 'bg-[#18283E] text-white'
                        : 'bg-white text-[#718096] hover:bg-[#EDF4FC]'
                    }`}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    Fichas
                  </button>
                </div>

                <button
                  type="button"
                  data-exportar
                  onClick={abrirExport}
                  title="Exportar tus OT del período a Excel (.xlsx)"
                  className="flex appearance-none items-center gap-1.5 rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-xs font-semibold text-[#18283E] hover:bg-[#EDF4FC]"
                >
                  <Download size={14} aria-hidden="true" />
                  Exportar
                </button>

                <span data-resultados className="text-xs font-medium text-[#718096]">
                  {visibles.length} resultado{visibles.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            {grupos.length > 0 && (
              <div className="flex justify-end px-1">
                <PaginacionPanel
                  page={paginaGrupos}
                  size={POR_PAGINA_GRUPOS}
                  total={grupos.length}
                  setPage={setPagina}
                />
              </div>
            )}

            {vaciaCategoria && (
              <div
                data-lista-vacia
                className="rounded-xl border border-dashed border-[#CBD5E0] bg-white p-8 text-center text-sm text-[#718096]"
              >
                Sin órdenes en esta categoría.
              </div>
            )}

            {vaciaFiltrada && (
              <div
                data-lista-vacia
                className="rounded-xl border border-dashed border-[#CBD5E0] bg-white p-8 text-center text-sm text-[#718096]"
              >
                {hayFiltros
                  ? 'Sin resultados con los filtros actuales.'
                  : 'Sin órdenes en esta categoría.'}
              </div>
            )}

            {visibles.length > 0 && vista === 'lista' && (
              <div className="overflow-hidden rounded-xl border border-[#E4E8EE] bg-white">
                {gruposPagina.map((g) => {
                  const oculto = !expandidos.has(g.clave)
                  return (
                    <div key={g.clave}>
                      <EncabezadoGrupo
                        titulo={g.titulo}
                        cantidad={g.items.length}
                        variante="lista"
                        colapsado={oculto}
                        onAlternar={() => alternarGrupo(g.clave)}
                      />
                      {!oculto &&
                        g.items.map((d, i) => {
                          const ot = d.ordenTrabajo
                          const estado = estadoDe(d)
                          const num = ot?.numeroOT ?? 0
                          const col = coloresDe(estado)
                          return (
                            <button
                              key={d.id}
                              type="button"
                              data-expediente={num}
                              data-estado={estado}
                              onClick={() => setSeleccion(d)}
                              className={`flex w-full appearance-none flex-wrap items-center gap-x-4 gap-y-2 border-x-0 border-t-0 bg-white px-4 py-3 text-left transition hover:bg-[#F0F5FB] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#3478C7]/40 ${
                                i < g.items.length - 1 ? 'border-b border-solid border-[#EEF1F5]' : 'border-b-0'
                              }`}
                            >
                              <div className="w-[110px] shrink-0">
                                <div className="text-base font-bold leading-tight text-[#18283E]">
                                  #{num}
                                </div>
                                <div className="text-[11px] text-[#718096]">
                                  {ot?.tipoOT?.nombre || 'Sin tipo'}
                                </div>
                              </div>
                              <BadgeEstado estado={estado} />
                              <div className="flex min-w-[130px] flex-1 items-center truncate text-xs text-[#55657A]">
                                <ChipUbicacion ubicacion={ot?.ubicacion} tecnico={d.tecnico} />
                              </div>
                              {esJefe && (
                                <div className="flex min-w-0 max-w-[190px] items-center">
                                  <ChipTecnico nombre={nombreDe(d.tecnico)} />
                                </div>
                              )}
                              <div
                                className="min-w-[140px] max-w-[260px] flex-1 truncate text-xs text-[#55657A]"
                                title={ot?.apellidosNombre || ''}
                              >
                                <span className="font-medium text-[#718096]">Cliente: </span>
                                {ot?.apellidosNombre || '—'}
                              </div>
                              <div className="text-right text-[11px] leading-relaxed text-[#718096]">
                                Entrega:{' '}
                                <span className="font-medium text-[#55657A]">
                                  {fechaCorta(d.entrega?.fechaEntrega) || '—'}
                                </span>
                              </div>
                              <div className="flex w-[110px] shrink-0 items-center justify-end gap-2 text-xs font-medium text-[#718096]">
                                <PuntoAtencion visible={alertasOt.has(ot?.id ?? -1)} />
                                {tiempoDesde(d.entrega?.fechaEntrega) || '—'}
                              </div>
                              <span
                                className="hidden h-8 w-1 shrink-0 rounded-full sm:block"
                                style={{ backgroundColor: col.borde }}
                                aria-hidden="true"
                              />
                            </button>
                          )
                        })}
                    </div>
                  )
                })}
              </div>
            )}

            {visibles.length > 0 && vista === 'fichas' && (
              <div className="space-y-4">
                {gruposPagina.map((g) => {
                  const oculto = !expandidos.has(g.clave)
                  return (
                    <div key={g.clave} className="space-y-2.5">
                      <EncabezadoGrupo
                        titulo={g.titulo}
                        cantidad={g.items.length}
                        variante="fichas"
                        colapsado={oculto}
                        onAlternar={() => alternarGrupo(g.clave)}
                      />
                      {!oculto && (
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                          {g.items.map((d) => {
                            const ot = d.ordenTrabajo
                            const estado = estadoDe(d)
                            const num = ot?.numeroOT ?? 0
                            const col = coloresDe(estado)
                            return (
                              <button
                                key={d.id}
                                type="button"
                                data-expediente={num}
                                data-estado={estado}
                                onClick={() => setSeleccion(d)}
                                className="rounded-xl border border-solid border-[#E4E8EE] bg-white p-4 text-left transition hover:border-[#3478C7]/50 hover:shadow-[0_4px_14px_rgba(24,40,62,0.08)] focus:outline-none focus:ring-2 focus:ring-[#3478C7]/40"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="text-lg font-bold leading-tight text-[#18283E]">
                                      #{num}
                                    </div>
                                    <div className="text-xs text-[#718096]">
                                      {ot?.tipoOT?.nombre || 'Sin tipo'}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <PuntoAtencion visible={alertasOt.has(ot?.id ?? -1)} />
                                    <BadgeEstado estado={estado} />
                                  </div>
                                </div>
                                <div
                                  className="my-3 h-1 w-full rounded-full"
                                  style={{ backgroundColor: col.borde }}
                                  aria-hidden="true"
                                />
                                <div className="space-y-1 text-xs text-[#55657A]">
                                  <div className="truncate font-medium text-[#18283E]">
                                    {ot?.apellidosNombre || 'Sin cliente registrado'}
                                  </div>
                                  <div className="truncate">
                                    <ChipUbicacion
                                      ubicacion={ot?.ubicacion}
                                      tecnico={d.tecnico}
                                    />
                                  </div>
                                  {esJefe && (
                                    <div>
                                      <ChipTecnico nombre={nombreDe(d.tecnico)} />
                                    </div>
                                  )}
                                  <div>
                                    Entrega:{' '}
                                    <span className="font-medium">
                                      {fechaCorta(d.entrega?.fechaEntrega) || '—'}
                                    </span>
                                  </div>
                                  <div className="pt-1 text-[#718096]">
                                    {tiempoDesde(d.entrega?.fechaEntrega) || '—'}
                                  </div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {seleccion && (
        <Expediente
          detalle={seleccion}
          onCerrar={() => setSeleccion(null)}
          onSolicitar={() => setFormDevolucion(true)}
        />
      )}

      {seleccion && formDevolucion && (
        <FormDevolucion
          detalle={seleccion}
          onCancelar={() => setFormDevolucion(false)}
          onConfirmado={confirmarDevolucion}
        />
      )}

      {exportModalAbierto && (
        <Modal
          titulo="Exportar mis OT a Excel"
          onCerrar={() => setExportModalAbierto(false)}
          ancho={560}
        >
          <div className="space-y-4">
            <p className="text-sm text-[#718096]">
              Seleccione el período a exportar (por fecha de entrega). El archivo
              incluye todas tus OT asignadas en el período, en formato .xlsx.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-[#E4E8EE] p-3">
                <label
                  htmlFor="export-desde"
                  className="text-xs font-bold uppercase tracking-wide text-[#718096]"
                >
                  Desde
                </label>
                <input
                  id="export-desde"
                  type="date"
                  value={exportDesde}
                  onChange={(e) => {
                    setExportDesde(e.target.value)
                    setExportError('')
                  }}
                  className="mt-1.5 w-full rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7]"
                />
              </div>
              <div className="rounded-lg border border-[#E4E8EE] p-3">
                <label
                  htmlFor="export-hasta"
                  className="text-xs font-bold uppercase tracking-wide text-[#718096]"
                >
                  Hasta
                </label>
                <input
                  id="export-hasta"
                  type="date"
                  value={exportHasta}
                  onChange={(e) => {
                    setExportHasta(e.target.value)
                    setExportError('')
                  }}
                  className="mt-1.5 w-full rounded-lg border border-[#E4E8EE] bg-white px-2.5 py-2 text-sm text-[#18283E] outline-none focus:border-[#3478C7]"
                />
              </div>
            </div>

            <div className="text-sm text-[#718096]">
              {!rangoExportValido
                ? 'Período inválido: "Desde" debe ser anterior o igual a "Hasta".'
                : itemsDelPeriodo.length === 0
                  ? 'No hay OT en el período seleccionado.'
                  : `${itemsDelPeriodo.length} OT se exportarán`}
            </div>

            {exportError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {exportError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                data-exportar-confirmar
                onClick={exportarXlsx}
                disabled={!rangoExportValido || itemsDelPeriodo.length === 0}
                className="btn inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download size={15} aria-hidden="true" />
                Exportar .xlsx
              </button>
              <button
                type="button"
                className="btn btn-secundario"
                onClick={() => setExportModalAbierto(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  )
}
