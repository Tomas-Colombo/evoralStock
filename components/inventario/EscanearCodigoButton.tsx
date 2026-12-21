'use client'

import { useState } from 'react'
import { QrScanner } from '@/components/inventario/QrScanner'
import { Button } from '@/components/ui/Button'
import { CameraIcon } from '@/components/ui/CameraIcon'
import { Modal } from '@/components/ui/Modal'

/**
 * Botón con ícono de cámara que abre el escáner QR/código en un modal y
 * entrega el texto leído a `onCodigo` tras cerrar el diálogo.
 */
export function EscanearCodigoButton({
  onCodigo,
  disabled = false,
}: {
  onCodigo: (codigo: string) => void
  disabled?: boolean
}) {
  const [camaraOpen, setCamaraOpen] = useState(false)

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => setCamaraOpen(true)}
        disabled={disabled}
        aria-label="Escanear código con cámara"
        title="Escanear código con cámara"
      >
        <CameraIcon />
      </Button>

      <Modal open={camaraOpen} title="Escanear código" onClose={() => setCamaraOpen(false)}>
        <QrScanner
          onDetected={(code) => {
            setCamaraOpen(false)
            onCodigo(code)
          }}
          onClose={() => setCamaraOpen(false)}
        />
      </Modal>
    </>
  )
}
