-- 00195_cuenta_corriente_reportes.sql
-- Tanda 3: rf_finanzas_flujo (contado + pagos_cuenta_corriente) y listado paginado por proveedor.
--
-- DOWN:
-- drop function if exists rf_cta_cte_proveedor_sin_valorizar(uuid);
-- drop function if exists rf_cta_cte_proveedores_paginado(text, text, integer, integer);
-- drop function if exists rf_finanzas_flujo(date, date);
-- create or replace function rf_finanzas_flujo(p_desde date, p_hasta date)
-- returns table (
--   cobrado numeric,
--   devuelto_clientes numeric,
--   costo_cobro numeric,
--   neto_cobros numeric,
--   compras_mercaderia numeric,
--   pagos_proveedores numeric,
--   gastos numeric,
--   flujo_neto numeric,
--   por_acreditar jsonb
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant_id uuid;
--   v_ver_costos boolean;
--   v_cobrado numeric := 0;
--   v_devuelto_clientes numeric := 0;
--   v_costo_cobro numeric := 0;
--   v_compras_mercaderia numeric := 0;
--   v_pagos_proveedores numeric := 0;
--   v_gastos numeric := 0;
--   v_por_acreditar jsonb;
--   v_zona text;
-- begin
--   if not (select auth_tiene_permiso('reportes', 'ver')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_tenant_id := auth_tenant_id();
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;
--   select coalesce(sum(pv.monto), 0) into v_cobrado
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;
--   declare v_cobrado_revendedora numeric := 0;
--   begin
--     select coalesce(sum(pr.monto), 0) into v_cobrado_revendedora
--     from pago_revendedora pr
--     where pr.id_tenant = v_tenant_id
--       and (pr.fecha at time zone v_zona)::date >= p_desde
--       and (pr.fecha at time zone v_zona)::date <= p_hasta;
--     v_cobrado := v_cobrado + v_cobrado_revendedora;
--   end;
--   select coalesce(sum(rc.monto), 0) into v_devuelto_clientes
--   from reintegro_cliente rc
--   where rc.id_tenant = v_tenant_id
--     and rc.medio <> 'cuenta_revendedora'
--     and (rc.fecha at time zone v_zona)::date >= p_desde and (rc.fecha at time zone v_zona)::date <= p_hasta;
--   select coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;
--   if v_ver_costos then
--     select coalesce(sum(d.cantidad * c.costo_unitario), 0) into v_compras_mercaderia
--     from ingreso_mercaderia_detalle d
--     join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--     join ingreso_mercaderia i on i.id_ingreso = d.id_ingreso
--     where i.id_tenant = v_tenant_id
--       and i.tipo_ingreso = 'compra'
--       and i.confirmado = true
--       and i.cancelado_at is null
--       and (i.fecha at time zone v_zona)::date >= p_desde and (i.fecha at time zone v_zona)::date <= p_hasta;
--     select coalesce(sum(rp.monto_total), 0) into v_pagos_proveedores
--     from rendicion_proveedor rp
--     where rp.id_tenant = v_tenant_id and rp.estado = 'pagada' and (rp.fecha_pago at time zone v_zona)::date >= p_desde and (rp.fecha_pago at time zone v_zona)::date <= p_hasta;
--   end if;
--   select coalesce(sum(gn.monto), 0) into v_gastos
--   from gasto_negocio gn
--   where gn.id_tenant = v_tenant_id and (gn.fecha at time zone v_zona)::date >= p_desde and (gn.fecha at time zone v_zona)::date <= p_hasta;
--   select jsonb_object_agg(t.tipo, coalesce(t.total, 0)) into v_por_acreditar
--   from (
--     select cd.tipo, sum(p.neto_acreditado) as total
--     from pago_venta p
--     join cuenta_destino cd on cd.id_cuenta_destino = p.id_cuenta_destino
--     where p.id_tenant = v_tenant_id
--       and p.medio <> 'cuenta_revendedora'
--       and (p.fecha_acreditacion at time zone v_zona)::date > (now() at time zone v_zona)::date
--     group by cd.tipo
--   ) t;
--   if v_por_acreditar is null then v_por_acreditar := '{}'::jsonb; end if;
--   return query select
--     v_cobrado, v_devuelto_clientes, v_costo_cobro,
--     v_cobrado - v_devuelto_clientes - v_costo_cobro as neto_cobros,
--     case when v_ver_costos then v_compras_mercaderia else null::numeric end as compras_mercaderia,
--     case when v_ver_costos then v_pagos_proveedores else null::numeric end as pagos_proveedores,
--     v_gastos,
--     case when v_ver_costos then (v_cobrado - v_devuelto_clientes - v_costo_cobro) - v_compras_mercaderia - v_pagos_proveedores - v_gastos else null::numeric end as flujo_neto,
--     v_por_acreditar;
-- end;
-- $$;
-- grant execute on function rf_finanzas_flujo(date, date) to authenticated;

drop function if exists rf_finanzas_flujo(date, date);

create or replace function rf_finanzas_flujo(p_desde date, p_hasta date)
returns table (
  cobrado numeric,
  devuelto_clientes numeric,
  costo_cobro numeric,
  neto_cobros numeric,
  compras_mercaderia numeric,
  pagos_proveedores numeric,
  gastos numeric,
  flujo_neto numeric,
  por_acreditar jsonb,
  pagos_cuenta_corriente numeric
)
language plpgsql
security invoker
as $$
declare
  v_tenant_id uuid;
  v_ver_costos boolean;
  v_cobrado numeric := 0;
  v_devuelto_clientes numeric := 0;
  v_costo_cobro numeric := 0;
  v_compras_mercaderia numeric := 0;
  v_pagos_proveedores numeric := 0;
  v_pagos_cuenta_corriente numeric := 0;
  v_gastos numeric := 0;
  v_por_acreditar jsonb;
  v_zona text;
begin
  if not (select auth_tiene_permiso('reportes', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_tenant_id := auth_tenant_id();
  select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;

  select
    coalesce(sum(pv.monto), 0) into v_cobrado
  from pago_venta pv
  where pv.id_tenant = v_tenant_id
    and pv.medio <> 'cuenta_revendedora'
    and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;

  declare
    v_cobrado_revendedora numeric := 0;
  begin
    select coalesce(sum(pr.monto), 0) into v_cobrado_revendedora
    from pago_revendedora pr
    where pr.id_tenant = v_tenant_id
      and (pr.fecha at time zone v_zona)::date >= p_desde
      and (pr.fecha at time zone v_zona)::date <= p_hasta;

    v_cobrado := v_cobrado + v_cobrado_revendedora;
  end;

  select
    coalesce(sum(rc.monto), 0) into v_devuelto_clientes
  from reintegro_cliente rc
  where rc.id_tenant = v_tenant_id
    and rc.medio <> 'cuenta_revendedora'
    and (rc.fecha at time zone v_zona)::date >= p_desde and (rc.fecha at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
  from pago_venta pv
  where pv.id_tenant = v_tenant_id
    and pv.medio <> 'cuenta_revendedora'
    and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;

  if v_ver_costos then
    select
      coalesce(sum(d.cantidad * c.costo_unitario), 0) into v_compras_mercaderia
    from ingreso_mercaderia_detalle d
    join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
    join ingreso_mercaderia i on i.id_ingreso = d.id_ingreso
    where i.id_tenant = v_tenant_id
      and i.tipo_ingreso = 'compra'
      and i.condicion_pago = 'contado'
      and i.confirmado = true
      and i.cancelado_at is null
      and (i.fecha at time zone v_zona)::date >= p_desde and (i.fecha at time zone v_zona)::date <= p_hasta;

    select
      coalesce(sum(rp.monto_total), 0) into v_pagos_proveedores
    from rendicion_proveedor rp
    where rp.id_tenant = v_tenant_id
      and rp.estado = 'pagada'
      and (rp.fecha_pago at time zone v_zona)::date >= p_desde and (rp.fecha_pago at time zone v_zona)::date <= p_hasta;

    -- Cuenta los pagos de cuenta corriente aunque el paquete esté apagado (REQ-CCP-01 N3).
    select
      coalesce(sum(pp.monto_ars), 0) into v_pagos_cuenta_corriente
    from pago_proveedor pp
    where pp.id_tenant = v_tenant_id
      and pp.fecha >= p_desde and pp.fecha <= p_hasta
      and not exists (
        select 1 from pago_proveedor_anulacion pa where pa.id_pago = pp.id_pago
      );
  end if;

  select
    coalesce(sum(gn.monto), 0) into v_gastos
  from gasto_negocio gn
  where gn.id_tenant = v_tenant_id and (gn.fecha at time zone v_zona)::date >= p_desde and (gn.fecha at time zone v_zona)::date <= p_hasta;

  select jsonb_object_agg(t.tipo, coalesce(t.total, 0)) into v_por_acreditar
  from (
    select cd.tipo, sum(p.neto_acreditado) as total
    from pago_venta p
    join cuenta_destino cd on cd.id_cuenta_destino = p.id_cuenta_destino
    where p.id_tenant = v_tenant_id
      and p.medio <> 'cuenta_revendedora'
      and (p.fecha_acreditacion at time zone v_zona)::date > (now() at time zone v_zona)::date
    group by cd.tipo
  ) t;

  if v_por_acreditar is null then
    v_por_acreditar := '{}'::jsonb;
  end if;

  return query select
    v_cobrado,
    v_devuelto_clientes,
    v_costo_cobro,
    v_cobrado - v_devuelto_clientes - v_costo_cobro as neto_cobros,
    case when v_ver_costos then v_compras_mercaderia else null::numeric end as compras_mercaderia,
    case when v_ver_costos then v_pagos_proveedores else null::numeric end as pagos_proveedores,
    v_gastos,
    case when v_ver_costos then (v_cobrado - v_devuelto_clientes - v_costo_cobro) - v_compras_mercaderia - v_pagos_proveedores - v_pagos_cuenta_corriente - v_gastos else null::numeric end as flujo_neto,
    v_por_acreditar,
    case when v_ver_costos then v_pagos_cuenta_corriente else null::numeric end as pagos_cuenta_corriente;
end;
$$;

revoke all on function rf_finanzas_flujo(date, date) from public, anon;
grant execute on function rf_finanzas_flujo(date, date) to authenticated;

-- Listado paginado por proveedor reutilizando rf_cta_cte_proveedores().
create or replace function rf_cta_cte_proveedores_paginado(
  p_busqueda text default null,
  p_filtro text default 'todos',
  p_limite integer default 25,
  p_desplazamiento integer default 0
)
returns table (
  id_proveedor uuid,
  nombre       text,
  activo       boolean,
  saldos       jsonb,
  total_count  bigint
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_limite   integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_offset   integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_busqueda text := nullif(btrim(coalesce(p_busqueda, '')), '');
  v_filtro   text := coalesce(nullif(btrim(p_filtro), ''), 'todos');
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if v_filtro not in ('todos', 'con_deuda', 'vencidos') then
    raise exception 'payload-invalido' using errcode = '22023';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    return;
  end if;

  return query
  with por_moneda as (
    select * from rf_cta_cte_proveedores()
  ),
  por_proveedor as (
    select
      pm.id_proveedor,
      pm.nombre,
      pm.activo,
      jsonb_agg(
        jsonb_build_object(
          'moneda', pm.moneda,
          'saldo', pm.saldo,
          'vencido', pm.vencido,
          'sin_valorizar', pm.sin_valorizar
        )
        order by pm.moneda asc
      ) as saldos,
      bool_or(pm.saldo > 0) as tiene_deuda,
      bool_or(pm.vencido > 0) as tiene_vencido,
      bool_or(pm.saldo <> 0 or pm.sin_valorizar > 0) as tiene_actividad_viva
    from por_moneda pm
    group by pm.id_proveedor, pm.nombre, pm.activo
  ),
  filtrados as (
    select p.id_proveedor, p.nombre, p.activo, p.saldos
    from por_proveedor p
    where (p.activo or p.tiene_actividad_viva)
      and (
        v_busqueda is null
        or p.nombre ilike '%' || replace(replace(replace(v_busqueda, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
      and (
        v_filtro = 'todos'
        or (v_filtro = 'con_deuda' and p.tiene_deuda)
        or (v_filtro = 'vencidos' and p.tiene_vencido)
      )
  ),
  contados as (
    select f.id_proveedor, f.nombre, f.activo, f.saldos, count(*) over() as total_count
    from filtrados f
  )
  select c.id_proveedor, c.nombre, c.activo, c.saldos, c.total_count
  from contados c
  order by c.nombre asc, c.id_proveedor asc
  limit v_limite offset v_offset;
end;
$$;

revoke all on function rf_cta_cte_proveedores_paginado(text, text, integer, integer) from public, anon;
grant execute on function rf_cta_cte_proveedores_paginado(text, text, integer, integer) to authenticated;

-- Ingresos en cuenta corriente sin valorizar de un proveedor (mismo criterio que sin_val en rf_cta_cte_proveedores).
create or replace function rf_cta_cte_proveedor_sin_valorizar(
  p_id_proveedor uuid
)
returns table (
  id_ingreso        uuid,
  numero_remito     text,
  numero_parte      integer,
  fecha             date,
  fecha_vencimiento date,
  moneda            text
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_zona   text;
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

  select zona_horaria into v_zona from tenant where id_tenant = v_tenant;

  return query
  select
    i.id_ingreso,
    i.numero_remito,
    i.numero_parte::integer,
    (i.fecha at time zone v_zona)::date as fecha,
    i.fecha_vencimiento,
    i.moneda
  from ingreso_mercaderia i
  left join cargo_proveedor c on c.id_ingreso = i.id_ingreso and c.id_tenant = v_tenant
  where i.id_tenant = v_tenant
    and i.id_proveedor = p_id_proveedor
    and i.condicion_pago = 'cuenta_corriente'
    and i.confirmado = true
    and i.cancelado_at is null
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
  order by (i.fecha at time zone v_zona)::date asc, i.created_at asc, i.id_ingreso asc;
end;
$$;

revoke all on function rf_cta_cte_proveedor_sin_valorizar(uuid) from public, anon;
grant execute on function rf_cta_cte_proveedor_sin_valorizar(uuid) to authenticated;
