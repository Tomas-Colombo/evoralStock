'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Portal } from './Portal'
import { Select } from './Select'

export type DatePickerMode = 'date' | 'datetime' | 'month'

export interface DatePickerProps {
  /** Matches the `htmlFor` of the surrounding `Field`: the label opens the picker. */
  id?: string
  /**
   * Same string formats the native inputs used, so call sites and Server
   * Actions keep their parsing: 'YYYY-MM-DD' (date), 'YYYY-MM-DDTHH:mm'
   * (datetime), 'YYYY-MM' (month). Empty string = no value.
   */
  value: string
  onChange: (value: string) => void
  mode?: DatePickerMode
  /** Inclusive bounds, in the same format as `value`. */
  min?: string
  max?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  invalid?: boolean
  /** Rendered as a hidden input so plain `<form>` submissions still carry it. */
  name?: string
  'aria-label'?: string
}

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const DIAS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do']
const HORAS = Array.from({ length: 24 }, (_, i) => pad(i))
const MINUTOS = Array.from({ length: 60 }, (_, i) => pad(i))

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function isoDia(y: number, m: number, d: number): string {
  return `${y}-${pad(m + 1)}-${pad(d)}`
}

function hoyIso(): string {
  const now = new Date()
  return isoDia(now.getFullYear(), now.getMonth(), now.getDate())
}

/** Parses the date part by hand: `new Date('YYYY-MM-DD')` is UTC and shifts a day west of Greenwich. */
function parseDia(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(value)
  if (!match) return null
  return { y: Number(match[1]), m: Number(match[2]) - 1, d: match[3] ? Number(match[3]) : 1 }
}

function formatear(value: string, mode: DatePickerMode): string {
  const p = parseDia(value)
  if (!p) return ''
  if (mode === 'month') return `${MESES[p.m]} ${p.y}`
  const dia = `${pad(p.d)}/${pad(p.m + 1)}/${p.y}`
  if (mode === 'datetime') {
    const hora = value.slice(11, 16)
    return hora ? `${dia} ${hora}` : dia
  }
  return dia
}

/** Monday-first grid of 6 weeks; `null` pads the cells outside the month. */
function semanasDelMes(y: number, m: number): (number | null)[] {
  const offset = (new Date(y, m, 1).getDay() + 6) % 7
  const dias = new Date(y, m + 1, 0).getDate()
  return Array.from({ length: 42 }, (_, i) => {
    const d = i - offset + 1
    return d >= 1 && d <= dias ? d : null
  })
}

/**
 * Date, date-time and month picker drawn by the design system. Replaces
 * `<input type="date|datetime-local|month">`, whose popup is an operating
 * system widget that ignores every style in the app. The popover is portalled
 * and fixed-positioned so a `Modal` with `overflow-y-auto` cannot clip it.
 */
