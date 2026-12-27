-- 00198_reportes_correcciones.sql
-- Reportes: cuatro números que no decían lo que mostraban.
--   1. deuda_proveedores sumaba el stock en consignación, repetido por cada renglón
--      del ingreso, en vez de lo vendido sin rendir más lo rendido sin pagar.
--   2. v_linea_venta.precio_venta era el precio actual del producto, no el de la
--      venta: un aumento cambiaba el ranking de los meses anteriores.
--   3. compras_mercaderia ignoraba las correcciones de costo del ingreso.
--   4. productos_sin_precio no contaba los que tienen precio null.
-- Además agrega items_sin_costo y lo que deben las revendedoras dentro de por_cobrar.
--
-- DOWN:
-- create or replace view v_linea_venta with (security_invoker = true) as
-- select
--   v.id_tenant,
--   v.id_venta,
--   dv.id_producto,
--   case
--     when cv_nuevo.id_cambio is not null then cv_nuevo.created_at
--     else v.fecha
--   end as fecha_venta,
--   v.estado_venta,
--   v.fecha_anulacion,
--   p.precio_venta as precio_venta,
--   dvc.costo_snapshot as costo,
--   dvc.monto_ganancia as margen,
--   dv.tipo_ingreso_snapshot,
--   dv.id_proveedor,
--   dvr.monto_proveedor,
--   dv.id_rendicion,
--   dv.excluida_rendicion,
--   (dev.id_devolucion is not null or cv_orig.id_cambio is not null) as devuelta,
--   coalesce(dev.fecha, cv_orig.created_at) as fecha_devolucion,
--   coalesce(devc.costo_recuperado, case when cv_orig.id_cambio is not null then dvc.costo_snapshot else null end)::numeric(14,2) as costo_recuperado,
--   case
--     when v.estado_venta = 'registrada' and dev.id_devolucion is null and cv_orig.id_cambio is null and dv.id_liquidacion is not null
--       then dv.monto_comision
--     else 0::numeric(14, 2)
--   end as comision,
--   case
--     when v.estado_venta = 'registrada'
--      and dev.id_devolucion is null
--      and cv_orig.id_cambio is null
--      and dv.id_liquidacion is null
--      and v.canal = 'revendedora'
--       then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
--     else 0::numeric(14, 2)
--   end as comision_estimada,
--   liq.fecha_liquidacion
-- from detalle_venta dv
-- join venta v on v.id_venta = dv.id_venta
-- join producto p on p.id_producto = dv.id_producto
-- left join detalle_venta_costo dvc on dvc.id_detalle_venta = dv.id_detalle_venta
-- left join detalle_venta_rendicion dvr on dvr.id_detalle_venta = dv.id_detalle_venta
-- left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
-- left join devolucion_venta_costo devc on devc.id_devolucion = dev.id_devolucion
-- left join cambio_venta cv_orig on cv_orig.id_detalle_original = dv.id_detalle_venta and cv_orig.id_tenant = dv.id_tenant
-- left join cambio_venta cv_nuevo on cv_nuevo.id_item_entregado = dv.id_item and cv_nuevo.id_venta_original = dv.id_venta and cv_nuevo.id_tenant = dv.id_tenant
-- left join liquidacion_revendedora liq on liq.id_liquidacion = dv.id_liquidacion and liq.id_tenant = dv.id_tenant;
--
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
--   por_acreditar jsonb,
--   pagos_cuenta_corriente numeric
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
--   v_pagos_cuenta_corriente numeric := 0;
--   v_gastos numeric := 0;
--   v_por_acreditar jsonb;
--   v_zona text;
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
--     coalesce(sum(pv.monto), 0) into v_cobrado
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;
--
--   declare
--     v_cobrado_revendedora numeric := 0;
--   begin
--     select coalesce(sum(pr.monto), 0) into v_cobrado_revendedora
--     from pago_revendedora pr
--     where pr.id_tenant = v_tenant_id
--       and (pr.fecha at time zone v_zona)::date >= p_desde
--       and (pr.fecha at time zone v_zona)::date <= p_hasta;
--
--     v_cobrado := v_cobrado + v_cobrado_revendedora;
--   end;
--
--   select
--     coalesce(sum(rc.monto), 0) into v_devuelto_clientes
--   from reintegro_cliente rc
--   where rc.id_tenant = v_tenant_id
--     and rc.medio <> 'cuenta_revendedora'
--     and (rc.fecha at time zone v_zona)::date >= p_desde and (rc.fecha at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde and (pv.created_at at time zone v_zona)::date <= p_hasta;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(d.cantidad * c.costo_unitario), 0) into v_compras_mercaderia
--     from ingreso_mercaderia_detalle d
--     join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--     join ingreso_mercaderia i on i.id_ingreso = d.id_ingreso
--     where i.id_tenant = v_tenant_id
--       and i.tipo_ingreso = 'compra'
--       and i.condicion_pago = 'contado'
--       and i.confirmado = true
--       and i.cancelado_at is null
--       and (i.fecha at time zone v_zona)::date >= p_desde and (i.fecha at time zone v_zona)::date <= p_hasta;
--
--     select
--       coalesce(sum(rp.monto_total), 0) into v_pagos_proveedores
--     from rendicion_proveedor rp
--     where rp.id_tenant = v_tenant_id
--       and rp.estado = 'pagada'
--       and (rp.fecha_pago at time zone v_zona)::date >= p_desde and (rp.fecha_pago at time zone v_zona)::date <= p_hasta;
--
--     -- Cuenta los pagos de cuenta corriente aunque el paquete esté apagado (REQ-CCP-01 N3).
--     select
--       coalesce(sum(pp.monto_ars), 0) into v_pagos_cuenta_corriente
--     from pago_proveedor pp
--     where pp.id_tenant = v_tenant_id
--       and pp.fecha >= p_desde and pp.fecha <= p_hasta
--       and not exists (
--         select 1 from pago_proveedor_anulacion pa where pa.id_pago = pp.id_pago
--       );
--   end if;
--
--   select
--     coalesce(sum(gn.monto), 0) into v_gastos
--   from gasto_negocio gn
--   where gn.id_tenant = v_tenant_id and (gn.fecha at time zone v_zona)::date >= p_desde and (gn.fecha at time zone v_zona)::date <= p_hasta;
--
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
--
--   if v_por_acreditar is null then
--     v_por_acreditar := '{}'::jsonb;
--   end if;
--
--   return query select
--     v_cobrado,
--     v_devuelto_clientes,
--     v_costo_cobro,
--     v_cobrado - v_devuelto_clientes - v_costo_cobro as neto_cobros,
--     case when v_ver_costos then v_compras_mercaderia else null::numeric end as compras_mercaderia,
--     case when v_ver_costos then v_pagos_proveedores else null::numeric end as pagos_proveedores,
--     v_gastos,
--     case when v_ver_costos then (v_cobrado - v_devuelto_clientes - v_costo_cobro) - v_compras_mercaderia - v_pagos_proveedores - v_pagos_cuenta_corriente - v_gastos else null::numeric end as flujo_neto,
--     v_por_acreditar,
--     case when v_ver_costos then v_pagos_cuenta_corriente else null::numeric end as pagos_cuenta_corriente;
-- end;
-- $$;
--
-- drop function if exists rf_finanzas_posicion();
-- create or replace function rf_finanzas_posicion()
-- returns table (
--   capital_propio numeric,
--   mercaderia_terceros numeric,
--   devueltos_clientes numeric,
--   valor_venta_potencial numeric,
--   productos_sin_precio bigint,
--   por_cobrar jsonb,
--   deuda_proveedores numeric
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant_id uuid;
--   v_ver_costos boolean;
--   v_capital_propio numeric := 0;
--   v_mercaderia_terceros numeric := 0;
--   v_devueltos_clientes numeric := 0;
--   v_valor_venta_potencial numeric := 0;
--   v_productos_sin_precio bigint := 0;
--   v_deuda_proveedores numeric := 0;
--   v_por_cobrar jsonb;
--   v_zona text;
-- begin
--   if not (select auth_tiene_permiso('reportes', 'ver')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_tenant_id := auth_tenant_id();
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(ic.costo_ingreso), 0) into v_capital_propio
--     from item_producto ip
--     join item_costo ic on ic.id_item = ip.id_item
--     where ip.id_tenant = v_tenant_id and ip.tipo_ingreso = 'compra' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
--
--     select
--       coalesce(sum(ic.costo_ingreso), 0) into v_mercaderia_terceros
--     from item_producto ip
--     join item_costo ic on ic.id_item = ip.id_item
--     where ip.id_tenant = v_tenant_id and ip.tipo_ingreso = 'consignacion' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
--
--     select
--       coalesce(sum(ic.costo_ingreso), 0) into v_devueltos_clientes
--     from item_producto ip
--     join item_costo ic on ic.id_item = ip.id_item
--     where ip.id_tenant = v_tenant_id and ip.estado_item = 'devuelto_cliente';
--   end if;
--
--   select
--     coalesce(sum(p.precio_venta), 0) into v_valor_venta_potencial
--   from item_producto ip
--   join producto p on p.id_producto = ip.id_producto
--   where ip.id_tenant = v_tenant_id and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
--
--   select
--     count(*) into v_productos_sin_precio
--   from producto
--   where id_tenant = v_tenant_id and precio_venta = 0 and activo = true;
--
--   declare
--     v_a_cobrar numeric := 0;
--     v_vence_este_mes numeric := 0;
--     v_vencido numeric := 0;
--     v_cuotas_vencidas bigint := 0;
--     v_clientes_con_deuda bigint := 0;
--     v_hoy date;
--     v_vendido_rev numeric := 0;
--     v_comision_liq_rev numeric := 0;
--     v_pagado_rev numeric := 0;
--     v_deuda_rev numeric := 0;
--   begin
--     v_hoy := (now() at time zone v_zona)::date;
--
--     select
--       coalesce(sum(monto - monto_pagado), 0) into v_a_cobrar
--     from cuota_financiada
--     where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial');
--
--     select
--       coalesce(sum(monto - monto_pagado), 0) into v_vence_este_mes
--     from cuota_financiada
--     where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
--       and date_trunc('month', (fecha_vencimiento at time zone v_zona)::timestamp)::date = date_trunc('month', v_hoy::timestamp)::date;
--
--     select
--       coalesce(sum(monto - monto_pagado), 0) into v_vencido
--     from cuota_financiada
--     where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
--       and (fecha_vencimiento at time zone v_zona)::date < v_hoy;
--
--     select
--       count(*) into v_cuotas_vencidas
--     from cuota_financiada
--     where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
--       and (fecha_vencimiento at time zone v_zona)::date < v_hoy;
--
--     select
--       count(distinct v.id_cliente) into v_clientes_con_deuda
--     from cuota_financiada cf
--     join venta v on v.id_venta = cf.id_venta
--     where cf.id_tenant = v_tenant_id and cf.estado in ('pendiente', 'parcial') and v.id_cliente is not null;
--
--     if exists (
--       select 1 from tenant_modulo tm
--       join modulo m on m.id_modulo = tm.id_modulo
--       where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
--     ) then
--       select coalesce(sum(dv.precio_venta), 0) into v_vendido_rev
--       from detalle_venta dv
--       join venta v on v.id_venta = dv.id_venta
--       where v.id_tenant = v_tenant_id
--         and v.canal = 'revendedora'
--         and v.estado_venta = 'registrada';
--
--       select coalesce(sum(monto_comision), 0) into v_comision_liq_rev
--       from liquidacion_revendedora
--       where id_tenant = v_tenant_id;
--
--       select coalesce(sum(monto), 0) into v_pagado_rev
--       from pago_revendedora
--       where id_tenant = v_tenant_id;
--
--       v_deuda_rev := greatest(0, v_vendido_rev - v_comision_liq_rev - v_pagado_rev);
--       v_a_cobrar := v_a_cobrar + v_deuda_rev;
--     end if;
--
--     v_por_cobrar := jsonb_build_object(
--       'a_cobrar', v_a_cobrar,
--       'vence_este_mes', v_vence_este_mes,
--       'vencido', v_vencido,
--       'cuotas_vencidas', v_cuotas_vencidas,
--       'clientes_con_deuda', v_clientes_con_deuda
--     );
--   end;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(c.costo_unitario), 0) into v_deuda_proveedores
--     from item_producto ip
--     join ingreso_mercaderia_detalle d on d.id_ingreso = ip.id_ingreso and d.id_producto = ip.id_producto
--     join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--     where ip.id_tenant = v_tenant_id and ip.tipo_ingreso = 'consignacion' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
--   end if;
--
--   return query select
--     case when v_ver_costos then v_capital_propio else null::numeric end as capital_propio,
--     case when v_ver_costos then v_mercaderia_terceros else null::numeric end as mercaderia_terceros,
--     case when v_ver_costos then v_devueltos_clientes else null::numeric end as devueltos_clientes,
--     v_valor_venta_potencial,
--     v_productos_sin_precio,
--     v_por_cobrar,
--     case when v_ver_costos then v_deuda_proveedores else null::numeric end as deuda_proveedores;
-- end;
-- $$;
-- grant execute on function rf_finanzas_posicion() to authenticated;

