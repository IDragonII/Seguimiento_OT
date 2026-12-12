/**
 * Diseño de Excel para los exports del panel.
 *
 * Porta del diseño visual de `analizar_ot.py` (bandas de encabezado, bandas de
 * sección, fila de encabezados, zebra y bordes) usando exceljs: la `xlsx`
 * (SheetJS CE) no soporta estilos de celda (bordes/fuentes/colores son
 * feature Pro), por eso este módulo vive aparte y solo se usa al exportar —
 * la importación de Excel sigue con `xlsx`.
 *
 * Alcance (decisión del usuario): SOLO estilo de tabla — sin hoja Resumen,
 * sin firmas en el pie y sin configuración de impresión.
 */
import type { CellValue, Workbook, Worksheet } from 'exceljs'

/** Paleta del reporte original (valores ARGB, con opacidad FF). */
export const AZUL_OSCURO = 'FF1F3864'
export const AZUL = 'FF2F5597'
export const AZUL_CLARO = 'FFD9E1F2'
export const GRIS_CLARO = 'FFEDEDED'
export const ZEBRA = 'FFF5F8FC'
export const GRIS_TEXTO = 'FF595959'
export const BLANCO = 'FFFFFFFF'

export const FUENTE = 'Calibri'
const COLOR_BORDE = 'FFBFBFBF'
/** Ancho máximo de columna (caracteres); lo que no cabe se ajusta en varias líneas. */
export const ANCHO_MAX = 48

const bordeFino = { style: 'thin' as const, color: { argb: COLOR_BORDE } }
const BORDE_CELDA = {
  left: bordeFino,
  right: bordeFino,
  top: bordeFino,
  bottom: bordeFino,
}

/** Tipo de celda: define alineación, formato numérico y ajuste de línea. */
export type TipoCelda = 'fecha' | 'numero' | 'centro' | 'texto'

export interface ColumnaExport {
  nombre: string
  /** Por defecto 'texto' (izquierda, con ajuste de línea). */
  tipo?: TipoCelda
  /** Ancho base (piso); el contenido real puede agrandarlo hasta ANCHO_MAX. */
  ancho: number
}

/** Valor de celda soportado por este módulo. */
export type ValorCelda = string | number | Date | null

/** Estado mutatorio de una hoja mientras se va escribiendo. */
export interface HojaExport {
  ws: Worksheet
  columnas: ColumnaExport[]
  ncols: number
  /** Siguiente fila libre. */
  fila: number
  /** Longitud máxima medida por columna (para el ancho final). */
  medidos: number[]
}

/** Crea la hoja sin cuadrícula (igual que el reporte original). */
export function crearHoja(wb: Workbook, nombre: string, columnas: ColumnaExport[]): HojaExport {
  const ws = wb.addWorksheet(nombre, { views: [{ showGridLines: false }] })
  return {
    ws,
    columnas,
    ncols: columnas.length,
    fila: 1,
    medidos: columnas.map((c) => c.nombre.length),
  }
}

interface OpcionesBanda {
  fondo: string
  size?: number
  bold?: boolean
  alto?: number
  color?: string
}

/**
 * Banda de color a todo lo ancho: rellena todas las columnas, escribe el
 * texto en la primera (desborda sobre las demás, como en el original) y
 * avanza la fila.
 */
function banda(h: HojaExport, texto: string, op: OpcionesBanda): void {
  const fila = h.fila
  for (let j = 1; j <= h.ncols; j++) {
    h.ws.getCell(fila, j).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: op.fondo },
    }
  }
  const c = h.ws.getCell(fila, 1)
  c.value = texto
  c.font = {
    name: FUENTE,
    bold: op.bold ?? true,
    size: op.size ?? 11,
    color: { argb: op.color ?? BLANCO },
  }
  c.alignment = { vertical: 'middle' }
  if (op.alto) h.ws.getRow(fila).height = op.alto
  h.fila++
}

/** Encabezado del reporte: 3 bandas + filas de metadatos (Período / Generado). */
export interface EncabezadoReporte {
  /** Banda 1 (15 pt). */
  empresa: string
  /** Banda 2 (10 pt, sin negrita). */
  detalle: string
  /** Banda 3 (13 pt, se escribe en mayúsculas). */
  titulo: string
  /** Ej.: "01/12/2026 al 31/12/2026". */
  periodo?: string
}

function fechaHoraCorta(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  )
}

export function encabezadoReporte(h: HojaExport, op: EncabezadoReporte): void {
  banda(h, op.empresa, { fondo: AZUL_OSCURO, size: 15, alto: 26 })
  banda(h, op.detalle, { fondo: AZUL_OSCURO, size: 10, bold: false })
  banda(h, op.titulo.toUpperCase(), { fondo: AZUL, size: 13, alto: 22 })
  const metadatos: [string, string][] = []
  if (op.periodo) metadatos.push(['Período:', op.periodo])
  metadatos.push(['Generado:', fechaHoraCorta(new Date())])
  for (const [etiqueta, valor] of metadatos) {
    const fila = h.fila
    const a = h.ws.getCell(fila, 1)
    a.value = etiqueta
    a.font = { name: FUENTE, bold: true, size: 10, color: { argb: GRIS_TEXTO } }
    const valorCol = Math.min(3, h.ncols)
    const c = h.ws.getCell(fila, valorCol)
    c.value = valor
    c.font = { name: FUENTE, size: 10, color: { argb: GRIS_TEXTO } }
    h.fila++
  }
  h.fila++ // fila en blanco antes de la tabla
}

/** Banda de sección (azul, 12 pt): "Entrega #5 · 12 dic 2026, 09:30 · 4 OT". */
export function bandaSeccion(h: HojaExport, texto: string): void {
  banda(h, texto, { fondo: AZUL, size: 12, alto: 20 })
}

