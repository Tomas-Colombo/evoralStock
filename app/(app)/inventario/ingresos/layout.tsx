import { redirect } from 'next/navigation'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'

/**
 * Gate de /inventario/ingresos (lista, [id], nuevo): además de `inventario.ver`
 * del layout padre, exige `inventario.ver_ingresos`.
 */
export default async function IngresosLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await verifySession()
  try {
    await requireModuleRole(session, 'inventario', 'ver_ingresos')
  } catch (error) {
    if (error instanceof AuthorizationError) {
      redirect(`/no-autorizado?e=${error.reason}`)
    }
    throw error
  }

  return <>{children}</>
}
