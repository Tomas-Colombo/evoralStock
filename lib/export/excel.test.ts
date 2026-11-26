import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { construirLibroExcel, sanitizarTextoExcel } from './excel'

describe('sanitizarTextoExcel', () => {
  it('conserva textos con =, +, - o @ sin anteponer apóstrofe y convierte nulos en vacío', () => {
    expect(sanitizarTextoExcel('=SUMA(A1)')).toBe('=SUMA(A1)')
    expect(sanitizarTextoExcel('+5491112345678')).toBe('+5491112345678')
    expect(sanitizarTextoExcel('-100')).toBe('-100')
    expect(sanitizarTextoExcel('@SUM')).toBe('@SUM')
    expect(sanitizarTextoExcel('Normal')).toBe('Normal')
    expect(sanitizarTextoExcel(null)).toBe('')
    expect(sanitizarTextoExcel(undefined)).toBe('')
  })
})

describe('construirLibroExcel', () => {
  it('genera un libro .xlsx válido con piel, formatos, fechas reales, nulos, negativos y protección contra fórmulas', async () => {
    const buffer = await construirLibroExcel({
      titulo: 'Reporte de prueba',
      subtitulo: '2026-10-01 al 2026-10-31',
      hojas: [
        {
          nombre: 'Movimientos',
          columnas: [
            { clave: 'concepto', titulo: 'Concepto', tipo: 'texto' },
            { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
            { clave: 'monto', titulo: 'Monto', tipo: 'moneda' },
            { clave: 'margen', titulo: 'Margen', tipo: 'porcentaje' },
            { clave: 'unidades', titulo: 'Unidades', tipo: 'numero' },
          ],
          filas: [
            {
              concepto: 'Venta normal',
              fecha: '2026-10-15',
              monto: 15000,
              margen: 0.35,
              unidades: 3,
            },
            {
              concepto: '=SUMA(A1)',
              fecha: '2026-11-27T01:30:00Z',
              monto: -4500,
              margen: -0.1,
              unidades: null,
            },
            {
              concepto: '+5491112345678',
              fecha: null,
              monto: 'Sin permiso',
              margen: undefined,
              unidades: 1,
            },
          ],
        },
      ],
    })

    expect(buffer).toBeInstanceOf(ArrayBuffer)
    expect(buffer.byteLength).toBeGreaterThan(0)

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buffer)

    const ws = wb.getWorksheet('Movimientos')
    expect(ws).toBeDefined()

    // Título (color de marca) y subtítulo
    expect(ws!.getRow(1).getCell(1).value).toBe('Reporte de prueba')
    expect(ws!.getRow(1).getCell(1).font?.color?.argb).toBe('FF0F2229')
    expect(ws!.getRow(1).getCell(1).font?.size).toBe(16)
    expect(ws!.getRow(2).getCell(1).value).toBe('2026-10-01 al 2026-10-31')

    // Encabezado en fila 4 (1 título, 2 subtítulo, 3 separador, 4 encabezado)
    const headerRow = ws!.getRow(4)
    const headerCell = headerRow.getCell(1)
    expect(headerCell.value).toBe('Concepto')
    expect(headerCell.font?.bold).toBe(true)
    expect(headerCell.font?.name).toBe('Archivo')
    expect(headerCell.font?.color?.argb).toBe('FFF2EEE6')
    expect(headerCell.fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F2229' },
    })
    // Como las tablas de la app: línea de marca bajo el encabezado, sin verticales
    expect(headerCell.border?.bottom).toMatchObject({
      style: 'medium',
      color: { argb: 'FF0F2229' },
    })
    expect(headerCell.border?.left).toBeUndefined()

    // El ancho deja lugar al título en negrita más la flecha del autofiltro
    expect(ws!.getColumn(5).width).toBeGreaterThanOrEqual('Unidades'.length + 4)

    // Encabezado congelado, sin grilla y autofiltro
    expect(ws!.views[0]).toMatchObject({ state: 'frozen', ySplit: 4, showGridLines: false })
    expect(ws!.autoFilter).toBeDefined()

    // Fila 5 (índice 0): fecha real, moneda, porcentaje
    const row1 = ws!.getRow(5)
    expect(row1.getCell(1).value).toBe('Venta normal')
    expect(row1.getCell(1).font?.color?.argb).toBe('FF1B1A17')
    // Separador suave entre filas (--line), sin líneas verticales
    expect(row1.getCell(1).border?.bottom).toMatchObject({
      style: 'thin',
      color: { argb: 'FFECE6DB' },
    })
    expect(row1.getCell(1).border?.right).toBeUndefined()

    const fechaCell = row1.getCell(2)
    expect(fechaCell.value).toBeInstanceOf(Date)
    expect((fechaCell.value as Date).toISOString().slice(0, 10)).toBe('2026-10-15')
    expect(fechaCell.numFmt).toBe('dd/mm/yyyy')

    const montoCell = row1.getCell(3)
    expect(montoCell.value).toBe(15000)
    expect(montoCell.numFmt).toBe('"$" #,##0')

    const margenCell = row1.getCell(4)
    expect(margenCell.value).toBe(0.35)
    expect(margenCell.numFmt).toBe('0.0%')

    // Fila 6 (índice 1, alternada): texto "=SUMA(A1)" sin apóstrofe y como tipo texto,
    // timestamp UTC convertido a hora local AR (26/11/2026 22:30), negativo en #8C2F23, null vacío
    const row2 = ws!.getRow(6)
    expect(row2.getCell(1).value).toBe('=SUMA(A1)')
    expect(row2.getCell(1).type).toBe(ExcelJS.ValueType.String)
    expect(row2.getCell(1).formula).toBeUndefined()
    expect(row2.getCell(1).fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFBF8F3' },
    })
    const fechaTs = row2.getCell(2).value as Date
    expect(fechaTs).toBeInstanceOf(Date)
    expect(fechaTs.toISOString()).toBe('2026-11-26T22:30:00.000Z')
    expect(row2.getCell(3).value).toBe(-4500)
    expect(row2.getCell(3).font?.color?.argb).toBe('FF8C2F23')
    expect(row2.getCell(4).value).toBe(-0.1)
    expect(row2.getCell(4).font?.color?.argb).toBe('FF8C2F23')
    expect(row2.getCell(5).value).toBeNull()

    // Fila 7 (índice 2): "+5491112345678" idéntico como texto, "Sin permiso" como texto y undefined vacío
    const row3 = ws!.getRow(7)
    expect(row3.getCell(1).value).toBe('+5491112345678')
    expect(row3.getCell(1).type).toBe(ExcelJS.ValueType.String)
    expect(row3.getCell(1).formula).toBeUndefined()
    expect(row3.getCell(2).value).toBeNull()
    expect(row3.getCell(3).value).toBe('Sin permiso')
    // Un texto en columna numérica queda alineado con los números y atenuado
    expect(row3.getCell(3).alignment?.horizontal).toBe('right')
    expect(row3.getCell(3).font?.italic).toBe(true)
    expect(row3.getCell(4).value).toBeNull()
    // La última fila cierra la tabla con la línea de la marca
    expect(row3.getCell(1).border?.bottom).toMatchObject({
      style: 'medium',
      color: { argb: 'FF0F2229' },
    })

    // Pie con el sello de exportación, una fila libre debajo de la tabla
    expect(String(ws!.getRow(9).getCell(1).value)).toMatch(/^Exportado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
  })
})
