-- 00171_descarte_perdida.sql
-- Descartar una venta en una liquidación es admitir que algo salió mal: no se
-- liquida nunca y la pérdida la absorbe el local. Hasta acá la línea seguía
-- sumando en lo vendido y la revendedora la debía para siempre.
--
-- Las cinco lecturas que calculan el adeudado (cuenta corriente, panel,
-- totales del panel, perfil y portal) restan ahora la misma pérdida, que sale
-- de un solo lugar: interno.fn_perdidas_descarte. Lo vendido que se muestra no
-- cambia: la venta existió; lo que cambia es lo que se le cobra.
--
-- Una descartada es una línea con excluida_liquidacion y sin liquidación. Las
-- líneas originales de un cambio también quedan con esa marca, pero las cinco
-- funciones ya las sacan de lo vendido: por eso se excluyen acá, para no
-- restarlas dos veces.

-- ─── 1. Pérdidas por revendedora (fuente única) ──────────────────────

create or replace function interno.fn_perdidas_descarte(p_tenant uuid)
returns table (id_revendedora uuid, perdida numeric)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select v.id_revendedora, coalesce(sum(dv.precio_venta), 0)::numeric
  from detalle_venta dv
  join venta v on v.id_venta = dv.id_venta
  where dv.id_tenant = p_tenant
    and v.id_tenant = p_tenant
    and v.canal = 'revendedora'
    and v.estado_venta = 'registrada'
    and dv.excluida_liquidacion = true
    and dv.id_liquidacion is null
    and not exists (
      select 1 from cambio_venta cv
      where cv.id_detalle_original = dv.id_detalle_venta
        and cv.id_tenant = p_tenant
    )
  group by v.id_revendedora
$$;

revoke all on function interno.fn_perdidas_descarte(uuid) from public, anon;
grant execute on function interno.fn_perdidas_descarte(uuid) to authenticated;

-- ─── 2. rf_cuenta_corriente_revendedora (agrega total_perdida) ──────
-- Cambia el tipo de retorno: hay que borrarla antes de recrearla.

drop function if exists rf_cuenta_corriente_revendedora(uuid);

create or replace function rf_cuenta_corriente_revendedora(p_id_revendedora uuid)
returns table (
  items_en_poder                  bigint,
  monto_en_poder                  numeric,
  total_vendido                   numeric,
  total_devuelto                  numeric,
  total_comision_liquidada        numeric,
  total_liquidado                 numeric,
  total_pagado                    numeric,
  adeudado                        numeric,
  total_perdida                   numeric
)
language plpgsql
security invoker
as $$
declare
  v_tenant            uuid := auth_tenant_id();
  v_items_poder       bigint := 0;
  v_monto_poder       numeric := 0;
  v_vendido           numeric := 0;
  v_devuelto          numeric := 0;
  v_comision_liq      numeric := 0;
  v_liquidado         numeric := 0;
  v_pagado            numeric := 0;
  v_adeudado          numeric := 0;
  v_diferencias       numeric := 0;
  v_perdida           numeric := 0;
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  if not exists (
    select 1 from revendedora
    where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
  ) then
    raise exception 'revendedora-not-found' using errcode = '42704';
  end if;

  -- Mercadería en poder
  select
    count(crd.id_item),
    coalesce(sum(p.precio_venta), 0)
  into v_items_poder, v_monto_poder
  from consignacion_revendedora_detalle crd
  join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
  join producto p on p.id_producto = crd.id_producto
  where cr.id_tenant = v_tenant
    and cr.id_revendedora = p_id_revendedora
    and cr.confirmada = true
    and cr.estado = 'abierta'
    and crd.estado_detalle = 'en_poder';

  -- Total devuelto por consignación
  select
    coalesce(sum(p.precio_venta), 0)
  into v_devuelto
  from consignacion_revendedora_detalle crd
  join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
  join producto p on p.id_producto = crd.id_producto
  where cr.id_tenant = v_tenant
    and cr.id_revendedora = p_id_revendedora
    and crd.estado_detalle in ('devuelto', 'baja');

  -- Total vendido canal revendedora (registradas, no anuladas)
  -- Excluye las líneas originales cambiadas (su reemplazo está en la nueva línea activa)
  select
    coalesce(sum(dv.precio_venta), 0)
  into v_vendido
  from detalle_venta dv
  join venta v on v.id_venta = dv.id_venta
  where v.id_tenant = v_tenant
    and v.canal = 'revendedora'
    and v.id_revendedora = p_id_revendedora
    and v.estado_venta = 'registrada'
    and not exists (
      select 1 from cambio_venta cv
      where cv.id_detalle_original = dv.id_detalle_venta
        and cv.id_tenant = v_tenant
    );

  -- Sumar diferencias de precio de cambios de la revendedora
  select coalesce(sum(cv.diferencia), 0) into v_diferencias
  from cambio_venta cv
  join venta v on v.id_venta = cv.id_venta_original
  where cv.id_tenant = v_tenant
    and cv.origen = 'revendedora'
    and v.id_revendedora = p_id_revendedora;

  v_vendido := v_vendido + v_diferencias;

  -- Liquidaciones: comisiones liquidadas y total liquidado a cobrar
  select
    coalesce(sum(monto_comision), 0),
    coalesce(sum(monto_a_cobrar), 0)
  into v_comision_liq, v_liquidado
  from liquidacion_revendedora
  where id_tenant = v_tenant
    and id_revendedora = p_id_revendedora;

  -- Total pagado vía pago_revendedora
  select
    coalesce(sum(pr.monto), 0)
  into v_pagado
  from pago_revendedora pr
  join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
  where lr.id_tenant = v_tenant
    and lr.id_revendedora = p_id_revendedora;

  -- Ventas descartadas: las absorbe el local, la revendedora no las debe.
  select coalesce(sum(pd.perdida), 0) into v_perdida
  from interno.fn_perdidas_descarte(v_tenant) pd
  where pd.id_revendedora = p_id_revendedora;

  -- adeudado = total_vendido - pérdidas - comisiones_liquidadas - total_pagado
  v_adeudado := greatest(0, v_vendido - v_perdida - v_comision_liq - v_pagado);

  return query select
    v_items_poder,
    v_monto_poder,
    v_vendido,
    v_devuelto,
    v_comision_liq,
    v_liquidado,
    v_pagado,
    v_adeudado,
    v_perdida;
end;
$$;

grant execute on function rf_cuenta_corriente_revendedora(uuid) to authenticated;

-- ─── 3. rf_panel_revendedoras ────────────────────────────────────────

