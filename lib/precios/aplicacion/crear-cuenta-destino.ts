import 'server-only'

import { createCuentaDestino } from '@/lib/dal/ventas/cuenta-destino'
import { createArancelCobro } from '@/lib/dal/ventas/arancel'
import type { MedioPago, TipoCuentaDestino } from '@/lib/types/ventas'

/**
 * Alta de cuenta destino con sus aranceles iniciales por medio de pago.
 * Si algún arancel falla, la cuenta queda creada y se informa el conteo
 * en `arancelesFallidos`.
 */
export async function crearCuentaDestinoConAranceles(input: {
  tenantId: string
  nombre: string
  tipo: TipoCuentaDestino
  titular?: string | null
  identificador?: string | null
  retenciones?: {
    ret_iva_pct: number
    ret_ganancias_pct: number
    ret_iibb_pct: number
    imp_deb_cred_pct: number
  }
  aranceles?: Array<{
    medio: MedioPago
    arancelPct: number
    ivaArancelPct: number
    diasAcreditacion: number
  }>
}): Promise<
  { ok: true; data: { id: string; arancelesFallidos: number } } | { ok: false; reason: string }
> {
  try {
    const row = await createCuentaDestino({
      id_tenant: input.tenantId,
      nombre: input.nombre.trim(),
      tipo: input.tipo,
      titular: input.titular?.trim() || null,
      identificador: input.identificador?.trim() || null,
      ...(input.retenciones ?? {}),
    })

    let arancelesFallidos = 0
    for (const a of input.aranceles ?? []) {
      try {
        await createArancelCobro(input.tenantId, {
          id_cuenta_destino: row.id_cuenta_destino,
          medio: a.medio,
          // Comodín: aplica a cualquier plan. El tarifario por plan se afina
          // después, desde el panel de la cuenta.
          cuotas: null,
          arancel_pct: a.arancelPct,
          iva_arancel_pct: a.ivaArancelPct,
          dias_acreditacion: a.diasAcreditacion,
        })
      } catch {
        arancelesFallidos++
      }
    }

    return { ok: true, data: { id: row.id_cuenta_destino, arancelesFallidos } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
