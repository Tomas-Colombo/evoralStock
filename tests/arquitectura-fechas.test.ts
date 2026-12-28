/**
 * Producción corre en UTC: las fechas se muestran con las funciones de
 * `lib/fechas.ts`. En `lib/` se admite un formato propio con `timeZone` explícito.
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { listarArchivos } from './arquitectura-helpers'

const RAIZ = process.cwd()
const METODOS_DE_FECHA = new Set(['toLocaleDateString', 'toLocaleTimeString'])

const FORMATO_PROPIO: Record<string, string> = {
  'components/shell/FechaChip.tsx': 'día de la semana y mes abreviados de la barra superior',
}

function esNewDate(nodo: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(nodo)) return esNewDate(nodo.expression)
  return ts.isNewExpression(nodo) && nodo.expression.getText() === 'Date'
}

export function detectarFechasSinZona(ruta: string, fuente: string): string[] {
  const archivo = ts.createSourceFile(ruta, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const enPantalla = !ruta.startsWith('lib/') && !(ruta in FORMATO_PROPIO)
  const variablesDate = new Set<string>()
  const violaciones: string[] = []

  const juntarVariables = (nodo: ts.Node): void => {
    if (ts.isVariableDeclaration(nodo) && nodo.initializer && esNewDate(nodo.initializer)) {
      variablesDate.add(nodo.name.getText())
    }
    ts.forEachChild(nodo, juntarVariables)
  }

  const esFormatoDeFecha = (nodo: ts.CallExpression | ts.NewExpression): boolean => {
    const callee = nodo.expression
    if (!ts.isPropertyAccessExpression(callee)) return false
    const metodo = callee.name.text
    if (METODOS_DE_FECHA.has(metodo)) return true
    if (metodo === 'DateTimeFormat') return callee.expression.getText() === 'Intl'
    // `toLocaleString` también formatea números.
    return (
      metodo === 'toLocaleString' &&
      (esNewDate(callee.expression) || variablesDate.has(callee.expression.getText()))
    )
  }

  const visitar = (nodo: ts.Node): void => {
    if ((ts.isCallExpression(nodo) || ts.isNewExpression(nodo)) && esFormatoDeFecha(nodo)) {
      const tieneZona = (nodo.arguments ?? []).some((a) => /\btimeZone\b/.test(a.getText()))
      if (enPantalla || !tieneZona) {
        const linea = archivo.getLineAndCharacterOfPosition(nodo.getStart()).line + 1
        violaciones.push(
          `${ruta}:${linea}: formato de fecha propio. Usá formatearFecha o formatearFechaHora de lib/fechas.ts.`,
        )
      }
    }
    ts.forEachChild(nodo, visitar)
  }

  juntarVariables(archivo)
  visitar(archivo)
  return violaciones
}

describe('Arquitectura de fechas en la zona de la tienda', () => {
  it('detecta cada forma de formatear sin la función compartida', () => {
    const fuente = `
      const a = new Date(v.fecha).toLocaleDateString('es-AR')
      const b = new Date(v.fecha).toLocaleString('es-AR')
      const d = new Date(v.fecha)
      const c = d.toLocaleString('es-AR')
      const e = new Intl.DateTimeFormat('es-AR')
      const f = d.toLocaleTimeString('es-AR', { timeZone: ZONA_HORARIA })
    `
    expect(detectarFechasSinZona('app/(app)/ventas/Ejemplo.tsx', fuente)).toHaveLength(5)
    expect(detectarFechasSinZona('lib/ventas/dominio/ejemplo.ts', fuente)).toHaveLength(4)
  })

  it('no confunde un número con una fecha', () => {
    const fuente = `const total = Number(v.total).toLocaleString('es-AR')`
    expect(detectarFechasSinZona('app/(app)/ventas/Ejemplo.tsx', fuente)).toEqual([])
  })

  it('ningún archivo en app/, components/ ni lib/ formatea fechas por su cuenta', () => {
    const archivos = ['app', 'components', 'lib'].flatMap((d) => listarArchivos(d))
    expect(archivos.length).toBeGreaterThan(0)

    const violaciones = archivos.flatMap((ruta) =>
      detectarFechasSinZona(ruta, readFileSync(path.join(RAIZ, ruta), 'utf8')),
    )
    expect(violaciones).toEqual([])
  })
})