create or replace function rf_panel_revendedoras(
  p_desde          date default null,
  p_hasta          date default null,
  p_estado         boolean default null,
  p_filtro_cuenta  text default null,
  p_busqueda       text default null,
  p_orden          text default 'apellido_asc',
  p_limit          integer default 50,
  p_offset         integer default 0,
  p_dias_atraso    integer default 30
) returns table (
  id_revendedora uuid, nombre text, apellido text, email text, telefono text, activo boolean,
  items_en_poder bigint, monto_en_poder numeric, vendido_periodo numeric,
  comision_liquidada numeric, comision_estimada numeric, adeudado numeric,
  fecha_ultima_venta timestamptz, declaraciones_pendientes bigint, estado_cuenta text,
  total_filas bigint, kpi_en_poder bigint, kpi_en_local bigint,
  kpi_adeudado_total numeric, kpi_liquidaciones_pendientes_monto numeric, kpi_liquidaciones_pendientes_cant bigint
)
language plpgsql
stable
security invoker
as $$
declare
  v_tenant       uuid := auth_tenant_id();
  v_desde        date;
  v_hasta        date;
  v_rango        tstzrange;
  v_limit        integer;
  v_offset       integer;
  v_orden        text;
  v_dias_atraso  integer;
  v_hoy          date;
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  v_hoy := fn_hoy_tenant();
  v_desde := coalesce(p_desde, date_trunc('month', v_hoy)::date);
  v_hasta := coalesce(p_hasta, (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date);
  v_rango := fn_rango_tenant(v_desde, v_hasta);

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset := greatest(coalesce(p_offset, 0), 0);
  v_dias_atraso := greatest(coalesce(p_dias_atraso, 30), 1);

  v_orden := case
    when p_orden in (
      'apellido_asc', 'apellido_desc', 'nombre_asc', 'nombre_desc',
      'adeudado_asc', 'adeudado_desc', 'vendido_asc', 'vendido_desc',
      'items_poder_asc', 'items_poder_desc', 'ultima_venta_asc', 'ultima_venta_desc'
    ) then p_orden
    else 'apellido_asc'
  end;

  return query
  with
  kpi_items as (
    select
      coalesce(count(*) filter (where ip.estado_item = 'en_revendedora'), 0)::bigint as tot_en_poder,
      coalesce(count(*) filter (where ip.estado_item = 'disponible'), 0)::bigint as tot_en_local
    from item_producto ip
    where ip.id_tenant = v_tenant
  ),
  kpi_liq as (
    select
      coalesce(sum(lr.monto_a_cobrar), 0)::numeric as tot_liq_pend_monto,
      coalesce(count(*), 0)::bigint as tot_liq_pend_cant
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
      and lr.estado = 'pendiente'
  ),
  poder_rev as (
    select
      cr.id_revendedora,
      count(crd.id_item)::bigint as cant_poder,
      coalesce(sum(p.precio_venta), 0)::numeric as val_poder
    from consignacion_revendedora_detalle crd
    join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
    join producto p on p.id_producto = crd.id_producto
    where cr.id_tenant = v_tenant
      and cr.confirmada = true
      and cr.estado = 'abierta'
      and crd.estado_detalle = 'en_poder'
    group by cr.id_revendedora
  ),
  ventas_periodo as (
    select
      v.id_revendedora,
      coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
        select sum(cv.diferencia)
        from cambio_venta cv
        join venta vc on vc.id_venta = cv.id_venta_original
        where cv.id_tenant = v_tenant
          and cv.origen = 'revendedora'
          and vc.id_revendedora = v.id_revendedora
          and (cv.created_at <@ v_rango)
      ), 0)::numeric as vendido,
      coalesce(sum(case when dv.id_liquidacion is not null then dv.monto_comision else 0 end), 0)::numeric as com_liq,
      coalesce(sum(case when dv.id_liquidacion is null and dv.excluida_liquidacion = false
        then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
        else 0 end), 0)::numeric as com_est
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.estado_venta = 'registrada'
      and dev.id_devolucion is null
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v_tenant
      )
      and v.fecha <@ v_rango
    group by v.id_revendedora
  ),
  historico_ventas as (
    select
      v.id_revendedora,
      coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
        select sum(cv.diferencia)
        from cambio_venta cv
        join venta vc on vc.id_venta = cv.id_venta_original
        where cv.id_tenant = v_tenant
          and cv.origen = 'revendedora'
          and vc.id_revendedora = v.id_revendedora
      ), 0)::numeric as vendido_hist,
      max(v.fecha) as ultima_fecha
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.estado_venta = 'registrada'
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v_tenant
      )
    group by v.id_revendedora
  ),
  historico_comisiones as (
    select
      lr.id_revendedora,
      coalesce(sum(lr.monto_comision), 0)::numeric as com_hist
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
    group by lr.id_revendedora
  ),
  historico_pagos as (
    select
      lr.id_revendedora,
      coalesce(sum(pr.monto), 0)::numeric as pagos_hist
    from pago_revendedora pr
    join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
    where lr.id_tenant = v_tenant
    group by lr.id_revendedora
  ),
  pendientes_dec as (
    select
      dvr.id_revendedora,
      count(*)::bigint as cant_pend
    from declaracion_venta_revendedora dvr
    where dvr.id_tenant = v_tenant
      and dvr.estado = 'pendiente'
    group by dvr.id_revendedora
  ),
  atrasos as (
    select distinct lr.id_revendedora
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
      and lr.estado = 'pendiente'
      and lr.fecha_liquidacion <= (v_hoy - v_dias_atraso)
  ),
  metricas_base as (
    select
      r.id_revendedora,
      r.nombre,
      r.apellido,
      r.email,
      r.telefono,
      r.activo,
      coalesce(p.cant_poder, 0)::bigint as items_en_poder,
      coalesce(p.val_poder, 0)::numeric as monto_en_poder,
      coalesce(vp.vendido, 0)::numeric as vendido_periodo,
      coalesce(vp.com_liq, 0)::numeric as comision_liquidada,
      coalesce(vp.com_est, 0)::numeric as comision_estimada,
      greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(pdesc.perdida, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0))::numeric as adeudado,
      hv.ultima_fecha as fecha_ultima_venta,
      coalesce(pd.cant_pend, 0)::bigint as declaraciones_pendientes,
      case
        when a.id_revendedora is not null then 'atrasada'
        when greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(pdesc.perdida, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0)) > 0 then 'con_saldo'
        else 'al_dia'
      end as estado_cuenta
    from revendedora r
    left join poder_rev p on p.id_revendedora = r.id_revendedora
    left join ventas_periodo vp on vp.id_revendedora = r.id_revendedora
    left join historico_ventas hv on hv.id_revendedora = r.id_revendedora
    left join historico_comisiones hc on hc.id_revendedora = r.id_revendedora
    left join historico_pagos hp on hp.id_revendedora = r.id_revendedora
    left join interno.fn_perdidas_descarte(v_tenant) pdesc on pdesc.id_revendedora = r.id_revendedora
    left join pendientes_dec pd on pd.id_revendedora = r.id_revendedora
    left join atrasos a on a.id_revendedora = r.id_revendedora
    where r.id_tenant = v_tenant
  ),
  adeudado_tot as (
    select coalesce(sum(mb.adeudado), 0)::numeric as tot_adeudado
    from metricas_base mb
  ),
  filtradas as (
    select
      mb.*,
      count(*) over()::bigint as total_filas
    from metricas_base mb
    where (p_estado is null or mb.activo = p_estado)
      and (
        p_filtro_cuenta is null or p_filtro_cuenta = 'todos'
        or (p_filtro_cuenta = 'con_saldo' and mb.estado_cuenta = 'con_saldo')
        or (p_filtro_cuenta = 'atrasada' and mb.estado_cuenta = 'atrasada')
        or (p_filtro_cuenta = 'declaraciones_pendientes' and mb.declaraciones_pendientes > 0)
      )
      and (
        p_busqueda is null or trim(p_busqueda) = ''
        or mb.nombre ilike '%' || trim(p_busqueda) || '%'
        or mb.apellido ilike '%' || trim(p_busqueda) || '%'
        or coalesce(mb.email, '') ilike '%' || trim(p_busqueda) || '%'
      )
  )
  select
    f.id_revendedora,
    f.nombre,
    f.apellido,
    f.email,
    f.telefono,
    f.activo,
    f.items_en_poder,
    f.monto_en_poder,
    f.vendido_periodo,
    f.comision_liquidada,
    f.comision_estimada,
    f.adeudado,
    f.fecha_ultima_venta,
    f.declaraciones_pendientes,
    f.estado_cuenta,
    f.total_filas,
    ki.tot_en_poder as kpi_en_poder,
    ki.tot_en_local as kpi_en_local,
    ad.tot_adeudado as kpi_adeudado_total,
    kl.tot_liq_pend_monto as kpi_liquidaciones_pendientes_monto,
    kl.tot_liq_pend_cant as kpi_liquidaciones_pendientes_cant
  from filtradas f
  cross join kpi_items ki
  cross join kpi_liq kl
  cross join adeudado_tot ad
  order by
    case when v_orden = 'apellido_asc' then f.apellido end asc,
    case when v_orden = 'apellido_desc' then f.apellido end desc,
    case when v_orden = 'nombre_asc' then f.nombre end asc,
    case when v_orden = 'nombre_desc' then f.nombre end desc,
    case when v_orden = 'adeudado_asc' then f.adeudado end asc,
    case when v_orden = 'adeudado_desc' then f.adeudado end desc,
    case when v_orden = 'vendido_asc' then f.vendido_periodo end asc,
    case when v_orden = 'vendido_desc' then f.vendido_periodo end desc,
    case when v_orden = 'items_poder_asc' then f.items_en_poder end asc,
    case when v_orden = 'items_poder_desc' then f.items_en_poder end desc,
    case when v_orden = 'ultima_venta_asc' then f.fecha_ultima_venta end asc,
    case when v_orden = 'ultima_venta_desc' then f.fecha_ultima_venta end desc,
    f.apellido asc, f.nombre asc
  limit v_limit
  offset v_offset;
