'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { cssAislarHoja } from '@/components/impresion/cssAislarHoja'
import { logoParaImprimir } from '@/components/impresion/logoParaImprimir'
import { armarTicket, type DatosTicket } from '@/lib/ventas/dominio/ticket'
import type { CuotaFinanciadaRow } from '@/lib/types/cuotas'
import type { VentaConDetalle } from '@/lib/types/ventas'
import type { AnchoTicketMm } from '@/lib/configuracion/dominio/ancho-ticket'
import { TicketVenta } from './TicketVenta'

const MM_POR_PX = 25.4 / 96

export interface TiendaTicket {
  nombre: string
  logoUrl: string | null
  /** Ancho del rollo, de Configuración. */
  anchoTicketMm: AnchoTicketMm
}

export function ImprimirTicketButton({
  venta,
  cuotas,
  tienda,
}: {
  venta: VentaConDetalle
  cuotas: CuotaFinanciadaRow[]
  tienda: TiendaTicket
}) {
  const [preparando, setPreparando] = useState(false)
  // La hoja existe sólo mientras se imprime: su CSS oculta el resto de la app,
  // y montada siempre se comería cualquier otra impresión de la pantalla.
  const [hoja, setHoja] = useState<{ datos: DatosTicket; logo: string | null } | null>(null)

  async function imprimir() {
    setPreparando(true)
    const logo = tienda.logoUrl ? await logoParaImprimir(tienda.logoUrl) : null
    setHoja({ datos: armarTicket(venta, cuotas), logo })
    setPreparando(false)
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={imprimir} disabled={preparando || hoja !== null}>
        Imprimir ticket
      </Button>
      {hoja && (
        <HojaTicket datos={hoja.datos} logo={hoja.logo} tienda={tienda} onListo={() => setHoja(null)} />
      )}
    </>
  )
}

function HojaTicket({
  datos,
  logo,
  tienda,
  onListo,
}: {
  datos: DatosTicket
  logo: string | null
  tienda: TiendaTicket
  onListo: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [altoMm, setAltoMm] = useState<number | null>(null)

  // `@page` no acepta "80 mm por lo que haga falta": hay que medir el ticket ya
  // con su fuente y su logo, o sale cortado en dos hojas.
  useEffect(() => {
    let vigente = true
    async function medir() {
      const nodo = ref.current
      if (!nodo) return
      const fuentes = document.fonts?.ready
      const imagenes = [...nodo.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))
      await Promise.all([fuentes, ...imagenes])
      if (vigente) setAltoMm(Math.ceil(nodo.getBoundingClientRect().height * MM_POR_PX) + 1)
    }
    void medir()
    return () => {
      vigente = false
    }
  }, [])

  const alTerminar = useRef(onListo)
  useEffect(() => {
    alTerminar.current = onListo
  })

  useEffect(() => {
    if (altoMm === null) return
    // El título es el nombre que propone el navegador al guardar en PDF.
    const titulo = document.title
    document.title = `Ticket ${datos.fecha.replaceAll('/', '-')}`
    const listo = () => alTerminar.current()
    window.addEventListener('afterprint', listo)
    const espera = window.setTimeout(() => window.print(), 0)
    return () => {
      window.clearTimeout(espera)
      window.removeEventListener('afterprint', listo)
      document.title = titulo
    }
  }, [altoMm, datos.fecha])

  return createPortal(
    <>
      <div ref={ref} data-hoja-ticket aria-hidden className="fixed -left-[9999px] top-0">
        <TicketVenta datos={datos} tienda={tienda.nombre} logo={logo} anchoMm={tienda.anchoTicketMm} />
      </div>
      {altoMm !== null && (
        <style
          dangerouslySetInnerHTML={{
            __html: cssAislarHoja(
              'data-hoja-ticket',
              `size: ${tienda.anchoTicketMm}mm ${altoMm}mm; margin: 0;`,
              'html, body { background: white !important; }',
            ),
          }}
        />
      )}
    </>,
    document.body,
  )
}
