import { TarjetaAcceso } from '@/components/shell/TarjetaAcceso'

const TARJETAS_CONFIG = [
  {
    href: '/precios/reglas',
    titulo: 'Reglas de precios',
    descripcion:
      'Margen, descuentos, recargos por forma de pago. Cascada: producto > categoría > proveedor > global.',
  },
  {
    href: '/precios/cuentas',
    titulo: 'Cuentas de cobro',
    descripcion:
      'Dónde entra el dinero: caja, banco, billetera virtual. Y el tarifario de cada una: cuánto retiene el procesador y en cuántos días acredita.',
  },
  {
    href: '/precios/cotizacion',
    titulo: 'Cotización USD',
    descripcion:
      'Tipo de cambio oficial para conversión de costos: modo automático desde el BCRA o valor manual.',
  },
] as const

/**
 * Tres tarjetas estáticas de navegación de la home de Precios y Cuentas.
 * Compartidas entre `page.tsx` y `loading.tsx` para que no diverjan.
 */
export function TarjetasConfigPrecios() {
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {TARJETAS_CONFIG.map((t, i) => (
        <TarjetaAcceso
          key={t.href}
          href={t.href}
          rotulo="Configurar"
          titulo={t.titulo}
          descripcion={t.descripcion}
          marca={
            <span className="font-mono text-[11px] text-dim">{String(i + 1).padStart(2, '0')}</span>
          }
        />
      ))}
    </section>
  )
}
