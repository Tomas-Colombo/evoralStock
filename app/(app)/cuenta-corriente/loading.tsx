import { SkeletonTable, SkeletonTopbar } from '@/components/shell/PageSkeleton'

export default function LoadingCuentaCorriente() {
  return (
    <>
      <SkeletonTopbar
        title="Cuenta corriente"
        subtitle="Saldos, vencimientos y pagos con proveedores por moneda."
        kpis={[{ label: 'Saldo' }, { label: 'Vencido' }]}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6" aria-busy="true">
        <SkeletonTable title="Proveedores" rows={8} />
      </main>
    </>
  )
}
