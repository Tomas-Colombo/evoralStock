# Spec — altas-atomicas / inventario, precios, revendedoras

**Change**: `altas-atomicas` · **Requisitos**: `REQ-ALTA-01…05` · **Decisiones**: Etapa 3b

## 1. Requisitos

### REQ-ALTA-01 — Alta atómica de ingreso completo (`sp_crear_ingreso_completo`)

El alta de un ingreso completo (cabecera + líneas/productos + confirmación) MUST ejecutarse en una única transacción mediante `sp_crear_ingreso_completo`, devolviendo `jsonb {id_ingreso, items_generados}`. MUST NOT quedar un ingreso borrador ni productos nuevos si falla el import o la confirmación.

- **Feliz**: Dado un usuario con `inventario.crear` (y `inventario.cargar_costos` si hay costos), al llamar `sp_crear_ingreso_completo` con líneas válidas, crea la cabecera, importa las líneas vía `sp_importar_remito` y confirma vía `sp_confirmar_ingreso`, retornando `{id_ingreso, items_generados}`.
- **N1**: Operador sin `inventario.crear` (o con costos sin `inventario.cargar_costos`) o sesión revendedora → rechazo `no-permission` (`42501`).
- **N2**: `p_id_proveedor` inexistente o de otro tenant → rechazo `proveedor-not-found`; `p_agregar_a_ingreso` inexistente o de otro tenant → rechazo `ingreso-not-found`.
- **N3**: Ingreso de `consignacion` con módulos `consignaciones` o `rendiciones` apagados → `module-disabled` en alta nueva, o `tipo-ingreso-invalido` cuando proviene de `p_agregar_a_ingreso`.
- **N4**:
  - Una línea válida (producto nuevo) + una línea con producto inexistente → rollback total: 0 ingresos y 0 productos nuevos.
  - Consignación sin proveedor → `proveedor-requerido`, tanto en alta nueva como si el origen de `p_agregar_a_ingreso` no tiene proveedor.
  - Remito ya existente para el mismo proveedor (`null` agrupado con `null`) sin `p_agregar_a_ingreso` → `remito-duplicado: <numero>`.
  - Violación de `ingreso_mercaderia_remito_uniq` en el insert de cabecera → `parte-remito-conflicto` si `p_agregar_a_ingreso` está presente, o `remito-duplicado: <numero>` si no.
  - `p_agregar_a_ingreso` en estado borrador → `ingreso-no-confirmado`; cancelado → `ingreso-ya-cancelado`; sin remito → `ingreso-sin-remito`.
  - Dos llamadas paralelas con `p_agregar_a_ingreso` sobre el mismo origen (lock `for update` sobre el origen y cálculo posterior de `max(numero_parte) + 1` incluyendo cancelados) → asignan partes correlativas 2 y 3 sin colisión.

### REQ-ALTA-02 — Alta atómica de producto completo (`sp_crear_producto_completo`)

El alta de producto con costo inicial opcional y stock inicial opcional (por ingreso o directo) MUST ejecutarse en una única transacción mediante `sp_crear_producto_completo`, devolviendo `jsonb {id_producto, items_creados}`. MUST NOT quedar un producto creado sin su costo o stock si falla algún paso posterior.

- **Feliz**:
  - Con proveedor y stock (ARS o USD): crea el producto vía `sp_create_producto` y genera el ingreso y sus ítems vía `sp_crear_ingreso_con_stock` con observación `'Ingreso automático al alta del producto'`.
  - Sin proveedor y con stock (con o sin costo > 0): crea el producto, registra costo vía `sp_set_costo_producto` (`motivo = 'costo inicial'`) si `costo > 0`, y genera stock vía `sp_crear_stock_directo`.
  - Sin stock y con costo > 0: crea el producto y registra costo vía `sp_set_costo_producto` (`motivo = 'costo inicial'`).
- **N1**: Operador sin `inventario.crear` (o con costo sin `inventario.cargar_costos`) o sesión revendedora → rechazo `no-permission` (`42501`).
- **N2**: Categoría o proveedor de otro tenant / inexistente → rechazo (`categoria-not-found` / `proveedor-not-found` / FK) y 0 productos creados.
- **N3**: `p_tipo_ingreso = 'consignacion'` con módulos `consignaciones` o `rendiciones` apagados → `module-disabled` y 0 productos creados.
- **N4**: Falla al cargar stock (ej. cantidad `0` con proveedor) → rollback total: el producto no existe en `producto`.