/** Fila única de encabezados de columna (se dibuja una sola vez por hoja). */
export function filaEncabezados(h: HojaExport): void {
  const fila = h.fila
  h.columnas.forEach((col, i) => {
    const c = h.ws.getCell(fila, i + 1)
    c.value = col.nombre
    c.font = { name: FUENTE, bold: true, size: 10, color: { argb: AZUL_OSCURO } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_CLARO } }
    c.border = BORDE_CELDA
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    h.medidos[i] = Math.max(h.medidos[i], col.nombre.length)
  })
  h.ws.getRow(fila).height = 20
  h.fila++
}

/** Ancho final efectivo de una columna (piso del diseño + contenido + 4). */
function anchoEfectivo(h: HojaExport, i: number): number {
  const col = h.columnas[i]
  return Math.min(Math.max(col.ancho, h.medidos[i] + 4), ANCHO_MAX)
}

/**
 * Número de líneas que ocupa el texto al ajustarlo a `ancho` caracteres
 * (equivalente prudente a textwrap.wrap del diseño original).
 */
function lineasDe(texto: string, ancho: number): number {
  let lineas = 1
  let usado = 0
  for (const palabra of texto.split(/\s+/)) {
    if (!palabra) continue
    if (usado > 0 && usado + 1 + palabra.length <= ancho) {
      usado += 1 + palabra.length
      continue
    }
    if (usado > 0) {
      lineas++
      usado = 0
    }
    let resto = palabra
    while (resto.length > ancho) {
      lineas++
      resto = resto.slice(ancho)
    }
    usado = resto.length
  }
  return lineas
}

/**
 * Fila de datos: Calibri 10, bordes finos, zebra en `indiceZebra % 2`
 * (el contador se reinicia en cada sección, como en el original) y alto de
 * fila dinámico para los textos que ocupan varias líneas.
 */
export function filaDatos(
  h: HojaExport,
  valores: ValorCelda[],
  indiceZebra: number,
): void {
  const fila = h.fila
  const zebra = indiceZebra % 2 === 1
  let lineas = 1
  h.columnas.forEach((col, i) => {
    const tipo = col.tipo ?? 'texto'
    const c = h.ws.getCell(fila, i + 1)
    let v: ValorCelda = valores[i] ?? null
    if (v instanceof Date && Number.isNaN(v.getTime())) v = null
    c.value = v
    c.font = { name: FUENTE, size: 10 }
    c.border = BORDE_CELDA
    if (zebra) {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } }
    }
    const texto = v === null ? '' : String(v)
    if (tipo === 'fecha') {
      c.numFmt = 'dd/mm/yyyy hh:mm'
      c.alignment = { horizontal: 'center', vertical: 'middle' }
      h.medidos[i] = Math.max(h.medidos[i], v ? 16 : 0)
    } else if (tipo === 'numero') {
      c.numFmt = '#,##0.00'
      c.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 }
      h.medidos[i] = Math.max(h.medidos[i], texto.length + 3)
    } else if (tipo === 'centro') {
      c.alignment = { horizontal: 'center', vertical: 'middle' }
      h.medidos[i] = Math.max(h.medidos[i], texto.length)
    } else {
      c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: true }
      h.medidos[i] = Math.max(h.medidos[i], texto.length)
      if (texto) {
        const chars = Math.max(8, anchoEfectivo(h, i) - 1)
        lineas = Math.max(lineas, lineasDe(texto, chars))
      }
    }
  })
  if (lineas > 1) h.ws.getRow(fila).height = 13 * lineas + 3
  h.fila++
}

/**
 * Fila de totales de la sección: fondo gris, borde superior medium azul
 * oscuro y texto en negrita. Deja una fila en blanco después (como el
 * original), salvo con `espacioTras = false` (p. ej. el total general final).
 */
export function filaTotales(h: HojaExport, etiqueta: string, espacioTras = true): void {
  const fila = h.fila
  for (let j = 1; j <= h.ncols; j++) {
    const c = h.ws.getCell(fila, j)
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS_CLARO } }
    c.border = {
      top: { style: 'medium', color: { argb: AZUL_OSCURO } },
      bottom: bordeFino,
    }
    c.font = { name: FUENTE, bold: true, size: 10 }
  }
  h.ws.getCell(fila, 1).value = etiqueta
  h.fila += espacioTras ? 2 : 1
}

/**
 * Aplica los anchos medidos a las columnas (tope 48, col A mín. 8).
 * Nota: exceljs trata width === 9 como "ancho por defecto" y NO lo escribe
 * (DEFAULT_COLUMN_WIDTH), así que un 9 exacto se sube a 9.5 para que el
 * ancho quede realmente personalizado.
 */
export function cerrarHoja(h: HojaExport): void {
  h.columnas.forEach((_col, i) => {
    const ancho = anchoEfectivo(h, i)
    h.ws.getColumn(i + 1).width = ancho === 9 ? 9.5 : ancho
  })
  const colA = h.ws.getColumn(1)
  colA.width = Math.max(colA.width ?? 0, 8)
}

/** Libro nuevo (exceljs se carga bajo demanda para no inflar el bundle). */
export async function crearLibro(): Promise<Workbook> {
  const ExcelJS = await import('exceljs')
  return new ExcelJS.Workbook()
}

/** Descarga el libro como .xlsx (patrón navegador de exceljs: writeBuffer). */
export async function descargarExcel(wb: Workbook, nombreArchivo: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreArchivo
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Valor de celda para una fecha ISO (devuelve null si no es válida). */
export function fechaDe(iso?: string | null): Date | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export type { CellValue }
