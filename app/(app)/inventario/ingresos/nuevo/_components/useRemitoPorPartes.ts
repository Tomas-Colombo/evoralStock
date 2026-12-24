'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { TipoIngreso } from '@/lib/types/inventario'
import { buscarIngresoPorRemitoAction } from '../../../_actions/ingresos'
import type { AgregarAFacturaState, MatchRemitoState } from './CabeceraNuevoIngreso'

export function useRemitoPorPartes(opts: {
  agregarAInicial: AgregarAFacturaState | null
  puedeVerIngresos?: boolean
  setIdProveedor: (id: string) => void
  setTipoIngreso: (t: TipoIngreso) => void
  setNumeroRemito: (v: string) => void
}) {
  const router = useRouter()
  const puedeVerIngresos = opts.puedeVerIngresos ?? true
  const [agregarA, setAgregarA] = useState<AgregarAFacturaState | null>(opts.agregarAInicial)
  const [remitoError, setRemitoError] = useState<string | null>(null)
  const [matchRemito, setMatchRemito] = useState<MatchRemitoState | null>(null)
  const consultaSeqRef = useRef(0)
  const consultaEnCursoRef = useRef<Promise<boolean> | null>(null)
  const ultimoConsultadoRef = useRef<string | null>(null)

  function invalidarConsulta() {
    setRemitoError(null)
    consultaSeqRef.current += 1
    consultaEnCursoRef.current = null
    ultimoConsultadoRef.current = null
  }

  function consultarRemito(prov: string, remito: string): Promise<boolean> {
    if (agregarA) return Promise.resolve(false)
    const trimmed = remito.trim()
    const seq = ++consultaSeqRef.current
    if (!trimmed) {
      ultimoConsultadoRef.current = null
      return Promise.resolve(false)
    }
    const clave = `${prov}::${trimmed}`
    const promesa = (async () => {
      const res = await buscarIngresoPorRemitoAction({
        idProveedor: prov || null,
        numeroRemito: trimmed,
      })
      if (seq !== consultaSeqRef.current) return false
      if (!res.ok) return false
      ultimoConsultadoRef.current = clave
      if (!res.data) return false
      if (res.data.estado === 'confirmado') {
        setMatchRemito({ tipo: 'confirmado', ...res.data })
      } else if (puedeVerIngresos) {
        setMatchRemito({ tipo: 'borrador', idIngreso: res.data.idIngreso })
      } else {
        setRemitoError('Ya existe un borrador con este número de remito para este proveedor.')
      }
      return true
    })().finally(() => {
      if (consultaEnCursoRef.current === promesa) consultaEnCursoRef.current = null
    })
    consultaEnCursoRef.current = promesa
    return promesa
  }

  function necesitaEsperarConsulta(prov: string, remito: string): boolean {
    const trimmed = remito.trim()
    if (agregarA || !trimmed) return false
    const clave = `${prov}::${trimmed}`
    return Boolean(consultaEnCursoRef.current) || ultimoConsultadoRef.current !== clave
  }

  async function hayMatchAntesDeGuardar(prov: string, remito: string): Promise<boolean> {
    const trimmed = remito.trim()
    if (agregarA || !trimmed) return false
    const clave = `${prov}::${trimmed}`
    if (consultaEnCursoRef.current) return consultaEnCursoRef.current
    if (ultimoConsultadoRef.current !== clave) return consultarRemito(prov, remito)
    return false
  }

  function confirmarAgregarAFactura() {
    if (matchRemito?.tipo !== 'confirmado') return
    setAgregarA({
      idIngreso: matchRemito.idIngreso,
      idProveedor: matchRemito.idProveedor,
      tipoIngreso: matchRemito.tipoIngreso,
      numeroRemito: matchRemito.numeroRemito,
      siguienteParte: matchRemito.siguienteParte,
      condicionPago: matchRemito.condicionPago,
      moneda: matchRemito.moneda,
      fechaVencimiento: matchRemito.fechaVencimiento,
    })
    opts.setIdProveedor(matchRemito.idProveedor ?? '')
    opts.setTipoIngreso(matchRemito.tipoIngreso)
    opts.setNumeroRemito(matchRemito.numeroRemito)
    setRemitoError(null)
    setMatchRemito(null)
  }

  function cancelarAgregarAFactura() {
    setRemitoError('Ya existe un ingreso con este número de remito para este proveedor.')
    setMatchRemito(null)
  }

  function confirmarAbrirBorrador() {
    if (matchRemito?.tipo !== 'borrador') return
    const id = matchRemito.idIngreso
    setMatchRemito(null)
    router.push(`/inventario/ingresos/${id}`)
  }

  function cancelarAbrirBorrador() {
    setRemitoError('Ya existe un borrador con este número de remito para este proveedor.')
    setMatchRemito(null)
  }

  function salirAgregarA(numeroRemitoActual: string) {
    setAgregarA(null)
    ultimoConsultadoRef.current = null
    if (numeroRemitoActual.trim()) {
      setRemitoError('Ya existe un ingreso con este número de remito para este proveedor.')
    }
  }

  return {
    agregarA,
    remitoError,
    matchRemito,
    invalidarConsulta,
    consultarRemito,
    necesitaEsperarConsulta,
    hayMatchAntesDeGuardar,
    confirmarAgregarAFactura,
    cancelarAgregarAFactura,
    confirmarAbrirBorrador,
    cancelarAbrirBorrador,
    salirAgregarA,
  }
}