end;
$$;

-- ─── 4. rf_totales_panel_revendedoras ────────────────────────────────

create or replace function rf_totales_panel_revendedoras()
returns table (
  kpi_en_poder bigint, kpi_en_local bigint, kpi_adeudado_total numeric,
  kpi_liquidaciones_pendientes_monto numeric, kpi_liquidaciones_pendientes_cant bigint
)
language plpgsql
stable
security invoker
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  return query
  with kpi_items as (
    select
      coalesce(count(*) filter (where ip.estado_item = 'en_revendedora'), 0)::bigint as total_en_poder,
      coalesce(count(*) filter (where ip.estado_item = 'disponible'), 0)::bigint as total_en_local
    from item_producto ip
    where ip.id_tenant = v_tenant
  ),
  kpi_liq as (
    select
      coalesce(sum(lr.monto_a_cobrar), 0)::numeric as liq_pend_monto,
      coalesce(count(*), 0)::bigint as liq_pend_cant
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
      and lr.estado = 'pendiente'
  ),
  ventas_rev as (
    select
      v.id_revendedora,
      coalesce(sum(dv.precio_venta), 0) + coalesce((
        select sum(cv.diferencia)
        from cambio_venta cv
        join venta vc on vc.id_venta = cv.id_venta_original
        where cv.id_tenant = v_tenant
          and cv.origen = 'revendedora'
          and vc.id_revendedora = v.id_revendedora
      ), 0) as total_vendido
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.estado_venta = 'registrada'
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v_tenant
      )
    group by v.id_revendedora
  ),
  comisiones_rev as (
    select
      lr.id_revendedora,
      coalesce(sum(lr.monto_comision), 0) as total_comision
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
    group by lr.id_revendedora
  ),
  pagos_rev as (
    select
      lr.id_revendedora,
      coalesce(sum(pr.monto), 0) as total_pagado
    from pago_revendedora pr
    join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
    where lr.id_tenant = v_tenant
    group by lr.id_revendedora
  ),
  deudas as (
    select
      r.id_revendedora,
      greatest(0, coalesce(vr.total_vendido, 0) - coalesce(pdesc.perdida, 0) - coalesce(cr.total_comision, 0) - coalesce(pr.total_pagado, 0)) as adeudado
    from revendedora r
    left join ventas_rev vr on vr.id_revendedora = r.id_revendedora
    left join comisiones_rev cr on cr.id_revendedora = r.id_revendedora
    left join pagos_rev pr on pr.id_revendedora = r.id_revendedora
    left join interno.fn_perdidas_descarte(v_tenant) pdesc on pdesc.id_revendedora = r.id_revendedora
    where r.id_tenant = v_tenant
  )
  select
    ki.total_en_poder,
    ki.total_en_local,
    coalesce(sum(d.adeudado), 0)::numeric as kpi_adeudado_total,
    kl.liq_pend_monto,
    kl.liq_pend_cant
  from kpi_items ki
  cross join kpi_liq kl
  left join deudas d on true
  group by ki.total_en_poder, ki.total_en_local, kl.liq_pend_monto, kl.liq_pend_cant;
end;
$$;

-- ─── 5. rf_perfil_revendedora ────────────────────────────────────────

create or replace function rf_perfil_revendedora(
  p_desde          date default null,
  p_hasta          date default null,
  p_id_revendedora uuid default null,
  p_limit          integer default 50,
  p_offset         integer default 0
) returns table (
  id_revendedora uuid, nombre text, apellido text, total_vendido numeric,
  cantidad_ventas bigint, ticket_promedio numeric, comision_liquidada numeric,
  comision_estimada numeric, adeudado numeric, items_entregados bigint,
  items_vendidos bigint, rotacion numeric
) language plpgsql stable security invoker as $$
declare
  v_tenant       uuid := auth_tenant_id();
  v_desde        date;
  v_hasta        date;
  v_rango        tstzrange;
  v_limit        integer;
  v_offset       integer;
  v_hoy          date;
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;
  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;
  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  v_hoy := fn_hoy_tenant();
  v_desde := coalesce(p_desde, date_trunc('month', v_hoy)::date);
  v_hasta := coalesce(p_hasta, (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date);
  v_rango := fn_rango_tenant(v_desde, v_hasta);
  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset := greatest(coalesce(p_offset, 0), 0);

  return query
  with entregados as (
    select
      cr.id_revendedora,
      count(crd.id_item)::bigint as cant_entregados
    from consignacion_revendedora_detalle crd
    join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
    where cr.id_tenant = v_tenant
      and cr.confirmada = true
      and (p_id_revendedora is null or cr.id_revendedora = p_id_revendedora)
    group by cr.id_revendedora
  ),
  ventas_periodo as (
    select
      v.id_revendedora,
      coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
        select sum(cv.diferencia)
        from cambio_venta cv
        join venta vc on vc.id_venta = cv.id_venta_original
        where cv.id_tenant = v_tenant
          and cv.origen = 'revendedora'
          and vc.id_revendedora = v.id_revendedora
          and (cv.created_at <@ v_rango)
      ), 0)::numeric as vendido,
      count(distinct v.id_venta)::bigint as cant_ventas,
      count(dv.id_detalle_venta)::bigint as cant_items_vendidos,
      coalesce(sum(case when dv.id_liquidacion is not null then dv.monto_comision else 0 end), 0)::numeric as com_liq,
      coalesce(sum(case when dv.id_liquidacion is null and dv.excluida_liquidacion = false
        then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
        else 0 end), 0)::numeric as com_est
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.estado_venta = 'registrada'
      and dev.id_devolucion is null
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v_tenant
      )
      and v.fecha <@ v_rango
      and (p_id_revendedora is null or v.id_revendedora = p_id_revendedora)
    group by v.id_revendedora
  ),
  historico_ventas as (
    select
      v.id_revendedora,
      coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
        select sum(cv.diferencia)
        from cambio_venta cv
        join venta vc on vc.id_venta = cv.id_venta_original
        where cv.id_tenant = v_tenant
          and cv.origen = 'revendedora'
          and vc.id_revendedora = v.id_revendedora
      ), 0)::numeric as vendido_hist
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.estado_venta = 'registrada'
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v_tenant
      )
      and (p_id_revendedora is null or v.id_revendedora = p_id_revendedora)
    group by v.id_revendedora
  ),
  historico_comisiones as (
    select
      lr.id_revendedora,
      coalesce(sum(lr.monto_comision), 0)::numeric as com_hist
    from liquidacion_revendedora lr
    where lr.id_tenant = v_tenant
      and (p_id_revendedora is null or lr.id_revendedora = p_id_revendedora)
    group by lr.id_revendedora
  ),
  historico_pagos as (
    select
      lr.id_revendedora,
      coalesce(sum(pr.monto), 0)::numeric as pagos_hist
    from pago_revendedora pr
    join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
    where lr.id_tenant = v_tenant
      and (p_id_revendedora is null or lr.id_revendedora = p_id_revendedora)
    group by lr.id_revendedora
  )
  select
    r.id_revendedora,
    r.nombre,
    r.apellido,
    coalesce(vp.vendido, 0)::numeric as total_vendido,
    coalesce(vp.cant_ventas, 0)::bigint as cantidad_ventas,
    case
      when coalesce(vp.cant_ventas, 0) > 0 then round((coalesce(vp.vendido, 0) / vp.cant_ventas), 2)
      else 0::numeric
    end as ticket_promedio,
    coalesce(vp.com_liq, 0)::numeric as comision_liquidada,
    coalesce(vp.com_est, 0)::numeric as comision_estimada,
    greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(pdesc.perdida, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0))::numeric as adeudado,
    coalesce(e.cant_entregados, 0)::bigint as items_entregados,
    coalesce(vp.cant_items_vendidos, 0)::bigint as items_vendidos,
    case
      when coalesce(e.cant_entregados, 0) > 0
        then round((coalesce(vp.cant_items_vendidos, 0) * 100.0 / e.cant_entregados), 2)
      else 0::numeric
    end as rotacion
  from revendedora r
  left join entregados e on e.id_revendedora = r.id_revendedora
  left join ventas_periodo vp on vp.id_revendedora = r.id_revendedora
  left join historico_ventas hv on hv.id_revendedora = r.id_revendedora
  left join historico_comisiones hc on hc.id_revendedora = r.id_revendedora
  left join historico_pagos hp on hp.id_revendedora = r.id_revendedora
  left join interno.fn_perdidas_descarte(v_tenant) pdesc on pdesc.id_revendedora = r.id_revendedora
  where r.id_tenant = v_tenant
    and (p_id_revendedora is null or r.id_revendedora = p_id_revendedora)
  order by r.apellido asc, r.nombre asc
  limit v_limit
  offset v_offset;
