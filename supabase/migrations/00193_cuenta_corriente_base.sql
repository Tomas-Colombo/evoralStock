-- 00193_cuenta_corriente_base.sql
-- UP: Tanda 1 (Base) de cuenta-corriente-proveedores (REQ-CCP-01..03, 07..09; DR-CCP-01..18):
--   1. Módulo 'cuenta_corriente', fn_codigos_paquete y permisos del rol Administrador.
--   2. Columnas condicion_pago, moneda, fecha_vencimiento en ingreso_mercaderia + UKs compuestas.
--   3. Tablas proveedor_condicion_pago, cargo_proveedor, pago_proveedor, pago_proveedor_anulacion
--      con constraints, índices y RLS restrictiva.
--   4. Ampliación de rlsp_proveedor_select y rlsp_cuenta_destino_select.
--   5. Candado interno.fn_bloquear_cuenta_proveedor y las dos SECURITY DEFINER:
--      fn_sellar_cargo_ingreso y fn_ingreso_con_pagos_proveedor.
--   6. Triggers de condición de pago, sellado de cargo, bloqueo de borrado e inmutabilidad de pagos.
--   7. Los seis sp_* propios (sp_set_condicion_proveedor, sp_cambiar_condicion_ingreso,
--      sp_registrar_saldo_inicial_proveedor, sp_eliminar_saldo_inicial_proveedor,
--      sp_registrar_pago_proveedor, sp_anular_pago_proveedor).
--   8. Lecturas rf_cta_cte_proveedor_cargos, rf_cta_cte_proveedores, rf_cta_cte_resumen.
--   9. fn_modulo_tiene_estado_vivo para 'cuenta_corriente'.
--
-- DOWN:
--   -- NOTE: Restaurar fn_modulo_tiene_estado_vivo (00156_cpc_item_venta_devolucion_costo.sql:4491)
--   create or replace function fn_modulo_tiene_estado_vivo(
--     p_tenant uuid,
--     p_codigo text
--   ) returns boolean
--   language plpgsql
--   stable
--   security invoker
--   set search_path = public
--   as $$
--   begin
--     if p_codigo in ('consignaciones', 'rendiciones') then
--       if exists (
--         select 1 from item_producto
--          where id_tenant = p_tenant
--            and tipo_ingreso = 'consignacion'
--            and estado_item in ('disponible', 'reservado', 'en_revendedora')
--       ) then
--         return true;
--       end if;
--       if exists (
--         select 1 from consignacion
--          where id_tenant = p_tenant
--            and estado = 'activa'
--       ) then
--         return true;
--       end if;
--       if exists (
--         select 1
--           from detalle_venta dv
--           join detalle_venta_rendicion dvr on dvr.id_detalle_venta = dv.id_detalle_venta
--           join venta v on v.id_venta = dv.id_venta
--           left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
--          where dv.id_tenant = p_tenant
--            and dv.id_rendicion is null
--            and dv.excluida_rendicion = false
--            and dvr.monto_proveedor > 0
--            and v.estado_venta = 'registrada'
--            and dev.id_devolucion is null
--       ) or exists (
--         select 1
--           from rendicion_proveedor
--          where id_tenant = p_tenant
--            and estado = 'pendiente'
--       ) then
--         return true;
--       end if;
--     elsif p_codigo = 'revendedoras' then
--       if exists (
--         select 1 from item_producto
--          where id_tenant = p_tenant
--            and estado_item = 'en_revendedora'
--       ) or exists (
--         select 1 from consignacion_revendedora
--          where id_tenant = p_tenant
--            and estado = 'abierta'
--       ) or exists (
--         select 1 from liquidacion_revendedora
--          where id_tenant = p_tenant
--            and estado = 'pendiente'
--       ) or exists (
--         select 1 from declaracion_venta_revendedora
--          where id_tenant = p_tenant
--            and estado = 'pendiente'
--       ) then
--         return true;
--       end if;
--     end if;
--     return false;
--   end;
--   $$;
--
--   drop function if exists rf_cta_cte_resumen();
--   drop function if exists rf_cta_cte_proveedores();
--   drop function if exists rf_cta_cte_proveedor_cargos(uuid);
--   drop function if exists sp_anular_pago_proveedor(uuid, text, inet);
--   drop function if exists sp_registrar_pago_proveedor(uuid, date, text, text, numeric, numeric, text, uuid, text, uuid, uuid, inet);
--   drop function if exists sp_eliminar_saldo_inicial_proveedor(uuid, inet);
--   drop function if exists sp_registrar_saldo_inicial_proveedor(uuid, text, numeric, date, date, inet);
--   drop function if exists sp_cambiar_condicion_ingreso(uuid, text, integer, inet);
--   drop function if exists sp_set_condicion_proveedor(uuid, text, integer, text, inet);
--   drop trigger if exists pago_proveedor_inmutable on pago_proveedor;
--   drop function if exists tg_pago_proveedor_inmutable();
--   drop trigger if exists ingreso_mercaderia_bloquea_delete_con_pagos on ingreso_mercaderia;
--   drop function if exists tg_ingreso_mercaderia_bloquea_delete_con_pagos();
--   drop trigger if exists ingreso_mercaderia_sellar_cargo on ingreso_mercaderia;
--   drop function if exists tg_ingreso_mercaderia_sellar_cargo();
--   drop trigger if exists ingreso_mercaderia_condicion_pago on ingreso_mercaderia;
--   drop function if exists tg_ingreso_mercaderia_condicion_pago();
--   drop function if exists fn_ingreso_con_pagos_proveedor(uuid);
--   drop function if exists fn_sellar_cargo_ingreso(uuid);
--   drop function if exists interno.fn_bloquear_cuenta_proveedor(uuid);
--
--   -- NOTE: Restaurar rlsp_cuenta_destino_select y rlsp_proveedor_select (00175_rls_permisos_finos.sql)
--   drop policy if exists rlsp_cuenta_destino_select on cuenta_destino;
--   create policy rlsp_cuenta_destino_select on cuenta_destino as restrictive for select to authenticated
--     using (
--       (select auth_tiene_permiso('precios', 'ver'))
--       or (select auth_tiene_permiso('ventas', 'ver'))
--       or (select auth_tiene_permiso('ventas', 'crear'))
--       or (select auth_tiene_permiso('revendedoras', 'ver'))
--       or (select auth_tiene_permiso('revendedoras', 'liquidar'))
--       or (select auth_tiene_permiso('reportes', 'ver'))
--     );
--   drop policy if exists rlsp_proveedor_select on proveedor;
--   create policy rlsp_proveedor_select on proveedor as restrictive for select to authenticated
--     using (
--       (select auth_tiene_permiso('inventario', 'ver_proveedores'))
--       or (select auth_tiene_permiso('consignaciones', 'ver'))
--       or (select auth_tiene_permiso('consignaciones', 'crear'))
--       or (select auth_tiene_permiso('consignaciones', 'editar'))
--       or (select auth_tiene_permiso('rendiciones', 'ver'))
--     );
--
--   drop table if exists pago_proveedor_anulacion;
--   drop table if exists pago_proveedor;
--   drop table if exists cargo_proveedor;
--   drop table if exists proveedor_condicion_pago;
--
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_contado_sin_vencimiento_chk;
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_fecha_vencimiento_check;
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_moneda_check;
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_condicion_pago_check;
--   alter table ingreso_mercaderia drop column if exists fecha_vencimiento;
--   alter table ingreso_mercaderia drop column if exists moneda;
--   alter table ingreso_mercaderia drop column if exists condicion_pago;
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_tenant_id_uk;
--   alter table proveedor drop constraint if exists proveedor_tenant_id_uk;
--
--   delete from tenant_modulo where id_modulo in (select id_modulo from modulo where codigo = 'cuenta_corriente');
--   update rol set permisos = permisos - 'cuenta_corriente' where permisos ? 'cuenta_corriente';
--   create or replace function fn_codigos_paquete(p_paquete text)
--   returns text[]
--   language sql
--   immutable
--   parallel safe
--   set search_path = public
--   as $$
--     select case p_paquete
--       when 'revendedoras' then array['revendedoras']::text[]
--       when 'consignacionProveedor' then array['consignaciones', 'rendiciones']::text[]
--       when 'ayuda' then array['ayuda']::text[]
--       else null
--     end;
--   $$;
--   revoke all on function fn_codigos_paquete(text) from authenticated, anon, public;
--   delete from modulo where codigo = 'cuenta_corriente';

