import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { construirLibroExcel, sanitizarTextoExcel } from './excel'

describe('sanitizarTextoExcel', () => {
  it('antepone apóstrofe si el texto empieza con =, +, - o @', () => {
    expect(sanitizarTextoExcel('=1+2')).toBe("'=1+2")
    expect(sanitizarTextoExcel('+A1')).toBe("'+A1")
    expect(sanitizarTextoExcel('-100')).toBe("'-100")
    expect(sanitizarTextoExcel('@SUM')).toBe("'@SUM")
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
              concepto: '=SUM(A1:A2)',
              fecha: new Date(Date.UTC(2026, 9, 20)),
              monto: -4500,
              margen: -0.1,
              unidades: null,
            },
            {
              concepto: 'Sin costo',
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

    // Título y subtítulo
    expect(ws!.getRow(1).getCell(1).value).toBe('Reporte de prueba')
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
    expect(headerCell.border?.top).toMatchObject({
      style: 'thin',
      color: { argb: 'FFE2DCD0' },
    })

    // Encabezado congelado y autofiltro
    expect(ws!.views[0]).toMatchObject({ state: 'frozen', ySplit: 4 })
    expect(ws!.autoFilter).toBeDefined()

    // Fila 5 (índice 0): fecha real, moneda, porcentaje
    const row1 = ws!.getRow(5)
    expect(row1.getCell(1).value).toBe('Venta normal')
    expect(row1.getCell(1).font?.color?.argb).toBe('FF1B1A17')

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

    // Fila 6 (índice 1, alternada): fórmula sanitizada, negativo en #8C2F23, null vacío
    const row2 = ws!.getRow(6)
    expect(row2.getCell(1).value).toBe("'=SUM(A1:A2)")
    expect(row2.getCell(1).fill).toMatchObject({
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFBF8F3' },
    })
    expect(row2.getCell(3).value).toBe(-4500)
    expect(row2.getCell(3).font?.color?.argb).toBe('FF8C2F23')
    expect(row2.getCell(4).value).toBe(-0.1)
    expect(row2.getCell(4).font?.color?.argb).toBe('FF8C2F23')
    expect(row2.getCell(5).value).toBeNull()

    // Fila 7 (índice 2): "Sin permiso" como texto y undefined como vacío
    const row3 = ws!.getRow(7)
    expect(row3.getCell(2).value).toBeNull()
    expect(row3.getCell(3).value).toBe('Sin permiso')
    expect(row3.getCell(4).value).toBeNull()
  })
})
