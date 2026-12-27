-- 00200_descuentos_otorgados.sql
-- Cuánto se otorgó en descuentos: cada línea vendida guarda en `desglose_reglas`
-- lo que restó cada descuento, pero ninguna pantalla lo sumaba.
--
-- DOWN:
-- drop function if exists rf_descuentos_por_regla(timestamptz, timestamptz, uuid, text);
-- drop function if exists rf_resumen_descuentos(timestamptz, timestamptz, uuid, text);
-- drop view if exists v_linea_venta_descuento;

-- Una fila por prenda vendida que sigue vendida, con o sin descuento.
-- El precio de lista se reconstruye del snapshot de la línea (final - recargo +
-- descuentos): `producto.precio_venta` es el de hoy, no el del día de la venta.
--
-- Quedan afuera:
--   * ventas anuladas y prendas devueltas: ese descuento quedó sin efecto;
--   * la línea que crea un cambio: repite el precio de la original, que es la que
--     conserva el descuento. Se reconoce por nacer en la misma transacción.
-- `vendedor` es null para quien no puede leer usuarios (rlsp_usuario_select, 00159).
create or replace view v_linea_venta_descuento
with (security_invoker = on) as
select
  dv.id_detalle_venta,
  dv.id_tenant,
  v.fecha,
  v.id_venta,
  v.numero             as numero_venta,
  v.canal,
  cl.nombre_completo   as cliente,
  v.id_usuario_alta    as id_vendedor,
  coalesce(nullif(btrim(u.nombre_completo), ''), u.email::text) as vendedor,
  p.nombre             as producto,
  p.sku,
  i.talle,
  i.qr_code,
  (dv.precio_venta - r.recargo + d.descuento)::numeric(14,2) as precio_lista,
  d.descuento,
  (dv.precio_venta - r.recargo)::numeric(14,2)               as precio_final,
  r.recargo,
  d.ids_descuentos,
  d.nombres_descuentos,
  coalesce(dv.desglose_reglas->'descuentos', '[]'::jsonb)    as descuentos
from detalle_venta dv
join venta v on v.id_venta = dv.id_venta
join producto p on p.id_producto = dv.id_producto
join item_producto i on i.id_item = dv.id_item
left join cliente cl on cl.id_cliente = v.id_cliente
left join usuario u on u.id_usuario = v.id_usuario_alta
cross join lateral (
  select coalesce((dv.desglose_reglas->'recargo_forma_pago'->>'monto')::numeric, 0)::numeric(14,2) as recargo
) r
cross join lateral (
  select
    coalesce(sum((e->>'monto')::numeric), 0)::numeric(14,2)  as descuento,
    coalesce(array_agg(e->>'id_regla'), '{}'::text[])        as ids_descuentos,
    coalesce(array_agg(e->>'nombre'), '{}'::text[])          as nombres_descuentos
  from jsonb_array_elements(coalesce(dv.desglose_reglas->'descuentos', '[]'::jsonb)) e
) d
where v.estado_venta = 'registrada'
  and not exists (
    select 1 from devolucion_venta dev where dev.id_detalle_venta = dv.id_detalle_venta
  )
  and not exists (
    select 1 from cambio_venta c
     where c.id_tenant = dv.id_tenant
       and c.id_venta_original = dv.id_venta
       and c.id_item_entregado = dv.id_item
       and c.created_at = dv.created_at
  )
  -- Se cambió y después se devolvió lo que se llevó.
  and not exists (
    select 1
      from cambio_venta c
      join detalle_venta nueva
        on nueva.id_venta = c.id_venta_original
       and nueva.id_item = c.id_item_entregado
       and nueva.created_at = c.created_at
      join devolucion_venta dev on dev.id_detalle_venta = nueva.id_detalle_venta
     where c.id_detalle_original = dv.id_detalle_venta
  );

revoke all on v_linea_venta_descuento from public, anon, authenticated;
grant select on v_linea_venta_descuento to authenticated;

-- Totales del período completo: incluye las prendas sin descuento, que son la
-- base contra la que se mide el porcentaje.
create or replace function rf_resumen_descuentos(
  p_desde           timestamptz,
  p_hasta_exclusivo timestamptz,
  p_id_vendedor     uuid default null,
  p_busqueda        text default null
)
returns table (
  prendas               bigint,
  prendas_con_descuento bigint,
  a_precio_lista        numeric,
  descuento             numeric,
  vendido               numeric,
  recargo               numeric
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
  if not (select auth_tiene_permiso('ventas', 'ver_historial')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  return query
  select
    count(*),
    count(*) filter (where l.descuento > 0),
    coalesce(sum(l.precio_lista), 0),
    coalesce(sum(l.descuento), 0),
    coalesce(sum(l.precio_final), 0),
    coalesce(sum(l.recargo), 0)
  from v_linea_venta_descuento l
  where l.fecha >= p_desde
    and l.fecha < p_hasta_exclusivo
    and (p_id_vendedor is null or l.id_vendedor = p_id_vendedor)
    -- Mismas columnas que la búsqueda del listado (lib/dal/ventas/descuento.ts).
    and (
      v_busqueda is null
      or l.producto ilike v_patron
      or l.sku ilike v_patron
      or l.qr_code ilike v_patron
    );
end;
$$;

revoke all on function rf_resumen_descuentos(timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function rf_resumen_descuentos(timestamptz, timestamptz, uuid, text) to authenticated;

-- Cuánto se llevó cada descuento. Una regla renombrada sale una sola vez, con el
-- nombre de su último uso.
create or replace function rf_descuentos_por_regla(
  p_desde           timestamptz,
  p_hasta_exclusivo timestamptz,
  p_id_vendedor     uuid default null,
  p_busqueda        text default null
)
returns table (
  id_regla text,
  nombre   text,
  prendas  bigint,
  monto    numeric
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
  if not (select auth_tiene_permiso('ventas', 'ver_historial')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  return query
  select
    e->>'id_regla',
    (array_agg(e->>'nombre' order by l.fecha desc))[1],
    count(*),
    sum((e->>'monto')::numeric)
  from v_linea_venta_descuento l
  cross join lateral jsonb_array_elements(l.descuentos) e
  where l.fecha >= p_desde
    and l.fecha < p_hasta_exclusivo
    and (p_id_vendedor is null or l.id_vendedor = p_id_vendedor)
    and (
      v_busqueda is null
      or l.producto ilike v_patron
      or l.sku ilike v_patron
      or l.qr_code ilike v_patron
    )
  group by e->>'id_regla'
  order by 4 desc, 1
  limit 100;
end;
$$;

revoke all on function rf_descuentos_por_regla(timestamptz, timestamptz, uuid, text) from public, anon;
grant execute on function rf_descuentos_por_regla(timestamptz, timestamptz, uuid, text) to authenticated;