export function DatePicker({
  id,
  value,
  onChange,
  mode = 'date',
  min,
  max,
  placeholder,
  required,
  disabled,
  invalid,
  name,
  'aria-label': ariaLabel,
}: DatePickerProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const inicial = parseDia(value) ?? parseDia(hoyIso())!
  const [vistaY, setVistaY] = useState(inicial.y)
  const [vistaM, setVistaM] = useState(inicial.m)
  const [foco, setFoco] = useState(inicial.d)

  const minDia = min?.slice(0, mode === 'month' ? 7 : 10)
  const maxDia = max?.slice(0, mode === 'month' ? 7 : 10)
  const fueraDeRango = useCallback(
    (clave: string) => (minDia != null && minDia !== '' && clave < minDia) || (maxDia != null && maxDia !== '' && clave > maxDia),
    [minDia, maxDia],
  )

  function abrir() {
    const p = parseDia(value) ?? parseDia(hoyIso())!
    setVistaY(p.y)
    setVistaM(p.m)
    setFoco(p.d)
    setPos(null)
    setOpen(true)
  }

  const cerrar = useCallback((devolverFoco = true) => {
    setOpen(false)
    if (devolverFoco) triggerRef.current?.focus()
  }, [])

  // Position after the popover renders so its real height decides whether it
  // fits below the trigger or has to flip above it.
  useLayoutEffect(() => {
    if (!open) return
    function ubicar() {
      const trigger = triggerRef.current
      const pop = popoverRef.current
      if (!trigger || !pop) return
      const r = trigger.getBoundingClientRect()
      const h = pop.offsetHeight
      const w = pop.offsetWidth
      const abajo = window.innerHeight - r.bottom
      const top = abajo < h + 8 && r.top > abajo ? r.top - h - 4 : r.bottom + 4
      const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8)
      setPos({ top, left })
    }
    ubicar()
    window.addEventListener('resize', ubicar)
    window.addEventListener('scroll', ubicar, true)
    return () => {
      window.removeEventListener('resize', ubicar)
      window.removeEventListener('scroll', ubicar, true)
    }
  }, [open, mode])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      cerrar(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, cerrar])

  // Roving focus: the focused day button follows `foco` as the arrows move it.
  useEffect(() => {
    if (!open || mode === 'month') return
    popoverRef.current?.querySelector<HTMLButtonElement>(`[data-dia="${foco}"]`)?.focus()
  }, [open, mode, foco, vistaY, vistaM])

  function moverMes(delta: number) {
    const fecha = new Date(vistaY, vistaM + delta, 1)
    setVistaY(fecha.getFullYear())
    setVistaM(fecha.getMonth())
    setFoco((d) => Math.min(d, new Date(fecha.getFullYear(), fecha.getMonth() + 1, 0).getDate()))
  }

  function horaActual(): string {
    return mode === 'datetime' && value.length >= 16 ? value.slice(11, 16) : '00:00'
  }

  function elegirDia(d: number) {
    const dia = isoDia(vistaY, vistaM, d)
    if (fueraDeRango(dia)) return
    if (mode === 'datetime') {
      // Stays open: the time row below still has to be confirmed.
      onChange(`${dia}T${horaActual()}`)
      setFoco(d)
      return
    }
    onChange(dia)
    cerrar()
  }

  function elegirMes(m: number) {
    const clave = `${vistaY}-${pad(m + 1)}`
    if (fueraDeRango(clave)) return
    onChange(clave)
    cerrar()
  }

  function cambiarHora(hh: string, mm: string) {
    const dia = parseDia(value) ? value.slice(0, 10) : isoDia(vistaY, vistaM, foco)
    onChange(`${dia}T${hh}:${mm}`)
  }

  function irAHoy() {
    const hoy = hoyIso()
    const p = parseDia(hoy)!
    setVistaY(p.y)
    setVistaM(p.m)
    setFoco(p.d)
    if (mode === 'month') return elegirMes(p.m)
    if (fueraDeRango(hoy)) return
    if (mode === 'datetime') return onChange(`${hoy}T${horaActual()}`)
    onChange(hoy)
    cerrar()
  }

  function onGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const diasMes = new Date(vistaY, vistaM + 1, 0).getDate()
    const pasos: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (event.key in pasos) {
      event.preventDefault()
      const destino = foco + pasos[event.key]
      if (destino < 1) {
        const prevDias = new Date(vistaY, vistaM, 0).getDate()
        moverMes(-1)
        setFoco(prevDias + destino)
      } else if (destino > diasMes) {
        moverMes(1)
        setFoco(destino - diasMes)
      } else {
        setFoco(destino)
      }
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault()
      moverMes(event.key === 'PageUp' ? -1 : 1)
    }
  }

  function onPopoverKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      // stopPropagation: the popover is a React child of any Modal it sits in,
      // and Escape would otherwise close the whole modal too.
      event.preventDefault()
      event.stopPropagation()
      cerrar()
    }
  }

  const texto = formatear(value, mode)
  const hoy = hoyIso()
  const [hh, mm] = horaActual().split(':')
  const navBtn =
    'flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink'
  const footerBtn =
    'rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink'

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-label={ariaLabel}
        data-invalid={invalid || undefined}
        onClick={() => (open ? cerrar() : abrir())}
        className={`flex w-full items-center justify-between gap-2 rounded-md border bg-control px-3 py-2 text-left text-[13.5px] transition-colors hover:border-muted-2 focus:outline-none focus-visible:border-ink focus-visible:ring-1 focus-visible:ring-ink disabled:opacity-50 ${
          invalid ? 'border-alerta-ink' : open ? 'border-ink' : 'border-control-line'
        } ${texto ? 'text-ink' : 'text-muted'}`}
      >
        <span className="truncate">
          {texto || placeholder || (mode === 'month' ? 'Elegí un mes' : 'dd/mm/aaaa')}
        </span>
        <CalendarIcon />
      </button>
      {name && <input type="hidden" name={name} value={value} />}

      {open && (
        <Portal>
          <div
            ref={popoverRef}
            role="dialog"
            aria-modal="false"
            aria-label={mode === 'month' ? 'Elegir mes' : 'Elegir fecha'}
            onKeyDown={onPopoverKeyDown}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
            className="fixed z-[60] w-[17.5rem] rounded-lg border border-control-line bg-control p-3 shadow-[0_10px_28px_rgb(0_0_0/0.18)] motion-safe:animate-[fadeUp_0.12s_ease-out]"
          >
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label={mode === 'month' ? 'Año anterior' : 'Mes anterior'}
                className={navBtn}
                onClick={() => (mode === 'month' ? setVistaY((y) => y - 1) : moverMes(-1))}
              >
                <Chevron dir="left" />
              </button>
              <span className="text-[13.5px] font-semibold capitalize text-text" aria-live="polite">
                {mode === 'month' ? vistaY : `${MESES[vistaM]} ${vistaY}`}
              </span>
              <button
                type="button"
                aria-label={mode === 'month' ? 'Año siguiente' : 'Mes siguiente'}
                className={navBtn}
                onClick={() => (mode === 'month' ? setVistaY((y) => y + 1) : moverMes(1))}
              >
                <Chevron dir="right" />
              </button>
            </div>

            {mode === 'month' ? (
              <div className="grid grid-cols-3 gap-1">
                {MESES_CORTOS.map((nombre, m) => {
                  const clave = `${vistaY}-${pad(m + 1)}`
                  const elegido = value.slice(0, 7) === clave
                  const deshabilitado = fueraDeRango(clave)
                  return (
                    <button
                      key={nombre}
                      type="button"
                      disabled={deshabilitado}
                      aria-pressed={elegido}
                      onClick={() => elegirMes(m)}
                      className={`rounded-md py-2 text-[13px] capitalize transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ink disabled:cursor-not-allowed disabled:opacity-35 ${
                        elegido ? 'bg-block font-semibold text-block-ink' : 'text-ink hover:bg-hover'
                      } ${clave === hoy.slice(0, 7) && !elegido ? 'ring-1 ring-inset ring-line-2' : ''}`}
                    >
                      {nombre}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div role="grid" onKeyDown={onGridKeyDown}>
                <div role="row" className="grid grid-cols-7">
                  {DIAS.map((d) => (
                    <span
                      key={d}
                      role="columnheader"
                      className="py-1 text-center font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted"
                    >
                      {d}
                    </span>
                  ))}
                </div>
                <div role="row" className="grid grid-cols-7 gap-y-0.5">
                  {semanasDelMes(vistaY, vistaM).map((d, i) => {
                    if (d === null) return <span key={`v-${i}`} role="gridcell" />
                    const dia = isoDia(vistaY, vistaM, d)
                    const elegido = value.slice(0, 10) === dia
                    const deshabilitado = fueraDeRango(dia)
                    return (
                      <span key={dia} role="gridcell" className="flex justify-center">
                        <button
                          type="button"
                          data-dia={d}
                          tabIndex={d === foco ? 0 : -1}
                          disabled={deshabilitado}
                          aria-pressed={elegido}
                          aria-label={`${d} de ${MESES[vistaM]} de ${vistaY}`}
                          onClick={() => elegirDia(d)}
                          className={`h-8 w-8 rounded-md text-[13px] tabular-nums transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-ink disabled:cursor-not-allowed disabled:opacity-35 ${
                            elegido ? 'bg-block font-semibold text-block-ink' : 'text-ink hover:bg-hover'
                          } ${dia === hoy && !elegido ? 'ring-1 ring-inset ring-line-2 font-semibold' : ''}`}
                        >
                          {d}
                        </button>
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            {mode === 'datetime' && (
              <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
                <span className="text-[12.5px] text-muted">Hora</span>
                <Select
                  aria-label="Hora"
                  value={hh}
                  onChange={(e) => cambiarHora(e.target.value, mm)}
                  className="w-auto"
                >
                  {HORAS.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </Select>
                <span className="text-muted">:</span>
                <Select
                  aria-label="Minutos"
                  value={mm}
                  onChange={(e) => cambiarHora(hh, e.target.value)}
                  className="w-auto"
                >
                  {MINUTOS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
              {!required && value ? (
                <button
                  type="button"
                  className={footerBtn}
                  onClick={() => {
                    onChange('')
                    cerrar()
                  }}
                >
                  Borrar
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-1">
                <button type="button" className={footerBtn} onClick={irAHoy}>
                  {mode === 'month' ? 'Este mes' : 'Hoy'}
                </button>
                {mode === 'datetime' && (
                  <button
                    type="button"
                    className="rounded-md bg-block px-3 py-1.5 text-[12.5px] font-semibold text-block-ink transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-1 focus-visible:ring-ink"
                    onClick={() => cerrar()}
                  >
                    Listo
                  </button>
                )}
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}

function CalendarIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0 text-muted">
      <rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="8" height="12" viewBox="0 0 8 12" fill="none" aria-hidden>
      <path
        d={dir === 'left' ? 'M6.5 1 1.5 6l5 5' : 'M1.5 1l5 5-5 5'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
