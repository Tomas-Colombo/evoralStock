# Supabase — Migrations

Migrations are plain SQL files in `supabase/migrations/`. They are applied by
the Supabase CLI:

- **Local**: `supabase start` / `supabase db reset` (needs Docker) applies them
  to the local stack for development and `tests/db/*`.
- **Production** (`utopia-dev`): link the project (`supabase link`) and apply
  via `npx supabase db push --remote`. Without `--remote` the CLI targets the
  LOCAL database and production stays behind. Add `--dry-run` to preview the list.

Do not paste migrations into a dashboard SQL Editor when using the CLI flow: it
bypasses the migration history that `db push` relies on.

## Migration naming convention

```
supabase/migrations/NNNNN_verb_scope.sql
```

- `NNNNN` — zero-padded 5-digit sequence number, applied in ascending order.
- `verb_scope` — snake_case description of what the migration does, e.g.
  `00002_tenant.sql`, `00008_auth_hook_tenant_id.sql`.

Each migration file MUST include a reversible **down-step** documented as a SQL
comment header at the top of the file (see "Rollback" below).

## Apply order

1. Run `pnpm gate:db` BEFORE pushing: it checks the DOWN of migrations missing
   from `origin/main`, so after the push it checks none.
2. Once green, the user runs `npx supabase db push --remote`.
3. Confirm production lists the new version, then push the code.

`supabase/seed.sql` is applied automatically on local resets only. `db push`
does not run it: apply it to `utopia-dev` with `npx supabase db push --remote --include-seed`
after all migrations have landed.

Vercel deploys `main` on every push (there is no CI and no `vercel.json` gate).
Apply pending migrations to `utopia-dev` BEFORE pushing code that depends on
them, or production runs new code against the old schema.

`supabase/seeds/seed_dev.sql` is a different thing: it is the **reseed**
script, run after emptying a development database so nobody has to retype
categories, suppliers, customers, payment accounts and pricing rules by hand.
It is not a migration, never runs against production, and is idempotent —
re-running it completes whatever is missing instead of duplicating rows. The
target tenants are the `v_subs` array on the first lines of the file.

`supabase/seeds/` contiene los scripts de desarrollo local (nunca corren en
producción ni están en `config.toml`):
- `seed_dev.sql` (gitignored): crea el único tenant local (`utopia-local` /
  `EvoralStock`), sus roles (`Administrador` y `Vendedor`), usuarios de auth y
  el `superadmin@utopia.test`. Idempotente; el array `v_subs` fija el tenant.
- `seed_datos_prueba.sql`: datos de prueba generales (ventas, cuotas,
  consignaciones, revendedoras y gastos) para `utopia-local`.
- `seed_cuenta_corriente.sql`: proveedores, ingresos en cuenta corriente,
  saldos iniciales y pagos en ARS/USD para `utopia-local`.

Load them locally with `pnpm db:seed:local` (los tres scripts en orden, against
the `supabase_db_utopia` container), or reset and seed in one step with
`pnpm db:reset:local`. `pnpm gate:db` resets without seeding, so run
`pnpm db:seed:local` again after it.

Products are deliberately out of scope (they come from the PDF importer), but
the **development admin user is not**: §12 writes it straight into
`auth.users`, so a `db reset` leaves the app loggable-into with no manual step.
Onboarding a real customer is still `npm run provision-tenant`, which also
creates the tenant and generates a random temporary password.

## Rollback

Every migration file's down-step is documented as a comment header at the top
of the file (e.g. `-- DOWN: drop table tenant;`). To roll back, copy the
down-step SQL from the affected migration(s) — in descending order — into the
dashboard SQL Editor of the project being rolled back, and run it.

## Auth Hook dashboard registration checklist

The Auth Hook function itself (`public.custom_access_token_hook`) is created by
a migration (see `design.md` §5/§14). Registering it as the active hook is a
**MANDATORY manual dashboard step** in Supabase (`utopia-dev` / production):

1. Open the Supabase dashboard for the project.
2. Go to **Auth → Hooks**.
3. Under **Custom Access Token**, click **Function**.
4. Select `public.custom_access_token_hook` from the dropdown.
5. Click **Save**.
6. Repeat steps 1–5 for every Supabase project created.