-- =====================================================================
-- 1. Módulo, fn_codigos_paquete y permisos del rol Administrador
-- =====================================================================

insert into modulo (codigo, nombre) values ('cuenta_corriente', 'Cuenta corriente');

create or replace function fn_codigos_paquete(p_paquete text)
returns text[]
language sql
immutable
parallel safe
set search_path = public
as $$
  select case p_paquete
    when 'revendedoras' then array['revendedoras']::text[]
    when 'consignacionProveedor' then array['consignaciones', 'rendiciones']::text[]
    when 'ayuda' then array['ayuda']::text[]
    when 'cuentaCorriente' then array['cuenta_corriente']::text[]
    else null
  end;
$$;

revoke all on function fn_codigos_paquete(text) from authenticated, anon, public;

update rol
set permisos = permisos || '{"cuenta_corriente": ["ver", "pagar", "editar"]}'::jsonb
where nombre = 'Administrador';

-- =====================================================================
-- 2. Columnas en ingreso_mercaderia y UKs compuestas para FKs
-- =====================================================================

alter table proveedor
  add constraint proveedor_tenant_id_uk unique (id_tenant, id_proveedor);

alter table ingreso_mercaderia
  add constraint ingreso_mercaderia_tenant_id_uk unique (id_tenant, id_ingreso);

alter table ingreso_mercaderia
  add column condicion_pago text not null default 'contado'
    constraint ingreso_mercaderia_condicion_pago_check
    check (condicion_pago in ('contado', 'cuenta_corriente')),
  add column moneda text null
    constraint ingreso_mercaderia_moneda_check
    check (moneda is null or moneda in ('ARS', 'USD')),
  add column fecha_vencimiento date null,
  add constraint ingreso_mercaderia_contado_sin_vencimiento_chk
    check (condicion_pago = 'cuenta_corriente' or fecha_vencimiento is null);

-- =====================================================================
-- 3. Tablas nuevas + RLS restrictiva + índices
-- =====================================================================

-- 3.1 proveedor_condicion_pago
create table proveedor_condicion_pago (
  id_proveedor   uuid primary key,
  id_tenant      uuid not null references tenant(id_tenant) on delete cascade,
  condicion_pago text not null check (condicion_pago in ('contado', 'cuenta_corriente')),
  plazo_dias     integer check (plazo_dias is null or (plazo_dias between 1 and 365)),
  moneda         text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  updated_at     timestamptz not null default now(),
  constraint proveedor_condicion_pago_contado_plazo_chk
    check (condicion_pago = 'cuenta_corriente' or plazo_dias is null),
  constraint proveedor_condicion_pago_proveedor_tenant_fk
    foreign key (id_tenant, id_proveedor) references proveedor(id_tenant, id_proveedor) on delete cascade
);

create index proveedor_condicion_pago_tenant_idx
  on proveedor_condicion_pago(id_tenant, id_proveedor);

create trigger proveedor_condicion_pago_touch before update on proveedor_condicion_pago
  for each row execute function set_updated_at();

alter table proveedor_condicion_pago enable row level security;
revoke all on table proveedor_condicion_pago from public, anon;
grant select, insert, update, delete on table proveedor_condicion_pago to authenticated;

create policy proveedor_condicion_pago_own_tenant
  on proveedor_condicion_pago for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_proveedor_condicion_pago
  on proveedor_condicion_pago as restrictive for all to authenticated
  using (auth_revendedora_id() is null);

create policy rlsp_proveedor_condicion_pago_select
  on proveedor_condicion_pago as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('inventario', 'ver_proveedores'))
    or (select auth_tiene_permiso('consignaciones', 'ver'))
    or (select auth_tiene_permiso('consignaciones', 'crear'))
    or (select auth_tiene_permiso('consignaciones', 'editar'))
    or (select auth_tiene_permiso('rendiciones', 'ver'))
    or (select auth_tiene_permiso('cuenta_corriente', 'ver'))
  );

create policy rlsp_proveedor_condicion_pago_insert
  on proveedor_condicion_pago as restrictive for insert to authenticated
  with check ((select auth_tiene_permiso('cuenta_corriente', 'editar')));

create policy rlsp_proveedor_condicion_pago_update
  on proveedor_condicion_pago as restrictive for update to authenticated
  using ((select auth_tiene_permiso('cuenta_corriente', 'editar')))
  with check ((select auth_tiene_permiso('cuenta_corriente', 'editar')));

create policy rlsp_proveedor_condicion_pago_delete
  on proveedor_condicion_pago as restrictive for delete to authenticated
  using ((select auth_tiene_permiso('cuenta_corriente', 'editar')));

-- 3.2 cargo_proveedor
create table cargo_proveedor (
  id_cargo          uuid primary key default gen_random_uuid(),
  id_tenant         uuid not null references tenant(id_tenant) on delete cascade,
  id_proveedor      uuid not null,
  origen            text not null check (origen in ('ingreso', 'saldo_inicial')),
  id_ingreso        uuid unique,
  fecha             date not null,
  fecha_vencimiento date,
  moneda            text not null check (moneda in ('ARS', 'USD')),
  total             numeric(14, 2) not null check (total > 0 and total <> 'NaN'::numeric),
  created_at        timestamptz not null default now(),
  constraint cargo_proveedor_origen_ingreso_chk check (
    (origen = 'ingreso' and id_ingreso is not null and fecha_vencimiento is null)
    or
    (origen = 'saldo_inicial' and id_ingreso is null)
  ),
  constraint cargo_proveedor_tenant_id_uk unique (id_tenant, id_cargo),
  constraint cargo_proveedor_proveedor_tenant_fk
    foreign key (id_tenant, id_proveedor) references proveedor(id_tenant, id_proveedor) on delete restrict,
  constraint cargo_proveedor_ingreso_tenant_fk
    foreign key (id_tenant, id_ingreso) references ingreso_mercaderia(id_tenant, id_ingreso) on delete cascade
);

create unique index cargo_proveedor_saldo_inicial_uk
  on cargo_proveedor(id_tenant, id_proveedor, moneda)
  where origen = 'saldo_inicial';

create index cargo_proveedor_tenant_proveedor_idx
  on cargo_proveedor(id_tenant, id_proveedor);

alter table cargo_proveedor enable row level security;
revoke all on table cargo_proveedor from public, anon;
grant select, insert, delete on table cargo_proveedor to authenticated;

create policy cargo_proveedor_own_tenant
  on cargo_proveedor for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_cargo_proveedor
  on cargo_proveedor as restrictive for all to authenticated
  using (auth_revendedora_id() is null);

create policy rlsp_cargo_proveedor_select
  on cargo_proveedor as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('cuenta_corriente', 'ver'))
    or (select auth_tiene_permiso('inventario', 'ver_costos'))
  );

create policy rlsp_cargo_proveedor_insert
  on cargo_proveedor as restrictive for insert to authenticated
  with check (
    origen = 'saldo_inicial'
    and (select auth_tiene_permiso('cuenta_corriente', 'editar'))
  );

create policy rlsp_cargo_proveedor_update
  on cargo_proveedor as restrictive for update to authenticated
  using (false)
  with check (false);

create policy rlsp_cargo_proveedor_delete
  on cargo_proveedor as restrictive for delete to authenticated
  using (
    origen = 'saldo_inicial'
    and (select auth_tiene_permiso('cuenta_corriente', 'editar'))
  );

