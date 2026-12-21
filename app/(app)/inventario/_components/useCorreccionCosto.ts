'use client'

import { useEffect, useMemo, useState } from 'react'
import type {
  AvisosCorreccionIngresoContexto,
  AvisosCorreccionProductoContexto,
} from '@/lib/dal/inventario/correccion-costo'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { construirAvisosCorreccionCosto } from '@/lib/inventario/dominio/correccion-costo'
import {
  corregirCostoIngresoAction,
  corregirCostoProductoAction,
  leerAvisosCorreccionIngresoAction,
  leerAvisosCorreccionProductoAction,
} from '../_actions/costos'

export type CorreccionTarget =
  | {
      camino: 'producto'
      idProducto: string
      nombreProducto: string
    }
  | {
      camino: 'ingreso'
      idIngreso: string
      idProducto: string
      nombreProducto: string
    }

type ContextoCargado =
  | { camino: 'producto'; data: AvisosCorreccionProductoContexto }
  | { camino: 'ingreso'; data: AvisosCorreccionIngresoContexto }

const centavos = (n: number) => Math.round(n * 100)

/**
 * Estado de una corrección de costo: lee el costo vigente y sus consecuencias,
 * y guarda. Lo comparten "Corregir costo" (ficha e ingreso) y "Editar producto".
 * Con `target` nulo (sin permiso) no consulta nada.
 */
export function useCorreccionCosto(target: CorreccionTarget | null) {
  const [cargando, setCargando] = useState(target !== null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [contexto, setContexto] = useState<ContextoCargado | null>(null)
  const [costoStr, setCostoStr] = useState('')
  const [motivo, setMotivo] = useState('')

  const camino = target?.camino ?? null
  const idProducto = target?.idProducto ?? null
  const idIngreso = target?.camino === 'ingreso' ? target.idIngreso : null

  useEffect(() => {
    if (!camino || !idProducto) return
    let cancelado = false

    async function cargar(id: string) {
      const res =
        camino === 'producto'
          ? await leerAvisosCorreccionProductoAction({ idProducto: id })
          : await leerAvisosCorreccionIngresoAction({ idIngreso: idIngreso!, idProducto: id })

      if (cancelado) return

      if (!res.ok || !res.data) {
        setErrorCarga(mensajeDeError(res.ok ? 'error-consulta' : res.reason))
        setCargando(false)
        return
      }

      setContexto({ camino, data: res.data } as ContextoCargado)
      setCostoStr(res.data.costoActual != null ? String(res.data.costoActual) : '')
      setCargando(false)
    }

    void cargar(idProducto)
    return () => {
      cancelado = true
    }
  }, [camino, idIngreso, idProducto])

  const montoNuevo = costoStr.trim() === '' ? null : Number(costoStr)
  const costoActual = contexto?.data.costoActual ?? null
  const montoValido =
    montoNuevo != null && Number.isFinite(montoNuevo) && centavos(montoNuevo) > 0
  const cambio =
    contexto !== null &&
    (montoNuevo == null || costoActual == null
      ? montoNuevo !== costoActual
      : centavos(montoNuevo) !== centavos(costoActual))

  const avisos = useMemo(() => {
    if (!contexto) return []
    if (contexto.camino === 'producto') {
      const d = contexto.data
      return construirAvisosCorreccionCosto({
        camino: 'producto',
        unidadesACambiar: d.unidadesACambiar,
        unidadesVendidas: d.unidadesVendidas,
        unidadesConsignacion: d.unidadesConsignacion,
        actualizaPrecioDesactualizado: true,
        moneda: d.moneda,
        montoNuevo,
        cotizacionAplicada: d.cotizacionAplicada,
        usdSinOriginal: d.usdSinOriginal,
      }).avisos
    }
    const d = contexto.data
    return construirAvisosCorreccionCosto({
      camino: 'ingreso',
      tipoIngreso: d.tipoIngreso,
      unidadesACambiar: d.unidadesACambiar,
      unidadesVendidas: d.unidadesVendidas,
      lineasEnIngreso: d.lineasEnIngreso,
      actualizaPrecioDesactualizado: d.actualizaCostoProducto,
      moneda: d.moneda,
      montoNuevo,
      cotizacionAplicada: d.cotizacionIngreso,
      cotizacionProducto: d.cotizacionProducto,
      usdSinOriginal: d.usdSinOriginal,
    }).avisos
  }, [contexto, montoNuevo])

  async function guardar(): Promise<
    { ok: true; precioDesactualizado: boolean } | { ok: false; mensaje: string }
  > {
    if (!target || !montoValido) return { ok: false, mensaje: mensajeDeError('costo-invalido') }

    const comun = {
      idProducto: target.idProducto,
      costo: montoNuevo!,
      motivo: motivo.trim() || null,
    }
    if (target.camino === 'producto') {
      const res = await corregirCostoProductoAction(comun)
      return res.ok
        ? { ok: true, precioDesactualizado: true }
        : { ok: false, mensaje: mensajeDeError(res.reason) }
    }
    const res = await corregirCostoIngresoAction({ idIngreso: target.idIngreso, ...comun })
    return res.ok
      ? { ok: true, precioDesactualizado: Boolean(res.data?.costoProductoActualizado) }
      : { ok: false, mensaje: mensajeDeError(res.reason) }
  }

  return {
    cargando,
    errorCarga,
    listo: contexto !== null,
    moneda: contexto?.data.moneda ?? ('ARS' as const),
    costoActual,
    costoStr,
    setCostoStr,
    motivo,
    setMotivo,
    montoValido,
    cambio,
    avisos,
    guardar,
  }
}

export type CorreccionCosto = ReturnType<typeof useCorreccionCosto>
