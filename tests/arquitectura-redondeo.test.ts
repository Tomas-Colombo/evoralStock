/**
 * Regla de redondeo único: en `app/`, `components/` y `lib/dal/` no se permite
 * redondear dinero a mano (`Math.round(x * 100) / 100` y variantes) ni declarar
 * funciones `redondear*`.
 *
 * Cómo se arregla: usá `redondearCentavos` o `porcentajeDe` de
 * `lib/utils/redondeo.ts`, o mové la regla de negocio a `lib/<modulo>/dominio/`.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const RAIZ = process.cwd()
const CARPETAS_CONTROLADAS = ['app', 'components', 'lib/dal']

/**
 * Excepciones explícitas: medidas físicas de impresión/etiquetas y tamaños de
 * imagen en píxeles (no son montos de dinero).
 */
const EXCEPCIONES: Record<string, string> = {
  'app/(app)/administracion/_components/ConfiguracionEtiquetasCard.tsx':
    'medidas en milímetros de etiquetas (margen, separación, offset)',
  'app/(app)/administracion/_components/PlantillasEtiquetaCard.tsx':
    'medidas en milímetros de plantillas de etiquetas (ancho, alto)',
  'app/(app)/administracion/achicarLogo.ts':
    'tamaño en píxeles de imagen al redimensionar logo',
  'components/impresion/logoParaImprimir.ts':
    'tamaño en píxeles de imagen al imprimir logo',
}

const PATRON_REDONDEO_DINERO = /Math\.round\([^;\n]*\*\s*100\s*\)\s*\/\s*100/g
const PATRON_DECLARACION_REDONDEAR = /\b(?:function|const|let)\s+redondear\w*\s*[=(]/g

function listarArchivos(dir: string): string[] {
  return readdirSync(path.join(RAIZ, dir), { withFileTypes: true }).flatMap((e) => {
    const ruta = `${dir}/${e.name}`.replace(/\\/g, '/')
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listarArchivos(ruta)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [ruta] : []
  })
}

export function detectarViolacionesRedondeo(ruta: string, fuente: string): string[] {
  if (ruta in EXCEPCIONES) return []

  const violaciones: string[] = []
  if (PATRON_REDONDEO_DINERO.test(fuente)) {
    violaciones.push(
      `${ruta}: redondeo de dinero a mano (Math.round(... * 100) / 100). Usá redondearCentavos o porcentajeDe de lib/utils/redondeo.ts.`,
    )
  }
  PATRON_REDONDEO_DINERO.lastIndex = 0

  if (PATRON_DECLARACION_REDONDEAR.test(fuente)) {
    violaciones.push(
      `${ruta}: declaración de helper local redondear*. Usá lib/utils/redondeo.ts o mové el cálculo a lib/<modulo>/dominio/.`,
    )
  }
  PATRON_DECLARACION_REDONDEAR.lastIndex = 0

  return violaciones
}

describe('Arquitectura de redondeo único', () => {
  it('detecta redondeo a mano y helpers redondear* en un caso sintético', () => {
    const fuente = `
      const a = Math.round(precio * 100) / 100
      const b = Math.round((monto + Number.EPSILON) * 100) / 100
      function redondear(n: number) { return n }
      const redondear2 = (n: number) => n
    `
    const violaciones = detectarViolacionesRedondeo('components/ventas/Ejemplo.tsx', fuente)
    expect(violaciones).toHaveLength(2)
  })

  it('ningún archivo en app/, components/ ni lib/dal/ redondea dinero a mano', () => {
    const archivos = CARPETAS_CONTROLADAS.flatMap((dir) => listarArchivos(dir))
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) => {
      const fuente = readFileSync(path.join(RAIZ, ruta), 'utf8')
      return detectarViolacionesRedondeo(ruta, fuente)
    })

    expect(violaciones).toEqual([])
  })
})
