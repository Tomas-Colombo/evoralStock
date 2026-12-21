'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { EscanearCodigoButton } from '@/components/inventario/EscanearCodigoButton'
import { resolverProductoDeCodigoAction } from '@/app/(app)/precios/_actions/reglas'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { rankearProductos } from '@/lib/inventario/dominio/producto-match'
import type { Ref } from './NuevaReglaForm'

export function ProductoDeReglaField({
  productos,
  idProducto,
  onElegir,
}: {
  productos: Ref[]
  idProducto: string
  onElegir: (idProducto: string) => void
}) {
  const [textoProducto, setTextoProducto] = useState('')
  const [errorProducto, setErrorProducto] = useState<string | null>(null)
  const [resolviendoCodigo, setResolviendoCodigo] = useState(false)
  const codigoReqRef = useRef(0)

  // Si se desmonta (ej. cambia el alcance) con un escaneo en vuelo, la
  // respuesta tardía no puede llamar a `onElegir` sobre el nuevo alcance.
  useEffect(() => {
    const reqRef = codigoReqRef
    return () => {
      reqRef.current += 1
    }
  }, [])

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
    onElegir('')
    setTextoProducto(limpio)
    setResolviendoCodigo(true)
    setErrorProducto(null)

    try {
      const res = await resolverProductoDeCodigoAction({ codigo: limpio })
      if (codigoReqRef.current !== reqId) return
      setResolviendoCodigo(false)

      if (!res.ok) {
        onElegir('')
        setErrorProducto(mensajeDeError(res.reason))
        return
      }

      const encontrado = productos.find((p) => p.id === res.data!.idProducto)
      if (!encontrado) {
        onElegir('')
        setErrorProducto(mensajeDeError('producto-no-disponible-regla'))
        return
      }

      onElegir(encontrado.id)
      setTextoProducto(encontrado.nombre)
      setErrorProducto(null)
    } catch {
      if (codigoReqRef.current !== reqId) return
      setResolviendoCodigo(false)
      onElegir('')
      setErrorProducto(mensajeDeError('error-desconocido'))
    }
  }

  return (
    <BuscadorProductos
      id="r-prod"
      label="Producto"
      required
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
        onElegir('')
        setErrorProducto(null)
      }}
      sugerencias={sugerenciasProducto}
      onElegir={(s) => {
        codigoReqRef.current += 1
        setResolviendoCodigo(false)
        onElegir(s.id)
        setTextoProducto(s.nombre)
        setErrorProducto(null)
      }}
      onSubmit={(codigo) => {
        if (!idProducto) void resolverCodigoProducto(codigo)
      }}
      disabled={resolviendoCodigo}
      actions={
        <EscanearCodigoButton
          onCodigo={(codigo) => void resolverCodigoProducto(codigo)}
          disabled={resolviendoCodigo}
        />
      }
    />
  )
}
