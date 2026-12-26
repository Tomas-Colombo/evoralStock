import type ExcelJS from 'exceljs'
import { ZONA_HORARIA } from '@/lib/utils/hoy'

export type TipoColumnaExcel = 'texto' | 'numero' | 'decimal' | 'moneda' | 'porcentaje' | 'fecha'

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
const COLOR_MARCA = 'FF0F2229' // --block
const COLOR_ENCABEZADO_FONDO = COLOR_MARCA
const COLOR_ENCABEZADO_TEXTO = 'FFF2EEE6' // --block-ink
const COLOR_FILA_ALTERNADA = 'FFFBF8F3' // --panel
const COLOR_LINEA = 'FFECE6DB' // --line
const COLOR_TEXTO = 'FF1B1A17' // --ink
const COLOR_NEGATIVO = 'FF8C2F23' // --alerta-ink
const COLOR_SUBTITULO = 'FF4E4A42' // --muted

const FUENTE_BASE = 'Archivo'

// Como en las tablas de la app: sin líneas verticales, solo un separador
// suave entre filas. La grilla completa era lo que lo hacía ver "planilla".
const BORDE_FILA: Partial<ExcelJS.Borders> = {
  bottom: { style: 'thin', color: { argb: COLOR_LINEA } },
}
const BORDE_ENCABEZADO: Partial<ExcelJS.Borders> = {
  bottom: { style: 'medium', color: { argb: COLOR_MARCA } },
}
const BORDE_CIERRE: Partial<ExcelJS.Borders> = {
  bottom: { style: 'medium', color: { argb: COLOR_MARCA } },
}

const esColumnaNumerica = (tipo: TipoColumnaExcel) =>
  tipo === 'numero' || tipo === 'decimal' || tipo === 'moneda' || tipo === 'porcentaje'

