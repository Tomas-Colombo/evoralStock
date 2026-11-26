import type ExcelJS from 'exceljs'

export type TipoColumnaExcel = 'texto' | 'numero' | 'moneda' | 'porcentaje' | 'fecha'

export interface ColumnaExcel {
  clave: string
  titulo: string
  tipo: TipoColumnaExcel
  ancho?: number
}

export interface HojaExcel {
  nombre: string
  columnas: ColumnaExcel[]
  filas: Record<string, unknown>[]
}

export interface OpcionesLibroExcel {
  titulo: string
  subtitulo?: string
  hojas: HojaExcel[]
}

// Tokens del tema claro en app/globals.css
const COLOR_ENCABEZADO_FONDO = 'FF0F2229' // --block
const COLOR_ENCABEZADO_TEXTO = 'FFF2EEE6' // --block-ink
const COLOR_FILA_ALTERNADA = 'FFFBF8F3' // --panel
const COLOR_BORDE = 'FFE2DCD0' // --line-2
const COLOR_TEXTO = 'FF1B1A17' // --ink
const COLOR_NEGATIVO = 'FF8C2F23' // --alerta-ink
const COLOR_SUBTITULO = 'FF4E4A42' // --muted

const FUENTE_BASE = 'Archivo'

const BORDE_FINO: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLOR_BORDE } },
  left: { style: 'thin', color: { argb: COLOR_BORDE } },
  bottom: { style: 'thin', color: { argb: COLOR_BORDE } },
  right: { style: 'thin', color: { argb: COLOR_BORDE } },
}

const FORMATOS_POR_TIPO: Record<TipoColumnaExcel, string | undefined> = {
  texto: '@',
  numero: '#,##0',
  moneda: '"$" #,##0',
  porcentaje: '0.0%',
  fecha: 'dd/mm/yyyy',
}

/**
 * Sanitiza valores de texto para evitar inyección de fórmulas en Excel/Sheets.
 * Si el texto empieza con `=`, `+`, `-` o `@`, se le antepone un apóstrofe `'`.
 */
export function sanitizarTextoExcel(valor: unknown): string {
  if (valor == null) return ''
  const str = String(valor)
  if (/^[=+\-@]/.test(str)) {
    return `'${str}`
  }
  return str
}

function normalizarNombreHoja(nombre: string): string {
  // Excel prohíbe \ / ? * [ ] y limita el nombre de hoja a 31 caracteres
  const limpio = nombre.replace(/[\\/?*[\]]/g, ' ').trim()
  return (limpio || 'Datos').slice(0, 31)
}

function parsearFechaExcel(valor: unknown): Date | string | null {
  if (valor == null || valor === '') return null
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor
  }
  if (typeof valor === 'string') {
    const matchSoloFecha = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim())
    if (matchSoloFecha) {
      const anio = Number(matchSoloFecha[1])
      const mes = Number(matchSoloFecha[2]) - 1
      const dia = Number(matchSoloFecha[3])
      return new Date(Date.UTC(anio, mes, dia))
    }
    const parsed = new Date(valor)
    return Number.isNaN(parsed.getTime()) ? sanitizarTextoExcel(valor) : parsed
  }
  return sanitizarTextoExcel(valor)
}

function resolverValorCelda(
  valor: unknown,
  tipo: TipoColumnaExcel,
): { valor: ExcelJS.CellValue; esNumerico: boolean; esNegativo: boolean } {
  if (valor == null) {
    return { valor: null, esNumerico: false, esNegativo: false }
  }

  if (tipo === 'texto') {
    return { valor: sanitizarTextoExcel(valor), esNumerico: false, esNegativo: false }
  }

  if (tipo === 'fecha') {
    const fecha = parsearFechaExcel(valor)
    return { valor: fecha, esNumerico: false, esNegativo: false }
  }

  // numero | moneda | porcentaje
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return { valor, esNumerico: true, esNegativo: valor < 0 }
  }

  // Ej: "Sin permiso", "Costo pendiente", "Máximo alcanzado"
  return { valor: sanitizarTextoExcel(valor), esNumerico: false, esNegativo: false }
}

function calcularAnchoColumna(col: ColumnaExcel, filas: Record<string, unknown>[]): number {
  if (col.ancho != null) return col.ancho

  let maxLen = col.titulo.length
  for (const fila of filas) {
    const raw = fila[col.clave]
    if (raw == null) continue
    let len = 0
    if (raw instanceof Date) {
      len = 12
    } else if (typeof raw === 'number') {
      len = col.tipo === 'moneda' ? String(Math.round(raw)).length + 5 : String(raw).length + 2
    } else {
      len = String(raw).length
    }
    if (len > maxLen) maxLen = len
  }

  const minimo = col.tipo === 'moneda' ? 16 : col.tipo === 'fecha' ? 14 : 12
  return Math.min(45, Math.max(minimo, maxLen + 4))
}

