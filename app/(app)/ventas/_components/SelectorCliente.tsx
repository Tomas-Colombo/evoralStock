'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { normalizar } from '@/lib/inventario/dominio/producto-match'
import { ClienteQuickCreate, type ClienteCreado } from './ClienteQuickCreate'

export interface ClienteOption {
  id: string
  nombre: string
  telefono: string | null
}

const MAX_SUGERENCIAS = 8

/**
 * Combobox de cliente con alta rápida, compartido por la venta nueva y la
 * corrección de una venta. Busca por nombre y teléfono; `idCliente` vacío es
 * Mostrador.
 */
export function SelectorCliente({
  id,
  clientes,
  idCliente,
  nombre,
  onChange,
  required = false,
  error,
  disabled = false,
}: {
  id: string
  clientes: ClienteOption[]
  idCliente: string
  /** Nombre del cliente elegido. Lo guarda la pantalla: no se busca en
   *  `clientes` porque puede estar dado de baja o recién creado, y el selector
   *  puede desmontarse (volver al carrito) sin que se pierda la elección. */
  nombre: string
  onChange: (idCliente: string, nombre: string) => void
  required?: boolean
  error?: string
  disabled?: boolean
}) {
  // Lo tipeado, o el nombre del cliente seleccionado.
  const [texto, setTexto] = useState(nombre)
  const [abierto, setAbierto] = useState(false)
  const [resaltado, setResaltado] = useState(0)
  const [creando, setCreando] = useState(false)
  const [creados, setCreados] = useState<ClienteOption[]>([])

  // Sin query, arrancamos con los primeros N (default cuando se abre).
  const sugerencias = useMemo(() => {
    // El alta revalida la página: el creado puede venir ya en `clientes`.
    const nuevos = creados.filter((n) => !clientes.some((c) => c.id === n.id))
    const todos =
      nuevos.length === 0
        ? clientes
        : [...clientes, ...nuevos].sort((a, b) => a.nombre.localeCompare(b.nombre))
    const q = normalizar(texto)
    if (!q) return todos.slice(0, MAX_SUGERENCIAS)
    const digitos = texto.replace(/\D/g, '')
    return todos
      .filter((c) => {
        if (normalizar(c.nombre).includes(q)) return true
        // El match por teléfono sólo corre si lo tipeado TIENE dígitos: con un
        // nombre, `digitos` queda vacío y `tel.includes('')` daba true siempre,
        // devolviendo todos los clientes con teléfono cargado.
        if (!digitos) return false
        return (c.telefono ?? '').replace(/\D/g, '').includes(digitos)
      })
      .slice(0, MAX_SUGERENCIAS)
  }, [texto, clientes, creados])

  // Escribir un nombre sin elegirlo de la lista deja la venta en Mostrador,
  // pero el nombre quedaba a la vista como si estuviera cargado.
  const sinElegir = !idCliente && !abierto && texto.trim().length > 0
  const mensajeError =
    error ??
    (sinElegir
      ? 'Todavía no elegiste un cliente de la lista: así queda como Mostrador.'
      : undefined)

  function seleccionar(nuevoId: string, nuevoNombre: string) {
    onChange(nuevoId, nuevoNombre)
    setTexto(nuevoNombre)
    setAbierto(false)
  }

  function clienteCreado(nuevo: ClienteCreado) {
    setCreados((xs) => [...xs, nuevo])
    seleccionar(nuevo.id, nuevo.nombre)
    setCreando(false)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!abierto) return
    // Total de opciones = mostrador + sugerencias.
    const totalOpts = 1 + sugerencias.length
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setResaltado((i) => Math.min(totalOpts - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setResaltado((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (resaltado === 0) seleccionar('', '')
      else {
        const c = sugerencias[resaltado - 1]
        if (c) seleccionar(c.id, c.nombre)
      }
    } else if (e.key === 'Escape') {
      // Adentro de un modal, Escape cierra la lista y no el modal entero.
      e.stopPropagation()
      setAbierto(false)
    }
  }

  return (
    <div>
      <Field
        htmlFor={id}
        label="Cliente"
        required={required}
        hint="Buscá por nombre o teléfono. Vacío = Mostrador."
        error={mensajeError}
      >
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted"
            >
              ⌕
            </span>
            <Input
              id={id}
              className="pl-8"
              invalid={!!mensajeError}
              value={texto}
              placeholder="— Mostrador —"
              onChange={(e) => {
                setTexto(e.target.value)
                setAbierto(true)
                setResaltado(0)
                // Cambiar el texto invalida la selección anterior; se
                // vuelve a Mostrador hasta que se elija de la lista.
                if (idCliente) onChange('', '')
              }}
              onFocus={() => {
                setAbierto(true)
                setResaltado(0)
              }}
              onBlur={() => setTimeout(() => setAbierto(false), 120)}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-expanded={abierto}
              aria-autocomplete="list"
              autoComplete="off"
              disabled={disabled}
            />
            {abierto && (
              <ul
                role="listbox"
                className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-card-2 shadow"
              >
                <li
                  role="option"
                  aria-selected={resaltado === 0}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    seleccionar('', '')
                  }}
                  onMouseEnter={() => setResaltado(0)}
                  className={`cursor-pointer px-3 py-2 text-sm italic ${
                    resaltado === 0 ? 'bg-line text-text' : 'text-muted'
                  }`}
                >
                  — Mostrador —
                </li>
                {sugerencias.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-muted">Sin coincidencias</li>
                ) : (
                  sugerencias.map((c, i) => {
                    const idx = i + 1 // +1 por el Mostrador
                    const activo = idx === resaltado
                    return (
                      <li
                        key={c.id}
                        role="option"
                        aria-selected={activo}
                        onMouseDown={(e) => {
                          e.preventDefault()
                          seleccionar(c.id, c.nombre)
                        }}
                        onMouseEnter={() => setResaltado(idx)}
                        className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm ${
                          activo ? 'bg-line text-text' : 'text-text'
                        }`}
                      >
                        <span>{c.nombre}</span>
                        {c.telefono && (
                          <span className="shrink-0 font-mono text-xs text-muted">
                            {c.telefono}
                          </span>
                        )}
                      </li>
                    )
                  })
                )}
              </ul>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              // Abrir el alta es dar de alta a OTRO cliente: si quedaba
              // uno elegido, la venta se iría a su nombre sin querer.
              if (!creando) seleccionar('', '')
              setCreando((v) => !v)
            }}
            aria-expanded={creando}
            disabled={disabled}
            className="shrink-0 border-ink! font-semibold text-ink!"
          >
            {creando ? 'Cerrar' : '+ Nuevo'}
          </Button>
        </div>
      </Field>

      {creando && <ClienteQuickCreate className="mt-3" onCreated={clienteCreado} />}
    </div>
  )
}
