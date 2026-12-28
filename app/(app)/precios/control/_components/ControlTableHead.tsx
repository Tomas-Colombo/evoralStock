'use client'

import { THead, Th } from '@/components/ui/TableParts'

export function ControlTableHead({
  puedeVerCostos,
  puedeVerMargenes,
}: {
  puedeVerCostos: boolean
  puedeVerMargenes: boolean
}) {
  return (
    <THead>
      <Th className="px-3 py-3 w-8"></Th>
      <Th className="px-3 py-3">Producto</Th>
      <Th className="px-3 py-3">Categoría</Th>
      {puedeVerMargenes && <Th className="px-3 py-3">Regla margen</Th>}
      {puedeVerCostos && <Th align="right" className="px-3 py-3">Costo</Th>}
      <Th align="right" className="px-3 py-3">Precio actual</Th>
      {puedeVerMargenes && <Th align="right" className="px-3 py-3">Precio proyectado</Th>}
      {puedeVerMargenes && <Th align="right" className="px-3 py-3">Δ%</Th>}
      <Th className="px-3 py-3">Estado</Th>
      <Th className="px-3 py-3"></Th>
    </THead>
  )
}