### REQ-ALTA-03 — Alta atómica de cuenta destino con retenciones y aranceles (`sp_crear_cuenta_destino`)

El alta de cuenta destino junto con sus retenciones fiscales y aranceles iniciales MUST ejecutarse en una única transacción mediante `sp_crear_cuenta_destino`, devolviendo `uuid`. MUST NOT quedar la cuenta creada si falla algún arancel.

- **Feliz**: Crea la cuenta destino (generando `id_cuenta_destino := gen_random_uuid()` antes del `insert`, sin `RETURNING` por policy restrictiva de `SELECT`), inserta los aranceles con `cuotas = null` y `vigente_desde = fn_hoy_tenant()`, y registra auditoría `'crear'`.
- **N1**: Operador sin `precios.crear` o sesión revendedora → rechazo `no-permission` (`42501`).
- **N2**: Sin tenant (`auth_tenant_id() is null`) → `no-tenant`. Los registros creados pertenecen exclusivamente a `auth_tenant_id()`.
- **N3**: No aplica (módulo `precios` es núcleo del sistema).
- **N4**: Dos aranceles del mismo `medio` en la misma alta → violación de `arancel_cobro_vigente_uk` (dejada pasar para traducción en `mensajes.ts`) y rollback total: la cuenta no existe. Nombre duplicado → `cuenta_destino_nombre_uk`.

### REQ-ALTA-04 — Marcado atómico de cuenta predeterminada (`sp_marcar_cuenta_predeterminada`)

El cambio de cuenta predeterminada MUST ejecutarse en una única transacción mediante `sp_marcar_cuenta_predeterminada(p_id, p_ip)`, bloqueando las cuentas del tenant en orden de `id_cuenta_destino` para evitar deadlocks. MUST NOT dejar al tenant sin cuenta predeterminada si `p_id` no existe.

- **Feliz**: Bloquea con `for update` las filas del tenant ordenadas por `id_cuenta_destino`, baja `es_predeterminada = false` en las demás, marca `es_predeterminada = true, activo = true` en `p_id` y audita la acción. Queda exactamente una cuenta predeterminada.
- **N1**: Operador sin `precios.editar` o sesión revendedora → rechazo `no-permission` (`42501`).
- **N2**: `p_id` inexistente o de otro tenant → rechazo `cuenta-not-found`, manteniendo intacta la predeterminada anterior del tenant.
- **N3**: No aplica (módulo `precios` es núcleo del sistema).
- **N4**: Llamadas concurrentes → serializadas por `for update order by id_cuenta_destino`; nunca viola `cuenta_destino_predeterminada_uk`.

### REQ-ALTA-05 — Alta atómica de revendedor con comisión y descarte compensatorio

El alta en base de datos de revendedor + comisión propia opcional MUST ejecutarse en una única transacción mediante `sp_crear_revendedora_con_comision`. Dado que la creación del usuario en Supabase Auth ocurre fuera de la transacción de Postgres, si la invitación falla (devuelve error o lanza excepción), la aplicación MUST ejecutar `sp_descartar_alta_revendedora(p_id)` para eliminar físicamente el alta recién creada.

- **Feliz**:
  - `sp_crear_revendedora_con_comision`: crea el revendedor vía `sp_crear_revendedora` y, si `p_porcentaje_fijo` no es null, crea la regla vía `sp_crear_regla_comision` (`ambito = 'revendedora'`, `vigente_desde = fn_hoy_tenant()`).
  - `sp_descartar_alta_revendedora`: elimina físicamente la fila de `revendedora` (cascada a `regla_comision` y `escala_comision`) y audita `'descartar-alta'`.
  - Flujo TS: si `inviteRevendedora` devuelve `{ ok: false }` → llama `descartarAltaRevendedora` y retorna el error original. Si `inviteRevendedora` lanza excepción → llama `descartarAltaRevendedora` y relanza. Si el descarte falla → `console.error` y retorna/relanza el error original.
- **N1**:
  - Operador sin `revendedoras.crear` o sesión revendedora → `no-permission` en ambos SPs.
  - Operador con `revendedoras.crear` pero sin `revendedoras.editar` al enviar comisión → `sp_crear_regla_comision` rechaza con `no-permission` y hace rollback del revendedor (0 revendedores).
