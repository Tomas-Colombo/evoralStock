'use client'

import { useEffect, useMemo, useState } from 'react'
import { useVistaPreviaDebounce } from '@/components/precios/useVistaPreviaDebounce'
import { convertirUsdEnArs } from '@/lib/cotizacion/publico'
import type {
  AvisosCorreccionIngresoContexto,
  AvisosCorreccionProductoContexto,
} from '@/lib/dal/inventario/correccion-costo'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { construirAvisosCorreccionCosto } from '@/lib/inventario/dominio/correccion-costo'
import { previsualizarPreciosAction } from '@/lib/precios/actions'
import { redondearCentavos } from '@/lib/utils/redondeo'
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
 * previsualiza el cambio de precio si corresponde, y guarda.
 */
export function useCorreccionCosto(
  target: CorreccionTarget | null,
  puedeActualizarPrecio = false,
) {
  const [cargando, setCargando] = useState(target !== null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [contexto, setContexto] = useState<ContextoCargado | null>(null)
  const [costoStr, setCostoStr] = useState('')
  const [motivo, setMotivo] = useState('')
  const [actualizarPrecio, setActualizarPrecio] = useState(true)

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

  const aplicaAlProducto =
    contexto !== null &&
    (contexto.camino === 'producto' || contexto.data.actualizaCostoProducto)
  const mostrarCasillaPrecio = Boolean(
    puedeActualizarPrecio && cambio && montoValido && aplicaAlProducto && idProducto,
  )

  const costoParaPreview = useMemo(() => {
    if (!mostrarCasillaPrecio || !contexto || montoNuevo == null) return null
    const montoRed = redondearCentavos(montoNuevo)
    if (contexto.camino === 'producto') {
      if (contexto.data.moneda === 'USD' && contexto.data.cotizacionAplicada) {
        return convertirUsdEnArs(montoRed, contexto.data.cotizacionAplicada)
      }
      return montoRed
    }
    return montoRed
  }, [mostrarCasillaPrecio, contexto, montoNuevo])

  const previewKey =
    mostrarCasillaPrecio && costoParaPreview != null && costoParaPreview > 0
      ? `${camino}:${idIngreso ?? ''}:${idProducto}:${costoParaPreview}`
      : null

  const preview = useVistaPreviaDebounce(previewKey, () =>
    previsualizarPreciosAction(
      camino === 'ingreso'
        ? { idIngreso, ids: [idProducto!], costos: [costoParaPreview!] }
        : { ids: [idProducto!], costos: [costoParaPreview!] },
    ),
  )

  const cambiosPrecio = preview.data?.cambios ?? []
  const cambiosCount = cambiosPrecio.length
  const primerCambio = cambiosPrecio[0] ?? null
  const calculandoPrecio = Boolean(previewKey && preview.loading)
  const actualizaPrecioEfectivo = Boolean(
    mostrarCasillaPrecio &&
      !preview.loading &&
      !preview.error &&
      cambiosCount > 0 &&
      actualizarPrecio,
  )
  const precioQuedaraPendiente =
    aplicaAlProducto &&
    !actualizaPrecioEfectivo &&
    !(mostrarCasillaPrecio && !preview.loading && !preview.error && cambiosCount === 0)

  const avisos = useMemo(() => {
    if (!contexto) return []
    if (contexto.camino === 'producto') {
      const d = contexto.data
      return construirAvisosCorreccionCosto({
        camino: 'producto',
        unidadesACambiar: d.unidadesACambiar,
        unidadesVendidas: d.unidadesVendidas,
        unidadesConsignacion: d.unidadesConsignacion,
        actualizaPrecioDesactualizado: precioQuedaraPendiente,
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
      actualizaPrecioDesactualizado: precioQuedaraPendiente,
      moneda: d.moneda,
      montoNuevo,
      cotizacionAplicada: d.cotizacionIngreso,
      cotizacionProducto: d.cotizacionProducto,
      usdSinOriginal: d.usdSinOriginal,
    }).avisos
  }, [contexto, montoNuevo, precioQuedaraPendiente])

  async function guardar(): Promise<
    { ok: true; precioDesactualizado: boolean } | { ok: false; mensaje: string }
  > {
    if (!target || !montoValido) return { ok: false, mensaje: mensajeDeError('costo-invalido') }

    const comun = {
      idProducto: target.idProducto,
      costo: montoNuevo!,
      motivo: motivo.trim() || null,
      ...(actualizaPrecioEfectivo
        ? { actualizarPrecio: true, huellaPrecios: preview.data?.huella ?? null }
        : {}),
    }
    const res =
      target.camino === 'producto'
        ? await corregirCostoProductoAction(comun)
        : await corregirCostoIngresoAction({ idIngreso: target.idIngreso, ...comun })

    if (!res.ok) {
      if (res.reason === 'precios-cambiaron') {
        preview.refresh()
      }
      return { ok: false, mensaje: mensajeDeError(res.reason) }
    }

    const costoProdAct =
      target.camino === 'producto'
        ? true
        : Boolean((res as { data?: { costoProductoActualizado?: boolean } }).data?.costoProductoActualizado)
    const sinCambiosConocidos =
      mostrarCasillaPrecio && !preview.loading && !preview.error && cambiosCount === 0
    return {
      ok: true,
      precioDesactualizado: costoProdAct && !actualizaPrecioEfectivo && !sinCambiosConocidos,
    }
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
    mostrarCasillaPrecio,
    calculandoPrecio,
    previewError: preview.error,
    cambiosCount,
    primerCambio,
    actualizarPrecio,
    setActualizarPrecio,
  }
}

export type CorreccionCosto = ReturnType<typeof useCorreccionCosto>
