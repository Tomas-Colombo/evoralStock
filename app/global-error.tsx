'use client'

import { useEffect } from 'react'

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string }
  unstable_retry: () => void
}) {
  useEffect(() => {
    console.error('Error global de aplicación', { digest: error.digest ?? null })
  }, [error])

  return (
    <html lang="es-AR">
      <body className="min-h-screen flex items-center justify-center p-6 bg-canvas text-ink font-sans">
        <div className="max-w-md w-full rounded-lg border border-border bg-card p-8 text-center shadow-sm">
          <h2 className="text-xl font-semibold mb-2">Algo salió mal</h2>
          <p className="text-sm text-muted mb-6">
            Ocurrió un error inesperado en la aplicación. Probá recargar o intentar de nuevo.
          </p>
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="inline-flex items-center justify-center rounded-md bg-block px-4 py-2 text-sm font-semibold text-block-ink hover:opacity-90"
          >
            Intentar de nuevo
          </button>
        </div>
      </body>
    </html>
  )
}