> **CRITICAL**: If this manual dashboard step is skipped on a newly provisioned Supabase project,
> issued JWT access tokens will NOT contain the `tenant_id` claim (nor `id_revendedora`), causing
> PostgreSQL RLS and application guards to immediately reject all authenticated user operations.

**Important (Módulo Revendedoras)**: the hook logic is extended by `00077_revendedora_id_usuario.sql`
and `00080_hook_seguridad_revendedora.sql` to inject the `id_revendedora` claim when a user has the
`Revendedora` role linked to a revendedora entity. After applying these migrations or provisioning a new
environment, verify that `public.custom_access_token_hook` is active in **Auth → Hooks**.

## Permission checks in sp_*

At the top of each `sp_*` body, check permissions via:
`if not (select auth_tiene_permiso('m', 'a')) then raise exception 'no-permission' using errcode = '42501'; end if;`
- **OR rule**: check the OR of all entry points (RPC Actions and calling SPs transitively). Always inspect real action guards, never a spec table.
- **New Actions**: any new Action hitting an existing `sp_*` must widen that OR via a new migration starting from `pnpm sp:last <name>`.
- **Identity comparisons**: use `is distinct from auth.uid()`, because `<>` fails silently on `null`.
- **DAL errors**: parse RPC errors with `errorDeRpc` (`lib/dal/errors.ts`), never with `extraerSlugRpc` which drops details.
- **Restrictive policies (00142)**: cross-module reads return 0 rows without error.

## Satélites de costo y selladores DEFINER

Las columnas de costo de mercadería, margen o monto a proveedor viven EXCLUSIVAMENTE en tablas satélite (`item_costo`, `detalle_venta_costo`, `detalle_venta_rendicion`, `devolucion_venta_costo`, `ingreso_detalle_costo`, `ingreso_detalle_costo_correccion`, `cargo_proveedor`, `pago_proveedor`) o en `costo_producto`.

### Por qué no viven en tablas principales ni las leen escritores INVOKER
En PostgreSQL, las cláusulas `RETURNING` y `SELECT ... FOR UPDATE` ejecutadas por funciones `SECURITY INVOKER` evalúan las policies de `SELECT` de la tabla. Si una tabla comercial o de stock tuviera columnas de costo protegidas por RLS o si un escritor INVOKER intentara leer/actualizar una tabla con policy restrictiva de costo sin tener el permiso (`inventario.ver_costos` / `precios.ver_margenes` / `rendiciones.ver`), la transacción fallaría con error de permisos o retornaría 0 filas, rompiendo operaciones legítimas de usuarios que pueden operar (vender, cambiar, ingresar) sin ver costos.

Por lo tanto:
1. Las tablas comerciales y de stock (`item_producto`, `detalle_venta`, `ingreso_mercaderia_detalle`, `devolucion_venta`) permanecen públicas para los roles operativos.
2. Los costos residen en satélites con policy restrictiva de `SELECT` por permiso.
3. Los escritores de negocio permanecen `SECURITY INVOKER` y delegan la escritura de costos (y el sellado del precio inicial vía `fn_sellar_precio_inicial`) a selladores `SECURITY DEFINER` chicos (`fn_sellar_costo_*`, `fn_sellar_precio_inicial`) que retornan `void`, no reciben montos por parámetro, filtran por tenant, rechazan revendedoras y validan que el llamador tenga los permisos requeridos.
4. Estado pendiente: la ausencia de costo se modela como ausencia de fila en la satélite, NUNCA con valor `0` (D-CPC-03).
5. Reportes: sin permiso de costo devuelven `null`, nunca `0` (D-CPC-08).

