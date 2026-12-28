'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface VistaPreviaDebouncedState<T> {
  data: T | null
  loading: boolean
  error: string | null
  refresh: () => void
}

/**
 * Ejecuta una consulta de vista previa con espera entre teclas, descarte de
 * respuestas viejas y recarga manual cuando cambia la huella.
 */
export function useVistaPreviaDebounce<T>(
  key: string | null,
  fetcher: () => Promise<{ ok: true; data: T } | { ok: false; reason: string }>,
  delayMs = 250,
): VistaPreviaDebouncedState<T> {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<{
    key: string
    nonce: number
    data: T | null
    error: string | null
  } | null>(null)
  const fetcherRef = useRef(fetcher)
  useEffect(() => {
    fetcherRef.current = fetcher
  })

  const refresh = useCallback(() => {
    setNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!key) return
    let cancelado = false
    const timer = setTimeout(async () => {
      try {
        const res = await fetcherRef.current()
        if (cancelado) return
        if (res.ok) {
          setState({ key, nonce, data: res.data, error: null })
        } else {
          setState({ key, nonce, data: null, error: res.reason })
        }
      } catch {
        if (cancelado) return
        setState({ key, nonce, data: null, error: 'unexpected' })
      }
    }, delayMs)

    return () => {
      cancelado = true
      clearTimeout(timer)
    }
  }, [key, nonce, delayMs])

  if (!key) {
    return { data: null, loading: false, error: null, refresh }
  }

  const coincide = state?.key === key && state?.nonce === nonce
  return {
    data: coincide ? state.data : null,
    loading: !coincide,
    error: coincide ? state.error : null,
    refresh,
  }
}
