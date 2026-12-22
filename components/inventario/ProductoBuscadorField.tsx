'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { EscanearCodigoButton } from '@/components/inventario/EscanearCodigoButton'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { rankearProductos } from '@/lib/inventario/dominio/producto-match'

export type ProductoBuscadorOption = {
  id: string
  nombre: string
  sku?: string | null
}

export type ResolverCodigoFn = (input: {
  codigo: string
}) => Promise<{ ok: true; data?: { idProducto: string } } | { ok: false; reason: string }>

export function ProductoBuscadorField({
  id,
  label,
  required = false,
  productos,
  idProducto,
  onElegir,
  resolverCodigo,
  slugNoDisponible,
  disabled = false,
}: {
  id: string
  label: string
  required?: boolean
  productos: ProductoBuscadorOption[]
  idProducto: string
  onElegir: (idProducto: string) => void
  resolverCodigo: ResolverCodigoFn
  slugNoDisponible: string
  disabled?: boolean
}) {
  const nombreDe = (idProd: string) => productos.find((p) => p.id === idProd)?.nombre ?? ''

  const [textoProducto, setTextoProducto] = useState(() => nombreDe(idProducto))
  const [errorProducto, setErrorProducto] = useState<string | null>(null)
  const [resolviendoCodigo, setResolviendoCodigo] = useState(false)
  const codigoReqRef = useRef(0)
  const ultimoIdEmitidoRef = useRef(idProducto)
  const [prevIdProducto, setPrevIdProducto] = useState(idProducto)

  if (idProducto !== prevIdProducto) {
    setPrevIdProducto(idProducto)
    if (idProducto !== ultimoIdEmitidoRef.current) {
      ultimoIdEmitidoRef.current = idProducto
      setTextoProducto(nombreDe(idProducto))
      setErrorProducto(null)
    }
  }

  // Si se desmonta (ej. cambia el alcance o se quita la fila) con un escaneo
  // en vuelo, la respuesta tardía no puede llamar a `onElegir`.
  useEffect(() => {
    const reqRef = codigoReqRef
    return () => {
      reqRef.current += 1
    }
  }, [])

  function emitir(nuevoId: string) {
    ultimoIdEmitidoRef.current = nuevoId
    onElegir(nuevoId)
  }

  const sugerenciasProducto = useMemo<SugerenciaProducto[]>(() => {
    return rankearProductos(
      productos.map((p) => ({ ...p, sku: p.sku ?? null })),
      textoProducto,
    ).map((p) => ({
      id: p.id,
      nombre: p.nombre,
      sku: p.sku,
    }))
  }, [productos, textoProducto])

  async function resolverCodigoProducto(codigo: string) {
    const limpio = codigo.trim()
    if (!limpio) return
    const reqId = ++codigoReqRef.current
    emitir('')
    setTextoProducto(limpio)
    setResolviendoCodigo(true)
    setErrorProducto(null)

    try {
      const res = await resolverCodigo({ codigo: limpio })
      if (codigoReqRef.current !== reqId) return
      setResolviendoCodigo(false)

      if (!res.ok) {
        emitir('')
        setErrorProducto(mensajeDeError(res.reason))
        return
      }

      const encontrado = productos.find((p) => p.id === res.data?.idProducto)
      if (!encontrado) {
        emitir('')
        setErrorProducto(mensajeDeError(slugNoDisponible))
        return
      }

      emitir(encontrado.id)
      setTextoProducto(encontrado.nombre)
      setErrorProducto(null)
    } catch {
      if (codigoReqRef.current !== reqId) return
      setResolviendoCodigo(false)
      emitir('')
      setErrorProducto(mensajeDeError('error-desconocido'))
    }
  }

  return (
    <BuscadorProductos
      id={id}
      label={label}
      required={required}
      hint={
        resolviendoCodigo
          ? 'Buscando código…'
          : 'Buscá por nombre o SKU, o escaneá el código.'
      }
      error={errorProducto ?? undefined}
      placeholder="Nombre, SKU o código"
      value={textoProducto}
      onChange={(v) => {
        codigoReqRef.current += 1
        setResolviendoCodigo(false)
        setTextoProducto(v)
        emitir('')
        setErrorProducto(null)
      }}
      sugerencias={sugerenciasProducto}
      onElegir={(s) => {
        codigoReqRef.current += 1
        setResolviendoCodigo(false)
        emitir(s.id)
        setTextoProducto(s.nombre)
        setErrorProducto(null)
      }}
      onSubmit={(codigo) => {
        if (!idProducto) void resolverCodigoProducto(codigo)
      }}
      disabled={disabled || resolviendoCodigo}
      actions={
        <EscanearCodigoButton
          onCodigo={(codigo) => void resolverCodigoProducto(codigo)}
          disabled={disabled || resolviendoCodigo}
        />
      }
    />
  )
}
