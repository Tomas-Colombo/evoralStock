-- 00199_devoluciones_y_cambios.sql
-- Listado único de devoluciones y cambios de clientes: una fila por prenda que volvió.
-- Hasta ahora solo se veían abriendo cada venta.
--
-- DOWN:
-- drop function if exists rf_resumen_devoluciones_cambios(timestamptz, timestamptz, text);
-- drop view if exists v_devolucion_cambio;
-- drop index if exists cambio_venta_tenant_fecha_idx;
-- drop index if exists reintegro_cliente_devolucion_idx;

create index if not exists cambio_venta_tenant_fecha_idx
  on cambio_venta (id_tenant, created_at desc);

create index if not exists reintegro_cliente_devolucion_idx
  on reintegro_cliente (id_devolucion)
  where id_devolucion is not null;

-- `fecha` es el día en que volvió la prenda, no el de la venta.
-- Sin costos: la ve quien puede ver ventas (regla de satélites).
create or replace view v_devolucion_cambio
with (security_invoker = on) as
with movimientos as (
  select
    'devolucion'::text as tipo,
    d.id_devolucion    as id_movimiento,
    d.id_tenant,
    d.fecha,
    d.id_venta,
    d.id_detalle_venta,
    null::uuid         as id_item_entregado,
    d.motivo,
    -- Lo que salió de la caja, que puede ser menos que el precio de la prenda.
    coalesce((
      select sum(r.monto) from reintegro_cliente r where r.id_devolucion = d.id_devolucion
    ), 0)::numeric(14,2) as reintegrado,
    0::numeric(14,2)   as diferencia_cobrada
  from devolucion_venta d
  union all
  select
    'cambio'::text,
    c.id_cambio,
    c.id_tenant,
    c.created_at,
    c.id_venta_original,
    c.id_detalle_original,
    c.id_item_entregado,
    c.motivo,
    0::numeric(14,2),
    c.diferencia
  from cambio_venta c
)
select
  m.tipo,
  m.id_movimiento,
  m.id_tenant,
  m.fecha,
  m.id_venta,
  v.numero            as numero_venta,
  v.canal,
  cl.nombre_completo  as cliente,
  p.nombre            as producto,
  p.sku,
  i.talle,
  i.qr_code,
  -- La marca de fallada vive en la unidad. Si después se volvió a vender, el
  -- estado de hoy corresponde a la venta posterior y no a esta fila.
  (
    i.estado_item = 'devuelto_cliente'
    and not exists (
      select 1 from detalle_venta posterior
       where posterior.id_item = dv.id_item
         and posterior.created_at > dv.created_at
    )
  )                   as para_revisar,
  pe.nombre           as producto_entregado,
  ie.talle            as talle_entregado,
  ie.qr_code          as qr_entregado,
  m.motivo,
  m.reintegrado,
  m.diferencia_cobrada
from movimientos m
join detalle_venta dv on dv.id_detalle_venta = m.id_detalle_venta
join venta v on v.id_venta = m.id_venta
join producto p on p.id_producto = dv.id_producto
join item_producto i on i.id_item = dv.id_item
left join cliente cl on cl.id_cliente = v.id_cliente
left join item_producto ie on ie.id_item = m.id_item_entregado
left join producto pe on pe.id_producto = ie.id_producto;

revoke all on v_devolucion_cambio from public, anon, authenticated;
grant select on v_devolucion_cambio to authenticated;

-- Totales del período completo, no de la página visible.
create or replace function rf_resumen_devoluciones_cambios(
  p_desde           timestamptz,
  p_hasta_exclusivo timestamptz,
  p_busqueda        text default null
)
returns table (
  devoluciones       bigint,
  cambios            bigint,
  reintegrado        numeric,
  diferencia_cobrada numeric
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_busqueda text := nullif(btrim(coalesce(p_busqueda, '')), '');
  v_patron   text := '%' || replace(replace(replace(v_busqueda, '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if not (select auth_tiene_permiso('ventas', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  return query
  select
    count(*) filter (where m.tipo = 'devolucion'),
    count(*) filter (where m.tipo = 'cambio'),
    coalesce(sum(m.reintegrado), 0),
    coalesce(sum(m.diferencia_cobrada), 0)
  from v_devolucion_cambio m
  where m.fecha >= p_desde
    and m.fecha < p_hasta_exclusivo
    -- Mismas columnas que la búsqueda del listado (lib/dal/ventas/devolucion-cambio.ts).
    and (
      v_busqueda is null
      or m.producto ilike v_patron
      or m.sku ilike v_patron
      or m.qr_code ilike v_patron
      or m.producto_entregado ilike v_patron
      or m.qr_entregado ilike v_patron
    );
end;
$$;

revoke all on function rf_resumen_devoluciones_cambios(timestamptz, timestamptz, text) from public, anon;
grant execute on function rf_resumen_devoluciones_cambios(timestamptz, timestamptz, text) to authenticated;