create or replace view v_linea_venta with (security_invoker = true) as
select
  v.id_tenant,
  v.id_venta,
  dv.id_producto,
  case
    when cv_nuevo.id_cambio is not null then cv_nuevo.created_at
    else v.fecha
  end as fecha_venta,
  v.estado_venta,
  v.fecha_anulacion,
  dv.precio_venta as precio_venta,
  dvc.costo_snapshot as costo,
  dvc.monto_ganancia as margen,
  dv.tipo_ingreso_snapshot,
  dv.id_proveedor,
  dvr.monto_proveedor,
  dv.id_rendicion,
  dv.excluida_rendicion,
  (dev.id_devolucion is not null or cv_orig.id_cambio is not null) as devuelta,
  coalesce(dev.fecha, cv_orig.created_at) as fecha_devolucion,
  coalesce(devc.costo_recuperado, case when cv_orig.id_cambio is not null then dvc.costo_snapshot else null end)::numeric(14,2) as costo_recuperado,
  case
    when v.estado_venta = 'registrada' and dev.id_devolucion is null and cv_orig.id_cambio is null and dv.id_liquidacion is not null
      then dv.monto_comision
    else 0::numeric(14, 2)
  end as comision,
  case
    when v.estado_venta = 'registrada'
     and dev.id_devolucion is null
     and cv_orig.id_cambio is null
     and dv.id_liquidacion is null
     and v.canal = 'revendedora'
      then round((dv.porcentaje_comision_preview * dv.precio_venta / 100.0), 2)
    else 0::numeric(14, 2)
  end as comision_estimada,
  liq.fecha_liquidacion
