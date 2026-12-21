import type { Permiso } from '@/lib/types/administracion'
import { buscarBM25, UMBRAL_MINIMO_BM25, UMBRAL_SUGERENCIAS_BM25 } from './bm25'
import type { EntradaGuia } from './tipos'

export type SugerenciaAyuda = { id: string; titulo: string; ruta?: string }

export type ResultadoRecuperacion =
  | { modo: 'sin_llm'; sugerencias: SugerenciaAyuda[] }
  | { modo: 'con_llm'; topEntradas: EntradaGuia[] }

/**
 * Decide si la consulta se responde con el modelo o con sugerencias locales,
 * usando las citas previas del último mensaje del asistente y los umbrales BM25.
 */
export function decidirRecuperacion(input: {
  pregunta: string
  historial: ReadonlyArray<{ rol: 'usuario' | 'asistente'; citasPrevias?: readonly string[] }>
  permisos: ReadonlySet<Permiso>
}): ResultadoRecuperacion {
  const ultimoAsistente = [...input.historial].reverse().find((m) => m.rol === 'asistente')
  const citasPrevias = ultimoAsistente?.citasPrevias

  const resultados = buscarBM25(input.pregunta, input.permisos, {
    citasPrevias,
    topK: 5,
  })

  if (resultados.length === 0 || resultados[0].scoreNormalizado < UMBRAL_MINIMO_BM25) {
    const sugerencias = resultados
      .filter((r) => r.scoreNormalizado >= UMBRAL_SUGERENCIAS_BM25)
      .slice(0, 3)
      .map((r) => ({
        id: r.entrada.id,
        titulo: r.entrada.titulo,
        ruta: r.entrada.ruta,
      }))

    return { modo: 'sin_llm', sugerencias }
  }

  return {
    modo: 'con_llm',
    topEntradas: resultados.slice(0, 5).map((r) => r.entrada),
  }
}
