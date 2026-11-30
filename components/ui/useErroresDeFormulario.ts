'use client'

import { useCallback, useState } from 'react'
import { mensajeDeError, type ContextoMensaje } from '@/lib/errores/mensajes'

export interface ResultadoFallido {
  ok: false
  reason?: unknown
  campo?: string
}

/**
 * Estado de errores para formularios: separa los errores asociados a un campo
 * (`errorDe(campo)` para `<Field error={...}>`) del error general (`errorGeneral`
 * para `<FormError>`). Traduce automáticamente los slugs con `mensajeDeError`.
 */
export function useErroresDeFormulario(ctx?: ContextoMensaje) {
  const [erroresCampo, setErroresCampo] = useState<Record<string, string>>({})
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null)

  const limpiarErrores = useCallback(() => {
    setErroresCampo({})
    setErrorGeneral(null)
  }, [])

  const limpiarCampo = useCallback((campo: string) => {
    setErroresCampo((prev) => {
      if (!(campo in prev)) return prev
      const next = { ...prev }
      delete next[campo]
      return next
    })
  }, [])

  const aplicarFallo = useCallback(
    (res: ResultadoFallido, overrideCtx?: ContextoMensaje) => {
      const rawReason = res.reason
      const slug =
        typeof rawReason === 'string'
          ? rawReason
          : (rawReason as { reason?: string } | null)?.reason || 'error-desconocido'
      const mensaje = mensajeDeError(slug, overrideCtx ?? ctx)

      if (res.campo) {
        setErroresCampo({ [res.campo]: mensaje })
        setErrorGeneral(null)
      } else {
        setErroresCampo({})
        setErrorGeneral(mensaje)
      }
    },
    [ctx],
  )

  const fijarErrorCampo = useCallback(
    (campo: string, slug: string, overrideCtx?: ContextoMensaje) => {
      const mensaje = mensajeDeError(slug, overrideCtx ?? ctx)
      setErroresCampo({ [campo]: mensaje })
      setErrorGeneral(null)
    },
    [ctx],
  )

  const fijarErrorGeneral = useCallback(
    (slug: string, overrideCtx?: ContextoMensaje) => {
      setErroresCampo({})
      setErrorGeneral(mensajeDeError(slug, overrideCtx ?? ctx))
    },
    [ctx],
  )

  const errorDe = useCallback(
    (campo: string): string | undefined => erroresCampo[campo],
    [erroresCampo],
  )

  return {
    errorDe,
    errorGeneral,
    limpiarErrores,
    limpiarCampo,
    aplicarFallo,
    fijarErrorCampo,
    fijarErrorGeneral,
  }
}
