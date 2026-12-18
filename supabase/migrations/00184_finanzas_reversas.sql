-- 00184_finanzas_reversas.sql
-- Slice 2 (devoluciones-y-anulaciones):
--   REQ-DEV-05: rf_finanzas_resultados no resta dos veces lo ya devuelto o cambiado al anular una venta.

create or replace function rf_finanzas_resultados(p_desde date, p_hasta date)
returns table (
  ventas_brutas numeric,
  anulaciones numeric,
  devoluciones numeric,
  ventas_netas numeric,
  costo_mercaderia numeric,
  ganancia_sobre_ventas numeric,
  costo_cobro numeric,
  incobrables numeric,
  bajas_inventario numeric,
  ganancia_despues_de_costos numeric,
  gastos numeric,
  comision_liquidada numeric,
  comision_pendiente_estimada numeric,
  ganancia_final numeric,
  cantidad_ventas bigint,
  ticket_promedio numeric
)
language plpgsql
security invoker
as $$
declare
  v_tenant_id uuid;
  v_ver_costos boolean;
  v_ventas_brutas numeric := 0;
  v_anulaciones numeric := 0;
  v_devoluciones numeric := 0;
  v_costo_mercaderia numeric := 0;
  v_costo_cobro numeric := 0;
  v_incobrables numeric := 0;
  v_bajas_inventario numeric := 0;
  v_gastos numeric := 0;
  v_comision_liquidada numeric := 0;
  v_comision_pendiente_estimada numeric := 0;
  v_cantidad_ventas bigint := 0;
  v_zona text;
  v_diferencias_cambio numeric := 0;
