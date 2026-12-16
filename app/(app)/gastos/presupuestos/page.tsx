import { Topbar } from '@/components/shell/Topbar'
import { verifySession } from '@/lib/dal/session'
import { listCategoriasGasto } from '@/lib/dal/gastos/gasto'
import { PresupuestosView } from './_components/PresupuestosView'

export default async function PresupuestosPage() {
  const session = await verifySession()
  const cats = await listCategoriasGasto()
  return (
    <>
      <Topbar title="Presupuestos por categoría" session={session} backHref="/gastos" />
      <main className="flex-1 p-4 sm:p-6">
        <PresupuestosView
          initial={cats.map((c) => ({
            id: c.id_categoria_gasto,
            nombre: c.nombre,
            presupuesto: c.presupuesto_mensual,
            activa: c.activa,
            fechaBaja: c.fecha_baja,
          }))}
        />
      </main>
    </>
  )
}
