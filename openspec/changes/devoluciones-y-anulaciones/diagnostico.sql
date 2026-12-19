-- Diagnóstico de devoluciones-y-anulaciones (DR-DEV-06).
-- SOLO LECTURA: no modifica nada. Lo corre la persona en el editor SQL de Supabase.
-- Las filas son candidatas: cada una se revisa a mano antes de corregir. Las
-- devoluciones anteriores a la migración 00071 no dejaron registro en
-- devolucion_venta y pueden aparecer sin ser un error.
-- Son tres consultas: el editor muestra el resultado de una por vez.

-- 1. Stock fantasma: prendas con una venta viva que el sistema no tiene como
--    vendidas, o con más de una venta viva. Esperado: 0 filas.
with lineas_vivas as (
  select dv.id_tenant, dv.id_item, dv.id_venta, v.fecha
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
   where v.estado_venta = 'registrada'
     and not exists (
       select 1 from devolucion_venta d where d.id_detalle_venta = dv.id_detalle_venta
     )
     and not exists (
       select 1 from cambio_venta c where c.id_detalle_original = dv.id_detalle_venta
     )
)
select t.nombre_comercial,
       p.nombre as producto,
       ip.qr_code,
       ip.estado_item,
       count(*) as ventas_vivas,
       array_agg(lv.id_venta order by lv.fecha) as ventas
  from lineas_vivas lv
  join item_producto ip on ip.id_item = lv.id_item
  join producto p on p.id_producto = ip.id_producto
  join tenant t on t.id_tenant = lv.id_tenant
 group by t.nombre_comercial, p.nombre, ip.qr_code, ip.estado_item
having count(*) > 1
    or ip.estado_item not in ('vendido', 'baja')
 order by t.nombre_comercial, p.nombre;

-- 2. Prendas trabadas: en poder de una revendedora con la consignación cerrada.
--    Esperado: 0 filas.
select t.nombre_comercial,
       r.nombre || ' ' || r.apellido as revendedora,
       p.nombre as producto,
       ip.qr_code,
       ip.estado_item,
       cr.id_consignacion_revendedora,
       cr.fecha_cierre
  from consignacion_revendedora_detalle crd
  join consignacion_revendedora cr
    on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
  join revendedora r on r.id_revendedora = cr.id_revendedora
  join item_producto ip on ip.id_item = crd.id_item
  join producto p on p.id_producto = ip.id_producto
  join tenant t on t.id_tenant = crd.id_tenant
 where crd.estado_detalle = 'en_poder'
   and cr.estado = 'cerrada'
 order by t.nombre_comercial, revendedora;

-- 3. Ventas anuladas con devoluciones o cambios previos: sus meses van a mostrar
--    otra ganancia cuando se aplique el cambio (DR-DEV-05).
select t.nombre_comercial,
       v.id_venta,
       v.fecha,
       v.fecha_anulacion,
       v.total,
       (select coalesce(sum(d.monto), 0)
          from devolucion_venta d where d.id_venta = v.id_venta) as ya_devuelto,
       (select count(*)
          from cambio_venta c where c.id_venta_original = v.id_venta) as cambios
  from venta v
  join tenant t on t.id_tenant = v.id_tenant
 where v.estado_venta = 'anulada'
   and (
     exists (select 1 from devolucion_venta d where d.id_venta = v.id_venta)
     or exists (select 1 from cambio_venta c where c.id_venta_original = v.id_venta)
   )
 order by t.nombre_comercial, v.fecha_anulacion;
