import type { AnchoTicketMm } from '@/lib/configuracion/dominio/ancho-ticket'
import { montoTicket, type DatosTicket } from '@/lib/ventas/dominio/ticket'

/**
 * Medidas por rollo. El margen lateral es lo que el cabezal no alcanza: imprime
 * 72 mm de los 80, y 48 de los 58.
 */
const MEDIDAS: Record<AnchoTicketMm, { hoja: string; logo: string; nombre: string; total: string; monto: string }> = {
  80: {
    hoja: 'px-[4mm] text-[12px]',
    logo: 'max-h-[22mm] max-w-[50mm]',
    nombre: 'text-[24px]',
    total: 'text-[14px]',
    monto: 'text-[23px]',
  },
  58: {
    hoja: 'px-[5mm] text-[11px]',
    logo: 'max-h-[18mm] max-w-[40mm]',
    nombre: 'text-[19px]',
    total: 'text-[12px]',
    monto: 'text-[18px]',
  },
}

/**
 * El ticket, a la medida del rollo de la tienda. Todo en negro pleno sobre blanco, sin tokens
 * del tema: una térmica no tiene grises, y con el tema oscuro saldría claro
 * sobre claro.
 */
export function TicketVenta({
  datos,
  tienda,
  logo,
  anchoMm,
}: {
  datos: DatosTicket
  tienda: string
  /** Data URL ya preparado para papel (`logoParaImprimir`). */
  logo: string | null
  anchoMm: AnchoTicketMm
}) {
  const medidas = MEDIDAS[anchoMm]
  return (
    <div
      className={`bg-white pb-[5mm] pt-[4mm] font-sans leading-[1.35] text-black ${medidas.hoja}`}
      style={{ width: `${anchoMm}mm` }}
    >
      <div className="flex flex-col items-center text-center">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URL generado para esta impresión
          <img src={logo} alt={tienda} className={`object-contain ${medidas.logo}`} />
        ) : (
          <div className={`font-display leading-[1.1] [overflow-wrap:anywhere] ${medidas.nombre}`}>{tienda}</div>
        )}
        <div className="mt-[3mm] font-mono text-[11px] font-medium">
          {datos.fecha} · {datos.hora}
        </div>
      </div>

      <Corte />
      <Fila etiqueta="Venta" valor={datos.numero} />
      <Fila etiqueta="Cliente" valor={datos.cliente} />
      {datos.comprobantes.map((c) => (
        <Fila key={`${c.tipo}-${c.numero}`} etiqueta={c.tipo} valor={c.numero} />
      ))}
      <Corte />

      <ul className="space-y-[2mm]">
        {datos.lineas.map((l, i) => {
          const detalle = [
            l.talle && `Talle ${l.talle}`,
            l.cantidad > 1 && `${l.cantidad} x ${montoTicket(l.unitario)}`,
            l.estado,
          ].filter(Boolean)
          return (
            <li key={i} className="break-inside-avoid">
              <div className="flex items-baseline justify-between gap-[3mm]">
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{l.nombre}</span>
                <Monto valor={l.subtotal} />
              </div>
              {detalle.length > 0 && <div className="text-[11px]">{detalle.join(' · ')}</div>}
            </li>
          )
        })}
      </ul>

      <div className="mt-[3mm] flex flex-wrap items-baseline justify-between gap-[3mm] border-y-2 border-black py-[2mm]">
        <span className={`font-bold uppercase tracking-[0.06em] ${medidas.total}`}>Total</span>
        <span
          className={`ml-auto font-figure whitespace-nowrap font-bold leading-none [font-stretch:100%] ${medidas.monto}`}
        >
          {montoTicket(datos.total)}
        </span>
      </div>
      <div className="mt-[1mm] text-right text-[11px]">
        {datos.articulos === 1 ? '1 artículo' : `${datos.articulos} artículos`}
      </div>

      {datos.pagos.length > 0 && (
        <div className="mt-[2mm]">
          {datos.pagos.map((p, i) => (
            <div key={i}>
              <Fila etiqueta={p.medio} valor={montoTicket(p.monto)} numerico />
              {p.recibido !== null && p.vuelto !== null && (
                <>
                  <Fila etiqueta="Recibido" valor={montoTicket(p.recibido)} numerico />
                  <Fila etiqueta="Vuelto" valor={montoTicket(p.vuelto)} numerico />
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {datos.cuotas.length > 0 && (
        <>
          <Corte />
          <div className="mb-[1mm] font-semibold">Tus cuotas</div>
          {datos.cuotas.map((c) => (
            <Fila
              key={c.numero}
              etiqueta={`${c.numero}. Vence ${c.vence}`}
              valor={montoTicket(c.monto)}
              numerico
            />
          ))}
        </>
      )}

      <Corte />
      <div className="text-center">
        <div className="text-[13px] font-semibold">¡Gracias por tu compra!</div>
        {logo && <div className="[overflow-wrap:anywhere]">{tienda}</div>}
        <div className="mt-[2mm] text-[10px]">Documento no válido como factura</div>
      </div>
    </div>
  )
}

function Corte() {
  return <div aria-hidden className="my-[3mm] border-t border-dashed border-black" />
}

function Monto({ valor }: { valor: number }) {
  return (
    <span className="shrink-0 whitespace-nowrap font-mono font-medium">
      {montoTicket(valor)}
    </span>
  )
}

function Fila({ etiqueta, valor, numerico = false }: { etiqueta: string; valor: string; numerico?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-[3mm]">
      <span className={numerico ? 'min-w-0' : 'shrink-0'}>{etiqueta}</span>
      <span
        className={
          numerico
            ? 'shrink-0 whitespace-nowrap font-mono font-medium'
            : 'min-w-0 text-right font-semibold [overflow-wrap:anywhere]'
        }
      >
        {valor}
      </span>
    </div>
  )
}
