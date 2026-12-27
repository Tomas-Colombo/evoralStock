import Link from 'next/link'

/** Nombre, talle y código de una unidad, para las tablas por prenda de Ventas. */
export function PrendaCelda({
  nombre,
  talle,
  qr,
  enlazar,
}: {
  nombre: string
  talle: string | null
  qr: string | null
  /** Enlaza el código a la ficha de la unidad: solo si puede ver inventario. */
  enlazar: boolean
}) {
  return (
    <>
      <div className="font-medium">
        {nombre}
        {talle && <span className="font-normal text-muted"> · Talle {talle}</span>}
      </div>
      {qr && (
        <div className="font-mono text-xs text-muted">
          {enlazar ? (
            <Link
              href={`/inventario/ficha/${encodeURIComponent(qr)}`}
              className="underline decoration-line-2 underline-offset-2 hover:decoration-ink"
            >
              {qr}
            </Link>
          ) : (
            qr
          )}
        </div>
      )}
    </>
  )
}