end;
$$;

-- ─── 6. rvp_mi_cuenta ────────────────────────────────────────────────

create or replace function rvp_mi_cuenta(
  p_desde date default null,
  p_hasta date default null
)
returns table (
  piezas_en_poder            bigint,
  monto_en_poder             numeric,
  total_vendido              numeric,
  comision_liquidada         numeric,
  comision_estimada          numeric,
  total_liquidado            numeric,
  total_pagado               numeric,
  total_adeudado             numeric,
  declaraciones_pendientes   bigint,
  porcentaje_comision_actual numeric,
  proximo_tramo_comision     jsonb
) language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tenant         uuid := auth_tenant_id();
  v_revendedora_id uuid := auth_revendedora_id();
  v_zona           text;

  v_piezas_poder        bigint := 0;
  v_monto_poder         numeric := 0;
  v_vendido             numeric := 0;
  v_diferencias         numeric := 0;
  v_vendido_hist        numeric := 0;
  v_diferencias_hist    numeric := 0;
  v_comision_liq        numeric := 0;
  v_comision_liq_hist   numeric := 0;
  v_comision_est        numeric := 0;
  v_liquidado           numeric := 0;
  v_pagado              numeric := 0;
  v_adeudado            numeric := 0;
  v_perdida             numeric := 0;
  v_decs_pend           bigint := 0;

  v_porc_actual    numeric := 0;
  v_id_regla       uuid;
  v_proximo_tramo  jsonb := null;
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  if v_revendedora_id is null then
    raise exception 'no-revendedora' using errcode = '42501';
  end if;

  select zona_horaria into v_zona from tenant where id_tenant = v_tenant;

  -- 1. Mercadería en poder (foto actual, no se filtra)
  select
    count(crd.id_item),
    coalesce(sum(p.precio_venta), 0)
  into v_piezas_poder, v_monto_poder
  from consignacion_revendedora_detalle crd
  join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
  join producto p on p.id_producto = crd.id_producto
  where cr.id_tenant = v_tenant
    and cr.id_revendedora = v_revendedora_id
    and cr.confirmada = true
    and cr.estado = 'abierta'
    and crd.estado_detalle = 'en_poder';

  -- 2. Vendido canal revendedora del período (para total_vendido y comision_estimada)
  select
    coalesce(sum(dv.precio_venta), 0),
    coalesce(sum(case when dv.id_liquidacion is null then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2) else 0 end), 0)
  into v_vendido, v_comision_est
  from detalle_venta dv
  join venta v on v.id_venta = dv.id_venta
  where v.id_tenant = v_tenant
    and v.canal = 'revendedora'
    and v.id_revendedora = v_revendedora_id
    and v.estado_venta = 'registrada'
    and not exists (
      select 1 from cambio_venta cv
      where cv.id_detalle_original = dv.id_detalle_venta
        and cv.id_tenant = v.id_tenant
    )
    and (p_desde is null or (v.fecha at time zone v_zona)::date >= p_desde)
    and (p_hasta is null or (v.fecha at time zone v_zona)::date <= p_hasta);

  -- Diferencias de precio de cambios del período (D3: imputadas por cv.created_at en zona del tenant)
  select coalesce(sum(cv.diferencia), 0) into v_diferencias
  from cambio_venta cv
  join venta v on v.id_venta = cv.id_venta_original
  where cv.id_tenant = v_tenant
    and cv.origen = 'revendedora'
    and v.id_revendedora = v_revendedora_id
    and (p_desde is null or (cv.created_at at time zone v_zona)::date >= p_desde)
    and (p_hasta is null or (cv.created_at at time zone v_zona)::date <= p_hasta);

  v_vendido := v_vendido + v_diferencias;

  -- Vendido histórico (sin filtro) para saldo adeudado y tramo de comisión vigente
  if p_desde is null and p_hasta is null then
    v_vendido_hist := v_vendido;
  else
    select coalesce(sum(dv.precio_venta), 0)
    into v_vendido_hist
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    where v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.id_revendedora = v_revendedora_id
      and v.estado_venta = 'registrada'
      and not exists (
        select 1 from cambio_venta cv
        where cv.id_detalle_original = dv.id_detalle_venta
          and cv.id_tenant = v.id_tenant
      );

    select coalesce(sum(cv.diferencia), 0) into v_diferencias_hist
    from cambio_venta cv
    join venta v on v.id_venta = cv.id_venta_original
    where cv.id_tenant = v_tenant
      and cv.origen = 'revendedora'
      and v.id_revendedora = v_revendedora_id;

    v_vendido_hist := v_vendido_hist + v_diferencias_hist;
  end if;

  -- 3. Liquidaciones: comision_liquidada del período; totales históricos para adeudado
  select
    coalesce(sum(case
      when (p_desde is null or fecha_liquidacion >= p_desde)
       and (p_hasta is null or fecha_liquidacion <= p_hasta)
      then monto_comision else 0 end), 0),
    coalesce(sum(monto_comision), 0),
    coalesce(sum(monto_a_cobrar), 0)
  into v_comision_liq, v_comision_liq_hist, v_liquidado
  from liquidacion_revendedora
  where id_tenant = v_tenant
    and id_revendedora = v_revendedora_id;

  -- 4. Pagos (foto actual, no se filtra)
  select
    coalesce(sum(pr.monto), 0)
  into v_pagado
  from pago_revendedora pr
  join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
  where lr.id_tenant = v_tenant
    and lr.id_revendedora = v_revendedora_id;

  -- 5. Adeudado (foto actual, usa totales históricos). Las ventas
  -- descartadas las absorbe el local: no se le cobran a la revendedora.
  select coalesce(sum(pd.perdida), 0) into v_perdida
  from interno.fn_perdidas_descarte(v_tenant) pd
  where pd.id_revendedora = v_revendedora_id;

  v_adeudado := greatest(0, v_vendido_hist - v_perdida - v_comision_liq_hist - v_pagado);

  -- 6. Declaraciones pendientes (foto actual)
  select count(*) into v_decs_pend
  from declaracion_venta_revendedora
  where id_tenant = v_tenant
    and id_revendedora = v_revendedora_id
    and estado = 'pendiente';

  -- 7. Comisión actual y tramos (foto actual, usa vendido histórico)
  select rc.porcentaje, rc.id_regla
  into v_porc_actual, v_id_regla
  from fn_resolver_comision(v_revendedora_id, current_date, v_vendido_hist, 'revendedora') rc;

  if v_id_regla is not null then
    select jsonb_build_object(
      'tramo_actual', v_porc_actual,
      'proximo_porcentaje', ec.porcentaje,
      'objetivo_desde', ec.objetivo_desde,
      'falta', greatest(0, ec.objetivo_desde - v_vendido_hist)
    ) into v_proximo_tramo
    from escala_comision ec
    where ec.id_tenant = v_tenant
      and ec.id_regla = v_id_regla
      and ec.objetivo_desde > v_vendido_hist
    order by ec.objetivo_desde asc
    limit 1;
  end if;

  return query select
    v_piezas_poder,
    v_monto_poder,
    v_vendido,
    v_comision_liq,
    v_comision_est,
    v_liquidado,
    v_pagado,
    v_adeudado,
    v_decs_pend,
    coalesce(v_porc_actual, 0::numeric),
    v_proximo_tramo;
