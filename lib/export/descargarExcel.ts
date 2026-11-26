const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function descargarExcel(nombreArchivo: string, libro: ArrayBuffer): void {
  const nombreFinal = nombreArchivo.endsWith('.xlsx') ? nombreArchivo : `${nombreArchivo}.xlsx`
  const blob = new Blob([libro], { type: MIME_XLSX })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreFinal
  a.click()
  URL.revokeObjectURL(url)
}
