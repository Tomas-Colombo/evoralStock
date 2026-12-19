# Propuesta — devoluciones-y-anulaciones

**Estado**: aprobado por la persona (2026-12-18).

## 1. Problema

Cuando una prenda vuelve del cliente, el sistema no siempre sabe dónde está ni
cuánto se ganó. Todo lo que sigue se verificó leyendo el código; los puntos 1 a 3
los reprodujo además otro agente en la base local.

| # | Qué pasa hoy | Dónde | Consecuencia |
| --- | --- | --- | --- |
| 1 | **Stock fantasma**: al anular una venta se liberan todas sus prendas que figuren `vendido`, sin mirar si ya se habían devuelto o cambiado y las compró otra persona | `interno.fn_anular_venta_nucleo`, `00169` | La prenda queda disponible aunque la tenga otro cliente: se puede vender dos veces |
| 2 | **La devolución del cliente no repone stock**: la prenda queda en `devuelto_cliente` hasta que alguien la reponga desde su ficha, y la pantalla no lo avisa | `sp_registrar_devolucion_cliente`, `00156:4053`; decisión DC-12 de `finanzas-panel/design.md` | Mercadería sana que no se vende |
| 3 | **Consignación cerrada**: si se anula una venta de revendedora y su consignación ya se cerró, la prenda vuelve a ella pero no se puede devolver ni vender (`consignacion-no-activa`) | `fn_anular_venta_nucleo` | Prenda trabada |
| 4 | El **cambio de producto** en venta de revendedora tiene la misma falla que el punto 3 | `sp_registrar_cambio`, `00156:3751`, paso 8 | Prenda trabada |
| 5 | **Finanzas resta dos veces**: al anular una venta con una devolución previa, resta el total completo y también la devolución. Con un cambio previo, resta dos veces el costo de la prenda cambiada | `rf_finanzas_resultados`, `00156:4685` | Ventas netas y ganancia mal informadas |

El punto 5 no lo cubre ningún test: los de `finanzas.test.ts` usan ventas
distintas para la anulación y la devolución, y `finanzas-cambio.test.ts`
(test 2) no mira el costo.

## 2. Cómo debería funcionar

Una regla para todo: **cada prenda está en un solo lugar, y cada venta responde
solo por las prendas que todavía son suyas.**

| Operación | Dónde queda la prenda |
| --- | --- |
| Devolución del cliente | Disponible. Si se marca "Está fallada", queda en revisión |
| Cambio en el local | La que vuelve, igual que en la devolución. La que sale, vendida |
| Cambio en venta de revendedora | La que vuelve queda en poder de ella, y su consignación se reabre si estaba cerrada |
| Anular venta del local | Vuelven a disponible solo las prendas que no se devolvieron ni cambiaron antes |
| Anular venta de revendedora | Ídem, en poder de ella, y su consignación se reabre si estaba cerrada |
| Prenda en revisión | Se repone o se da de baja desde su ficha, como hoy |

## 3. Qué NO cambia (no-objetivos)

- La plata que se le devuelve al cliente: la cuenta de hoy es correcta
  (`tests/db/reversas.test.ts`, "Anular una venta ya devuelta en parte NO
  reintegra lo que ya se devolvió").
- Los bloqueos vigentes: venta rendida, liquidada, con incobrables o con cuotas
  abiertas; devolución sobre venta de revendedora.
- La máquina de estados (`is_transicion_item_valida`): todas las transiciones que
  se usan ya existen.
- No se crean estados, tablas ni funciones DEFINER.
- Elegir el destino al **anular**: si una prenda de la venta anulada está
  fallada, se da de baja desde su ficha, como hoy.
- **Costo de la prenda que vuelve** (límite conocido, cambio aparte): conserva el
  costo que tenía al venderse. Si en el medio se corrigió el costo de su ingreso
  en consignación, vuelve con el viejo, y corregir otra vez responde
  `costo-sin-cambios`. Resolverlo implica escribir costos desde un rol de ventas,
  que hoy no puede: necesita su propia decisión.

## 4. Decisiones que necesitan el OK de la persona

- **DR-DEV-01**: la devolución del cliente deja la prenda **disponible** por
  defecto. Con "Está fallada, dejar para revisar" queda en `devuelto_cliente`.
  Reemplaza la última oración de DC-12 ("queda en `devuelto_cliente` hasta que se
  reingrese"). El costo se recupera igual en los dos casos. **Cambia una cifra ya
  aprobada** del golden de `finanzas-panel` (escenario A): la prenda devuelta de S2
  deja de figurar en `devueltos_clientes` (20.000 → 0) y pasa a
  `mercaderia_terceros` (0 → 20.000), porque es de consignación. Ventas, costo,
  ganancia y caja de ese escenario no cambian.
- **DR-DEV-02**: la misma opción existe en el **cambio del local**, porque muchas
  prendas se cambian por falladas y hoy vuelven a la venta sin preguntar. En una
  venta de revendedora no aplica: la prenda vuelve a ella.
- **DR-DEV-03**: anular una venta no toca las prendas ya devueltas o cambiadas.
- **DR-DEV-04**: anular o cambiar **reabre** la consignación cerrada de la
  revendedora, y queda en la auditoría. Alternativa descartada: permitir
  devoluciones sobre una consignación cerrada, porque la prenda seguiría sin
  poder venderse y "cerrada" dejaría de significar "no le queda nada".
- **DR-DEV-05**: finanzas cuenta como anulado solo lo que quedaba vivo en la
  venta. Como el reporte se calcula en el momento, **los meses pasados en los que
  haya ocurrido este caso van a mostrar otro número**, el correcto.
- **DR-DEV-06**: el cambio evita casos nuevos; **no toca datos existentes**.
  `diagnostico.sql` (solo lectura) lista las prendas afectadas. Con ese resultado
  la persona decide si hace falta un arreglo aparte.

## 5. Convivencia con otros cambios

- **`correccion-costo`**: sin archivos en común. La implementación arranca cuando
  su Slice 3 esté commiteado, porque `pnpm gate:db` resetea la base local.
- **`rls-cerrado-por-defecto`** (sin aplicar): su registro de permisos por tabla
  no contempla estas lecturas y escrituras. Antes de aplicar sus fases 4 y 5 hay
  que sumar lo que detalla `specs/REQ-DEV.md §4`. Si no, la anulación dejaría de
  ver los cambios y volvería el stock fantasma sin dar error.
