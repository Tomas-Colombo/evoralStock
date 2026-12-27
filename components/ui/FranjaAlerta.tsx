'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Button } from './Button'
import { Modal } from './Modal'

/**
 * Aviso urgente de una sola fila: muestra el primer caso y deja el resto detrás
 * de "+N más", en un modal. Una alerta que ocupa media pantalla empuja la tabla
 * fuera de la vista.
 */
export function FranjaAlerta({
  titulo,
  principal,
  detalle,
  href,
  total,
  children,
}: {
  titulo: string
  principal: string
  detalle: ReactNode
  /** A dónde lleva "Ver". */
  href: string
  /** Cantidad de casos, incluido el primero. */
  total: number
  /** Lista completa del modal; recibe cómo cerrarlo. */
  children: (cerrar: () => void) => ReactNode
}) {
  const [modalOpen, setModalOpen] = useState(false)
  const cerrar = () => setModalOpen(false)

  return (
    <>
      <section
        role="alert"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-alerta/25 bg-alerta-bg px-4 py-2.5 text-sm"
      >
        <span className="eyebrow text-alerta-ink">{titulo}</span>
        <span aria-hidden className="h-4 w-px bg-alerta-ink/30" />
        <span className="font-semibold">{principal}</span>
        <span className="font-mono text-xs tabular-nums text-alerta-ink">{detalle}</span>
        <span className="ml-auto flex items-center gap-2">
          {total > 1 && (
            <Button
              variant="bare"
              type="button"
              onClick={() => setModalOpen(true)}
              className="rounded-[4px] px-2 py-1 text-xs font-medium text-alerta-ink transition-colors hover:bg-card/50 focus-visible:ring-alerta-ink"
            >
              +{total - 1} más
            </Button>
          )}
          <Link
            href={href}
            className="rounded-[4px] bg-block px-3 py-1.5 text-[13px] font-semibold text-block-ink transition-opacity hover:opacity-90 active:translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-alerta-ink"
          >
            Ver
          </Link>
        </span>
      </section>

      <Modal open={modalOpen} onClose={cerrar} title={`${titulo} (${total})`} size="lg">
        <div className="grid max-h-[60vh] grid-cols-1 gap-2 overflow-y-auto md:grid-cols-2">
          {children(cerrar)}
        </div>
      </Modal>
    </>
  )
}

/** Fila del modal: texto a la izquierda, dato a la derecha. */
export function FranjaAlertaItem({
  href,
  onNavigate,
  titulo,
  subtitulo,
  children,
}: {
  href: string
  onNavigate: () => void
  titulo: string
  subtitulo?: ReactNode
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="flex items-center justify-between gap-3 rounded-md border border-line bg-panel-2 px-3 py-2.5 text-sm transition-colors hover:border-line-2 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <div className="min-w-0">
        <div className="font-medium truncate">{titulo}</div>
        {subtitulo && <div className="text-xs font-mono text-muted">{subtitulo}</div>}
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </Link>
  )
}
