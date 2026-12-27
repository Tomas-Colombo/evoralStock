import { SkeletonTable, SkeletonTopbar } from '@/components/shell/PageSkeleton'

export default function LoadingCuentaCorrienteProveedor() {
  return (
    <>
      <SkeletonTopbar
        title="Cuenta corriente"
        kpis={[{ label: 'Saldo' }, { label: 'Vencido' }]}
        // Reserva la columna de acciones: sin esto los KPIs cambian de ancho al cargar.
        actions={<span aria-hidden />}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6" aria-busy="true">
        <SkeletonTable title="Facturas y cargos" rows={8} />
        <SkeletonTable title="Pagos" rows={4} />
      </main>
    </>
  )
}