end;
$$;

-- DOWN:
-- drop function if exists rf_cuenta_corriente_revendedora(uuid);
--
-- create or replace function rf_cuenta_corriente_revendedora(p_id_revendedora uuid)
-- returns table (
--   items_en_poder                  bigint,
--   monto_en_poder                  numeric,
--   total_vendido                   numeric,
--   total_devuelto                  numeric,
--   total_comision_liquidada        numeric,
--   total_liquidado                 numeric,
--   total_pagado                    numeric,
--   adeudado                        numeric
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant            uuid := auth_tenant_id();
--   v_items_poder       bigint := 0;
--   v_monto_poder       numeric := 0;
--   v_vendido           numeric := 0;
--   v_devuelto          numeric := 0;
--   v_comision_liq      numeric := 0;
--   v_liquidado         numeric := 0;
--   v_pagado            numeric := 0;
--   v_adeudado          numeric := 0;
--   v_diferencias       numeric := 0;
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from revendedora
--     where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
--   ) then
--     raise exception 'revendedora-not-found' using errcode = '42704';
--   end if;
--
--   -- Mercadería en poder
--   select
--     count(crd.id_item),
--     coalesce(sum(p.precio_venta), 0)
--   into v_items_poder, v_monto_poder
--   from consignacion_revendedora_detalle crd
--   join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--   join producto p on p.id_producto = crd.id_producto
--   where cr.id_tenant = v_tenant
--     and cr.id_revendedora = p_id_revendedora
--     and cr.confirmada = true
--     and cr.estado = 'abierta'
--     and crd.estado_detalle = 'en_poder';
--
--   -- Total devuelto por consignación
--   select
--     coalesce(sum(p.precio_venta), 0)
--   into v_devuelto
--   from consignacion_revendedora_detalle crd
--   join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--   join producto p on p.id_producto = crd.id_producto
--   where cr.id_tenant = v_tenant
--     and cr.id_revendedora = p_id_revendedora
--     and crd.estado_detalle in ('devuelto', 'baja');
--
--   -- Total vendido canal revendedora (registradas, no anuladas)
--   -- Excluye las líneas originales cambiadas (su reemplazo está en la nueva línea activa)
--   select
--     coalesce(sum(dv.precio_venta), 0)
--   into v_vendido
--   from detalle_venta dv
--   join venta v on v.id_venta = dv.id_venta
--   where v.id_tenant = v_tenant
--     and v.canal = 'revendedora'
--     and v.id_revendedora = p_id_revendedora
--     and v.estado_venta = 'registrada'
--     and not exists (
--       select 1 from cambio_venta cv
--       where cv.id_detalle_original = dv.id_detalle_venta
--         and cv.id_tenant = v_tenant
--     );
--
--   -- Sumar diferencias de precio de cambios de la revendedora
--   select coalesce(sum(cv.diferencia), 0) into v_diferencias
--   from cambio_venta cv
--   join venta v on v.id_venta = cv.id_venta_original
--   where cv.id_tenant = v_tenant
--     and cv.origen = 'revendedora'
--     and v.id_revendedora = p_id_revendedora;
--
--   v_vendido := v_vendido + v_diferencias;
--
--   -- Liquidaciones: comisiones liquidadas y total liquidado a cobrar
--   select
--     coalesce(sum(monto_comision), 0),
--     coalesce(sum(monto_a_cobrar), 0)
--   into v_comision_liq, v_liquidado
--   from liquidacion_revendedora
--   where id_tenant = v_tenant
--     and id_revendedora = p_id_revendedora;
--
--   -- Total pagado vía pago_revendedora
--   select
--     coalesce(sum(pr.monto), 0)
--   into v_pagado
--   from pago_revendedora pr
--   join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
--   where lr.id_tenant = v_tenant
--     and lr.id_revendedora = p_id_revendedora;
--
--   -- adeudado = total_vendido - comisiones_liquidadas - total_pagado
--   v_adeudado := greatest(0, v_vendido - v_comision_liq - v_pagado);
--
--   return query select
--     v_items_poder,
--     v_monto_poder,
--     v_vendido,
--     v_devuelto,
--     v_comision_liq,
--     v_liquidado,
--     v_pagado,
--     v_adeudado;
-- end;
-- $$;
--
-- grant execute on function rf_cuenta_corriente_revendedora(uuid) to authenticated;
--
-- create or replace function rf_panel_revendedoras(
--   p_desde          date default null,
--   p_hasta          date default null,
--   p_estado         boolean default null,
--   p_filtro_cuenta  text default null,
--   p_busqueda       text default null,
--   p_orden          text default 'apellido_asc',
--   p_limit          integer default 50,
--   p_offset         integer default 0,
--   p_dias_atraso    integer default 30
-- ) returns table (
--   id_revendedora uuid, nombre text, apellido text, email text, telefono text, activo boolean,
--   items_en_poder bigint, monto_en_poder numeric, vendido_periodo numeric,
--   comision_liquidada numeric, comision_estimada numeric, adeudado numeric,
--   fecha_ultima_venta timestamptz, declaraciones_pendientes bigint, estado_cuenta text,
--   total_filas bigint, kpi_en_poder bigint, kpi_en_local bigint,
--   kpi_adeudado_total numeric, kpi_liquidaciones_pendientes_monto numeric, kpi_liquidaciones_pendientes_cant bigint
-- )
-- language plpgsql
-- stable
-- security invoker
-- as $$
-- declare
--   v_tenant       uuid := auth_tenant_id();
--   v_desde        date;
--   v_hasta        date;
--   v_rango        tstzrange;
--   v_limit        integer;
--   v_offset       integer;
--   v_orden        text;
--   v_dias_atraso  integer;
--   v_hoy          date;
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   v_hoy := fn_hoy_tenant();
--   v_desde := coalesce(p_desde, date_trunc('month', v_hoy)::date);
--   v_hasta := coalesce(p_hasta, (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date);
--   v_rango := fn_rango_tenant(v_desde, v_hasta);
--
--   v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
--   v_offset := greatest(coalesce(p_offset, 0), 0);
--   v_dias_atraso := greatest(coalesce(p_dias_atraso, 30), 1);
--
--   v_orden := case
--     when p_orden in (
--       'apellido_asc', 'apellido_desc', 'nombre_asc', 'nombre_desc',
--       'adeudado_asc', 'adeudado_desc', 'vendido_asc', 'vendido_desc',
--       'items_poder_asc', 'items_poder_desc', 'ultima_venta_asc', 'ultima_venta_desc'
--     ) then p_orden
--     else 'apellido_asc'
--   end;
--
--   return query
--   with
--   kpi_items as (
--     select
--       coalesce(count(*) filter (where ip.estado_item = 'en_revendedora'), 0)::bigint as tot_en_poder,
--       coalesce(count(*) filter (where ip.estado_item = 'disponible'), 0)::bigint as tot_en_local
--     from item_producto ip
--     where ip.id_tenant = v_tenant
--   ),
--   kpi_liq as (
--     select
--       coalesce(sum(lr.monto_a_cobrar), 0)::numeric as tot_liq_pend_monto,
--       coalesce(count(*), 0)::bigint as tot_liq_pend_cant
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--       and lr.estado = 'pendiente'
--   ),
--   poder_rev as (
--     select
--       cr.id_revendedora,
--       count(crd.id_item)::bigint as cant_poder,
--       coalesce(sum(p.precio_venta), 0)::numeric as val_poder
--     from consignacion_revendedora_detalle crd
--     join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--     join producto p on p.id_producto = crd.id_producto
--     where cr.id_tenant = v_tenant
--       and cr.confirmada = true
--       and cr.estado = 'abierta'
--       and crd.estado_detalle = 'en_poder'
--     group by cr.id_revendedora
--   ),
--   ventas_periodo as (
--     select
--       v.id_revendedora,
--       coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
--         select sum(cv.diferencia)
--         from cambio_venta cv
--         join venta vc on vc.id_venta = cv.id_venta_original
--         where cv.id_tenant = v_tenant
--           and cv.origen = 'revendedora'
--           and vc.id_revendedora = v.id_revendedora
--           and (cv.created_at <@ v_rango)
--       ), 0)::numeric as vendido,
--       coalesce(sum(case when dv.id_liquidacion is not null then dv.monto_comision else 0 end), 0)::numeric as com_liq,
--       coalesce(sum(case when dv.id_liquidacion is null and dv.excluida_liquidacion = false
--         then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
--         else 0 end), 0)::numeric as com_est
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.estado_venta = 'registrada'
--       and dev.id_devolucion is null
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v_tenant
--       )
--       and v.fecha <@ v_rango
--     group by v.id_revendedora
--   ),
--   historico_ventas as (
--     select
--       v.id_revendedora,
--       coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
--         select sum(cv.diferencia)
--         from cambio_venta cv
--         join venta vc on vc.id_venta = cv.id_venta_original
--         where cv.id_tenant = v_tenant
--           and cv.origen = 'revendedora'
--           and vc.id_revendedora = v.id_revendedora
--       ), 0)::numeric as vendido_hist,
--       max(v.fecha) as ultima_fecha
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.estado_venta = 'registrada'
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v_tenant
--       )
--     group by v.id_revendedora
--   ),
--   historico_comisiones as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(lr.monto_comision), 0)::numeric as com_hist
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--     group by lr.id_revendedora
--   ),
--   historico_pagos as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(pr.monto), 0)::numeric as pagos_hist
--     from pago_revendedora pr
--     join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
--     where lr.id_tenant = v_tenant
--     group by lr.id_revendedora
--   ),
--   pendientes_dec as (
--     select
--       dvr.id_revendedora,
--       count(*)::bigint as cant_pend
--     from declaracion_venta_revendedora dvr
--     where dvr.id_tenant = v_tenant
--       and dvr.estado = 'pendiente'
--     group by dvr.id_revendedora
--   ),
--   atrasos as (
--     select distinct lr.id_revendedora
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--       and lr.estado = 'pendiente'
--       and lr.fecha_liquidacion <= (v_hoy - v_dias_atraso)
--   ),
--   metricas_base as (
--     select
--       r.id_revendedora,
--       r.nombre,
--       r.apellido,
--       r.email,
--       r.telefono,
--       r.activo,
--       coalesce(p.cant_poder, 0)::bigint as items_en_poder,
--       coalesce(p.val_poder, 0)::numeric as monto_en_poder,
--       coalesce(vp.vendido, 0)::numeric as vendido_periodo,
--       coalesce(vp.com_liq, 0)::numeric as comision_liquidada,
--       coalesce(vp.com_est, 0)::numeric as comision_estimada,
--       greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0))::numeric as adeudado,
--       hv.ultima_fecha as fecha_ultima_venta,
--       coalesce(pd.cant_pend, 0)::bigint as declaraciones_pendientes,
--       case
--         when a.id_revendedora is not null then 'atrasada'
--         when greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0)) > 0 then 'con_saldo'
--         else 'al_dia'
--       end as estado_cuenta
--     from revendedora r
--     left join poder_rev p on p.id_revendedora = r.id_revendedora
--     left join ventas_periodo vp on vp.id_revendedora = r.id_revendedora
--     left join historico_ventas hv on hv.id_revendedora = r.id_revendedora
--     left join historico_comisiones hc on hc.id_revendedora = r.id_revendedora
--     left join historico_pagos hp on hp.id_revendedora = r.id_revendedora
--     left join pendientes_dec pd on pd.id_revendedora = r.id_revendedora
--     left join atrasos a on a.id_revendedora = r.id_revendedora
--     where r.id_tenant = v_tenant
--   ),
--   adeudado_tot as (
--     select coalesce(sum(mb.adeudado), 0)::numeric as tot_adeudado
--     from metricas_base mb
--   ),
--   filtradas as (
--     select
--       mb.*,
--       count(*) over()::bigint as total_filas
--     from metricas_base mb
--     where (p_estado is null or mb.activo = p_estado)
--       and (
--         p_filtro_cuenta is null or p_filtro_cuenta = 'todos'
--         or (p_filtro_cuenta = 'con_saldo' and mb.estado_cuenta = 'con_saldo')
--         or (p_filtro_cuenta = 'atrasada' and mb.estado_cuenta = 'atrasada')
--         or (p_filtro_cuenta = 'declaraciones_pendientes' and mb.declaraciones_pendientes > 0)
--       )
--       and (
--         p_busqueda is null or trim(p_busqueda) = ''
--         or mb.nombre ilike '%' || trim(p_busqueda) || '%'
--         or mb.apellido ilike '%' || trim(p_busqueda) || '%'
--         or coalesce(mb.email, '') ilike '%' || trim(p_busqueda) || '%'
--       )
--   )
--   select
--     f.id_revendedora,
--     f.nombre,
--     f.apellido,
--     f.email,
--     f.telefono,
--     f.activo,
--     f.items_en_poder,
--     f.monto_en_poder,
--     f.vendido_periodo,
--     f.comision_liquidada,
--     f.comision_estimada,
--     f.adeudado,
--     f.fecha_ultima_venta,
--     f.declaraciones_pendientes,
--     f.estado_cuenta,
--     f.total_filas,
--     ki.tot_en_poder as kpi_en_poder,
--     ki.tot_en_local as kpi_en_local,
--     ad.tot_adeudado as kpi_adeudado_total,
--     kl.tot_liq_pend_monto as kpi_liquidaciones_pendientes_monto,
--     kl.tot_liq_pend_cant as kpi_liquidaciones_pendientes_cant
--   from filtradas f
--   cross join kpi_items ki
--   cross join kpi_liq kl
--   cross join adeudado_tot ad
--   order by
--     case when v_orden = 'apellido_asc' then f.apellido end asc,
--     case when v_orden = 'apellido_desc' then f.apellido end desc,
--     case when v_orden = 'nombre_asc' then f.nombre end asc,
--     case when v_orden = 'nombre_desc' then f.nombre end desc,
--     case when v_orden = 'adeudado_asc' then f.adeudado end asc,
--     case when v_orden = 'adeudado_desc' then f.adeudado end desc,
--     case when v_orden = 'vendido_asc' then f.vendido_periodo end asc,
--     case when v_orden = 'vendido_desc' then f.vendido_periodo end desc,
--     case when v_orden = 'items_poder_asc' then f.items_en_poder end asc,
--     case when v_orden = 'items_poder_desc' then f.items_en_poder end desc,
--     case when v_orden = 'ultima_venta_asc' then f.fecha_ultima_venta end asc,
--     case when v_orden = 'ultima_venta_desc' then f.fecha_ultima_venta end desc,
--     f.apellido asc, f.nombre asc
--   limit v_limit
--   offset v_offset;
-- end;
-- $$;
--
-- create or replace function rf_totales_panel_revendedoras()
-- returns table (
--   kpi_en_poder bigint, kpi_en_local bigint, kpi_adeudado_total numeric,
--   kpi_liquidaciones_pendientes_monto numeric, kpi_liquidaciones_pendientes_cant bigint
-- )
-- language plpgsql
-- stable
-- security invoker
-- as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   return query
--   with kpi_items as (
--     select
--       coalesce(count(*) filter (where ip.estado_item = 'en_revendedora'), 0)::bigint as total_en_poder,
--       coalesce(count(*) filter (where ip.estado_item = 'disponible'), 0)::bigint as total_en_local
--     from item_producto ip
--     where ip.id_tenant = v_tenant
--   ),
--   kpi_liq as (
--     select
--       coalesce(sum(lr.monto_a_cobrar), 0)::numeric as liq_pend_monto,
--       coalesce(count(*), 0)::bigint as liq_pend_cant
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--       and lr.estado = 'pendiente'
--   ),
--   ventas_rev as (
--     select
--       v.id_revendedora,
--       coalesce(sum(dv.precio_venta), 0) + coalesce((
--         select sum(cv.diferencia)
--         from cambio_venta cv
--         join venta vc on vc.id_venta = cv.id_venta_original
--         where cv.id_tenant = v_tenant
--           and cv.origen = 'revendedora'
--           and vc.id_revendedora = v.id_revendedora
--       ), 0) as total_vendido
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.estado_venta = 'registrada'
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v_tenant
--       )
--     group by v.id_revendedora
--   ),
--   comisiones_rev as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(lr.monto_comision), 0) as total_comision
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--     group by lr.id_revendedora
--   ),
--   pagos_rev as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(pr.monto), 0) as total_pagado
--     from pago_revendedora pr
--     join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
--     where lr.id_tenant = v_tenant
--     group by lr.id_revendedora
--   ),
--   deudas as (
--     select
--       r.id_revendedora,
--       greatest(0, coalesce(vr.total_vendido, 0) - coalesce(cr.total_comision, 0) - coalesce(pr.total_pagado, 0)) as adeudado
--     from revendedora r
--     left join ventas_rev vr on vr.id_revendedora = r.id_revendedora
--     left join comisiones_rev cr on cr.id_revendedora = r.id_revendedora
--     left join pagos_rev pr on pr.id_revendedora = r.id_revendedora
--     where r.id_tenant = v_tenant
--   )
--   select
--     ki.total_en_poder,
--     ki.total_en_local,
--     coalesce(sum(d.adeudado), 0)::numeric as kpi_adeudado_total,
--     kl.liq_pend_monto,
--     kl.liq_pend_cant
--   from kpi_items ki
--   cross join kpi_liq kl
--   left join deudas d on true
--   group by ki.total_en_poder, ki.total_en_local, kl.liq_pend_monto, kl.liq_pend_cant;
-- end;
-- $$;
--
-- create or replace function rf_perfil_revendedora(
--   p_desde          date default null,
--   p_hasta          date default null,
--   p_id_revendedora uuid default null,
--   p_limit          integer default 50,
--   p_offset         integer default 0
-- ) returns table (
--   id_revendedora uuid, nombre text, apellido text, total_vendido numeric,
--   cantidad_ventas bigint, ticket_promedio numeric, comision_liquidada numeric,
--   comision_estimada numeric, adeudado numeric, items_entregados bigint,
--   items_vendidos bigint, rotacion numeric
-- ) language plpgsql stable security invoker as $$
-- declare
--   v_tenant       uuid := auth_tenant_id();
--   v_desde        date;
--   v_hasta        date;
--   v_rango        tstzrange;
--   v_limit        integer;
--   v_offset       integer;
--   v_hoy          date;
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   v_hoy := fn_hoy_tenant();
--   v_desde := coalesce(p_desde, date_trunc('month', v_hoy)::date);
--   v_hasta := coalesce(p_hasta, (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date);
--   v_rango := fn_rango_tenant(v_desde, v_hasta);
--   v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
--   v_offset := greatest(coalesce(p_offset, 0), 0);
--
--   return query
--   with entregados as (
--     select
--       cr.id_revendedora,
--       count(crd.id_item)::bigint as cant_entregados
--     from consignacion_revendedora_detalle crd
--     join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--     where cr.id_tenant = v_tenant
--       and cr.confirmada = true
--       and (p_id_revendedora is null or cr.id_revendedora = p_id_revendedora)
--     group by cr.id_revendedora
--   ),
--   ventas_periodo as (
--     select
--       v.id_revendedora,
--       coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
--         select sum(cv.diferencia)
--         from cambio_venta cv
--         join venta vc on vc.id_venta = cv.id_venta_original
--         where cv.id_tenant = v_tenant
--           and cv.origen = 'revendedora'
--           and vc.id_revendedora = v.id_revendedora
--           and (cv.created_at <@ v_rango)
--       ), 0)::numeric as vendido,
--       count(distinct v.id_venta)::bigint as cant_ventas,
--       count(dv.id_detalle_venta)::bigint as cant_items_vendidos,
--       coalesce(sum(case when dv.id_liquidacion is not null then dv.monto_comision else 0 end), 0)::numeric as com_liq,
--       coalesce(sum(case when dv.id_liquidacion is null and dv.excluida_liquidacion = false
--         then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
--         else 0 end), 0)::numeric as com_est
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.estado_venta = 'registrada'
--       and dev.id_devolucion is null
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v_tenant
--       )
--       and v.fecha <@ v_rango
--       and (p_id_revendedora is null or v.id_revendedora = p_id_revendedora)
--     group by v.id_revendedora
--   ),
--   historico_ventas as (
--     select
--       v.id_revendedora,
--       coalesce(sum(dv.precio_venta), 0)::numeric + coalesce((
--         select sum(cv.diferencia)
--         from cambio_venta cv
--         join venta vc on vc.id_venta = cv.id_venta_original
--         where cv.id_tenant = v_tenant
--           and cv.origen = 'revendedora'
--           and vc.id_revendedora = v.id_revendedora
--       ), 0)::numeric as vendido_hist
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.estado_venta = 'registrada'
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v_tenant
--       )
--       and (p_id_revendedora is null or v.id_revendedora = p_id_revendedora)
--     group by v.id_revendedora
--   ),
--   historico_comisiones as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(lr.monto_comision), 0)::numeric as com_hist
--     from liquidacion_revendedora lr
--     where lr.id_tenant = v_tenant
--       and (p_id_revendedora is null or lr.id_revendedora = p_id_revendedora)
--     group by lr.id_revendedora
--   ),
--   historico_pagos as (
--     select
--       lr.id_revendedora,
--       coalesce(sum(pr.monto), 0)::numeric as pagos_hist
--     from pago_revendedora pr
--     join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
--     where lr.id_tenant = v_tenant
--       and (p_id_revendedora is null or lr.id_revendedora = p_id_revendedora)
--     group by lr.id_revendedora
--   )
--   select
--     r.id_revendedora,
--     r.nombre,
--     r.apellido,
--     coalesce(vp.vendido, 0)::numeric as total_vendido,
--     coalesce(vp.cant_ventas, 0)::bigint as cantidad_ventas,
--     case
--       when coalesce(vp.cant_ventas, 0) > 0 then round((coalesce(vp.vendido, 0) / vp.cant_ventas), 2)
--       else 0::numeric
--     end as ticket_promedio,
--     coalesce(vp.com_liq, 0)::numeric as comision_liquidada,
--     coalesce(vp.com_est, 0)::numeric as comision_estimada,
--     greatest(0, coalesce(hv.vendido_hist, 0) - coalesce(hc.com_hist, 0) - coalesce(hp.pagos_hist, 0))::numeric as adeudado,
--     coalesce(e.cant_entregados, 0)::bigint as items_entregados,
--     coalesce(vp.cant_items_vendidos, 0)::bigint as items_vendidos,
--     case
--       when coalesce(e.cant_entregados, 0) > 0
--         then round((coalesce(vp.cant_items_vendidos, 0) * 100.0 / e.cant_entregados), 2)
--       else 0::numeric
--     end as rotacion
--   from revendedora r
--   left join entregados e on e.id_revendedora = r.id_revendedora
--   left join ventas_periodo vp on vp.id_revendedora = r.id_revendedora
--   left join historico_ventas hv on hv.id_revendedora = r.id_revendedora
--   left join historico_comisiones hc on hc.id_revendedora = r.id_revendedora
--   left join historico_pagos hp on hp.id_revendedora = r.id_revendedora
--   where r.id_tenant = v_tenant
--     and (p_id_revendedora is null or r.id_revendedora = p_id_revendedora)
--   order by r.apellido asc, r.nombre asc
--   limit v_limit
--   offset v_offset;
-- end;
-- $$;
--
-- create or replace function rvp_mi_cuenta(
--   p_desde date default null,
--   p_hasta date default null
-- )
-- returns table (
--   piezas_en_poder            bigint,
--   monto_en_poder             numeric,
--   total_vendido              numeric,
--   comision_liquidada         numeric,
--   comision_estimada          numeric,
--   total_liquidado            numeric,
--   total_pagado               numeric,
--   total_adeudado             numeric,
--   declaraciones_pendientes   bigint,
--   porcentaje_comision_actual numeric,
--   proximo_tramo_comision     jsonb
-- ) language plpgsql security definer set search_path = public, pg_temp as $$
-- declare
--   v_tenant         uuid := auth_tenant_id();
--   v_revendedora_id uuid := auth_revendedora_id();
--   v_zona           text;
--
--   v_piezas_poder        bigint := 0;
--   v_monto_poder         numeric := 0;
--   v_vendido             numeric := 0;
--   v_diferencias         numeric := 0;
--   v_vendido_hist        numeric := 0;
--   v_diferencias_hist    numeric := 0;
--   v_comision_liq        numeric := 0;
--   v_comision_liq_hist   numeric := 0;
--   v_comision_est        numeric := 0;
--   v_liquidado           numeric := 0;
--   v_pagado              numeric := 0;
--   v_adeudado            numeric := 0;
--   v_decs_pend           bigint := 0;
--
--   v_porc_actual    numeric := 0;
--   v_id_regla       uuid;
--   v_proximo_tramo  jsonb := null;
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   if v_revendedora_id is null then
--     raise exception 'no-revendedora' using errcode = '42501';
--   end if;
--
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
--
--   -- 1. Mercadería en poder (foto actual, no se filtra)
--   select
--     count(crd.id_item),
--     coalesce(sum(p.precio_venta), 0)
--   into v_piezas_poder, v_monto_poder
--   from consignacion_revendedora_detalle crd
--   join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--   join producto p on p.id_producto = crd.id_producto
--   where cr.id_tenant = v_tenant
--     and cr.id_revendedora = v_revendedora_id
--     and cr.confirmada = true
--     and cr.estado = 'abierta'
--     and crd.estado_detalle = 'en_poder';
--
--   -- 2. Vendido canal revendedora del período (para total_vendido y comision_estimada)
--   select
--     coalesce(sum(dv.precio_venta), 0),
--     coalesce(sum(case when dv.id_liquidacion is null then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2) else 0 end), 0)
--   into v_vendido, v_comision_est
--   from detalle_venta dv
--   join venta v on v.id_venta = dv.id_venta
--   where v.id_tenant = v_tenant
--     and v.canal = 'revendedora'
--     and v.id_revendedora = v_revendedora_id
--     and v.estado_venta = 'registrada'
--     and not exists (
--       select 1 from cambio_venta cv
--       where cv.id_detalle_original = dv.id_detalle_venta
--         and cv.id_tenant = v.id_tenant
--     )
--     and (p_desde is null or (v.fecha at time zone v_zona)::date >= p_desde)
--     and (p_hasta is null or (v.fecha at time zone v_zona)::date <= p_hasta);
--
--   -- Diferencias de precio de cambios del período (D3: imputadas por cv.created_at en zona del tenant)
--   select coalesce(sum(cv.diferencia), 0) into v_diferencias
--   from cambio_venta cv
--   join venta v on v.id_venta = cv.id_venta_original
--   where cv.id_tenant = v_tenant
--     and cv.origen = 'revendedora'
--     and v.id_revendedora = v_revendedora_id
--     and (p_desde is null or (cv.created_at at time zone v_zona)::date >= p_desde)
--     and (p_hasta is null or (cv.created_at at time zone v_zona)::date <= p_hasta);
--
--   v_vendido := v_vendido + v_diferencias;
--
--   -- Vendido histórico (sin filtro) para saldo adeudado y tramo de comisión vigente
--   if p_desde is null and p_hasta is null then
--     v_vendido_hist := v_vendido;
--   else
--     select coalesce(sum(dv.precio_venta), 0)
--     into v_vendido_hist
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     where v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.id_revendedora = v_revendedora_id
--       and v.estado_venta = 'registrada'
--       and not exists (
--         select 1 from cambio_venta cv
--         where cv.id_detalle_original = dv.id_detalle_venta
--           and cv.id_tenant = v.id_tenant
--       );
--
--     select coalesce(sum(cv.diferencia), 0) into v_diferencias_hist
--     from cambio_venta cv
--     join venta v on v.id_venta = cv.id_venta_original
--     where cv.id_tenant = v_tenant
--       and cv.origen = 'revendedora'
--       and v.id_revendedora = v_revendedora_id;
--
--     v_vendido_hist := v_vendido_hist + v_diferencias_hist;
--   end if;
--
--   -- 3. Liquidaciones: comision_liquidada del período; totales históricos para adeudado
--   select
--     coalesce(sum(case
--       when (p_desde is null or fecha_liquidacion >= p_desde)
--        and (p_hasta is null or fecha_liquidacion <= p_hasta)
--       then monto_comision else 0 end), 0),
--     coalesce(sum(monto_comision), 0),
--     coalesce(sum(monto_a_cobrar), 0)
--   into v_comision_liq, v_comision_liq_hist, v_liquidado
--   from liquidacion_revendedora
--   where id_tenant = v_tenant
--     and id_revendedora = v_revendedora_id;
--
--   -- 4. Pagos (foto actual, no se filtra)
--   select
--     coalesce(sum(pr.monto), 0)
--   into v_pagado
--   from pago_revendedora pr
--   join liquidacion_revendedora lr on lr.id_liquidacion = pr.id_liquidacion
--   where lr.id_tenant = v_tenant
--     and lr.id_revendedora = v_revendedora_id;
--
--   -- 5. Adeudado (foto actual, usa totales históricos)
--   v_adeudado := greatest(0, v_vendido_hist - v_comision_liq_hist - v_pagado);
--
--   -- 6. Declaraciones pendientes (foto actual)
--   select count(*) into v_decs_pend
--   from declaracion_venta_revendedora
--   where id_tenant = v_tenant
--     and id_revendedora = v_revendedora_id
--     and estado = 'pendiente';
--
--   -- 7. Comisión actual y tramos (foto actual, usa vendido histórico)
--   select rc.porcentaje, rc.id_regla
--   into v_porc_actual, v_id_regla
--   from fn_resolver_comision(v_revendedora_id, current_date, v_vendido_hist, 'revendedora') rc;
--
--   if v_id_regla is not null then
--     select jsonb_build_object(
--       'tramo_actual', v_porc_actual,
--       'proximo_porcentaje', ec.porcentaje,
--       'objetivo_desde', ec.objetivo_desde,
--       'falta', greatest(0, ec.objetivo_desde - v_vendido_hist)
--     ) into v_proximo_tramo
--     from escala_comision ec
--     where ec.id_tenant = v_tenant
--       and ec.id_regla = v_id_regla
--       and ec.objetivo_desde > v_vendido_hist
--     order by ec.objetivo_desde asc
--     limit 1;
--   end if;
--
--   return query select
--     v_piezas_poder,
--     v_monto_poder,
--     v_vendido,
--     v_comision_liq,
--     v_comision_est,
--     v_liquidado,
--     v_pagado,
--     v_adeudado,
--     v_decs_pend,
--     coalesce(v_porc_actual, 0::numeric),
--     v_proximo_tramo;
-- end;
-- $$;
--
-- drop function if exists interno.fn_perdidas_descarte(uuid);