const FORMATO_SELLO = new Intl.DateTimeFormat('es-AR', {
  timeZone: ZONA_HORARIA,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const FORMATOS_POR_TIPO: Record<TipoColumnaExcel, string | undefined> = {
  texto: '@',
  numero: '#,##0',
  decimal: '#,##0.00',
  moneda: '"$" #,##0',
  porcentaje: '0.0%',
  fecha: 'dd/mm/yyyy',
}

/**
 * Convierte un valor a texto plano para celdas de tipo string.
 * En .xlsx (exceljs ValueType.String), los strings se serializan como texto
 * y nunca se evalúan como fórmula, por lo que no se antepone apóstrofe.
 */
export function sanitizarTextoExcel(valor: unknown): string {
  if (valor == null) return ''
  return String(valor)
}

function normalizarNombreHoja(nombre: string): string {
  // Excel prohíbe \ / ? * [ ] y limita el nombre de hoja a 31 caracteres
  const limpio = nombre.replace(/[\\/?*[\]]/g, ' ').trim()
  return (limpio || 'Datos').slice(0, 31)
}

function aFechaParedTenant(fecha: Date, zonaHoraria = ZONA_HORARIA): Date {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaHoraria,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha)

  const get = (tipo: Intl.DateTimeFormatPartTypes) =>
    Number(partes.find((p) => p.type === tipo)?.value ?? 0)

  return new Date(
    Date.UTC(
      get('year'),
      get('month') - 1,
      get('day'),
      get('hour'),
      get('minute'),
      get('second'),
      fecha.getUTCMilliseconds(),
    ),
  )
}

function parsearFechaExcel(valor: unknown): Date | string | null {
  if (valor == null || valor === '') return null
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : aFechaParedTenant(valor)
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
    return Number.isNaN(parsed.getTime()) ? sanitizarTextoExcel(valor) : aFechaParedTenant(parsed)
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

  // El título va en negrita y comparte la celda con la flecha del autofiltro:
  // medido como texto plano quedaba cortado ("Unidades vendid▾").
  let maxLen = Math.ceil(col.titulo.length * 1.15) + 4
  for (const fila of filas) {
    const raw = fila[col.clave]
    if (raw == null) continue
    let len = 0
    if (raw instanceof Date) {
      len = 12
    } else if (typeof raw === 'number') {
      len =
        col.tipo === 'moneda'
          ? String(Math.round(raw)).length + 5
          : col.tipo === 'decimal'
            ? String(Math.round(raw)).length + 4
            : String(raw).length + 2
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

  const sello = FORMATO_SELLO.format(new Date()).replace(',', '')

  for (const hoja of opciones.hojas) {
    const ws = workbook.addWorksheet(normalizarNombreHoja(hoja.nombre), {
      properties: { tabColor: { argb: COLOR_MARCA } },
    })
    const cantCols = Math.max(1, hoja.columnas.length)

    // Fila 1: Título, con el color de la marca y aire alrededor
    const rowTitulo = ws.getRow(1)
    rowTitulo.getCell(1).value = sanitizarTextoExcel(opciones.titulo)
    rowTitulo.getCell(1).font = {
      name: FUENTE_BASE,
      family: 2,
      size: 16,
      bold: true,
      color: { argb: COLOR_MARCA },
    }
    rowTitulo.getCell(1).alignment = { vertical: 'bottom', indent: 1 }
    rowTitulo.height = 32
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
      rowSubtitulo.getCell(1).alignment = { vertical: 'top', indent: 1 }
      rowSubtitulo.height = 20
      if (cantCols > 1) {
        ws.mergeCells(2, 1, 2, cantCols)
      }
      headerRowIndex = 4
    }
    // Separador fino entre el título y la tabla
    ws.getRow(headerRowIndex - 1).height = 8

    // Encabezado de tabla
    const headerRow = ws.getRow(headerRowIndex)
    headerRow.height = 28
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
      cell.border = BORDE_ENCABEZADO
      cell.alignment = {
        vertical: 'middle',
        horizontal: esColumnaNumerica(col.tipo) ? 'right' : 'left',
        // A la derecha el indent deja lugar a la flecha del autofiltro.
        indent: esColumnaNumerica(col.tipo) ? 2 : 1,
      }
    })

    // Filas de datos
    const ultimaFila = hoja.filas.length - 1
    hoja.filas.forEach((fila, rowIdx) => {
      const excelRow = ws.getRow(headerRowIndex + 1 + rowIdx)
      excelRow.height = 20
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

        // La última fila cierra la tabla con la línea de la marca.
        cell.border = rowIdx === ultimaFila ? BORDE_CIERRE : BORDE_FILA

        const formato = FORMATOS_POR_TIPO[col.tipo]
        if (formato && (esNumerico || col.tipo === 'fecha' || col.tipo === 'texto')) {
          cell.numFmt = formato
        }

        // "Sin permiso" o "Costo pendiente" en una columna numérica van a la
        // derecha igual que los números, para que la columna no quede rota.
        cell.alignment = {
          vertical: 'middle',
          horizontal: esColumnaNumerica(col.tipo) ? 'right' : 'left',
          indent: esColumnaNumerica(col.tipo) ? 2 : 1,
        }
        if (!esNumerico && esColumnaNumerica(col.tipo) && valor != null) {
          cell.font = { ...cell.font, italic: true, color: { argb: COLOR_SUBTITULO } }
        }
      })
    })

    // Pie: cuándo se exportó, para que una planilla impresa no se confunda
    // con una actual.
    const filaPie = headerRowIndex + hoja.filas.length + 2
    const celdaPie = ws.getRow(filaPie).getCell(1)
    celdaPie.value = `Exportado el ${sello}`
    celdaPie.font = {
      name: FUENTE_BASE,
      family: 2,
      size: 9,
      italic: true,
      color: { argb: COLOR_SUBTITULO },
    }
    celdaPie.alignment = { indent: 1 }
    if (cantCols > 1) {
      ws.mergeCells(filaPie, 1, filaPie, cantCols)
    }

    // Anchos, encabezado congelado, sin grilla y autofiltro
    hoja.columnas.forEach((col, idx) => {
      ws.getColumn(idx + 1).width = calcularAnchoColumna(col, hoja.filas)
    })

    ws.views = [{ state: 'frozen', ySplit: headerRowIndex, showGridLines: false }]

    if (hoja.columnas.length > 0) {
      ws.autoFilter = {
        from: { row: headerRowIndex, column: 1 },
        to: { row: headerRowIndex, column: hoja.columnas.length },
      }
    }

    // Al imprimir: entra a lo ancho de la hoja y repite el encabezado.
    ws.pageSetup = {
      orientation: hoja.columnas.length > 5 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${headerRowIndex}:${headerRowIndex}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  if (buffer instanceof ArrayBuffer) return buffer
  const u8 = new Uint8Array(buffer as ArrayBufferLike)
  const copia = new ArrayBuffer(u8.byteLength)
  new Uint8Array(copia).set(u8)
  return copia
}
