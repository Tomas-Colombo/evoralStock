import { PageBand } from '@/components/shell/PageBand'
import { SkeletonTable } from '@/components/shell/PageSkeleton'

export default function LoadingDescuentos() {
  return (
    <>
      <PageBand
        breadcrumb={['Precios y Cuentas', 'Descuentos otorgados']}
        title="Descuentos otorgados"
        backHref="/precios"
        kpis={[
          { label: 'A precio de lista', value: '—' },
          { label: 'Descuentos', value: '—' },
          { label: 'Vendido', value: '—' },
          { label: 'Prendas con descuento', value: '—' },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6" aria-busy="true">
        <SkeletonTable title="Por descuento" rows={4} />
        <SkeletonTable title="Prendas vendidas con descuento" rows={8} />
      </main>
    </>
  )
}
