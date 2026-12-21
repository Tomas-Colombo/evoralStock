'use client'

import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { Button } from '@/components/ui/Button'

/**
 * Escáner de QR por cámara (web). Usa @zxing/browser sobre getUserMedia con
 * la cámara trasera (`facingMode: environment`). Escaneo continuo: cada
 * lectura dispara `onDetected`. Un código que sigue frente a la cámara no se
 * vuelve a leer: hay que alejarlo y apuntar de nuevo. El consumidor decide qué
 * hacer con el texto (puede ser un QR de ítem o un SKU tipeado en un rótulo).
 *
 * El resultado se muestra SOBRE la imagen, que es donde se está mirando: antes
 * la prenda aparecía en una lista más abajo y no se notaba que había entrado.
 *
 * Requiere contexto seguro (HTTPS o localhost) — getUserMedia no corre en
 * HTTP plano.
 */
export function QrScanner({
  onDetected,
  onClose,
  agregados,
  aviso,
  dedupeMs = 1500,
}: {
  /** Si devuelve una promesa, no se lee otro código hasta que termine. */
  onDetected: (text: string) => void | Promise<void>
  onClose: () => void
  /** Nombres de lo ya cargado, en orden de carga. Al crecer, avisa cuál entró. */
  agregados?: readonly string[]
  /** Por qué la lectura no se cargó, o qué falta para cargarla. */
  aviso?: string | null
  /** Cuánto tiene que estar fuera de cuadro un código para volver a leerlo (ms). */
  dedupeMs?: number
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const lastRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 })
  const [error, setError] = useState<string | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const leyendoRef = useRef(false)

  const cantidad = agregados?.length ?? 0
  const [cantidadPrevia, setCantidadPrevia] = useState(cantidad)
  const [agregado, setAgregado] = useState<string | null>(null)
  if (cantidad !== cantidadPrevia) {
    setCantidadPrevia(cantidad)
    setAgregado(cantidad > cantidadPrevia ? (agregados?.[cantidad - 1] ?? null) : null)
  }

  // El lector se crea una sola vez; sin este ref usaría para siempre el
  // `onDetected` del primer render, con la lista vacía de ese momento.
  const onDetectedRef = useRef(onDetected)
  useEffect(() => {
    onDetectedRef.current = onDetected
  })

  // Muchas veces se mira la prenda y no la pantalla. iOS no lo soporta.
  useEffect(() => {
    if (agregado) navigator.vibrate?.(80)
  }, [agregado, cantidad])

  useEffect(() => {
    let cancelled = false
    const reader = new BrowserMultiFormatReader()

    reader
      .decodeFromConstraints(
        { video: { facingMode: 'environment' } },
        videoRef.current!,
        (result) => {
          if (!result) return
          const text = result.getText().trim()
          const now = Date.now()
          if (text === lastRef.current.text && now - lastRef.current.ts < dedupeMs) {
            lastRef.current.ts = now
            return
          }
          // Sin registrarlo: si sigue en cuadro, se lee al terminar el anterior.
          if (leyendoRef.current) return
          lastRef.current = { text, ts: now }
          const enCurso = onDetectedRef.current(text)
          if (!enCurso) return
          leyendoRef.current = true
          setLeyendo(true)
          void enCurso.finally(() => {
            leyendoRef.current = false
            setLeyendo(false)
          })
        },
      )
      .then((controls) => {
        if (cancelled) {
          controls.stop()
          return
        }
        controlsRef.current = controls
      })
      .catch((e: unknown) => {
        setError(traducirErrorCamara(e))
      })

    return () => {
      cancelled = true
      controlsRef.current?.stop()
    }
    // dedupeMs es estable por diseño; el efecto corre una sola vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="mx-auto w-full max-w-xs space-y-3">
      <div className="relative overflow-hidden rounded-lg border border-border bg-black">
        <video
          ref={videoRef}
          className="aspect-[4/3] w-full object-cover"
          muted
          playsInline
        />
        {/* Mira de encuadre */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="aspect-square h-1/2 rounded-lg border-2 border-band-ink/80" />
        </div>

        {agregado && !aviso && !leyendo && (
          <div
            key={cantidad}
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden items-center justify-center bg-black/40 opacity-0 motion-safe:flex motion-safe:animate-[lecturaOk_0.9s_ease-out]"
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-block text-3xl font-bold text-block-ink">
              ✓
            </span>
          </div>
        )}

        <Button
          variant="bare"
          className="absolute right-2 top-2 min-h-[44px] bg-black/60 px-3 text-xs text-band-ink"
          onClick={onClose}
        >
          Cerrar cámara
        </Button>

        {!error && (
          <div role="status" aria-live="polite" className="absolute inset-x-0 bottom-0 text-sm">
            {leyendo ? (
              <p className="bg-black/60 px-3 py-2 text-center text-band-ink">Buscando…</p>
            ) : aviso ? (
              <p className="bg-alerta-ink px-3 py-2 font-medium text-alerta-on">{aviso}</p>
            ) : agregado ? (
              <p className="flex items-baseline gap-2 bg-block px-3 py-2 text-block-ink">
                <span className="min-w-0 flex-1 truncate font-semibold">✓ {agregado}</span>
                <span className="shrink-0 text-xs opacity-90">{cantidad} en la lista</span>
              </p>
            ) : (
              <p className="bg-black/60 px-3 py-2 text-center text-xs text-band-ink">
                Apuntá al código
              </p>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="rounded-md border border-warn/40 bg-warn/10 p-3 text-sm text-warn-ink">
          {error}
        </p>
      )}
    </div>
  )
}

function traducirErrorCamara(e: unknown): string {
  const name = (e as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Permiso de cámara denegado. Habilitá el acceso en el navegador y reintentá.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No se encontró una cámara disponible en este dispositivo.'
  }
  if (name === 'NotReadableError') {
    return 'La cámara está en uso por otra aplicación.'
  }
  return 'No se pudo iniciar la cámara. Verificá que estés en HTTPS y que el navegador tenga permiso.'
}