export async function construirLibroExcel(opciones: OpcionesLibroExcel): Promise<ArrayBuffer> {
  const ExcelModule = await import('exceljs')
  const ExcelJSClass = ExcelModule.default ?? ExcelModule
  const workbook = new ExcelJSClass.Workbook()
  workbook.created = new Date()

  for (const hoja of opciones.hojas) {
    const ws = workbook.addWorksheet(normalizarNombreHoja(hoja.nombre))
    const cantCols = Math.max(1, hoja.columnas.length)

    // Fila 1: Título
    const rowTitulo = ws.getRow(1)
    rowTitulo.getCell(1).value = sanitizarTextoExcel(opciones.titulo)
    rowTitulo.getCell(1).font = {
      name: FUENTE_BASE,
      family: 2,
      size: 14,
      bold: true,
      color: { argb: COLOR_TEXTO },
    }
    rowTitulo.height = 24
    if (cantCols > 1) {
      ws.mergeCells(1, 1, 1, cantCols)
    }

    let headerRowIndex = 3
    if (opciones.subtitulo) {
      const rowSubtitulo = ws.getRow(2)
      rowSubtitulo.getCell(1).value = sanitizarTextoExcel(opciones.subtitulo)
      rowSubtitulo.getCell(1).font = {
        name: FUENTE_BASE,
        family: 2,
        size: 10,
        color: { argb: COLOR_SUBTITULO },
      }
      rowSubtitulo.height = 18
      if (cantCols > 1) {
        ws.mergeCells(2, 1, 2, cantCols)
      }
      headerRowIndex = 4
    }

    // Encabezado de tabla
    const headerRow = ws.getRow(headerRowIndex)
    headerRow.height = 22
    hoja.columnas.forEach((col, idx) => {
      const cell = headerRow.getCell(idx + 1)
      cell.value = sanitizarTextoExcel(col.titulo)
      cell.font = {
        name: FUENTE_BASE,
        family: 2,
        size: 10,
        bold: true,
        color: { argb: COLOR_ENCABEZADO_TEXTO },
      }
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COLOR_ENCABEZADO_FONDO },
      }
      cell.border = BORDE_FINO
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          col.tipo === 'numero' || col.tipo === 'moneda' || col.tipo === 'porcentaje'
            ? 'right'
            : 'left',
      }
    })

    // Filas de datos
    hoja.filas.forEach((fila, rowIdx) => {
      const excelRow = ws.getRow(headerRowIndex + 1 + rowIdx)
      const esAlternada = rowIdx % 2 === 1

      hoja.columnas.forEach((col, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1)
        const { valor, esNumerico, esNegativo } = resolverValorCelda(fila[col.clave], col.tipo)
        cell.value = valor

        cell.font = {
          name: FUENTE_BASE,
          family: 2,
          size: 10,
          color: { argb: esNegativo ? COLOR_NEGATIVO : COLOR_TEXTO },
        }

        if (esAlternada) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: COLOR_FILA_ALTERNADA },
          }
        }

        cell.border = BORDE_FINO

        const formato = FORMATOS_POR_TIPO[col.tipo]
        if (formato && (esNumerico || col.tipo === 'fecha' || col.tipo === 'texto')) {
          cell.numFmt = formato
        }

        cell.alignment = {
          vertical: 'middle',
          horizontal:
            esNumerico || col.tipo === 'numero' || col.tipo === 'moneda' || col.tipo === 'porcentaje'
              ? esNumerico
                ? 'right'
                : 'left'
              : 'left',
        }
      })
    })

    // Anchos, encabezado congelado y autofiltro
    hoja.columnas.forEach((col, idx) => {
      ws.getColumn(idx + 1).width = calcularAnchoColumna(col, hoja.filas)
    })

    ws.views = [{ state: 'frozen', ySplit: headerRowIndex }]

    if (hoja.columnas.length > 0) {
      ws.autoFilter = {
        from: { row: headerRowIndex, column: 1 },
        to: { row: headerRowIndex, column: hoja.columnas.length },
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  if (buffer instanceof ArrayBuffer) return buffer
  const u8 = new Uint8Array(buffer as ArrayBufferLike)
  const copia = new ArrayBuffer(u8.byteLength)
  new Uint8Array(copia).set(u8)
  return copia
}
