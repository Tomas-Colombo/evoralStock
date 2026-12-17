/**
 * Límite de tamaño de archivo (500 líneas).
 *
 * Los archivos largos mezclan responsabilidades, dificultan las revisiones y
 * esconden acoplamiento. Poner un tope fuerza a partir pantallas y módulos
 * antes de que sigan creciendo.
 *
 * Cómo se arregla: extraé subcomponentes, hooks o funciones puras de dominio.
 * Si un archivo con tope histórico baja a ≤ 500 líneas, sacalo de `TOPES`.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const DIRECTORIOS = ['app', 'components', 'lib']
const LIMITE_LINEAS = 500

/**
 * Deuda histórica medida con `wc -l`: cada archivo no puede superar su tope
 * actual, y si baja a ≤ 500 líneas el test falla hasta que se lo saque.
 */
const TOPES: Record<string, number> = {
  'app/(app)/administracion/_components/PlantillasEtiquetaCard.tsx': 590,
  'app/(app)/ayuda/_components/PanelAyuda.tsx': 656,
  'app/(app)/clientes/[id]/_components/CuotasClienteView.tsx': 638,
  'app/(app)/consignaciones/[id]/_components/ConsignacionDetalleView.tsx': 512,
  'app/(app)/inventario/ingresos/nuevo/_components/NuevoIngresoView.tsx': 856,
  'app/(app)/inventario/ingresos/[id]/_components/IngresoDetalleView.tsx': 549,
  'app/(app)/inventario/ingresos/[id]/_components/RemitoImportPanel.tsx': 501,
  'app/(app)/inventario/productos/[id]/ficha/_components/FichaProductoView.tsx': 546,
  'app/(app)/precios/control/_components/ControlDePreciosView.tsx': 514,
  'app/(app)/precios/cuentas/_components/ArancelesPanel.tsx': 762,
  'app/(app)/precios/cuentas/_components/CuentasView.tsx': 512,
  'app/(app)/ventas/nueva/_components/CobranzaPanel.tsx': 801,
  'app/(app)/ventas/nueva/_components/NuevaVentaView.tsx': 2451,
  'app/(app)/ventas/reservas/nueva/_components/NuevaReservaView.tsx': 539,
  'app/(app)/ventas/[id]/_components/VentaDetalleView.tsx': 896,
  'lib/types/ventas.ts': 562,
}

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

function esExento(ruta: string): boolean {
  return ruta === 'lib/errores/mensajes.ts' || ruta.startsWith('lib/ayuda/guia/')
}

function contarLineas(fuente: string): number {
  return fuente.split('\n').length - (fuente.endsWith('\n') ? 1 : 0)
}

export function detectarViolacionesTamano(ruta: string, fuente: string): string[] {
  if (esExento(ruta)) return []

  const lineas = contarLineas(fuente)
  const tope = TOPES[ruta] ?? LIMITE_LINEAS
  if (lineas > tope) {
    return [
      `${ruta} tiene ${lineas} líneas (máximo ${tope}): dividilo en subcomponentes, hooks o helpers en lugar de agrandarlo.`,
    ]
  }
  return []
}

describe('Arquitectura de tamaño de archivos', () => {
  it('detecta un archivo que supera las 500 líneas en un caso sintético', () => {
    const fuente = 'const x = 1\n'.repeat(501)
    const violaciones = detectarViolacionesTamano('components/EjemploGrande.tsx', fuente)
    expect(violaciones.length).toBeGreaterThanOrEqual(1)
  })

  it('ningún .ts/.tsx en app/, components/ o lib/ supera 500 líneas (ni su tope histórico)', () => {
    const archivos = DIRECTORIOS.flatMap((d) => listarArchivos(d))
    expect(archivos.length).toBeGreaterThan(0)

    const vistos = new Set(archivos)
    const topesObsoletos: string[] = []
    const violaciones: string[] = []

    for (const ruta of Object.keys(TOPES)) {
      if (!vistos.has(ruta)) {
        topesObsoletos.push(`${ruta}: ya no existe en el repo; sacalo de TOPES`)
      }
    }

    for (const ruta of archivos) {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      if (ruta in TOPES && contarLineas(fuente) <= LIMITE_LINEAS) {
        topesObsoletos.push(`${ruta}: bajó a ≤ ${LIMITE_LINEAS} líneas; sacalo de TOPES`)
      }
      violaciones.push(...detectarViolacionesTamano(ruta, fuente))
    }

    expect(topesObsoletos).toEqual([])
    expect(violaciones).toEqual([])
  })
})
