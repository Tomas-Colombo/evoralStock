-- 00203_ganancia_precio_desactualizado.sql
-- v_ganancia_por_producto suma precio_venta_desactualizado (última columna) para
-- filtrar y paginar en la base la tabla de Precios. El resto es igual a 00028.
--
-- DOWN:
-- drop view if exists v_ganancia_por_producto;
-- create view v_ganancia_por_producto
-- with (security_invoker = on) as
-- select
--   p.id_tenant,
--   p.id_producto,
--   p.nombre,
--   p.sku,
--   p.id_categoria,
--   cat.nombre as categoria_nombre,
--   cp.costo as costo_vigente,
--   cp.moneda,
--   p.precio_venta,
--   case
--     when p.precio_venta is null or cp.costo is null then null
--     else round((p.precio_venta - cp.costo)::numeric, 2)
--   end as ganancia_unitaria,
--   case
--     when p.precio_venta is null or cp.costo is null or cp.costo = 0 then null
--     else round(((p.precio_venta - cp.costo) / cp.costo * 100)::numeric, 2)
--   end as margen_pct
-- from producto p
-- left join categoria cat on cat.id_categoria = p.id_categoria
-- left join costo_producto cp
--   on cp.id_producto = p.id_producto and cp.vigente_hasta is null
-- where p.activo = true;
-- revoke all on v_ganancia_por_producto from public, anon, authenticated;
-- grant select on v_ganancia_por_producto to authenticated;

create or replace view v_ganancia_por_producto
with (security_invoker = on) as
select
  p.id_tenant,
  p.id_producto,
  p.nombre,
  p.sku,
  p.id_categoria,
  cat.nombre as categoria_nombre,
  cp.costo as costo_vigente,
  cp.moneda,
  p.precio_venta,
  case
    when p.precio_venta is null or cp.costo is null then null
    else round((p.precio_venta - cp.costo)::numeric, 2)
  end as ganancia_unitaria,
  case
    when p.precio_venta is null or cp.costo is null or cp.costo = 0 then null
    else round(((p.precio_venta - cp.costo) / cp.costo * 100)::numeric, 2)
  end as margen_pct,
  p.precio_venta_desactualizado
from producto p
left join categoria cat on cat.id_categoria = p.id_categoria
left join costo_producto cp
  on cp.id_producto = p.id_producto and cp.vigente_hasta is null
where p.activo = true;

revoke all on v_ganancia_por_producto from public, anon, authenticated;
grant select on v_ganancia_por_producto to authenticated;