- **N2**: `sp_descartar_alta_revendedora` con `p_id` de otro tenant o inexistente → `revendedora-not-found`.
- **N3**: Módulo `revendedoras` apagado → `modulo-revendedoras-deshabilitado`.
- **N4**:
  - `sp_descartar_alta_revendedora` sobre revendedor con `id_usuario is not null` → `acceso-duplicado`.
  - `sp_descartar_alta_revendedora` sobre revendedor con movimientos (ej. consignación) → `foreign_key_violation` capturada → `revendedora-con-movimientos`.

## 2. Matriz de permisos

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `sp_crear_ingreso_completo` | ok | `no-permission` | `no-permission` | `module-disabled` / `tipo-ingreso-invalido` (consig.) | `proveedor-not-found` / `ingreso-not-found` |
| `sp_crear_producto_completo` | ok | `no-permission` | `no-permission` | `module-disabled` (consig.) | `categoria-not-found` / `proveedor-not-found` |
| `sp_crear_cuenta_destino` | ok | `no-permission` | `no-permission` | — (núcleo) | `no-tenant` / aislado por `auth_tenant_id()` |
| `sp_marcar_cuenta_predeterminada` | ok | `no-permission` | `no-permission` | — (núcleo) | `cuenta-not-found` |
| `sp_crear_revendedora_con_comision` | ok | `no-permission` | `no-permission` | `modulo-revendedoras-deshabilitado` | aislado por `auth_tenant_id()` |
| `sp_descartar_alta_revendedora` | ok | `no-permission` | `no-permission` | `modulo-revendedoras-deshabilitado` | `revendedora-not-found` |

## 3. Cifras financieras

No aplica: el cambio vuelve atómicas cinco operaciones de alta/configuración existentes sin modificar fórmulas, criterios de imputación ni cifras financieras.

## 4. INVOKER contra RLS restrictiva

Todas las funciones nuevas son `SECURITY INVOKER` con `set search_path = public, extensions, pg_temp`.

- **`sp_crear_cuenta_destino`**: La policy `rlsp_cuenta_destino_select` exige `precios.ver`, mientras que el alta solo exige `precios.crear`. Para no depender de `RETURNING` sobre una fila que el llamador quizá no pueda leer por `SELECT`, el SP genera `v_id := gen_random_uuid()` antes del `insert` y lo usa en el `insert` de `arancel_cobro` y auditoría.
- **`sp_marcar_cuenta_predeterminada`**: Opera con `precios.editar`; las policies de `cuenta_destino` (`cuenta_destino_all_own_tenant`, `restrict_revendedora_cuenta_destino`) permiten al operador del tenant leer/actualizar sus propias cuentas.
- **Resto de SPs**: Los roles operativos de inventario y revendedoras poseen acceso a sus tablas; las sesiones revendedoras son rechazadas al inicio (`auth_tiene_permiso` / `auth_revendedora_id() is not null`).

## 5. Migraciones

- Se crea una migración nueva con el siguiente número libre (`00191_altas_atomicas.sql`), sin modificar ningún `sp_*` existente.
- Todas las funciones tienen `revoke all ... from public, anon`, `grant execute ... to authenticated`, `p_ip inet default null` al final y bloque `-- DOWN:` ejecutable con `drop function if exists`.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/dal/inventario/ingreso.ts` | `lib/inventario/aplicacion/crear-ingreso-completo.ts` | Wrapper RPC `spCrearIngresoCompleto` del dominio inventario/ingresos. |
| `lib/dal/inventario/producto.ts` | `lib/inventario/aplicacion/crear-producto.ts` | Wrapper RPC `spCrearProductoCompleto` del dominio inventario/productos. |
| `lib/dal/ventas/cuenta-destino.ts` | `app/(app)/precios/_actions/cuentas.ts` | Wrappers RPC `spCrearCuentaDestino` y `spMarcarCuentaPredeterminada`. |
| `lib/dal/revendedoras/revendedora.ts` | `lib/revendedoras/aplicacion/crear-revendedora.ts` | Wrappers RPC `spCrearRevendedoraConComision` y `spDescartarAltaRevendedora`. |
| `lib/revendedoras/dominio/comision.ts` | `lib/dal/revendedoras/comisiones.ts` | Helper compartido para armar el nombre de comisión fija (`Comisión fija X%`). |
| `lib/validation/precios.ts` | `app/(app)/precios/_actions/cuentas.ts` | Schema Zod `strictObject` para `crearCuentaDestinoAction`. |
| `tests/db/altas-atomicas.test.ts` | Suite `tests/db` | Tests de integración en DB real para `REQ-ALTA-01…05`. |