from detalle_venta dv
join venta v on v.id_venta = dv.id_venta
left join detalle_venta_costo dvc on dvc.id_detalle_venta = dv.id_detalle_venta
left join detalle_venta_rendicion dvr on dvr.id_detalle_venta = dv.id_detalle_venta
left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
left join devolucion_venta_costo devc on devc.id_devolucion = dev.id_devolucion
left join cambio_venta cv_orig on cv_orig.id_detalle_original = dv.id_detalle_venta and cv_orig.id_tenant = dv.id_tenant
left join cambio_venta cv_nuevo on cv_nuevo.id_item_entregado = dv.id_item and cv_nuevo.id_venta_original = dv.id_venta and cv_nuevo.id_tenant = dv.id_tenant
left join liquidacion_revendedora liq on liq.id_liquidacion = dv.id_liquidacion and liq.id_tenant = dv.id_tenant;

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
      coalesce(sum(d.cantidad * coalesce(lc.costo_nuevo, c.costo_unitario)), 0) into v_compras_mercaderia
    from ingreso_mercaderia_detalle d
    join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
    -- El costo del remito es inmutable: una corrección se guarda aparte (00181) y
    -- la última es la que vale, igual que en el detalle y en el cargo del proveedor.
    left join lateral (
      select cor.costo_nuevo
        from ingreso_detalle_costo_correccion cor
       where cor.id_detalle = d.id_detalle
         and cor.id_tenant = v_tenant_id
       order by cor.created_at desc, cor.id_correccion desc
       limit 1
    ) lc on true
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

