-- 00178_regla_margen_gana_la_ultima.sql
-- Entre dos reglas de margen del mismo alcance gana la última creada. El campo
-- prioridad no se mostraba en ninguna pantalla y nadie lo usaba: todas las
-- reglas quedaban en 0 y el desempate caía en updated_at, de modo que renombrar
-- o extender una regla vieja la volvía la ganadora. created_at no se mueve.
-- La especificidad no cambia: producto > categoría > proveedor > global, y una
-- regla nueva solo reemplaza a otra del mismo alcance.
-- La columna regla_precio.prioridad queda (sp_create_regla_precio la sigue
-- recibiendo con default 0) pero ya no decide nada.
--
-- DOWN:
-- create or replace function resolver_regla_margen(
--   p_id_producto uuid
-- ) returns regla_precio language sql stable as $$
--   with p as (
--     select pr.id_producto, pr.id_categoria, pr.id_tenant,
--            (select id_proveedor
--               from ingreso_mercaderia im
--               join item_producto ip on ip.id_ingreso = im.id_ingreso
--              where ip.id_producto = pr.id_producto
--              order by im.fecha desc
--              limit 1) as id_proveedor
--       from producto pr
--      where pr.id_producto = p_id_producto
--   )
--   select r.*
--     from regla_precio r, p
--    where r.id_tenant = auth_tenant_id()
--      and r.tipo_regla = 'margen'
--      and r.fecha_baja is null
--      and (r.fecha_inicio is null or r.fecha_inicio <= now())
--      and (r.fecha_hasta  is null or r.fecha_hasta  >= now())
--      and (
--        (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
--        or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
--        or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
--        or (r.alcance = 'global')
--      )
--    order by
--      case r.alcance
--        when 'producto' then 4
--        when 'categoria' then 3
--        when 'proveedor' then 2
--        when 'global' then 1
--      end desc,
--      r.prioridad desc,
--      r.updated_at desc
--    limit 1;
-- $$;

create or replace function resolver_regla_margen(
  p_id_producto uuid
) returns regla_precio language sql stable as $$
  with p as (
    select pr.id_producto, pr.id_categoria, pr.id_tenant,
           (select id_proveedor
              from ingreso_mercaderia im
              join item_producto ip on ip.id_ingreso = im.id_ingreso
             where ip.id_producto = pr.id_producto
             order by im.fecha desc
             limit 1) as id_proveedor
      from producto pr
     where pr.id_producto = p_id_producto
  )
  select r.*
    from regla_precio r, p
   where r.id_tenant = auth_tenant_id()
     and r.tipo_regla = 'margen'
     and r.fecha_baja is null
     and (r.fecha_inicio is null or r.fecha_inicio <= now())
     and (r.fecha_hasta  is null or r.fecha_hasta  >= now())
     and (
       (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
       or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
       or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
       or (r.alcance = 'global')
     )
   order by
     case r.alcance
       when 'producto' then 4
       when 'categoria' then 3
       when 'proveedor' then 2
       when 'global' then 1
     end desc,
     r.created_at desc,
     r.id_regla desc
   limit 1;
$$;