-- 3.3 pago_proveedor
create table pago_proveedor (
  id_pago           uuid primary key default gen_random_uuid(),
  id_tenant         uuid not null references tenant(id_tenant) on delete cascade,
  id_proveedor      uuid not null,
  fecha             date not null,
  moneda_deuda      text not null check (moneda_deuda in ('ARS', 'USD')),
  moneda_entrega    text not null check (moneda_entrega in ('ARS', 'USD')),
  monto_entrega     numeric(14, 2) not null check (monto_entrega > 0 and monto_entrega <> 'NaN'::numeric),
  cotizacion        numeric(14, 4) check (cotizacion is null or (cotizacion > 0 and cotizacion <> 'NaN'::numeric)),
  monto_aplicado    numeric(14, 2) not null check (monto_aplicado > 0 and monto_aplicado <> 'NaN'::numeric),
  monto_ars         numeric(14, 2) not null check (monto_ars > 0 and monto_ars <> 'NaN'::numeric),
  medio_pago        text not null check (length(btrim(medio_pago)) between 1 and 50),
  id_cuenta_destino uuid,
  referencia        text check (referencia is null or char_length(referencia) <= 100),
  id_cargo          uuid,
  id_operacion      uuid not null,
  id_usuario        uuid references usuario(id_usuario) on delete set null,
  created_at        timestamptz not null default now(),
  constraint pago_proveedor_tenant_id_uk unique (id_tenant, id_pago),
  constraint pago_proveedor_tenant_operacion_uk unique (id_tenant, id_operacion),
  constraint pago_proveedor_proveedor_tenant_fk
    foreign key (id_tenant, id_proveedor) references proveedor(id_tenant, id_proveedor) on delete restrict,
  constraint pago_proveedor_cuenta_tenant_fk
    foreign key (id_tenant, id_cuenta_destino) references cuenta_destino(id_tenant, id_cuenta_destino) on delete restrict,
  constraint pago_proveedor_cargo_tenant_fk
    foreign key (id_tenant, id_cargo) references cargo_proveedor(id_tenant, id_cargo) on delete set null (id_cargo),
  constraint pago_proveedor_montos_chk check (
    (moneda_deuda = 'ARS' and moneda_entrega = 'ARS' and cotizacion is null
      and monto_aplicado = monto_entrega and monto_ars = monto_entrega)
    or
    (moneda_deuda = 'USD' and moneda_entrega = 'ARS' and cotizacion is not null
      and monto_aplicado = round(monto_entrega / cotizacion, 2) and monto_ars = monto_entrega)
    or
    (moneda_deuda = 'USD' and moneda_entrega = 'USD' and cotizacion is not null
      and monto_aplicado = monto_entrega and monto_ars = round(monto_entrega * cotizacion, 2))
    or
    (moneda_deuda = 'ARS' and moneda_entrega = 'USD' and cotizacion is not null
      and monto_aplicado = round(monto_entrega * cotizacion, 2) and monto_ars = round(monto_entrega * cotizacion, 2))
  )
);

create index pago_proveedor_tenant_proveedor_idx
  on pago_proveedor(id_tenant, id_proveedor);

create index pago_proveedor_tenant_fecha_idx
  on pago_proveedor(id_tenant, fecha desc);

create index pago_proveedor_cargo_idx
  on pago_proveedor(id_cargo) where id_cargo is not null;

alter table pago_proveedor enable row level security;
revoke all on table pago_proveedor from public, anon;
grant select, insert on table pago_proveedor to authenticated;

create policy pago_proveedor_own_tenant
  on pago_proveedor for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_pago_proveedor
  on pago_proveedor as restrictive for all to authenticated
  using (auth_revendedora_id() is null);

create policy rlsp_pago_proveedor_select
  on pago_proveedor as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('cuenta_corriente', 'ver'))
    or (select auth_tiene_permiso('inventario', 'ver_costos'))
  );

create policy rlsp_pago_proveedor_insert
  on pago_proveedor as restrictive for insert to authenticated
  with check ((select auth_tiene_permiso('cuenta_corriente', 'pagar')));

create policy rlsp_pago_proveedor_update
  on pago_proveedor as restrictive for update to authenticated
  using (false)
  with check (false);

create policy rlsp_pago_proveedor_delete
  on pago_proveedor as restrictive for delete to authenticated
  using (false);

-- 3.4 pago_proveedor_anulacion
create table pago_proveedor_anulacion (
  id_pago    uuid primary key,
  id_tenant  uuid not null references tenant(id_tenant) on delete cascade,
  motivo     text not null check (length(btrim(motivo)) > 0 and char_length(motivo) <= 200),
  id_usuario uuid references usuario(id_usuario) on delete set null,
  created_at timestamptz not null default now(),
  constraint pago_proveedor_anulacion_pago_tenant_fk
    foreign key (id_tenant, id_pago) references pago_proveedor(id_tenant, id_pago) on delete cascade
);

create index pago_proveedor_anulacion_tenant_idx
  on pago_proveedor_anulacion(id_tenant);

alter table pago_proveedor_anulacion enable row level security;
revoke all on table pago_proveedor_anulacion from public, anon;
grant select, insert on table pago_proveedor_anulacion to authenticated;

create policy pago_proveedor_anulacion_own_tenant
  on pago_proveedor_anulacion for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_pago_proveedor_anulacion
  on pago_proveedor_anulacion as restrictive for all to authenticated
  using (auth_revendedora_id() is null);

create policy rlsp_pago_proveedor_anulacion_select
  on pago_proveedor_anulacion as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('cuenta_corriente', 'ver'))
    or (select auth_tiene_permiso('inventario', 'ver_costos'))
  );

create policy rlsp_pago_proveedor_anulacion_insert
  on pago_proveedor_anulacion as restrictive for insert to authenticated
  with check ((select auth_tiene_permiso('cuenta_corriente', 'pagar')));

create policy rlsp_pago_proveedor_anulacion_update
  on pago_proveedor_anulacion as restrictive for update to authenticated
  using (false)
  with check (false);

create policy rlsp_pago_proveedor_anulacion_delete
  on pago_proveedor_anulacion as restrictive for delete to authenticated
  using (false);

-- =====================================================================
-- 4. Ampliación de policies existentes
-- =====================================================================

drop policy if exists rlsp_proveedor_select on proveedor;
create policy rlsp_proveedor_select on proveedor as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('inventario', 'ver_proveedores'))
    or (select auth_tiene_permiso('consignaciones', 'ver'))
    or (select auth_tiene_permiso('consignaciones', 'crear'))
    or (select auth_tiene_permiso('consignaciones', 'editar'))
    or (select auth_tiene_permiso('rendiciones', 'ver'))
    or (select auth_tiene_permiso('cuenta_corriente', 'ver'))
  );

drop policy if exists rlsp_cuenta_destino_select on cuenta_destino;
create policy rlsp_cuenta_destino_select on cuenta_destino as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('ventas', 'ver'))
    or (select auth_tiene_permiso('ventas', 'crear'))
    or (select auth_tiene_permiso('revendedoras', 'ver'))
    or (select auth_tiene_permiso('revendedoras', 'liquidar'))
    or (select auth_tiene_permiso('reportes', 'ver'))
    or (select auth_tiene_permiso('cuenta_corriente', 'pagar'))
  );

-- =====================================================================
-- 5. Candado de concurrencia y funciones SECURITY DEFINER (DR-CCP-13)
-- =====================================================================

create or replace function interno.fn_bloquear_cuenta_proveedor(
  p_id_proveedor uuid
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if v_tenant is null or p_id_proveedor is null then
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtext('cta_cte_prov'),
    hashtext(v_tenant::text || ':' || p_id_proveedor::text)
  );
end;
$$;

revoke all on function interno.fn_bloquear_cuenta_proveedor(uuid) from public, anon;
grant execute on function interno.fn_bloquear_cuenta_proveedor(uuid) to authenticated;

create or replace function fn_ingreso_con_pagos_proveedor(
  p_id_ingreso uuid
) returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant         uuid := auth_tenant_id();
  v_cargo          record;
  v_cargos_otros   numeric(14, 2);
  v_pagos_vigentes numeric(14, 2);
