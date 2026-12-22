# Spec — numero-venta / ventas

**Change**: `numero-venta` · **Requisitos**: `REQ-NV-01…05` · **Decisiones**: `DR-NV-01…05`

Decisiones aprobadas:
- `DR-NV-01`: Una sola serie por tienda (`1, 2, 3…`), compartida entre local y revendedores.
- `DR-NV-02`: Las ventas existentes se numeran por `fecha`, `created_at`, `id_venta` (de la más vieja a la más nueva).
- `DR-NV-03`: Una venta anulada conserva su número; una venta que falla no gasta número.
- `DR-NV-04`: El número NO se muestra en el portal de revendedores (`rvp_*` y `app/(revendedora)` sin cambios).
- `DR-NV-05`: Es una referencia interna: no reemplaza al número de comprobante; `id_venta` sigue siendo la identidad y la URL.

## 1. Requisitos

### REQ-NV-01 — Numeración correlativa, única e inmutable por tienda
Cada fila en `venta` MUST tener `numero integer not null check (numero > 0)`, único por `(id_tenant, numero)`, asignado automáticamente por trigger `BEFORE INSERT OR UPDATE` (`SECURITY INVOKER`) desde un contador atómico `interno.venta_numero_seq` por `id_tenant`.

- **Feliz**: Primera venta del tenant recibe `numero = 1`; las siguientes reciben `2, 3…` sin huecos ante concurrencia ni diferencia entre `local` y `revendedora`.
- **N1**: Cualquier `numero` enviado en un `INSERT` se ignora (se asigna el del contador); un `UPDATE` que modifique `numero` MUST fallar con `venta-inmutable`.
- **N2**: Dos tenants distintos tienen series independientes (cada uno empieza en `1`) y no pueden leer ni alterar el contador ajeno.
- **N3**: No aplica a `venta` (el módulo `ventas` no es opcional; si el módulo `revendedoras` está apagado, `sp_registrar_venta_revendedora` falla antes del `INSERT` y no gasta número).
- **N4**: Si la transacción falla después de incrementar o por error en `sp_registrar_venta`, el rollback de Postgres revierte el incremento y no se gasta número; una venta anulada conserva su `numero`.

### REQ-NV-02 — Backfill ordenado de ventas existentes
Las ventas existentes al momento de la migración MUST recibir `numero` correlativo por tienda ordenado por `fecha asc, created_at asc, id_venta asc`, preservando `updated_at` (`venta_touch` deshabilitado durante el backfill) y dejando `interno.venta_numero_seq.ultimo` en el máximo por tenant.

- **Feliz**: Tenant con N ventas previas queda numerado `1..N` en orden cronológico y la siguiente venta recibe `N + 1`.
- **N1–N4**: No aplica (ejecución única de migración en bloque transaccional).

### REQ-NV-03 — Visualización uniforme en pantallas, ticket y Excel
En tablas y Excel el número va solo (`125`) bajo la columna `"N°"`, que es la primera: listado/búsqueda (quitando `"Líneas"`), historial del cliente, tabla de ventas del revendedor y Excel de ventas. En texto suelto se formatea con una única función pura (`"N° 125"`, sin ceros adelante): detalle (`"Venta N° 125 · <fecha y hora>"`) y ticket (renglón `"Venta"`).

- **Feliz**: La columna `"N°"` muestra solo el número; el título del detalle y el ticket muestran `"N° <numero>"`.
- **N1**: Portal de revendedores (`rvp_*` / `app/(revendedora)`) MUST NOT mostrar ni exponer `numero`.
- **N2–N4**: No aplica (solo presentación de datos ya filtrados por RLS).

### REQ-NV-04 — Búsqueda por número de venta
La búsqueda en ventas MUST interpretar `"7"`, `"#7"`, `"N° 7"`, `"Nº7"` y `"nro 7"` (máximo 9 dígitos) mediante función pura, consultar por `numero` exacto respetando el filtro de canal, permitir 1 o 2 dígitos (manteniendo mínimo 3 caracteres para texto común) y ubicar la coincidencia exacta primera sin que la desplace el tope de 20 resultados.

