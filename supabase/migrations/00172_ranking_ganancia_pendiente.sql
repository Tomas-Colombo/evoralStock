-- 00172_ranking_ganancia_pendiente.sql
-- "Los que más rinden": un costo sin cargar no es margen 0 (regla de
-- satélites: pendiente = sin fila, nunca 0). Antes, coalesce(sum(margen), 0)
-- mostraba $0 a un producto con todas sus ventas sin costo y lo mandaba al
-- fondo del orden por ganancia; con algunas ventas sin costo, la ganancia
-- salía achicada sin aviso.
--
-- Ahora la ganancia queda null si ninguna venta tiene costo, y se devuelve
-- cuántas líneas están sin costo para que la pantalla lo diga. El orden por
-- ganancia manda los null al final. Sin ver_costos se ordena por monto en
-- vez de quedar sin orden.
--
-- Cambia el tipo de retorno: se borra la función antes de recrearla.

drop function if exists rf_finanzas_ranking_productos(date, date, int, text);

create or replace function rf_finanzas_ranking_productos(p_desde date, p_hasta date, p_limite int default 20, p_orden text default 'ganancia')
returns table (
  id_producto uuid,
  nombre text,
  unidades bigint,
  monto numeric,
  ganancia numeric,
  lineas_sin_costo bigint
)
language plpgsql
security invoker
as $$
declare
  v_tenant_id uuid;
  v_ver_costos boolean;
  v_zona text;
begin
  if not (select auth_tiene_permiso('reportes', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_orden not in ('ganancia', 'unidades', 'monto') then
    raise exception 'orden-invalido';
  end if;

  if p_limite < 1 or p_limite > 100 then
    p_limite := 20;
  end if;

  v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_tenant_id := auth_tenant_id();
  select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;

  return query
  select
    p.id_producto,
    p.nombre,
    count(vl.id_venta) as unidades,
    coalesce(sum(vl.precio_venta), 0) as monto,
    case when v_ver_costos then sum(vl.margen) else null::numeric end as ganancia,
    case when v_ver_costos then count(*) filter (where vl.margen is null) else null::bigint end as lineas_sin_costo
  from v_linea_venta vl
  join producto p on p.id_producto = vl.id_producto
  where vl.id_tenant = v_tenant_id
    and vl.estado_venta = 'registrada'
    and (vl.fecha_venta at time zone v_zona)::date >= p_desde
    and (vl.fecha_venta at time zone v_zona)::date <= p_hasta
    and vl.devuelta = false
  group by p.id_producto, p.nombre
  order by
    case when p_orden = 'ganancia' and v_ver_costos then sum(vl.margen) end desc nulls last,
    case when p_orden = 'unidades' then count(vl.id_venta) end desc,
    case when p_orden = 'monto' or (p_orden = 'ganancia' and not v_ver_costos)
      then coalesce(sum(vl.precio_venta), 0) end desc
  limit p_limite;
end;
$$;

grant execute on function rf_finanzas_ranking_productos(date, date, int, text) to authenticated;

-- DOWN:
-- drop function if exists rf_finanzas_ranking_productos(date, date, int, text);
--
-- create or replace function rf_finanzas_ranking_productos(p_desde date, p_hasta date, p_limite int default 20, p_orden text default 'ganancia')
-- returns table (
--   id_producto uuid,
--   nombre text,
--   unidades bigint,
--   monto numeric,
--   ganancia numeric
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant_id uuid;
--   v_ver_costos boolean;
--   v_zona text;
-- begin
--   if not (select auth_tiene_permiso('reportes', 'ver')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if p_orden not in ('ganancia', 'unidades', 'monto') then
--     raise exception 'orden-invalido';
--   end if;
--
--   if p_limite < 1 or p_limite > 100 then
--     p_limite := 20;
--   end if;
--
--   v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_tenant_id := auth_tenant_id();
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;
--
--   return query
--   select
--     p.id_producto,
--     p.nombre,
--     count(vl.id_venta) as unidades,
--     coalesce(sum(vl.precio_venta), 0) as monto,
--     case when v_ver_costos then coalesce(sum(vl.margen), 0) else null::numeric end as ganancia
--   from v_linea_venta vl
--   join producto p on p.id_producto = vl.id_producto
--   where vl.id_tenant = v_tenant_id
--     and vl.estado_venta = 'registrada'
--     and (vl.fecha_venta at time zone v_zona)::date >= p_desde
--     and (vl.fecha_venta at time zone v_zona)::date <= p_hasta
--     and vl.devuelta = false
--   group by p.id_producto, p.nombre
--   order by
--     case when p_orden = 'ganancia' and v_ver_costos then coalesce(sum(vl.margen), 0) end desc,
--     case when p_orden = 'unidades' then count(vl.id_venta) end desc,
--     case when p_orden = 'monto' then coalesce(sum(vl.precio_venta), 0) end desc
--   limit p_limite;
-- end;
-- $$;
--
-- grant execute on function rf_finanzas_ranking_productos(date, date, int, text) to authenticated;
