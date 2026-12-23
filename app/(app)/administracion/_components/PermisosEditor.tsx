'use client'

import { Fragment } from 'react'
import {
  ACCION_AYUDA,
  ACCION_LABEL,
  CATALOGO_PERMISOS,
  MODULO_NOMBRE,
} from '@/lib/types/administracion'
import { esAccionPortal, marcarPermiso } from '@/lib/permisos/dependencias'
import { TableFrame, DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Checkbox } from '@/components/ui/Checkbox'

const ACCIONES_BASICAS = ['ver', 'crear', 'editar', 'eliminar'] as const

// Columna en la que va cada permiso específico, según qué tipo de acción es.
// Uno nuevo sin entrada cae en Ver.
const COLUMNA_ESPECIAL: Record<string, (typeof ACCIONES_BASICAS)[number]> = {
  ver_ingresos: 'ver',
  ver_proveedores: 'ver',
  ver_costos: 'ver',
  ver_margenes: 'ver',
  ver_historial: 'ver',
  consultar: 'ver',
  liquidar: 'crear',
  cargar_costos: 'editar',
  editar_cotizacion: 'editar',
}

function esAccionEspecial(modulo: string, accion: string): boolean {
  if (ACCIONES_BASICAS.includes(accion as (typeof ACCIONES_BASICAS)[number])) return false
  return !esAccionPortal(modulo, accion)
}

/**
 * Matriz de permisos en un solo recuadro: por módulo, la fila de acciones
 * básicas y debajo una fila por cada permiso específico con su descripción.
 * Controlado. Tildar o destildar sigue las dependencias de
 * `lib/permisos/dependencias.ts` (ej. editar tilda ver; destildar ver saca lo
 * que dependía de él), las mismas que valida el servidor.
 */
export function PermisosEditor({
  value,
  onChange,
  disabled,
  modulosVisibles,
}: {
  value: Record<string, string[]>
  onChange: (v: Record<string, string[]>) => void
  disabled?: boolean
  modulosVisibles: string[]
}) {
  const modulos = Object.entries(CATALOGO_PERMISOS).filter(([mod]) =>
    modulosVisibles.includes(mod),
  )

  function toggle(modulo: string, accion: string, on: boolean) {
    if (disabled) return
    onChange(marcarPermiso(value, { modulo, accion }, on, modulosVisibles))
  }

  return (
    <TableFrame>
      <DataTable>
        <THead>
          <Th>Módulo</Th>
          <Th align="center">Ver</Th>
          <Th align="center">Crear</Th>
          <Th align="center">Editar</Th>
          <Th align="center">Eliminar</Th>
        </THead>
        <TBody>
          {modulos.map(([mod, acciones]) => {
            const activas = value[mod] ?? []
            const especiales = acciones.filter((a) => esAccionEspecial(mod, a))
            return (
              <Fragment key={mod}>
                <Tr className={especiales.length > 0 ? 'border-b-0!' : ''}>
                  <Td className="font-medium">
                    <div>{MODULO_NOMBRE[mod] ?? mod}</div>
                    {ACCIONES_BASICAS.map((accion) =>
                      ACCION_AYUDA[`${mod}.${accion}`] ? (
                        <p key={accion} className="mt-0.5 text-xs font-normal leading-tight text-muted">
                          {ACCION_AYUDA[`${mod}.${accion}`]}
                        </p>
                      ) : null,
                    )}
                  </Td>
                  {ACCIONES_BASICAS.map((accion) => (
                    <Td align="center" key={accion}>
                      {acciones.includes(accion) ? (
                        <Checkbox
                          aria-label={`${mod} ${accion}`}
                          checked={activas.includes(accion)}
                          onChange={(e) => toggle(mod, accion, e.target.checked)}
                          disabled={disabled}
                        />
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  ))}
                </Tr>
                {especiales.map((accion, i) => (
                  <Tr key={accion} className={i < especiales.length - 1 ? 'border-b-0!' : ''}>
                    <Td className="pb-3 pl-8 pr-4 pt-0">
                      <label htmlFor={`permiso-${mod}-${accion}`} className="block cursor-pointer select-none">
                        <span className="block text-sm font-medium text-ink">
                          {ACCION_LABEL[accion] ?? accion}
                        </span>
                        {(ACCION_AYUDA[`${mod}.${accion}`] ?? ACCION_AYUDA[accion]) && (
                          <span className="block text-xs leading-tight text-muted">
                            {ACCION_AYUDA[`${mod}.${accion}`] ?? ACCION_AYUDA[accion]}
                          </span>
                        )}
                      </label>
                    </Td>
                    {ACCIONES_BASICAS.map((columna) => (
                      <Td align="center" key={columna} className="pb-3 pt-0">
                        {(COLUMNA_ESPECIAL[accion] ?? 'ver') === columna && (
                          <Checkbox
                            id={`permiso-${mod}-${accion}`}
                            aria-label={`${mod} ${accion}`}
                            checked={activas.includes(accion)}
                            onChange={(e) => toggle(mod, accion, e.target.checked)}
                            disabled={disabled}
                          />
                        )}
                      </Td>
                    ))}
                  </Tr>
                ))}
              </Fragment>
            )
          })}
        </TBody>
      </DataTable>
    </TableFrame>
  )
}