### Cómo agregar un satélite nuevo
1. Crear la tabla satélite con clave primaria que sea FK a la tabla base (`id_entidad PK/FK`, `id_tenant`).
2. Habilitar RLS (`alter table <satelite> enable row level security;`).
3. Crear policy de aislamiento tenant (`as restrictive for all using (id_tenant = auth_tenant_id())`).
4. Crear policy restrictiva de `SELECT` condicionada al permiso (`as restrictive for select using (auth_tiene_permiso('<modulo>', '<accion>'))`).
5. NO crear policies de `INSERT`/`UPDATE` para `authenticated`: la escritura se efectúa mediante un sellador `SECURITY DEFINER` chico `fn_sellar_costo_<entidad>` (`returns void`, `set search_path = public, extensions, pg_temp`, `auth_revendedora_id() is null`, idempotente con `on conflict ... do nothing`).
6. Si la columna tiene nombre relacionado con costos, registrar la tabla en la whitelist de `tests/db/satelites-costo.test.ts`.
7. Actualizar la whitelist de `tests/db/rvp-lecturas.test.ts` si se introduce un sellador DEFINER nuevo (aprobado por spec).

- **Unchecked SPs**: every live `sp_*` without a check must be listed with an explicit reason in `SP_SIN_CHEQUEO` (`tests/arquitectura-sp-permisos.test.ts`).

## Schema `interno` y excepciones DEFINER del portal de revendedoras (00169)

- El schema `interno` aloja núcleos compartidos (`fn_registrar_venta_nucleo`, `fn_anular_venta_nucleo`, `fn_transicion_item_producto_nucleo`, `fn_sellar_costo_venta_nucleo`, `fn_devolver_item_consignacion_nucleo`, `fn_refrescar_marca_precio`) sin compuertas propias; no figura en `[api] schemas` de `supabase/config.toml` y no es alcanzable vía PostgREST RPC.
- `sp_registrar_venta_revendedora` y `sp_anular_venta_revendedora` (`SECURITY DEFINER`) validan tenant, `auth_revendedora_id()`, módulo habilitado y permiso `revendedoras.vender` leído directamente del rol (`usuario` + `rol`, porque `auth_tiene_permiso` excluye revendedoras), verifican pertenencia y delegan en `interno.*`.
- `tg_venta_cuadre_pagos` (`SECURITY DEFINER`) valida el invariante de cuadre de pagos al `COMMIT` sin depender de la visibilidad RLS de `pago_venta` para revendedoras.
- Los SPs de declaraciones (`sp_declarar_venta_revendedora`, `sp_confirmar_declaracion_venta`, `sp_rechazar_declaracion_venta`, `sp_retirar_declaracion`, `rvp_mis_declaraciones`) fueron retirados en `00169`.

## Código EAN interno y configuración de etiquetas (00162–00164)

### Formato e inmutabilidad de `item_producto.codigo_ean`
Cada unidad física en `item_producto` posee un identificador EAN-13 interno (`codigo_ean` NOT NULL) con formato `'20'` + contador de 10 dígitos correlativo por tenant + dígito verificador GS1 calculado mediante `fn_ean13_digito(text)` (constraint `item_producto_codigo_ean_format_check` con regex `^20[0-9]{11}$`). La unicidad está garantizada por tenant mediante el índice único `item_producto_tenant_codigo_ean_uk` sobre `(id_tenant, codigo_ean)`.
El valor es estrictamente inmutable: un `UPDATE` que intente modificarlo dispara el error `codigo-ean-inmutable`.

### Asignación atómica mediante trigger INVOKER
El trigger `item_producto_codigo_ean_tr` (`BEFORE INSERT OR UPDATE`, INVOKER) ejecuta `fn_asignar_codigo_ean()`. Al insertar:
1. **Ignora cualquier valor recibido**: si un caller pudiera inyectar un EAN arbitrario, ocuparía números futuros del contador del tenant y provocaría colisiones o bloqueos en altas posteriores.
2. **Bloqueo concurrente de secuencia**: incrementa el contador correlativo en la tabla `item_ean_seq` de forma atómica con:
   ```sql
   insert into item_ean_seq (id_tenant, ultimo)
   values (NEW.id_tenant, 1)
   on conflict (id_tenant)
   do update set ultimo = item_ean_seq.ultimo + 1
   returning ultimo into v_seq;
   ```