begin
  if not (select auth_tiene_permiso('reportes', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_tenant_id := auth_tenant_id();
  select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;

  -- Ventas brutas: ventas registradas del período + diferencias cobradas en cambios del período
  select
    coalesce(sum(v.total), 0) into v_ventas_brutas
  from venta v
  where v.id_tenant = v_tenant_id
    and (v.fecha at time zone v_zona)::date >= p_desde
    and (v.fecha at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(cv.diferencia), 0) into v_diferencias_cambio
  from cambio_venta cv
  where cv.id_tenant = v_tenant_id
    and (cv.created_at at time zone v_zona)::date >= p_desde
    and (cv.created_at at time zone v_zona)::date <= p_hasta;

  v_ventas_brutas := v_ventas_brutas + v_diferencias_cambio;

  -- Anulaciones: total de ventas anuladas en el período + diferencias de sus cambios - monto de sus devoluciones
  select
    coalesce(sum(v.total), 0)
    + coalesce((
      select sum(cv.diferencia)
      from cambio_venta cv
      join venta va on va.id_venta = cv.id_venta_original
      where va.id_tenant = v_tenant_id
        and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
    ), 0)
    - coalesce((
      select sum(dev.monto)
      from devolucion_venta dev
      join venta va on va.id_venta = dev.id_venta
      where dev.id_tenant = v_tenant_id
        and va.id_tenant = v_tenant_id
        and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
    ), 0) into v_anulaciones
  from venta v
  where v.id_tenant = v_tenant_id
    and (v.fecha_anulacion at time zone v_zona)::date >= p_desde
    and (v.fecha_anulacion at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(dv.monto), 0) into v_devoluciones
  from devolucion_venta dv
  where dv.id_tenant = v_tenant_id
    and (dv.fecha at time zone v_zona)::date >= p_desde
    and (dv.fecha at time zone v_zona)::date <= p_hasta;

  if v_ver_costos then
    select
      coalesce(sum(vl.costo), 0) into v_costo_mercaderia
    from v_linea_venta vl
    where vl.id_tenant = v_tenant_id
      and (vl.fecha_venta at time zone v_zona)::date >= p_desde
      and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;

    declare
      v_costo_anuladas numeric := 0;
      v_costo_devueltas numeric := 0;
    begin
      -- Excluir líneas ya devueltas o cambiadas (devuelta = true) para no restar su costo dos veces
      select coalesce(sum(vl.costo), 0) into v_costo_anuladas
      from v_linea_venta vl
      where vl.id_tenant = v_tenant_id
        and vl.devuelta = false
        and (vl.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (vl.fecha_anulacion at time zone v_zona)::date <= p_hasta;

      select coalesce(sum(vl.costo_recuperado), 0) into v_costo_devueltas
      from v_linea_venta vl
      where vl.id_tenant = v_tenant_id
        and (vl.fecha_devolucion at time zone v_zona)::date >= p_desde
        and (vl.fecha_devolucion at time zone v_zona)::date <= p_hasta;

      v_costo_mercaderia := v_costo_mercaderia - v_costo_anuladas - v_costo_devueltas;
    end;
  end if;

  select
    coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
  from pago_venta pv
  where pv.id_tenant = v_tenant_id 
    and pv.medio <> 'cuenta_revendedora'
    and (pv.created_at at time zone v_zona)::date >= p_desde
    and (pv.created_at at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(cf.monto - cf.monto_pagado), 0) into v_incobrables
  from cuota_financiada cf
  where cf.id_tenant = v_tenant_id
    and cf.estado = 'incobrable'
    and (cf.fecha_incobrable at time zone v_zona)::date >= p_desde
    and (cf.fecha_incobrable at time zone v_zona)::date <= p_hasta;

  if v_ver_costos then
    select
      coalesce(sum(ic.costo_ingreso), 0) into v_bajas_inventario
    from item_producto ip
    join item_costo ic on ic.id_item = ip.id_item
    where ip.id_tenant = v_tenant_id
      and ip.estado_item = 'baja'
      and (ip.updated_at at time zone v_zona)::date >= p_desde
      and (ip.updated_at at time zone v_zona)::date <= p_hasta;
  end if;

  select
    coalesce(sum(gn.monto), 0) into v_gastos
  from gasto_negocio gn
  where gn.id_tenant = v_tenant_id
    and (gn.fecha at time zone v_zona)::date >= p_desde
    and (gn.fecha at time zone v_zona)::date <= p_hasta;

  -- DR-2: comision_liquidada se devenga por fecha de liquidación, uniendo con liquidacion_revendedora
  select
    coalesce(sum(vl.comision), 0) into v_comision_liquidada
  from v_linea_venta vl
  where vl.id_tenant = v_tenant_id
    and vl.comision > 0
    and vl.fecha_liquidacion is not null
    and vl.fecha_liquidacion >= p_desde
    and vl.fecha_liquidacion <= p_hasta;

  select
    coalesce(sum(vl.comision_estimada), 0) into v_comision_pendiente_estimada
  from v_linea_venta vl
  where vl.id_tenant = v_tenant_id
    and (vl.fecha_venta at time zone v_zona)::date >= p_desde
    and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;

  -- Si el módulo revendedoras está apagado, las comisiones no aplican
  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    v_comision_liquidada := 0;
    v_comision_pendiente_estimada := 0;
  end if;

  select count(*) into v_cantidad_ventas
  from venta v
  where v.id_tenant = v_tenant_id
    and v.estado_venta = 'registrada'
    and (v.fecha at time zone v_zona)::date >= p_desde
    and (v.fecha at time zone v_zona)::date <= p_hasta;

  return query select
    v_ventas_brutas,
    v_anulaciones,
    v_devoluciones,
    v_ventas_brutas - v_anulaciones - v_devoluciones as ventas_netas,
    case when v_ver_costos then v_costo_mercaderia else null::numeric end as costo_mercaderia,
    case when v_ver_costos then (v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia else null::numeric end as ganancia_sobre_ventas,
    v_costo_cobro,
    v_incobrables,
    case when v_ver_costos then v_bajas_inventario else null::numeric end as bajas_inventario,
    case when v_ver_costos then ((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario else null::numeric end as ganancia_despues_de_costos,
    v_gastos,
    v_comision_liquidada,
    v_comision_pendiente_estimada,
    case when v_ver_costos then (((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario) - v_gastos - v_comision_liquidada else null::numeric end as ganancia_final,
    v_cantidad_ventas,
    case when v_cantidad_ventas > 0 then (v_ventas_brutas - v_anulaciones - v_devoluciones) / v_cantidad_ventas else null::numeric end as ticket_promedio;
end;
$$;

-- DOWN:
-- create or replace function rf_finanzas_resultados(p_desde date, p_hasta date)
-- returns table (
--   ventas_brutas numeric,
--   anulaciones numeric,
--   devoluciones numeric,
--   ventas_netas numeric,
--   costo_mercaderia numeric,
--   ganancia_sobre_ventas numeric,
--   costo_cobro numeric,
--   incobrables numeric,
--   bajas_inventario numeric,
--   ganancia_despues_de_costos numeric,
--   gastos numeric,
--   comision_liquidada numeric,
--   comision_pendiente_estimada numeric,
--   ganancia_final numeric,
--   cantidad_ventas bigint,
--   ticket_promedio numeric
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant_id uuid;
--   v_ver_costos boolean;
--   v_ventas_brutas numeric := 0;
--   v_anulaciones numeric := 0;
--   v_devoluciones numeric := 0;
--   v_costo_mercaderia numeric := 0;
--   v_costo_cobro numeric := 0;
--   v_incobrables numeric := 0;
--   v_bajas_inventario numeric := 0;
--   v_gastos numeric := 0;
--   v_comision_liquidada numeric := 0;
--   v_comision_pendiente_estimada numeric := 0;
--   v_cantidad_ventas bigint := 0;
--   v_zona text;
--   v_diferencias_cambio numeric := 0;
-- begin
--   if not (select auth_tiene_permiso('reportes', 'ver')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_tenant_id := auth_tenant_id();
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;
--
--   select
--     coalesce(sum(v.total), 0) into v_ventas_brutas
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and (v.fecha at time zone v_zona)::date >= p_desde
--     and (v.fecha at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(cv.diferencia), 0) into v_diferencias_cambio
--   from cambio_venta cv
--   where cv.id_tenant = v_tenant_id
--     and (cv.created_at at time zone v_zona)::date >= p_desde
--     and (cv.created_at at time zone v_zona)::date <= p_hasta;
--
--   v_ventas_brutas := v_ventas_brutas + v_diferencias_cambio;
--
--   select
--     coalesce(sum(v.total), 0) + coalesce((
--       select sum(cv.diferencia)
--       from cambio_venta cv
--       join venta va on va.id_venta = cv.id_venta_original
--       where va.id_tenant = v_tenant_id
--         and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
--         and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
--     ), 0) into v_anulaciones
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and (v.fecha_anulacion at time zone v_zona)::date >= p_desde
--     and (v.fecha_anulacion at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(dv.monto), 0) into v_devoluciones
--   from devolucion_venta dv
--   where dv.id_tenant = v_tenant_id
--     and (dv.fecha at time zone v_zona)::date >= p_desde
--     and (dv.fecha at time zone v_zona)::date <= p_hasta;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(vl.costo), 0) into v_costo_mercaderia
--     from v_linea_venta vl
--     where vl.id_tenant = v_tenant_id
--       and (vl.fecha_venta at time zone v_zona)::date >= p_desde
--       and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;
--
--     declare
--       v_costo_anuladas numeric := 0;
--       v_costo_devueltas numeric := 0;
--     begin
--       select coalesce(sum(vl.costo), 0) into v_costo_anuladas
--       from v_linea_venta vl
--       where vl.id_tenant = v_tenant_id
--         and (vl.fecha_anulacion at time zone v_zona)::date >= p_desde
--         and (vl.fecha_anulacion at time zone v_zona)::date <= p_hasta;
--
--       select coalesce(sum(vl.costo_recuperado), 0) into v_costo_devueltas
--       from v_linea_venta vl
--       where vl.id_tenant = v_tenant_id
--         and (vl.fecha_devolucion at time zone v_zona)::date >= p_desde
--         and (vl.fecha_devolucion at time zone v_zona)::date <= p_hasta;
--
--       v_costo_mercaderia := v_costo_mercaderia - v_costo_anuladas - v_costo_devueltas;
--     end;
--   end if;
--
--   select
--     coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id 
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde
--     and (pv.created_at at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(cf.monto - cf.monto_pagado), 0) into v_incobrables
--   from cuota_financiada cf
--   where cf.id_tenant = v_tenant_id
--     and cf.estado = 'incobrable'
--     and (cf.fecha_incobrable at time zone v_zona)::date >= p_desde
--     and (cf.fecha_incobrable at time zone v_zona)::date <= p_hasta;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(ic.costo_ingreso), 0) into v_bajas_inventario
--     from item_producto ip
--     join item_costo ic on ic.id_item = ip.id_item
--     where ip.id_tenant = v_tenant_id
--       and ip.estado_item = 'baja'
--       and (ip.updated_at at time zone v_zona)::date >= p_desde
--       and (ip.updated_at at time zone v_zona)::date <= p_hasta;
--   end if;
--
--   select
--     coalesce(sum(gn.monto), 0) into v_gastos
--   from gasto_negocio gn
--   where gn.id_tenant = v_tenant_id
--     and (gn.fecha at time zone v_zona)::date >= p_desde
--     and (gn.fecha at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(vl.comision), 0) into v_comision_liquidada
--   from v_linea_venta vl
--   where vl.id_tenant = v_tenant_id
--     and vl.comision > 0
--     and vl.fecha_liquidacion is not null
--     and vl.fecha_liquidacion >= p_desde
--     and vl.fecha_liquidacion <= p_hasta;
--
--   select
--     coalesce(sum(vl.comision_estimada), 0) into v_comision_pendiente_estimada
--   from v_linea_venta vl
--   where vl.id_tenant = v_tenant_id
--     and (vl.fecha_venta at time zone v_zona)::date >= p_desde
--     and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     v_comision_liquidada := 0;
--     v_comision_pendiente_estimada := 0;
--   end if;
--
--   select count(*) into v_cantidad_ventas
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and v.estado_venta = 'registrada'
--     and (v.fecha at time zone v_zona)::date >= p_desde
--     and (v.fecha at time zone v_zona)::date <= p_hasta;
--
--   return query select
--     v_ventas_brutas,
--     v_anulaciones,
--     v_devoluciones,
--     v_ventas_brutas - v_anulaciones - v_devoluciones as ventas_netas,
--     case when v_ver_costos then v_costo_mercaderia else null::numeric end as costo_mercaderia,
--     case when v_ver_costos then (v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia else null::numeric end as ganancia_sobre_ventas,
--     v_costo_cobro,
--     v_incobrables,
--     case when v_ver_costos then v_bajas_inventario else null::numeric end as bajas_inventario,
--     case when v_ver_costos then ((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario else null::numeric end as ganancia_despues_de_costos,
--     v_gastos,
--     v_comision_liquidada,
--     v_comision_pendiente_estimada,
--     case when v_ver_costos then (((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario) - v_gastos - v_comision_liquidada else null::numeric end as ganancia_final,
--     v_cantidad_ventas,
--     case when v_cantidad_ventas > 0 then (v_ventas_brutas - v_anulaciones - v_devoluciones) / v_cantidad_ventas else null::numeric end as ticket_promedio;
-- end;
-- $$;
