'use client'

import { useEffect, useRef, useState } from 'react'
import {
  conflictosReglaMargenAction,
  costoYPrecioProductoAction,
} from '@/app/(app)/precios/_actions/reglas'
import type { AlcanceRegla, ConflictosReglaResult, TipoRegla } from '@/lib/types/precios'

export interface Ref {
  id: string
  nombre: string
  sku?: string | null
  costo?: number | null
  precio?: number | null
}

export function useDatosNuevaRegla({
  tipoRegla,
  alcance,
  idProducto,
  idObjetivo,
  producto,
}: {
  tipoRegla: TipoRegla
  alcance: AlcanceRegla | ''
  idProducto: string
  idObjetivo: string
  producto: Ref | null
}) {
  const [prodInfo, setProdInfo] = useState<{
    id: string
    costo: number | null
    precio: number | null
  } | null>(null)
  const [prodError, setProdError] = useState<{ id: string; reason: string } | null>(null)
  const [prodRetry, setProdRetry] = useState(0)
  const prodReqRef = useRef(0)

  const idProductoElegido = alcance === 'producto' ? idProducto : ''
  useEffect(() => {
    if (!idProductoElegido) return
    const reqId = ++prodReqRef.current
    void costoYPrecioProductoAction({ idProducto: idProductoElegido }).then(
      (res) => {
        if (prodReqRef.current !== reqId) return
        if (!res.ok || !res.data) {
          setProdError({ id: idProductoElegido, reason: !res.ok ? res.reason : 'error-desconocido' })
          return
        }
        setProdError(null)
        setProdInfo({ id: idProductoElegido, costo: res.data.costo, precio: res.data.precio })
      },
      () => {
        if (prodReqRef.current !== reqId) return
        setProdError({ id: idProductoElegido, reason: 'error-desconocido' })
      },
    )
  }, [idProductoElegido, prodRetry])

  const prodErrorActual =
    producto != null && prodError?.id === producto.id ? prodError.reason : null
  const cargandoProducto =
    producto != null &&
    prodErrorActual == null &&
    prodInfo?.id !== producto.id &&
    producto.costo === undefined &&
    producto.precio === undefined
  const costo =
    producto == null
      ? null
      : prodInfo?.id === producto.id
        ? prodInfo.costo
        : (producto.costo ?? null)
  const precioActual =
    producto == null
      ? null
      : prodInfo?.id === producto.id
        ? prodInfo.precio
        : (producto.precio ?? null)

  const necesitaConflictos =
    tipoRegla === 'margen' &&
    alcance !== '' &&
    alcance !== 'proveedor' &&
    (alcance === 'global' || idObjetivo !== '')
  const conflictosKey = necesitaConflictos ? `${alcance}:${idObjetivo}` : null
  const [conflictosState, setConflictosState] = useState<{
    key: string
    data: ConflictosReglaResult
  } | null>(null)
  const [conflictosError, setConflictosError] = useState<{ key: string; reason: string } | null>(null)
  const [conflictosRetry, setConflictosRetry] = useState(0)
  const confReqRef = useRef(0)

  useEffect(() => {
    if (!conflictosKey || !alcance || alcance === 'proveedor') return
    const reqId = ++confReqRef.current
    void conflictosReglaMargenAction({
      alcance,
      idObjetivo: alcance === 'global' ? null : idObjetivo,
    }).then(
      (res) => {
        if (confReqRef.current !== reqId) return
        if (!res.ok || !res.data) {
          setConflictosError({ key: conflictosKey, reason: !res.ok ? res.reason : 'error-desconocido' })
          return
        }
        setConflictosError(null)
        setConflictosState({ key: conflictosKey, data: res.data.conflictos })
      },
      () => {
        if (confReqRef.current !== reqId) return
        setConflictosError({ key: conflictosKey, reason: 'error-desconocido' })
      },
    )
  }, [conflictosKey, alcance, idObjetivo, conflictosRetry])

  const conflictosErrorActual =
    conflictosKey && conflictosError?.key === conflictosKey ? conflictosError.reason : null
  const conflictos: ConflictosReglaResult | undefined =
    tipoRegla === 'margen' && alcance === 'proveedor'
      ? null
      : conflictosKey && conflictosState?.key === conflictosKey && !conflictosErrorActual
        ? conflictosState.data
        : undefined

  return {
    costo,
    precioActual,
    cargandoProducto,
    prodErrorActual,
    reintentarProducto: () => {
      setProdError(null)
      setProdRetry((n) => n + 1)
    },
    conflictos,
    conflictosErrorActual,
    reintentarConflictos: () => {
      setConflictosError(null)
      setConflictosRetry((n) => n + 1)
    },
  }
}