3. **Policies de `item_ean_seq`**: como la función es INVOKER, la cláusula `insert ... on conflict do update ... returning` evalúa las policies restrictivas de `SELECT`, `INSERT` y `UPDATE` de quien llama. Por eso, las tres policies (`item_ean_seq_rlsp_select`, `item_ean_seq_rlsp_insert`, `item_ean_seq_rlsp_update`) exigen el OR de quienes insertan `item_producto` (hoy `inventario.crear`, llamadores de `sp_confirmar_ingreso` y `sp_crear_stock_directo`).

### Migración de configuración a `etiqueta_config` y `etiqueta_plantilla` (D-ETQ-03)
La configuración de etiquetas dejó de almacenarse en `configuracion` (se migraron y eliminaron las claves `qr_lado_mm`, `impresora_ancho_mm` e `impresora_alto_mm`, retirando `sp_set_configuracion_qr_lado_mm` y `sp_set_configuracion_impresora`) para residir en dos tablas dedicadas con RLS cerrada:
- `etiqueta_config`: 1 fila por tenant con el método de identificación activo (`qr`, `datamatrix`, `code128`, `ean13`) y el perfil de impresora (`hoja` o `rollo`, márgenes, separación, columnas, offsets).
- `etiqueta_plantilla`: N plantillas de medidas y campos por tenant, con exactamente una predeterminada asegurada por índice único parcial.
Esto desacopla etiquetas de la tabla genérica y elimina la necesidad de `DELETE` INVOKER sobre `configuracion`, alineándose con RLS Cerrado por Defecto (RCD).

## Número corrido de venta (00189)

- `venta.numero` (`integer not null check (numero > 0)`, único por `(id_tenant, numero)`) es asignado automáticamente por el trigger `venta_numero_tr` (`BEFORE INSERT OR UPDATE`, `interno.tg_asignar_numero_venta()`, `SECURITY INVOKER` con `set search_path = public, interno, pg_temp`).
- El contador por tenant vive en `interno.venta_numero_seq` (no expuesto por PostgREST), con RLS activa (aislamiento por tenant, exclusión de revendedora y `ventas.crear` en `SELECT`/`INSERT`/`UPDATE`, `DELETE` cerrado) y grants mínimos para `authenticated` y `service_role` (incluyendo `USAGE` sobre `interno` para `service_role` en tests).
- Al insertar ignora cualquier valor recibido; al actualizar rechaza cambios sobre `numero` con `venta-inmutable`. Las ventas del portal (`sp_registrar_venta_revendedora`, `DEFINER`) comparten la misma serie del tenant.

## Número corrido de regla (00213)

`regla_precio.numero` usa el mismo mecanismo que `venta.numero`: trigger `regla_precio_numero_tr`, contador `interno.regla_numero_seq` y `precios.crear` en sus policies. Un cambio de `numero` se rechaza con `regla-numero-inmutable`.

## Altas atómicas (00191)

Las cinco altas multipaso (`sp_crear_ingreso_completo`, `sp_crear_producto_completo`, `sp_crear_cuenta_destino`, `sp_marcar_cuenta_predeterminada` y `sp_crear_revendedora_con_comision` + `sp_descartar_alta_revendedora`) corren `SECURITY INVOKER` componiendo los `sp_*` existentes dentro de una sola transacción. `sp_crear_cuenta_destino` genera `gen_random_uuid()` antes del `INSERT` para evitar `RETURNING` sobre una tabla con policy `SELECT` restrictiva (`rlsp_cuenta_destino_select`).

## Baja de productos y motivo de stock (00192)

- `item_producto.motivo_baja` (`text null`, check `in ('perdida', 'error_carga')` solo en estado `'baja'`): distingue las unidades dadas de baja por error de carga (excluidas de `bajas_inventario` en `rf_finanzas_resultados`) de las pérdidas reales (`'perdida'` o `null` en bajas previas/individuales).
- **Orden de bloqueo (`DR-PBAJA-09`)**: `sp_set_producto_activo` bloquea primero las unidades `disponible` en orden de `id_item` (`FOR UPDATE`) y recién después bloquea `producto`, coincidiendo con el orden de venta, reserva y cambio para evitar deadlocks (`40P01`). La reactivación bloquea solo `producto`.


