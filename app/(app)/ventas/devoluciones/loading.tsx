import { PageBand } from '@/components/shell/PageBand'
import { SkeletonTable } from '@/components/shell/PageSkeleton'

export default function LoadingDevoluciones() {
  return (
    <>
      <PageBand
        breadcrumb={['Ventas', 'Devoluciones y cambios']}
        title="Devoluciones y cambios"
        backHref="/ventas"
        kpis={[
          { label: 'Devoluciones', value: '—' },
          { label: 'Cambios', value: '—' },
          { label: 'Devuelto a clientes', value: '—' },
          { label: 'Diferencias cobradas', value: '—' },
        ]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6" aria-busy="true">
        <SkeletonTable title="Prendas que volvieron" rows={8} />
      </main>
    </>
  )
}
