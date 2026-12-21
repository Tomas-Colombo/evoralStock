import { BandAction } from '@/components/shell/BandAction'
import { SkeletonTopbar } from '@/components/shell/PageSkeleton'
import { TarjetasConfigPrecios } from './_components/TarjetasConfigPrecios'

/**
 * Estado de carga instantáneo de la home de Precios y Cuentas.
 *
 * Solo los cuatro contadores de la franja dependen de datos; las tres tarjetas
 * de acceso y la acción principal son estáticas y se pintan completas.
 * La tabla de ganancia proyectada depende de un permiso, así que no se esboza.
 */
export default function LoadingPrecios() {
  return (
    <>
      <SkeletonTopbar
        title="Precios y Cuentas"
        subtitle="Cascada de precios: producto › categoría › proveedor › global"
        actions={
          <BandAction
            href="/precios/control"
            tone="primary"
            title="Control de precios"
            description="Ver productos desactualizados y aplicar recálculo (individual o masivo)."
          />
        }
        kpis={[
          { label: 'Reglas activas' },
          { label: 'Precios desactualizados' },
          { label: 'Sin precio' },
          { label: 'Con margen aplicado' },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6" aria-busy="true">
        <TarjetasConfigPrecios />
      </main>
    </>
  )
}
