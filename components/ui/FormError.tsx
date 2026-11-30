export interface FormErrorProps {
  message?: string | null
  className?: string
}

/**
 * Form-level error alert (`role="alert"`). Renders nothing when `message` is empty.
 */
export function FormError({ message, className = '' }: FormErrorProps) {
  if (!message) return null
  return (
    <div
      role="alert"
      className={`rounded-md border border-alerta-ink bg-alerta-bg px-3 py-2 text-sm text-alerta-ink ${className}`}
    >
      {message}
    </div>
  )
}