-- Cambian las columnas que devuelve: hay que borrarla antes de volver a crearla.
drop function if exists rf_finanzas_posicion();

create or replace function rf_finanzas_posicion()
returns table (
  capital_propio numeric,
  mercaderia_terceros numeric,
  devueltos_clientes numeric,
  valor_venta_potencial numeric,
  productos_sin_precio bigint,
  por_cobrar jsonb,
  deuda_proveedores numeric,
  items_sin_costo bigint
)
language plpgsql
security invoker
as $$
declare
  v_tenant_id uuid;
  v_ver_costos boolean;
  v_capital_propio numeric := 0;
  v_mercaderia_terceros numeric := 0;
  v_devueltos_clientes numeric := 0;
  v_valor_venta_potencial numeric := 0;
  v_productos_sin_precio bigint := 0;
  v_deuda_proveedores numeric := 0;
  v_items_sin_costo bigint := 0;
  v_por_cobrar jsonb;
  v_zona text;
begin
  if not (select auth_tiene_permiso('reportes', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_tenant_id := auth_tenant_id();

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;

  if v_ver_costos then
    -- Sin fila en item_costo el costo está pendiente: no suma, así que se avisa.
    select count(*) into v_items_sin_costo
    from item_producto ip
    where ip.id_tenant = v_tenant_id
      and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
      and not exists (select 1 from item_costo ic where ic.id_item = ip.id_item);

    select
      coalesce(sum(ic.costo_ingreso), 0) into v_capital_propio
    from item_producto ip
    join item_costo ic on ic.id_item = ip.id_item
    where ip.id_tenant = v_tenant_id and ip.tipo_ingreso = 'compra' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');

    select
      coalesce(sum(ic.costo_ingreso), 0) into v_mercaderia_terceros
    from item_producto ip
    join item_costo ic on ic.id_item = ip.id_item
    where ip.id_tenant = v_tenant_id and ip.tipo_ingreso = 'consignacion' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');

    select
      coalesce(sum(ic.costo_ingreso), 0) into v_devueltos_clientes
    from item_producto ip
    join item_costo ic on ic.id_item = ip.id_item
    where ip.id_tenant = v_tenant_id and ip.estado_item = 'devuelto_cliente';
  end if;

  select
    coalesce(sum(p.precio_venta), 0) into v_valor_venta_potencial
  from item_producto ip
  join producto p on p.id_producto = ip.id_producto
  where ip.id_tenant = v_tenant_id and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');

  select
    count(*) into v_productos_sin_precio
  from producto
  where id_tenant = v_tenant_id and coalesce(precio_venta, 0) = 0 and activo = true;

  declare
    v_a_cobrar numeric := 0;
    v_vence_este_mes numeric := 0;
    v_vencido numeric := 0;
    v_cuotas_vencidas bigint := 0;
    v_clientes_con_deuda bigint := 0;
    v_hoy date;
    v_vendido_rev numeric := 0;
    v_comision_liq_rev numeric := 0;
    v_pagado_rev numeric := 0;
    v_deuda_rev numeric := 0;
  begin
    v_hoy := (now() at time zone v_zona)::date;

    select
      coalesce(sum(monto - monto_pagado), 0) into v_a_cobrar
    from cuota_financiada
    where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial');

    select
      coalesce(sum(monto - monto_pagado), 0) into v_vence_este_mes
    from cuota_financiada
    where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
      and date_trunc('month', (fecha_vencimiento at time zone v_zona)::timestamp)::date = date_trunc('month', v_hoy::timestamp)::date;

    select
      coalesce(sum(monto - monto_pagado), 0) into v_vencido
    from cuota_financiada
    where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
      and (fecha_vencimiento at time zone v_zona)::date < v_hoy;

    select
      count(*) into v_cuotas_vencidas
    from cuota_financiada
    where id_tenant = v_tenant_id and estado in ('pendiente', 'parcial')
      and (fecha_vencimiento at time zone v_zona)::date < v_hoy;

    select
      count(distinct v.id_cliente) into v_clientes_con_deuda
    from cuota_financiada cf
    join venta v on v.id_venta = cf.id_venta
    where cf.id_tenant = v_tenant_id and cf.estado in ('pendiente', 'parcial') and v.id_cliente is not null;

    if exists (
      select 1 from tenant_modulo tm
      join modulo m on m.id_modulo = tm.id_modulo
      where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
    ) then
      select coalesce(sum(dv.precio_venta), 0) into v_vendido_rev
      from detalle_venta dv
      join venta v on v.id_venta = dv.id_venta
      where v.id_tenant = v_tenant_id
        and v.canal = 'revendedora'
        and v.estado_venta = 'registrada';

      select coalesce(sum(monto_comision), 0) into v_comision_liq_rev
      from liquidacion_revendedora
      where id_tenant = v_tenant_id;

      select coalesce(sum(monto), 0) into v_pagado_rev
      from pago_revendedora
      where id_tenant = v_tenant_id;

      v_deuda_rev := greatest(0, v_vendido_rev - v_comision_liq_rev - v_pagado_rev);
      v_a_cobrar := v_a_cobrar + v_deuda_rev;
    end if;

    v_por_cobrar := jsonb_build_object(
      'a_cobrar', v_a_cobrar,
      'revendedoras', v_deuda_rev,
      'vence_este_mes', v_vence_este_mes,
      'vencido', v_vencido,
      'cuotas_vencidas', v_cuotas_vencidas,
      'clientes_con_deuda', v_clientes_con_deuda
    );
  end;

  if v_ver_costos then
    -- Lo vendido que falta rendir más lo rendido que falta pagar (finanzas-panel,
    -- REQ-DB 6.3). La mercadería en stock no se debe hasta que se vende.
    select
      coalesce(sum(dvr.monto_proveedor), 0) into v_deuda_proveedores
    from detalle_venta dv
    join detalle_venta_rendicion dvr on dvr.id_detalle_venta = dv.id_detalle_venta
    join venta v on v.id_venta = dv.id_venta
    where dv.id_tenant = v_tenant_id
      and dv.id_rendicion is null
      and dv.excluida_rendicion = false
      and dvr.monto_proveedor > 0
      and v.estado_venta = 'registrada'
      and not exists (
        select 1 from devolucion_venta dev where dev.id_detalle_venta = dv.id_detalle_venta
      );

    v_deuda_proveedores := v_deuda_proveedores + coalesce((
      select sum(rp.monto_total)
        from rendicion_proveedor rp
       where rp.id_tenant = v_tenant_id and rp.estado = 'pendiente'
    ), 0);
  end if;

  return query select
    case when v_ver_costos then v_capital_propio else null::numeric end as capital_propio,
    case when v_ver_costos then v_mercaderia_terceros else null::numeric end as mercaderia_terceros,
    case when v_ver_costos then v_devueltos_clientes else null::numeric end as devueltos_clientes,
    v_valor_venta_potencial,
    v_productos_sin_precio,
    v_por_cobrar,
    case when v_ver_costos then v_deuda_proveedores else null::numeric end as deuda_proveedores,
    case when v_ver_costos then v_items_sin_costo else null::bigint end as items_sin_costo;
end;
$$;

revoke all on function rf_finanzas_posicion() from public, anon;
grant execute on function rf_finanzas_posicion() to authenticated;