- **Feliz**: Buscar `"7"`, `"#7"`, `"N° 7"`, `"Nº7"` o `"nro 7"` devuelve primero la venta con `numero = 7` del canal activo.
- **N1**: Entrada con 10+ dígitos, `0`, negativos o formato no numérico devuelve `null` en el parser y no consulta por `numero`.
- **N2**: RLS por `id_tenant` garantiza 0 filas de otro tenant.
- **N3**: No aplica.
- **N4**: Si el canal filtrado no coincide con la venta `numero = 7`, no aparece en resultados.

### REQ-NV-05 — Revendedor visible en detalle de venta
Cuando `canal === 'revendedora'`, el detalle de venta MUST mostrar `"Revendedor"` con `nombre` y `apellido` (sin teléfono, email ni notas), como link a `/revendedores/[id]` solo si el usuario tiene `revendedoras.ver`, o texto plano si no lo tiene; si RLS impide leer el nombre, muestra `"Sin acceso al nombre"`. En ventas `local` no aparece y no va en el ticket.

- **Feliz**: Venta de revendedor muestra `"Revendedor"` con nombre y apellido (link si `revendedoras.ver`, texto si no).
- **N1**: Venta con `canal = 'revendedora'` cuyo registro `revendedora` no es legible por RLS → muestra `"Sin acceso al nombre"`.
- **N2**: Otro tenant → 0 filas en `getVentaConDetalle`.
- **N3–N4**: No aplica.

## 2. Matriz de permisos

No se crean ni modifican `sp_*`, `rf_*` ni `rvp_*`. El contador `interno.venta_numero_seq` tiene RLS restrictiva por tenant, exclusión de revendedora (`auth_revendedora_id() is null`) y `ventas.crear` en `SELECT`/`INSERT`/`UPDATE` (`DELETE` en `false`), además de `USAGE` sobre `interno` y permisos de tabla para `authenticated` y `service_role`.

| Objeto | Operador con `ventas.crear` | Operador sin `ventas.crear` | Revendedora (`sp_registrar_venta_revendedora`) | `service_role` | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `interno.venta_numero_seq` (vía trigger) | ok | rechazo RLS (`42501`) | ok (vía `DEFINER`) | ok | 0 filas / rechazo |

## 3. Cifras financieras

No aplica: el número de venta es una referencia interna correlativa que no altera totales, costos, márgenes, comisiones ni rendiciones.

## 4. INVOKER contra RLS restrictiva

- La función de trigger `interno.tg_asignar_numero_venta()` es `SECURITY INVOKER` con `set search_path = public, interno, pg_temp`.
- Quienes insertan en `venta` son `sp_registrar_venta` (`INVOKER`, exige `ventas.crear`), `sp_registrar_venta_revendedora` (`DEFINER`, corre como dueño y no sufre bloqueo RLS sobre `interno.venta_numero_seq`) y `service_role` en tests.
- En lectura de detalle (`getVentaConDetalle`), la tabla `revendedora` no tiene policy restrictiva de `SELECT` por permiso (solo aislamiento de tenant y `revendedora_propia`), por lo que un operador con `ventas.ver` lee `id_revendedora, nombre, apellido` y la UI cae a `"Sin acceso al nombre"` si llegara vacío.

## 5. Migraciones

- Siguiente número libre al implementar (`00189_numero_venta.sql`).
- No se modifican `sp_*` existentes ni `tg_venta_inmutable`.
- Incluye bloque `-- DOWN:` ejecutable completo.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/ventas/dominio/formato-numero.ts` | Título del detalle y ticket | Regla pura de formato `"N° 125"` en `lib/<modulo>/dominio/`. |
| `lib/ventas/dominio/busqueda.ts` | `buscar-ventas.ts` y tests unitarios | Parser puro de número de venta sin dependencias de red/DB. |
| `lib/types/ventas-ticket.ts` (o grupo extraído de `lib/types/ventas.ts`) | Consumidores de tipos de ticket/venta | Mantiene `lib/types/ventas.ts` debajo del tope de 500 líneas sin subir `TOPES`. |
| `app/(app)/ventas/[id]/_components/VentaResumenCard.tsx` (si aplica por tope) | `VentaDetalleView.tsx` | Subcomponente local del módulo ventas para mantener `VentaDetalleView.tsx` ≤ 500 líneas. |
