-- 00197_inventario_filtro_stock.sql
-- Inventario: filtrar productos sin stock y productos con unidades disponibles
-- desde hace N días o más (candidatos a rotar u ofertar), y productos sin precio.
-- DROP de la firma anterior para evitar sobrecarga ambigua en PostgREST.

drop function if exists sp_listar_productos(text, uuid, boolean, integer, integer, boolean);

create or replace function sp_listar_productos(
  p_search       text    default null,
  p_id_categoria uuid    default null,
  p_solo_activos boolean default false,
  p_limit        integer default null,
  p_offset       integer default 0,
  p_solo_baja    boolean default false,
  p_sin_stock    boolean default false,
  p_dias_minimos integer default null,
  p_sin_precio   boolean default false
) returns jsonb language sql stable as $$
  with filtrados as (
    select p.*
      from producto p
     where p.id_tenant = auth_tenant_id()
       and (not p_solo_activos or p.activo)
       and (not p_solo_baja or not p.activo)
       and (p_id_categoria is null or p.id_categoria = p_id_categoria)
       and (
         p_search is null
         or btrim(p_search) = ''
         or p.nombre ilike '%' || btrim(p_search) || '%'
         or p.sku    ilike '%' || btrim(p_search) || '%'
       )
       and (not coalesce(p_sin_precio, false) or coalesce(p.precio_venta, 0) = 0)
       and (not coalesce(p_sin_stock, false) or not exists (
         select 1 from item_producto ip
          where ip.id_producto = p.id_producto
            and ip.estado_item = 'disponible'
       ))
       and (p_dias_minimos is null or exists (
         select 1 from item_producto ip
          where ip.id_producto = p.id_producto
            and ip.estado_item = 'disponible'
            and ip.fecha_ingreso <= now() - make_interval(days => p_dias_minimos)
       ))
  ),
  pagina as (
    select
      f.id_producto,
      f.id_tenant,
      f.id_categoria,
      f.sku,
      f.nombre,
      f.descripcion,
      f.stock_minimo,
      f.peso_gramos,
      f.activo,
      f.es_nuevo,
      f.precio_venta,
      f.id_regla_margen_aplicada,
      f.precio_venta_resuelto_at,
      f.precio_venta_desactualizado,
      f.created_at,
      f.updated_at,
      case when c.id_categoria is not null
           then jsonb_build_object(
             'id_categoria', c.id_categoria,
             'nombre', c.nombre,
             'lleva_peso', c.lleva_peso
           )
      end as categoria,
      cp.costo as costo_vigente,
      case when cp.id_costo is not null then coalesce(cp.moneda, 'ARS') end as moneda_vigente,
      st.disponible as stock_disponible,
      st.total      as stock_total,
      st.dias       as dias_en_stock,
      st.antiguas   as stock_antiguo
    from filtrados f
    left join categoria c
      on c.id_categoria = f.id_categoria
    left join costo_producto cp
      on cp.id_producto = f.id_producto
     and cp.vigente_hasta is null
    left join lateral (
      select
        count(*) filter (where ip.estado_item <> 'baja' and ip.estado_item <> 'devuelto')::integer as total,
        count(*) filter (where ip.estado_item = 'disponible')::integer as disponible,
        -- Días de la unidad disponible más vieja.
        extract(day from now() - min(ip.fecha_ingreso) filter (where ip.estado_item = 'disponible'))::integer as dias,
        case when p_dias_minimos is not null then
          (count(*) filter (
            where ip.estado_item = 'disponible'
              and ip.fecha_ingreso <= now() - make_interval(days => p_dias_minimos)
          ))::integer
        end as antiguas
      from item_producto ip
      where ip.id_producto = f.id_producto
    ) st on true
    -- Con filtro de antigüedad, primero lo que hace más que no se mueve.
    order by case when p_dias_minimos is not null then st.dias end desc nulls last, f.nombre asc
    limit  p_limit
    offset coalesce(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrados),
    'rows',  coalesce(
               (select jsonb_agg(to_jsonb(pg) order by
                 case when p_dias_minimos is not null then pg.dias_en_stock end desc nulls last, pg.nombre asc) from pagina pg),
               '[]'::jsonb
             )
  );
$$;

grant execute on function sp_listar_productos(text, uuid, boolean, integer, integer, boolean, boolean, integer, boolean) to authenticated;

-- DOWN:
-- drop function if exists sp_listar_productos(text, uuid, boolean, integer, integer, boolean, boolean, integer, boolean);
--
-- create or replace function sp_listar_productos(
--   p_search       text    default null,
--   p_id_categoria uuid    default null,
--   p_solo_activos boolean default false,
--   p_limit        integer default null,
--   p_offset       integer default 0,
--   p_solo_baja    boolean default false
-- ) returns jsonb language sql stable as $$
--   with filtrados as (
--     select p.*
--       from producto p
--      where p.id_tenant = auth_tenant_id()
--        and (not p_solo_activos or p.activo)
--        and (not p_solo_baja or not p.activo)
--        and (p_id_categoria is null or p.id_categoria = p_id_categoria)
--        and (
--          p_search is null
--          or btrim(p_search) = ''
--          or p.nombre ilike '%' || btrim(p_search) || '%'
--          or p.sku    ilike '%' || btrim(p_search) || '%'
--        )
--   ),
--   pagina as (
--     select
--       f.id_producto,
--       f.id_tenant,
--       f.id_categoria,
--       f.sku,
--       f.nombre,
--       f.descripcion,
--       f.stock_minimo,
--       f.peso_gramos,
--       f.activo,
--       f.es_nuevo,
--       f.precio_venta,
--       f.id_regla_margen_aplicada,
--       f.precio_venta_resuelto_at,
--       f.precio_venta_desactualizado,
--       f.created_at,
--       f.updated_at,
--       case when c.id_categoria is not null
--            then jsonb_build_object(
--              'id_categoria', c.id_categoria,
--              'nombre', c.nombre,
--              'lleva_peso', c.lleva_peso
--            )
--       end as categoria,
--       cp.costo as costo_vigente,
--       case when cp.id_costo is not null then coalesce(cp.moneda, 'ARS') end as moneda_vigente,
--       st.disponible as stock_disponible,
--       st.total      as stock_total
--     from filtrados f
--     left join categoria c
--       on c.id_categoria = f.id_categoria
--     left join costo_producto cp
--       on cp.id_producto = f.id_producto
--      and cp.vigente_hasta is null
--     left join lateral (
--       select
--         count(*) filter (where ip.estado_item <> 'baja' and ip.estado_item <> 'devuelto')::integer as total,
--         count(*) filter (where ip.estado_item = 'disponible')::integer as disponible
--       from item_producto ip
--       where ip.id_producto = f.id_producto
--     ) st on true
--     order by f.nombre asc
--     limit  p_limit
--     offset coalesce(p_offset, 0)
--   )
--   select jsonb_build_object(
--     'total', (select count(*) from filtrados),
--     'rows',  coalesce(
--                (select jsonb_agg(to_jsonb(pg) order by pg.nombre asc) from pagina pg),
--                '[]'::jsonb
--              )
--   );
-- $$;
--
-- grant execute on function sp_listar_productos(text, uuid, boolean, integer, integer, boolean) to authenticated;