begin
  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not (
    (select auth_tiene_permiso('inventario', 'crear'))
    or (select auth_tiene_permiso('inventario', 'eliminar'))
    or (select auth_tiene_permiso('cuenta_corriente', 'editar'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select id_cargo, id_proveedor, moneda, total
    into v_cargo
    from cargo_proveedor
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if not found then
    return false;
  end if;

  if exists (
    select 1
      from pago_proveedor p
     where p.id_tenant = v_tenant
       and p.id_cargo = v_cargo.id_cargo
       and not exists (
         select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
       )
  ) then
    return true;
  end if;

  select coalesce(sum(total), 0)
    into v_cargos_otros
    from cargo_proveedor
   where id_tenant = v_tenant
     and id_proveedor = v_cargo.id_proveedor
     and moneda = v_cargo.moneda
     and id_cargo <> v_cargo.id_cargo;

  select coalesce(sum(p.monto_aplicado), 0)
    into v_pagos_vigentes
    from pago_proveedor p
   where p.id_tenant = v_tenant
     and p.id_proveedor = v_cargo.id_proveedor
     and p.moneda_deuda = v_cargo.moneda
     and not exists (
       select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
     );

  return (v_cargos_otros - v_pagos_vigentes) < 0;
end;
$$;

revoke all on function fn_ingreso_con_pagos_proveedor(uuid) from public, anon;
grant execute on function fn_ingreso_con_pagos_proveedor(uuid) to authenticated;

create or replace function fn_sellar_cargo_ingreso(
  p_id_ingreso uuid
) returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant      uuid := auth_tenant_id();
  v_id_prov     uuid;
  v_ing         record;
  v_cargo_id    uuid;
  v_moneda      text;
  v_tiene_usd   boolean;
  v_tiene_ars   boolean;
  v_total       numeric;
  v_falta_costo boolean := false;
  v_fecha_ing   date;
  v_zona        text;
begin
  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not (
    (select auth_tiene_permiso('inventario', 'crear'))
    or (select auth_tiene_permiso('inventario', 'cargar_costos'))
    or (select auth_tiene_permiso('cuenta_corriente', 'editar'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if not found then
    return;
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select id_ingreso, id_proveedor, tipo_ingreso, numero_remito,
         fecha, confirmado, cancelado_at, condicion_pago, moneda
    into v_ing
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant
     for update;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if not found or not v_ing.confirmado then
    return;
  end if;

  select id_cargo
    into v_cargo_id
    from cargo_proveedor
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if v_ing.condicion_pago = 'contado'
     or v_ing.cancelado_at is not null
     or v_ing.tipo_ingreso = 'consignacion'
     or v_ing.id_proveedor is null then
    if v_cargo_id is not null then
      if fn_ingreso_con_pagos_proveedor(p_id_ingreso) then
        raise exception 'cargo-con-pagos' using errcode = '22023';
      end if;
      delete from cargo_proveedor
       where id_cargo = v_cargo_id
         and id_tenant = v_tenant;
    end if;
    return;
  end if;

  -- Si el módulo está apagado, no crea cargos nuevos; actualiza o quita los que hay.
  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') and v_cargo_id is null then
    return;
  end if;

  v_moneda := v_ing.moneda;

  if v_moneda is null then
    -- Deduce moneda entre todas las partes de la factura (REQ-CCP-10 N5).
    select
      coalesce(bool_or(p.moneda = 'USD'), false)
        or coalesce(bool_or(lc.moneda = 'USD' or (lc.id_correccion is null and idc.costo_original_usd is not null)), false),
      coalesce(bool_or(p.moneda = 'ARS'), false)
        or coalesce(bool_or(lc.moneda = 'ARS' or (lc.id_correccion is null and idc.id_detalle is not null and idc.costo_original_usd is null)), false)
      into v_tiene_usd, v_tiene_ars
      from ingreso_mercaderia p
      left join ingreso_mercaderia_detalle d on d.id_ingreso = p.id_ingreso and d.id_tenant = v_tenant
      left join ingreso_detalle_costo idc on idc.id_detalle = d.id_detalle and idc.id_tenant = v_tenant
      left join lateral (
        select cor.id_correccion, cor.moneda
          from ingreso_detalle_costo_correccion cor
         where cor.id_detalle = d.id_detalle
           and cor.id_tenant = v_tenant
         order by cor.created_at desc, cor.id_correccion desc
         limit 1
      ) lc on true
     where p.id_tenant = v_tenant
       and p.id_proveedor is not distinct from v_ing.id_proveedor
       and p.cancelado_at is null
       and (
         (v_ing.numero_remito is not null and p.numero_remito = v_ing.numero_remito)
         or p.id_ingreso = p_id_ingreso
       );

    if v_tiene_usd and v_tiene_ars then
      raise exception 'moneda-ingreso-mezclada' using errcode = '22023';
    elsif v_tiene_usd then
      v_moneda := 'USD';
    else
      v_moneda := 'ARS';
    end if;

    update ingreso_mercaderia
       set moneda = v_moneda
     where id_ingreso = p_id_ingreso
       and id_tenant = v_tenant;
  end if;

  select
    bool_or(
      case
        when v_moneda = 'USD' then coalesce(lc.costo_nuevo_usd, idc.costo_original_usd) is null
        else coalesce(lc.costo_nuevo, idc.costo_unitario) is null
      end
    ),
    coalesce(sum(
      d.cantidad * (
        case
          when v_moneda = 'USD' then coalesce(lc.costo_nuevo_usd, idc.costo_original_usd)
          else coalesce(lc.costo_nuevo, idc.costo_unitario)
        end
      )
    ), 0)
    into v_falta_costo, v_total
    from ingreso_mercaderia_detalle d
    left join ingreso_detalle_costo idc on idc.id_detalle = d.id_detalle and idc.id_tenant = v_tenant
    left join lateral (
      select cor.costo_nuevo, cor.costo_nuevo_usd
        from ingreso_detalle_costo_correccion cor
       where cor.id_detalle = d.id_detalle
         and cor.id_tenant = v_tenant
       order by cor.created_at desc, cor.id_correccion desc
       limit 1
    ) lc on true
   where d.id_ingreso = p_id_ingreso
     and d.id_tenant = v_tenant;

  if coalesce(v_falta_costo, true) or v_total is null or v_total <= 0 then
    if v_cargo_id is not null then
      if fn_ingreso_con_pagos_proveedor(p_id_ingreso) then
        raise exception 'cargo-con-pagos' using errcode = '22023';
      end if;
      delete from cargo_proveedor
       where id_cargo = v_cargo_id
         and id_tenant = v_tenant;
    end if;
    return;
  end if;

  select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
  v_fecha_ing := (v_ing.fecha at time zone v_zona)::date;

  insert into cargo_proveedor (
    id_tenant, id_proveedor, origen, id_ingreso, fecha, moneda, total
  ) values (
    v_tenant, v_ing.id_proveedor, 'ingreso', p_id_ingreso, v_fecha_ing, v_moneda, round(v_total, 2)
  )
  on conflict (id_ingreso) do update
    set total = excluded.total,
        moneda = excluded.moneda,
        fecha = excluded.fecha;
end;
$$;

revoke all on function fn_sellar_cargo_ingreso(uuid) from public, anon;
grant execute on function fn_sellar_cargo_ingreso(uuid) to authenticated;

-- =====================================================================
-- 6. Triggers (§4)
-- =====================================================================

-- 6.1 ingreso_mercaderia BEFORE INSERT OR UPDATE
create or replace function tg_ingreso_mercaderia_condicion_pago()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_esp_cond   text := 'contado';
  v_esp_venc   date := null;
  v_parte_cond text := null;
  v_parte_venc date := null;
  v_hab_cond   text := null;
  v_hab_plazo  integer := null;
  v_zona       text;
begin
  if tg_op = 'UPDATE' then
    if new.condicion_pago is not distinct from old.condicion_pago
       and new.moneda is not distinct from old.moneda
       and new.fecha_vencimiento is not distinct from old.fecha_vencimiento
       and new.id_proveedor is not distinct from old.id_proveedor
       and new.tipo_ingreso is not distinct from old.tipo_ingreso then
      return new;
    end if;
  end if;

  if new.condicion_pago = 'cuenta_corriente' then
    if new.tipo_ingreso = 'consignacion' or new.id_proveedor is null then
      raise exception 'condicion-pago-invalida' using errcode = '22023';
    end if;
    if not fn_modulo_habilitado(new.id_tenant, 'cuenta_corriente') then
      raise exception 'module-disabled' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' and new.moneda is null then
      raise exception 'condicion-pago-invalida' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if new.condicion_pago is distinct from old.condicion_pago
       or new.moneda is distinct from old.moneda
       or new.fecha_vencimiento is distinct from old.fecha_vencimiento then
      if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
        raise exception 'no-permission' using errcode = '42501';
      end if;
    end if;

    if old.confirmado
       and old.condicion_pago = 'cuenta_corriente'
       and new.id_proveedor is distinct from old.id_proveedor then
      raise exception 'condicion-pago-invalida' using errcode = '22023';
    end if;

    return new;
  end if;

  -- INSERT: sin cuenta_corriente.editar solo permite valores habituales o de otra parte de la factura.
  if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
    if fn_modulo_habilitado(new.id_tenant, 'cuenta_corriente')
       and new.tipo_ingreso <> 'consignacion'
       and new.id_proveedor is not null then
      if new.numero_remito is not null then
        select condicion_pago, fecha_vencimiento
          into v_parte_cond, v_parte_venc
          from ingreso_mercaderia
         where id_tenant = new.id_tenant
           and id_proveedor is not distinct from new.id_proveedor
           and numero_remito = new.numero_remito
           and cancelado_at is null
         order by numero_parte asc
         limit 1;
      end if;

      if v_parte_cond is not null then
        v_esp_cond := v_parte_cond;
        v_esp_venc := v_parte_venc;
      else
        select condicion_pago, plazo_dias
          into v_hab_cond, v_hab_plazo
          from proveedor_condicion_pago
         where id_proveedor = new.id_proveedor
           and id_tenant = new.id_tenant;

        if v_hab_cond = 'cuenta_corriente' then
          v_esp_cond := 'cuenta_corriente';
          if v_hab_plazo is not null then
            select zona_horaria into v_zona from tenant where id_tenant = new.id_tenant;
            v_esp_venc := (coalesce(new.fecha, now()) at time zone v_zona)::date + v_hab_plazo;
          end if;
        end if;
      end if;
    end if;

    if new.condicion_pago is distinct from v_esp_cond
       or new.fecha_vencimiento is distinct from v_esp_venc then
      raise exception 'no-permission' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger ingreso_mercaderia_condicion_pago
  before insert or update on ingreso_mercaderia
  for each row execute function tg_ingreso_mercaderia_condicion_pago();

-- 6.2 ingreso_mercaderia AFTER UPDATE
create or replace function tg_ingreso_mercaderia_sellar_cargo()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  perform fn_sellar_cargo_ingreso(new.id_ingreso);
  return null;
end;
$$;

create trigger ingreso_mercaderia_sellar_cargo
  after update on ingreso_mercaderia
  for each row
  when (
    new.confirmado = true
    and (new.condicion_pago is distinct from old.condicion_pago or new.moneda is distinct from old.moneda)
  )
  execute function tg_ingreso_mercaderia_sellar_cargo();

-- 6.3 ingreso_mercaderia BEFORE DELETE
create or replace function tg_ingreso_mercaderia_bloquea_delete_con_pagos()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from tenant where id_tenant = old.id_tenant) then
    return old;
  end if;

  if fn_ingreso_con_pagos_proveedor(old.id_ingreso) then
    raise exception 'cargo-con-pagos' using errcode = '22023';
  end if;

  return old;
end;
$$;

create trigger ingreso_mercaderia_bloquea_delete_con_pagos
  before delete on ingreso_mercaderia
  for each row
  when (old.condicion_pago = 'cuenta_corriente')
  execute function tg_ingreso_mercaderia_bloquea_delete_con_pagos();

-- 6.4 pago_proveedor BEFORE UPDATE OR DELETE
create or replace function tg_pago_proveedor_inmutable()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from tenant where id_tenant = old.id_tenant) then
    return old;
  end if;

  if tg_op = 'UPDATE'
     and new.id_cargo is null
     and old.id_cargo is not null
     and not exists (select 1 from cargo_proveedor where id_cargo = old.id_cargo)
     and new.id_pago = old.id_pago
     and new.id_tenant = old.id_tenant
     and new.id_proveedor = old.id_proveedor
     and new.fecha = old.fecha
     and new.moneda_deuda = old.moneda_deuda
     and new.moneda_entrega = old.moneda_entrega
     and new.monto_entrega = old.monto_entrega
     and new.cotizacion is not distinct from old.cotizacion
     and new.monto_aplicado = old.monto_aplicado
     and new.monto_ars = old.monto_ars
     and new.medio_pago = old.medio_pago
     and new.id_cuenta_destino is not distinct from old.id_cuenta_destino
     and new.referencia is not distinct from old.referencia
     and new.id_operacion = old.id_operacion
     and new.id_usuario is not distinct from old.id_usuario
     and new.created_at = old.created_at then
    if exists (select 1 from pago_proveedor_anulacion where id_pago = old.id_pago) then
      return new;
    end if;
    raise exception 'cargo-con-pagos' using errcode = '22023';
  end if;

  raise exception 'pago-proveedor-inmutable' using errcode = '22023';
end;
$$;

create trigger pago_proveedor_inmutable
  before update or delete on pago_proveedor
  for each row execute function tg_pago_proveedor_inmutable();

-- =====================================================================
-- 7. Stored procedures propios (SECURITY INVOKER)
-- =====================================================================

-- 7.1 sp_set_condicion_proveedor (REQ-CCP-03)
create or replace function sp_set_condicion_proveedor(
  p_id_proveedor uuid,
  p_condicion    text,
  p_plazo_dias   integer default null,
  p_moneda       text default 'ARS',
  p_ip           inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  if p_condicion is null or p_condicion not in ('contado', 'cuenta_corriente') then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  if p_moneda is null or p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_condicion = 'contado' and p_plazo_dias is not null then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(p_id_proveedor);

  if not exists (
    select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant
  ) then
    raise exception 'proveedor-not-found' using errcode = '42704';
  end if;

  insert into proveedor_condicion_pago (
    id_proveedor, id_tenant, condicion_pago, plazo_dias, moneda
  ) values (
    p_id_proveedor, v_tenant, p_condicion, p_plazo_dias, p_moneda
  )
  on conflict (id_proveedor) do update
    set condicion_pago = excluded.condicion_pago,
        plazo_dias = excluded.plazo_dias,
        moneda = excluded.moneda,
        updated_at = now();

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'proveedor_condicion_pago', p_id_proveedor::text, 'actualizar',
    jsonb_build_object('condicion_pago', p_condicion, 'plazo_dias', p_plazo_dias, 'moneda', p_moneda),
    p_ip
  );
end;
$$;

revoke all on function sp_set_condicion_proveedor(uuid, text, integer, text, inet) from public, anon;
grant execute on function sp_set_condicion_proveedor(uuid, text, integer, text, inet) to authenticated;

-- 7.2 sp_cambiar_condicion_ingreso (REQ-CCP-10)
create or replace function sp_cambiar_condicion_ingreso(
  p_id_ingreso uuid,
  p_condicion  text,
  p_plazo_dias integer default null,
  p_ip         inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_actor    uuid := auth.uid();
  v_id_prov  uuid;
  v_ing      record;
  v_zona     text;
  v_fecha_1  timestamptz;
  v_venc     date := null;
  v_partes   uuid[];
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  if p_condicion is null or p_condicion not in ('contado', 'cuenta_corriente') then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  if p_condicion = 'contado' and p_plazo_dias is not null then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select id_ingreso, id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at
    into v_ing
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant
     for update;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if not v_ing.confirmado then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  if v_ing.cancelado_at is not null then
    raise exception 'ingreso-ya-cancelado' using errcode = '22023';
  end if;

  if v_ing.tipo_ingreso = 'consignacion' or v_ing.id_proveedor is null then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  -- Bloquear todas las partes de la factura en orden de id_ingreso (DR-CCP-18).
  select array_agg(id_ingreso order by id_ingreso)
    into v_partes
    from (
      select id_ingreso
        from ingreso_mercaderia
       where id_tenant = v_tenant
         and id_proveedor = v_ing.id_proveedor
         and cancelado_at is null
         and confirmado = true
         and (
           (v_ing.numero_remito is not null and numero_remito = v_ing.numero_remito)
           or id_ingreso = p_id_ingreso
         )
       order by id_ingreso
       for update
    ) t;

  if p_condicion = 'cuenta_corriente' and p_plazo_dias is not null then
    select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
    select fecha
      into v_fecha_1
      from ingreso_mercaderia
     where id_ingreso = any(v_partes)
       and id_tenant = v_tenant
     order by numero_parte asc, fecha asc
     limit 1;
    v_venc := (v_fecha_1 at time zone v_zona)::date + p_plazo_dias;
  end if;

  update ingreso_mercaderia
     set condicion_pago = p_condicion,
         fecha_vencimiento = v_venc
   where id_ingreso = any(v_partes)
     and id_tenant = v_tenant;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'cambiar_condicion_pago',
    jsonb_build_object('condicion_pago', p_condicion, 'plazo_dias', p_plazo_dias, 'fecha_vencimiento', v_venc, 'partes', v_partes),
    p_ip
  );
end;
$$;

revoke all on function sp_cambiar_condicion_ingreso(uuid, text, integer, inet) from public, anon;
grant execute on function sp_cambiar_condicion_ingreso(uuid, text, integer, inet) to authenticated;

-- 7.3 sp_registrar_saldo_inicial_proveedor (REQ-CCP-09)
create or replace function sp_registrar_saldo_inicial_proveedor(
  p_id_proveedor      uuid,
  p_moneda            text,
  p_monto             numeric,
  p_fecha             date,
  p_fecha_vencimiento date default null,
  p_ip                inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_actor    uuid := auth.uid();
  v_id_cargo uuid := gen_random_uuid();
  v_monto    numeric(14, 2);
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  if p_moneda is null or p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_monto is null or p_monto = 'NaN'::numeric or p_monto <= 0 then
    raise exception 'monto-invalido' using errcode = '22023';
  end if;

  v_monto := round(p_monto, 2);
  if v_monto <= 0 then
    raise exception 'monto-invalido' using errcode = '22023';
  end if;

  if p_fecha is null or p_fecha > fn_hoy_tenant() then
    raise exception 'fecha-invalida' using errcode = '22023';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(p_id_proveedor);

  if not exists (
    select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant
  ) then
    raise exception 'proveedor-not-found' using errcode = '42704';
  end if;

  begin
    insert into cargo_proveedor (
      id_cargo, id_tenant, id_proveedor, origen, fecha, fecha_vencimiento, moneda, total
    ) values (
      v_id_cargo, v_tenant, p_id_proveedor, 'saldo_inicial', p_fecha, p_fecha_vencimiento, p_moneda, v_monto
    );
  exception
    when unique_violation then
      raise exception 'saldo-inicial-duplicado' using errcode = '23505';
  end;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'cargo_proveedor', v_id_cargo::text, 'crear_saldo_inicial',
    jsonb_build_object('id_proveedor', p_id_proveedor, 'moneda', p_moneda, 'total', v_monto, 'fecha', p_fecha, 'fecha_vencimiento', p_fecha_vencimiento),
    p_ip
  );

  return v_id_cargo;
end;
$$;

revoke all on function sp_registrar_saldo_inicial_proveedor(uuid, text, numeric, date, date, inet) from public, anon;
grant execute on function sp_registrar_saldo_inicial_proveedor(uuid, text, numeric, date, date, inet) to authenticated;

-- 7.4 sp_eliminar_saldo_inicial_proveedor (REQ-CCP-09)
create or replace function sp_eliminar_saldo_inicial_proveedor(
  p_id_cargo uuid,
  p_ip       inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant         uuid := auth_tenant_id();
  v_actor          uuid := auth.uid();
  v_id_prov        uuid;
  v_cargo          record;
  v_cargos_otros   numeric(14, 2);
  v_pagos_vigentes numeric(14, 2);
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  select id_proveedor
    into v_id_prov
    from cargo_proveedor
   where id_cargo = p_id_cargo
     and id_tenant = v_tenant
     and origen = 'saldo_inicial';

  if not found then
    raise exception 'cargo-not-found' using errcode = '42704';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);

  select id_cargo, id_proveedor, moneda, total
    into v_cargo
    from cargo_proveedor
   where id_cargo = p_id_cargo
     and id_tenant = v_tenant
     and origen = 'saldo_inicial';

  if not found then
    raise exception 'cargo-not-found' using errcode = '42704';
  end if;

  if exists (
    select 1
      from pago_proveedor p
     where p.id_tenant = v_tenant
       and p.id_cargo = v_cargo.id_cargo
       and not exists (
         select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
       )
  ) then
    raise exception 'cargo-con-pagos' using errcode = '22023';
  end if;

  select coalesce(sum(total), 0)
    into v_cargos_otros
    from cargo_proveedor
   where id_tenant = v_tenant
     and id_proveedor = v_cargo.id_proveedor
     and moneda = v_cargo.moneda
     and id_cargo <> v_cargo.id_cargo;

  select coalesce(sum(p.monto_aplicado), 0)
    into v_pagos_vigentes
    from pago_proveedor p
   where p.id_tenant = v_tenant
     and p.id_proveedor = v_cargo.id_proveedor
     and p.moneda_deuda = v_cargo.moneda
     and not exists (
       select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
     );

  if (v_cargos_otros - v_pagos_vigentes) < 0 then
    raise exception 'cargo-con-pagos' using errcode = '22023';
  end if;

  delete from cargo_proveedor
   where id_cargo = v_cargo.id_cargo
     and id_tenant = v_tenant;

  if not found then
    raise exception 'cargo-not-found' using errcode = '42704';
  end if;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'cargo_proveedor', v_cargo.id_cargo::text, 'eliminar_saldo_inicial',
    jsonb_build_object('id_proveedor', v_cargo.id_proveedor, 'moneda', v_cargo.moneda, 'total_eliminado', v_cargo.total),
    p_ip
  );
end;
$$;

revoke all on function sp_eliminar_saldo_inicial_proveedor(uuid, inet) from public, anon;
grant execute on function sp_eliminar_saldo_inicial_proveedor(uuid, inet) to authenticated;

-- 7.5 sp_registrar_pago_proveedor (REQ-CCP-07)
create or replace function sp_registrar_pago_proveedor(
  p_id_proveedor      uuid,
  p_fecha             date,
  p_moneda_deuda      text,
  p_moneda_entrega    text,
  p_monto_entrega     numeric,
  p_cotizacion        numeric default null,
  p_medio_pago        text default null,
  p_id_cuenta_destino uuid default null,
  p_referencia        text default null,
  p_id_cargo          uuid default null,
  p_id_operacion      uuid default null,
  p_ip                inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant         uuid := auth_tenant_id();
  v_actor          uuid := auth.uid();
  v_id_operacion   uuid := coalesce(p_id_operacion, gen_random_uuid());
  v_id_pago        uuid := gen_random_uuid();
  v_medio          text := nullif(btrim(p_medio_pago), '');
  v_ref            text := nullif(btrim(p_referencia), '');
  v_cotiz          numeric(14, 4);
  v_monto_entrega  numeric(14, 2);
  v_monto_aplicado numeric(14, 2);
  v_monto_ars      numeric(14, 2);
  v_cargo          record;
  v_existente      uuid;
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'pagar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  if p_moneda_deuda is null or p_moneda_deuda not in ('ARS', 'USD')
     or p_moneda_entrega is null or p_moneda_entrega not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_monto_entrega is null or p_monto_entrega <= 0 or p_monto_entrega = 'NaN'::numeric then
    raise exception 'monto-invalido' using errcode = '22023';
  end if;

  if p_fecha is null or p_fecha > fn_hoy_tenant() then
    raise exception 'fecha-invalida' using errcode = '22023';
  end if;

  if v_medio is null or char_length(v_medio) > 50 then
    raise exception 'medio-pago-invalido' using errcode = '22023';
  end if;

  if v_ref is not null and char_length(v_ref) > 100 then
    raise exception 'referencia-larga' using errcode = '22023';
  end if;

  v_monto_entrega := round(p_monto_entrega, 2);

  if p_moneda_deuda = 'ARS' and p_moneda_entrega = 'ARS' then
    v_cotiz := null;
    v_monto_aplicado := v_monto_entrega;
    v_monto_ars := v_monto_entrega;
  else
    if p_cotizacion is null or p_cotizacion <= 0 or p_cotizacion = 'NaN'::numeric then
      raise exception 'cotizacion-requerida' using errcode = '22023';
    end if;
    v_cotiz := round(p_cotizacion, 4);
    if p_moneda_deuda = 'USD' and p_moneda_entrega = 'ARS' then
      v_monto_aplicado := round(v_monto_entrega / v_cotiz, 2);
      v_monto_ars := v_monto_entrega;
    elsif p_moneda_deuda = 'USD' and p_moneda_entrega = 'USD' then
      v_monto_aplicado := v_monto_entrega;
      v_monto_ars := round(v_monto_entrega * v_cotiz, 2);
    else -- ARS / USD
      v_monto_aplicado := round(v_monto_entrega * v_cotiz, 2);
      v_monto_ars := v_monto_aplicado;
    end if;
  end if;

  if v_monto_aplicado <= 0 or v_monto_ars <= 0 then
    raise exception 'monto-invalido' using errcode = '22023';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(p_id_proveedor);

  select id_pago
    into v_existente
    from pago_proveedor
   where id_tenant = v_tenant
     and id_operacion = v_id_operacion;

  if found then
    return v_existente;
  end if;

  if not exists (
    select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant
  ) then
    raise exception 'proveedor-not-found' using errcode = '42704';
  end if;

  if p_id_cuenta_destino is not null and not exists (
    select 1 from cuenta_destino where id_cuenta_destino = p_id_cuenta_destino and id_tenant = v_tenant
  ) then
    raise exception 'cuenta-not-found' using errcode = '42704';
  end if;

  if p_id_cargo is not null then
    select id_proveedor, moneda
      into v_cargo
      from cargo_proveedor
     where id_cargo = p_id_cargo
       and id_tenant = v_tenant;

    if not found then
      raise exception 'cargo-not-found' using errcode = '42704';
    end if;

    if v_cargo.id_proveedor <> p_id_proveedor or v_cargo.moneda <> p_moneda_deuda then
      raise exception 'cargo-invalido' using errcode = '22023';
    end if;
  end if;

  insert into pago_proveedor (
    id_pago, id_tenant, id_proveedor, fecha,
    moneda_deuda, moneda_entrega, monto_entrega, cotizacion,
    monto_aplicado, monto_ars, medio_pago, id_cuenta_destino,
    referencia, id_cargo, id_operacion, id_usuario
  ) values (
    v_id_pago, v_tenant, p_id_proveedor, p_fecha,
    p_moneda_deuda, p_moneda_entrega, v_monto_entrega, v_cotiz,
    v_monto_aplicado, v_monto_ars, v_medio, p_id_cuenta_destino,
    v_ref, p_id_cargo, v_id_operacion, v_actor
  );

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'pago_proveedor', v_id_pago::text, 'registrar',
    jsonb_build_object(
      'id_proveedor', p_id_proveedor,
      'fecha', p_fecha,
      'moneda_deuda', p_moneda_deuda,
      'moneda_entrega', p_moneda_entrega,
      'monto_entrega', v_monto_entrega,
      'cotizacion', v_cotiz,
      'monto_aplicado', v_monto_aplicado,
      'monto_ars', v_monto_ars,
      'id_cargo', p_id_cargo
    ),
    p_ip
  );

  return v_id_pago;
end;
$$;

revoke all on function sp_registrar_pago_proveedor(uuid, date, text, text, numeric, numeric, text, uuid, text, uuid, uuid, inet) from public, anon;
grant execute on function sp_registrar_pago_proveedor(uuid, date, text, text, numeric, numeric, text, uuid, text, uuid, uuid, inet) to authenticated;

-- 7.6 sp_anular_pago_proveedor (REQ-CCP-08)
create or replace function sp_anular_pago_proveedor(
  p_id_pago uuid,
  p_motivo  text,
  p_ip      inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant  uuid := auth_tenant_id();
  v_actor   uuid := auth.uid();
  v_motivo  text := nullif(btrim(p_motivo), '');
  v_id_prov uuid;
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'pagar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    raise exception 'module-disabled' using errcode = 'P0001';
  end if;

  if v_motivo is null or char_length(v_motivo) > 200 then
    raise exception 'motivo-invalido' using errcode = '22023';
  end if;

  select id_proveedor
    into v_id_prov
    from pago_proveedor
   where id_pago = p_id_pago
     and id_tenant = v_tenant;

  if not found then
    raise exception 'pago-not-found' using errcode = '42704';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);

  begin
    insert into pago_proveedor_anulacion (
      id_pago, id_tenant, motivo, id_usuario
    ) values (
      p_id_pago, v_tenant, v_motivo, v_actor
    );
  exception
    when unique_violation then
      raise exception 'pago-ya-anulado' using errcode = '23505';
  end;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'pago_proveedor_anulacion', p_id_pago::text, 'anular',
    jsonb_build_object('motivo', v_motivo),
    p_ip
  );
end;
$$;

revoke all on function sp_anular_pago_proveedor(uuid, text, inet) from public, anon;
grant execute on function sp_anular_pago_proveedor(uuid, text, inet) to authenticated;

-- =====================================================================
-- 8. Lecturas rf_cta_cte_* (SECURITY INVOKER)
-- =====================================================================

-- 8.1 rf_cta_cte_proveedor_cargos: fuente única de imputación (DR-CCP-06)
create or replace function rf_cta_cte_proveedor_cargos(
  p_id_proveedor uuid default null
) returns table (
  id_cargo          uuid,
  id_proveedor      uuid,
  origen            text,
  id_ingreso        uuid,
  numero_remito     text,
  numero_parte      smallint,
  fecha             date,
  fecha_vencimiento date,
  moneda            text,
  total             numeric,
  dirigido          numeric,
  a_cuenta          numeric,
  pagado            numeric,
  resta             numeric,
  vencido           boolean
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_hoy    date;
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    return;
  end if;

  v_hoy := fn_hoy_tenant();

  return query
  with pagos_vigentes as (
    select p.id_pago, p.id_proveedor, p.moneda_deuda, p.monto_aplicado, p.id_cargo
      from pago_proveedor p
     where p.id_tenant = v_tenant
       and (p_id_proveedor is null or p.id_proveedor = p_id_proveedor)
       and not exists (
         select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
       )
  ),
  dirigidos_por_cargo as (
    select p.id_cargo, coalesce(sum(p.monto_aplicado), 0) as sum_dirigido
      from pagos_vigentes p
     where p.id_cargo is not null
     group by p.id_cargo
  ),
  cargos_base as (
    select
      c.id_cargo,
      c.id_proveedor,
      c.origen,
      c.id_ingreso,
      i.numero_remito,
      i.numero_parte,
      c.fecha,
      case
        when c.origen = 'saldo_inicial' then c.fecha_vencimiento
        else i.fecha_vencimiento
      end as fecha_vencimiento,
      c.moneda,
      c.total,
      c.created_at,
      least(c.total, coalesce(d.sum_dirigido, 0)) as dirigido,
      greatest(0::numeric, coalesce(d.sum_dirigido, 0) - c.total) as excedente_dirigido,
      c.total - least(c.total, coalesce(d.sum_dirigido, 0)) as remanente_tras_dirigido
    from cargo_proveedor c
    left join ingreso_mercaderia i on i.id_ingreso = c.id_ingreso and i.id_tenant = v_tenant
    left join dirigidos_por_cargo d on d.id_cargo = c.id_cargo
   where c.id_tenant = v_tenant
     and (p_id_proveedor is null or c.id_proveedor = p_id_proveedor)
  ),
  pool_por_prov_moneda as (
    select
      keys.id_proveedor,
      keys.moneda,
      coalesce(sin_dir.sum_sin_dir, 0) + coalesce(exc.sum_exc, 0) as pool_a_cuenta
    from (
      select distinct cb.id_proveedor, cb.moneda from cargos_base cb
    ) keys
    left join (
      select p.id_proveedor, p.moneda_deuda as moneda, sum(p.monto_aplicado) as sum_sin_dir
        from pagos_vigentes p
       where p.id_cargo is null
       group by p.id_proveedor, p.moneda_deuda
    ) sin_dir on sin_dir.id_proveedor = keys.id_proveedor and sin_dir.moneda = keys.moneda
    left join (
      select cb.id_proveedor, cb.moneda, sum(cb.excedente_dirigido) as sum_exc
        from cargos_base cb
       group by cb.id_proveedor, cb.moneda
    ) exc on exc.id_proveedor = keys.id_proveedor and exc.moneda = keys.moneda
  ),
  con_acumulado as (
    select
      cb.*,
      pp.pool_a_cuenta,
      coalesce(
        sum(cb.remanente_tras_dirigido) over (
          partition by cb.id_proveedor, cb.moneda
          order by cb.fecha asc, cb.created_at asc, cb.id_cargo asc
          rows between unbounded preceding and 1 preceding
        ),
        0
      ) as acum_prev
    from cargos_base cb
    join pool_por_prov_moneda pp
      on pp.id_proveedor = cb.id_proveedor and pp.moneda = cb.moneda
  ),
  imputados as (
    select
      ca.id_cargo,
      ca.id_proveedor,
      ca.origen,
      ca.id_ingreso,
      ca.numero_remito,
      ca.numero_parte,
      ca.fecha,
      ca.fecha_vencimiento,
      ca.moneda,
      ca.total,
      ca.dirigido,
      greatest(0::numeric, least(ca.remanente_tras_dirigido, ca.pool_a_cuenta - ca.acum_prev)) as a_cuenta
    from con_acumulado ca
  )
  select
    imp.id_cargo,
    imp.id_proveedor,
    imp.origen,
    imp.id_ingreso,
    imp.numero_remito,
    imp.numero_parte,
    imp.fecha,
    imp.fecha_vencimiento,
    imp.moneda,
    imp.total,
    imp.dirigido,
    imp.a_cuenta,
    imp.dirigido + imp.a_cuenta as pagado,
    imp.total - (imp.dirigido + imp.a_cuenta) as resta,
    (imp.fecha_vencimiento is not null
      and imp.fecha_vencimiento < v_hoy
      and (imp.total - (imp.dirigido + imp.a_cuenta)) > 0) as vencido
  from imputados imp
  order by imp.fecha asc, imp.id_cargo asc;
end;
$$;

revoke all on function rf_cta_cte_proveedor_cargos(uuid) from public, anon;
grant execute on function rf_cta_cte_proveedor_cargos(uuid) to authenticated;

-- 8.2 rf_cta_cte_proveedores
create or replace function rf_cta_cte_proveedores()
returns table (
  id_proveedor  uuid,
  nombre        text,
  activo        boolean,
  moneda        text,
  saldo         numeric,
  vencido       numeric,
  sin_valorizar bigint
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    return;
  end if;

  return query
  with cargos as (
    select c.id_proveedor, c.moneda, sum(c.total) as total_cargos,
           coalesce(sum(c.resta) filter (where c.vencido), 0) as total_vencido
      from rf_cta_cte_proveedor_cargos(null) c
     group by c.id_proveedor, c.moneda
  ),
  pagos as (
    select p.id_proveedor, p.moneda_deuda as moneda, sum(p.monto_aplicado) as total_pagos
      from pago_proveedor p
     where p.id_tenant = v_tenant
       and not exists (
         select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
       )
     group by p.id_proveedor, p.moneda_deuda
  ),
  sin_val as (
    select i.id_proveedor, i.moneda, count(*)::bigint as cant
      from ingreso_mercaderia i
      left join cargo_proveedor c on c.id_ingreso = i.id_ingreso and c.id_tenant = v_tenant
     where i.id_tenant = v_tenant
       and i.condicion_pago = 'cuenta_corriente'
       and i.confirmado = true
       and i.cancelado_at is null
       and i.id_proveedor is not null
       and c.id_cargo is null
       and exists (
         select 1
           from ingreso_mercaderia_detalle d
           left join ingreso_detalle_costo idc on idc.id_detalle = d.id_detalle and idc.id_tenant = v_tenant
           left join lateral (
             select cor.costo_nuevo
               from ingreso_detalle_costo_correccion cor
              where cor.id_detalle = d.id_detalle
                and cor.id_tenant = v_tenant
              order by cor.created_at desc, cor.id_correccion desc
              limit 1
           ) lc on true
          where d.id_ingreso = i.id_ingreso
            and d.id_tenant = v_tenant
            and coalesce(lc.costo_nuevo, idc.costo_unitario) is null
       )
     group by i.id_proveedor, i.moneda
  ),
  claves as (
    select c.id_proveedor, c.moneda from cargos c
    union
    select p.id_proveedor, p.moneda from pagos p
    union
    select sv.id_proveedor, sv.moneda from sin_val sv where sv.moneda is not null
  )
  select
    k.id_proveedor,
    pr.nombre,
    pr.activo,
    k.moneda,
    coalesce(cg.total_cargos, 0) - coalesce(pg.total_pagos, 0) as saldo,
    coalesce(cg.total_vencido, 0) as vencido,
    coalesce(sv.cant, 0)::bigint as sin_valorizar
  from claves k
  join proveedor pr on pr.id_proveedor = k.id_proveedor and pr.id_tenant = v_tenant
  left join cargos cg on cg.id_proveedor = k.id_proveedor and cg.moneda = k.moneda
  left join pagos pg on pg.id_proveedor = k.id_proveedor and pg.moneda = k.moneda
  left join sin_val sv on sv.id_proveedor = k.id_proveedor and sv.moneda = k.moneda
  order by pr.nombre asc, k.moneda asc;
end;
$$;

revoke all on function rf_cta_cte_proveedores() from public, anon;
grant execute on function rf_cta_cte_proveedores() to authenticated;

-- 8.3 rf_cta_cte_resumen
create or replace function rf_cta_cte_resumen()
returns table (
  moneda        text,
  saldo         numeric,
  vencido       numeric,
  sin_valorizar bigint
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    return;
  end if;

  return query
  select
    p.moneda,
    sum(p.saldo) as saldo,
    sum(p.vencido) as vencido,
    sum(p.sin_valorizar)::bigint as sin_valorizar
  from rf_cta_cte_proveedores() p
  group by p.moneda
  order by p.moneda asc;
end;
$$;

revoke all on function rf_cta_cte_resumen() from public, anon;
grant execute on function rf_cta_cte_resumen() to authenticated;

-- =====================================================================
-- 9. fn_modulo_tiene_estado_vivo (REQ-CCP-01 N1/N2/N3/N4)
-- =====================================================================

create or replace function fn_modulo_tiene_estado_vivo(
  p_tenant uuid,
  p_codigo text
) returns boolean
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_codigo in ('consignaciones', 'rendiciones') then
    -- N1: ítems en consignación disponibles, reservados o en revendedora
    if exists (
      select 1 from item_producto
       where id_tenant = p_tenant
         and tipo_ingreso = 'consignacion'
         and estado_item in ('disponible', 'reservado', 'en_revendedora')
    ) then
      return true;
    end if;

    -- N2: devolución a proveedor abierta (consignacion.estado = 'activa')
    if exists (
      select 1 from consignacion
       where id_tenant = p_tenant
         and estado = 'activa'
    ) then
      return true;
    end if;

    -- N3: ventas de ítems en consignación sin rendir o rendición generada sin pagar
    if exists (
      select 1
        from detalle_venta dv
        join detalle_venta_rendicion dvr on dvr.id_detalle_venta = dv.id_detalle_venta
        join venta v on v.id_venta = dv.id_venta
        left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
       where dv.id_tenant = p_tenant
         and dv.id_rendicion is null
         and dv.excluida_rendicion = false
         and dvr.monto_proveedor > 0
         and v.estado_venta = 'registrada'
         and dev.id_devolucion is null
    ) or exists (
      select 1
        from rendicion_proveedor
       where id_tenant = p_tenant
         and estado = 'pendiente'
    ) then
      return true;
    end if;

  elsif p_codigo = 'revendedoras' then
    -- N4: revendedoras (stock en revendedora, consignación abierta, liquidación o declaración pendiente)
    if exists (
      select 1 from item_producto
       where id_tenant = p_tenant
         and estado_item = 'en_revendedora'
    ) or exists (
      select 1 from consignacion_revendedora
       where id_tenant = p_tenant
         and estado = 'abierta'
    ) or exists (
      select 1 from liquidacion_revendedora
       where id_tenant = p_tenant
         and estado = 'pendiente'
    ) or exists (
      select 1 from declaracion_venta_revendedora
       where id_tenant = p_tenant
         and estado = 'pendiente'
    ) then
      return true;
    end if;

  elsif p_codigo = 'cuenta_corriente' then
    -- REQ-CCP-01 N1: saldo distinto de cero en cualquier proveedor y moneda
    if exists (
      select 1
        from (
          select id_proveedor, moneda, sum(delta) as saldo
            from (
              select id_proveedor, moneda, total as delta
                from cargo_proveedor
               where id_tenant = p_tenant
              union all
              select p.id_proveedor, p.moneda_deuda as moneda, -p.monto_aplicado as delta
                from pago_proveedor p
               where p.id_tenant = p_tenant
                 and not exists (
                   select 1 from pago_proveedor_anulacion a where a.id_pago = p.id_pago
                 )
            ) movs
           group by id_proveedor, moneda
          having sum(delta) <> 0
        ) s
    ) then
      return true;
    end if;

    -- REQ-CCP-01 N2: ingreso confirmado en cuenta corriente al que le falta un costo
    if exists (
      select 1
        from ingreso_mercaderia i
        left join cargo_proveedor c on c.id_ingreso = i.id_ingreso
       where i.id_tenant = p_tenant
         and i.condicion_pago = 'cuenta_corriente'
         and i.confirmado = true
         and i.cancelado_at is null
         and c.id_cargo is null
         and exists (
           select 1
             from ingreso_mercaderia_detalle d
             left join ingreso_detalle_costo idc on idc.id_detalle = d.id_detalle
             left join lateral (
               select cor.costo_nuevo
                 from ingreso_detalle_costo_correccion cor
                where cor.id_detalle = d.id_detalle
                order by cor.created_at desc, cor.id_correccion desc
                limit 1
             ) lc on true
            where d.id_ingreso = i.id_ingreso
              and d.id_tenant = p_tenant
              and coalesce(lc.costo_nuevo, idc.costo_unitario) is null
         )
    ) then
      return true;
    end if;
  end if;

  return false;
end;
$$;
