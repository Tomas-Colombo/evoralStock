-- REQ-PRE-01 (Slice 1): Una sola fuente para el cálculo del precio de margen.
-- Redondea fn_calcular_precio_con_margen a 2 decimales, introduce
-- interno.fn_precios_proyectados e interno.fn_aplicar_precios, y migra
-- las seis funciones consumidoras sin cambiar firmas ni columnas.

-- DOWN:
-- drop function if exists interno.fn_aplicar_precios(uuid, uuid[], inet);
-- drop function if exists interno.fn_precios_proyectados(uuid, uuid[]);
-- create or replace function fn_calcular_precio_con_margen(
--   p_costo      numeric,
--   p_tipo_valor tipo_valor_regla,
--   p_valor      numeric
-- ) returns numeric
-- language sql
-- immutable
-- set search_path = public, pg_temp
-- as $$
--   select case
--     when p_tipo_valor = 'porcentaje' then p_costo * (1 + p_valor)
--     else p_costo + p_valor
--   end;
-- $$;
-- create or replace function sp_control_de_precios()
-- returns table (
--   id_producto                 uuid,
--   id_categoria                uuid,
--   nombre                      text,
--   sku                         text,
--   categoria_nombre            text,
--   costo_vigente               numeric,
--   precio_venta                numeric,
--   precio_venta_resuelto_at    timestamptz,
--   precio_venta_desactualizado boolean,
--   regla_margen_nombre         text,
--   id_regla_margen_resuelta    uuid,
--   precio_proyectado           numeric,
--   diferencia_pct              numeric
-- ) language sql stable security invoker as $$
--   with base as (
--     select
--       p.id_producto,
--       p.id_categoria,
--       p.nombre,
--       p.sku,
--       c.nombre as categoria_nombre,
--       cp.costo as costo_vigente,
--       p.precio_venta,
--       p.precio_venta_resuelto_at,
--       p.precio_venta_desactualizado,
--       ra.nombre as regla_margen_nombre,
--       r.id_regla as id_regla_margen_resuelta,
--       case
--         when cp.costo is null then null
--         when r.valor is null then round(cp.costo, 2)
--         when r.tipo_valor = 'porcentaje' then round(cp.costo * (1 + r.valor), 2)
--         else round(cp.costo + r.valor, 2)
--       end as precio_proyectado
--     from producto p
--     left join categoria c
--       on c.id_categoria = p.id_categoria
--     left join costo_producto cp
--       on cp.id_producto = p.id_producto
--      and cp.vigente_hasta is null
--     left join regla_precio ra
--       on ra.id_regla = p.id_regla_margen_aplicada
--     left join lateral resolver_regla_margen(p.id_producto) r on true
--     where p.id_tenant = auth_tenant_id()
--       and p.activo
--       and (select auth_tiene_permiso('precios', 'ver'))
--   )
--   select
--     b.id_producto,
--     b.id_categoria,
--     b.nombre,
--     b.sku,
--     b.categoria_nombre,
--     b.costo_vigente,
--     b.precio_venta,
--     b.precio_venta_resuelto_at,
--     b.precio_venta_desactualizado,
--     b.regla_margen_nombre,
--     b.id_regla_margen_resuelta,
--     b.precio_proyectado,
--     case
--       when b.precio_venta is not null
--        and b.precio_venta > 0
--        and b.precio_proyectado is not null
--       then round(((b.precio_proyectado - b.precio_venta) / b.precio_venta) * 100, 2)
--       else null
--     end as diferencia_pct
--   from base b
--   order by b.nombre asc;
-- $$;
-- create or replace function sp_impacto_regla_margen(
--   p_id_regla uuid
-- )
-- returns table (
--   id_categoria     uuid,
--   categoria_nombre text,
--   productos        integer,
--   cambian          integer,
--   suben            integer,
--   bajan            integer,
--   sin_costo        integer
-- )
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_tenant           uuid := auth_tenant_id();
--   v_regla            regla_precio;
--   v_puede_ver_costos boolean;
-- begin
--   if not (select auth_tiene_permiso('precios', 'ver_margenes')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   select * into v_regla
--     from regla_precio
--    where id_regla = p_id_regla and id_tenant = v_tenant;
--   if v_regla.id_regla is null then
--     raise exception 'regla-not-found' using errcode = '42704';
--   end if;
--   if v_regla.tipo_regla <> 'margen' then
--     raise exception 'regla-no-es-margen' using errcode = '22023';
--   end if;
--   v_puede_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   return query
--   with productos_afectados as (
--     select
--       p.id_producto,
--       p.id_categoria,
--       coalesce(c.nombre, 'Sin categoría') as cat_nombre,
--       p.precio_venta,
--       cp.costo,
--       case
--         when cp.costo is null then null
--         when v_regla.valor is null then round(cp.costo, 2)
--         when v_regla.tipo_valor = 'porcentaje' then round(cp.costo * (1 + v_regla.valor), 2)
--         else round(cp.costo + v_regla.valor, 2)
--       end as precio_proyectado
--     from producto p
--     left join categoria c
--       on c.id_categoria = p.id_categoria
--     left join costo_producto cp
--       on cp.id_producto = p.id_producto
--      and cp.vigente_hasta is null
--     cross join lateral resolver_regla_margen(p.id_producto) r
--     where p.id_tenant = v_tenant
--       and p.activo
--       and r.id_regla = p_id_regla
--   )
--   select
--     pa.id_categoria,
--     pa.cat_nombre as categoria_nombre,
--     count(*)::integer as productos,
--     case
--       when v_puede_ver_costos then
--         count(*) filter (
--           where pa.costo is not null
--             and pa.precio_venta is distinct from pa.precio_proyectado
--         )::integer
--       else null::integer
--     end as cambian,
--     case
--       when v_puede_ver_costos then
--         count(*) filter (
--           where pa.costo is not null
--             and pa.precio_venta is not null
--             and pa.precio_proyectado > pa.precio_venta
--         )::integer
--       else null::integer
--     end as suben,
--     case
--       when v_puede_ver_costos then
--         count(*) filter (
--           where pa.costo is not null
--             and pa.precio_venta is not null
--             and pa.precio_proyectado < pa.precio_venta
--         )::integer
--       else null::integer
--     end as bajan,
--     case
--       when v_puede_ver_costos then
--         count(*) filter (where pa.costo is null)::integer
--       else null::integer
--     end as sin_costo
--   from productos_afectados pa
--   group by pa.id_categoria, pa.cat_nombre
--   order by pa.cat_nombre asc;
-- end;
-- $$;
-- create or replace function sp_aplicar_regla_margen(
--   p_id_regla uuid
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_regla  regla_precio;
--   v_prod   record;
--   v_count  integer := 0;
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'editar'))
--     and (select auth_tiene_permiso('inventario', 'ver_costos'))
--     and (select auth_tiene_permiso('precios', 'ver_margenes'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   select * into v_regla
--     from regla_precio
--    where id_regla = p_id_regla and id_tenant = v_tenant;
--   if v_regla.id_regla is null then
--     raise exception 'regla-not-found' using errcode = '42704';
--   end if;
--   if v_regla.tipo_regla <> 'margen' then
--     raise exception 'regla-no-es-margen' using errcode = '22023';
--   end if;
--   for v_prod in
--     select p.id_producto
--       from producto p
--       join costo_producto cp
--         on cp.id_producto = p.id_producto
--        and cp.vigente_hasta is null
--       cross join lateral resolver_regla_margen(p.id_producto) r
--       cross join lateral (
--         select case
--           when cp.costo is null then null
--           when v_regla.valor is null then round(cp.costo, 2)
--           when v_regla.tipo_valor = 'porcentaje' then round(cp.costo * (1 + v_regla.valor), 2)
--           else round(cp.costo + v_regla.valor, 2)
--         end as precio_proyectado
--       ) proj
--      where p.id_tenant = v_tenant
--        and p.activo
--        and r.id_regla = p_id_regla
--        and (
--          p.precio_venta is distinct from proj.precio_proyectado
--          or p.precio_venta_desactualizado = true
--        )
--      order by p.nombre asc, p.id_producto asc
--   loop
--     perform sp_recalcular_precio_venta(v_prod.id_producto);
--     v_count := v_count + 1;
--   end loop;
--   return v_count;
-- end;
-- $$;
-- create or replace function sp_recalcular_precio_venta(
--   p_id_producto uuid,
--   p_ip inet default null
-- ) returns numeric language plpgsql as $$
-- declare
--   v_tenant       uuid := auth_tenant_id();
--   v_actor        uuid := auth.uid();
--   v_costo        numeric;
--   v_regla        regla_precio;
--   v_precio_ant   numeric;
--   v_precio_nuevo numeric;
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'editar'))
--     and (select auth_tiene_permiso('inventario', 'ver_costos'))
--     and (select auth_tiene_permiso('precios', 'ver_margenes'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   select costo into v_costo
--     from costo_producto
--    where id_producto = p_id_producto and vigente_hasta is null;
--   if v_costo is null then
--     update producto
--        set precio_venta = null,
--            id_regla_margen_aplicada = null,
--            precio_venta_resuelto_at = now(),
--            precio_venta_desactualizado = true
--      where id_producto = p_id_producto and id_tenant = v_tenant;
--     return null;
--   end if;
--   select * into v_regla from resolver_regla_margen(p_id_producto);
--   select precio_venta into v_precio_ant
--     from producto where id_producto = p_id_producto;
--   if v_regla.id_regla is null then
--     v_precio_nuevo := v_costo;
--   else
--     v_precio_nuevo := fn_calcular_precio_con_margen(v_costo, v_regla.tipo_valor, v_regla.valor);
--   end if;
--   update producto
--      set precio_venta = v_precio_nuevo,
--          id_regla_margen_aplicada = v_regla.id_regla,
--          precio_venta_resuelto_at = now(),
--          precio_venta_desactualizado = false
--    where id_producto = p_id_producto and id_tenant = v_tenant;
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'producto', p_id_producto::text, 'recalcular_precio',
--           jsonb_build_object(
--             'precio_anterior', v_precio_ant,
--             'precio_nuevo', v_precio_nuevo,
--             'costo', v_costo,
--             'id_regla_margen', v_regla.id_regla,
--             'tipo_valor', v_regla.tipo_valor,
--             'valor', v_regla.valor
--           ),
--           p_ip);
--   return v_precio_nuevo;
-- end $$;
-- create or replace function sp_recalcular_precios_batch(
--   p_ids uuid[],
--   p_ip  inet default null
-- ) returns table (
--   id_producto uuid,
--   precio      numeric
-- ) language plpgsql as $$
-- declare
--   v_id uuid;
-- begin
--   if not (select auth_tiene_permiso('precios', 'editar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if auth_tenant_id() is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   foreach v_id in array coalesce(p_ids, '{}'::uuid[]) loop
--     begin
--       id_producto := v_id;
--       precio := sp_recalcular_precio_venta(v_id, p_ip);
--     exception when others then
--       id_producto := v_id;
--       precio := null;
--     end;
--     return next;
--   end loop;
-- end $$;
-- create or replace function interno.fn_refrescar_marca_precio(
--   p_tenant uuid,
--   p_ids    uuid[]
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_puede_comparar boolean;
--   v_marcados       integer := 0;
-- begin
--   if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
--     return 0;
--   end if;
--   v_puede_comparar :=
--     (select auth_tiene_permiso('inventario', 'ver_costos'))
--     and (select auth_tiene_permiso('precios', 'ver_margenes'));
--   if not v_puede_comparar then
--     update producto p
--        set precio_venta_desactualizado = true
--      where p.id_tenant = p_tenant
--        and p.id_producto = any(p_ids)
--        and p.activo = true;
--     get diagnostics v_marcados = row_count;
--     return v_marcados;
--   end if;
--   with calc as (
--     select p.id_producto,
--            (p.precio_venta is distinct from (
--              case
--                when r.id_regla is null then round(cp.costo, 2)
--                else round(fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor), 2)
--              end
--            )) as nueva_marca
--       from producto p
--       join costo_producto cp
--         on cp.id_producto = p.id_producto
--        and cp.id_tenant = p_tenant
--        and cp.vigente_hasta is null
--       left join lateral resolver_regla_margen(p.id_producto) r on true
--      where p.id_tenant = p_tenant
--        and p.id_producto = any(p_ids)
--        and p.activo = true
--   ),
--   upd as (
--     update producto p
--        set precio_venta_desactualizado = calc.nueva_marca
--       from calc
--      where p.id_producto = calc.id_producto
--        and p.precio_venta_desactualizado is distinct from calc.nueva_marca
--     returning calc.nueva_marca
--   )
--   select count(*) filter (where nueva_marca = true)
--     into v_marcados
--     from upd;
--   return coalesce(v_marcados, 0);
-- end;
-- $$;

create or replace function fn_calcular_precio_con_margen(
  p_costo      numeric,
  p_tipo_valor tipo_valor_regla,
  p_valor      numeric
) returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_costo is null then null
    when p_tipo_valor = 'porcentaje' then round(p_costo * (1 + p_valor), 2)
    else round(p_costo + p_valor, 2)
  end;
$$;

revoke all on function fn_calcular_precio_con_margen(numeric, tipo_valor_regla, numeric) from public, anon;
grant execute on function fn_calcular_precio_con_margen(numeric, tipo_valor_regla, numeric) to authenticated;

create or replace function interno.fn_precios_proyectados(
  p_tenant uuid,
  p_ids    uuid[]
) returns table (
  id_producto              uuid,
  costo_vigente            numeric,
  id_regla_margen_resuelta uuid,
  regla_tipo_valor         tipo_valor_regla,
  regla_valor              numeric,
  proyectado               numeric,
  estado                   text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_ver_costos     boolean := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_ver_margenes   boolean := (select auth_tiene_permiso('precios', 'ver_margenes'));
  v_puede_comparar boolean := v_ver_costos and v_ver_margenes;
begin
  if p_tenant is null or p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with ids as (
    select distinct u.id
      from unnest(p_ids) as u(id)
  )
  select
    p.id_producto,
    case when v_ver_costos then cp.costo else null::numeric end as costo_vigente,
    case when v_ver_margenes then r.id_regla else null::uuid end as id_regla_margen_resuelta,
    case when v_ver_margenes then r.tipo_valor else null::tipo_valor_regla end as regla_tipo_valor,
    case when v_ver_margenes then r.valor else null::numeric end as regla_valor,
    case
      when not v_puede_comparar then null::numeric
      when cp.costo is null then null::numeric
      when r.id_regla is null then round(cp.costo, 2)
      else fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor)
    end as proyectado,
    case
      when not v_puede_comparar then 'sin-permiso'
      when cp.costo is null then 'sin-costo'
      when r.id_regla is null then 'sin-regla'
      else 'calculado'
    end as estado
  from ids
  join producto p
    on p.id_producto = ids.id
   and p.id_tenant = p_tenant
  left join costo_producto cp
    on v_ver_costos
   and cp.id_producto = p.id_producto
   and cp.id_tenant = p_tenant
   and cp.vigente_hasta is null
  left join lateral resolver_regla_margen(p.id_producto) r
    on v_ver_margenes;
end;
$$;

revoke all on function interno.fn_precios_proyectados(uuid, uuid[]) from public, anon;
grant execute on function interno.fn_precios_proyectados(uuid, uuid[]) to authenticated;

create or replace function interno.fn_aplicar_precios(
  p_tenant uuid,
  p_ids    uuid[],
  p_ip     inet default null
) returns table (
  id_producto uuid,
  precio      numeric
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_ids   uuid[];
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id);

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  perform 1
    from costo_producto cp
   where cp.id_tenant = p_tenant
     and cp.id_producto = any(v_ids)
     and cp.vigente_hasta is null
   order by cp.id_producto asc
   for update;

  perform 1
    from producto p
   where p.id_tenant = p_tenant
     and p.id_producto = any(v_ids)
   order by p.id_producto asc
   for update;

  return query
  with proj as (
    select
      fp.id_producto,
      fp.costo_vigente,
      fp.id_regla_margen_resuelta,
      fp.regla_tipo_valor,
      fp.regla_valor,
      fp.proyectado,
      fp.estado,
      p.precio_venta as precio_anterior,
      p.id_regla_margen_aplicada as regla_anterior,
      p.precio_venta_desactualizado as marca_anterior,
      case when fp.estado = 'sin-costo' then null::numeric else fp.proyectado end as nuevo_precio,
      case when fp.estado = 'sin-costo' then null::uuid else fp.id_regla_margen_resuelta end as nueva_regla,
      case when fp.estado = 'sin-costo' then true else false end as nueva_marca
    from interno.fn_precios_proyectados(p_tenant, v_ids) fp
    join producto p
      on p.id_producto = fp.id_producto
     and p.id_tenant = p_tenant
  ),
  upd as (
    update producto p
       set precio_venta = proj.nuevo_precio,
           id_regla_margen_aplicada = proj.nueva_regla,
           precio_venta_resuelto_at = now(),
           precio_venta_desactualizado = proj.nueva_marca
      from proj
     where p.id_producto = proj.id_producto
       and p.id_tenant = p_tenant
       and (
         p.precio_venta is distinct from proj.nuevo_precio
         or p.id_regla_margen_aplicada is distinct from proj.nueva_regla
         or p.precio_venta_desactualizado is distinct from proj.nueva_marca
       )
    returning
      p.id_producto,
      proj.precio_anterior,
      proj.nuevo_precio,
      proj.costo_vigente,
      proj.nueva_regla,
      proj.regla_tipo_valor,
      proj.regla_valor,
      proj.estado
  ),
  aud as (
    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    select
      p_tenant,
      v_actor,
      'producto',
      upd.id_producto::text,
      'recalcular_precio',
      jsonb_build_object(
        'precio_anterior', upd.precio_anterior,
        'precio_nuevo', upd.nuevo_precio,
        'costo', upd.costo_vigente,
        'id_regla_margen', upd.nueva_regla,
        'tipo_valor', upd.regla_tipo_valor,
        'valor', upd.regla_valor
      ),
      p_ip
    from upd
    where upd.estado <> 'sin-costo'
  )
  select
    proj.id_producto,
    proj.nuevo_precio as precio
  from proj
  order by proj.id_producto asc;
end;
$$;

revoke all on function interno.fn_aplicar_precios(uuid, uuid[], inet) from public, anon;
grant execute on function interno.fn_aplicar_precios(uuid, uuid[], inet) to authenticated;

create or replace function sp_control_de_precios()
returns table (
  id_producto                 uuid,
  id_categoria                uuid,
  nombre                      text,
  sku                         text,
  categoria_nombre            text,
  costo_vigente               numeric,
  precio_venta                numeric,
  precio_venta_resuelto_at    timestamptz,
  precio_venta_desactualizado boolean,
  regla_margen_nombre         text,
  id_regla_margen_resuelta    uuid,
  precio_proyectado           numeric,
  diferencia_pct              numeric
) language sql stable security invoker set search_path = public, interno, pg_temp as $$
  with activos as (
    select p.id_producto
      from producto p
     where p.id_tenant = auth_tenant_id()
       and p.activo
       and (select auth_tiene_permiso('precios', 'ver'))
  ),
  base as (
    select
      p.id_producto,
      p.id_categoria,
      p.nombre,
      p.sku,
      c.nombre as categoria_nombre,
      fp.costo_vigente,
      p.precio_venta,
      p.precio_venta_resuelto_at,
      p.precio_venta_desactualizado,
      ra.nombre as regla_margen_nombre,
      fp.id_regla_margen_resuelta,
      fp.proyectado as precio_proyectado
    from interno.fn_precios_proyectados(
      auth_tenant_id(),
      array(select id_producto from activos)
    ) fp
    join producto p
      on p.id_producto = fp.id_producto
    left join categoria c
      on c.id_categoria = p.id_categoria
    left join regla_precio ra
      on ra.id_regla = p.id_regla_margen_aplicada
  )
  select
    b.id_producto,
    b.id_categoria,
    b.nombre,
    b.sku,
    b.categoria_nombre,
    b.costo_vigente,
    b.precio_venta,
    b.precio_venta_resuelto_at,
    b.precio_venta_desactualizado,
    b.regla_margen_nombre,
    b.id_regla_margen_resuelta,
    b.precio_proyectado,
    case
      when b.precio_venta is not null
       and b.precio_venta > 0
       and b.precio_proyectado is not null
      then round(((b.precio_proyectado - b.precio_venta) / b.precio_venta) * 100, 2)
      else null
    end as diferencia_pct
  from base b
  order by b.nombre asc;
$$;

create or replace function sp_impacto_regla_margen(
  p_id_regla uuid
)
returns table (
  id_categoria     uuid,
  categoria_nombre text,
  productos        integer,
  cambian          integer,
  suben            integer,
  bajan            integer,
  sin_costo        integer
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant           uuid := auth_tenant_id();
  v_regla            regla_precio;
  v_puede_ver_costos boolean;
begin
  if not (select auth_tiene_permiso('precios', 'ver_margenes')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select * into v_regla
    from regla_precio
   where id_regla = p_id_regla and id_tenant = v_tenant;

  if v_regla.id_regla is null then
    raise exception 'regla-not-found' using errcode = '42704';
  end if;

  if v_regla.tipo_regla <> 'margen' then
    raise exception 'regla-no-es-margen' using errcode = '22023';
  end if;

  v_puede_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));

  return query
  with productos_afectados as (
    select
      p.id_producto,
      p.id_categoria,
      coalesce(c.nombre, 'Sin categoría') as cat_nombre,
      p.precio_venta,
      fp.proyectado as precio_proyectado,
      fp.estado
    from interno.fn_precios_proyectados(
      v_tenant,
      array(select id_producto from producto where id_tenant = v_tenant and activo)
    ) fp
    join producto p
      on p.id_producto = fp.id_producto
    left join categoria c
      on c.id_categoria = p.id_categoria
    where fp.id_regla_margen_resuelta = p_id_regla
  )
  select
    pa.id_categoria,
    pa.cat_nombre as categoria_nombre,
    count(*)::integer as productos,
    case
      when v_puede_ver_costos then
        count(*) filter (
          where pa.estado <> 'sin-costo'
            and pa.precio_venta is distinct from pa.precio_proyectado
        )::integer
      else null::integer
    end as cambian,
    case
      when v_puede_ver_costos then
        count(*) filter (
          where pa.estado <> 'sin-costo'
            and pa.precio_venta is not null
            and pa.precio_proyectado > pa.precio_venta
        )::integer
      else null::integer
    end as suben,
    case
      when v_puede_ver_costos then
        count(*) filter (
          where pa.estado <> 'sin-costo'
            and pa.precio_venta is not null
            and pa.precio_proyectado < pa.precio_venta
        )::integer
      else null::integer
    end as bajan,
    case
      when v_puede_ver_costos then
        count(*) filter (where pa.estado = 'sin-costo')::integer
      else null::integer
    end as sin_costo
  from productos_afectados pa
  group by pa.id_categoria, pa.cat_nombre
  order by pa.cat_nombre asc;
end;
$$;

create or replace function sp_aplicar_regla_margen(
  p_id_regla uuid
) returns integer
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_regla  regla_precio;
  v_ids    uuid[];
  v_count  integer := 0;
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select * into v_regla
    from regla_precio
   where id_regla = p_id_regla and id_tenant = v_tenant;

  if v_regla.id_regla is null then
    raise exception 'regla-not-found' using errcode = '42704';
  end if;

  if v_regla.tipo_regla <> 'margen' then
    raise exception 'regla-no-es-margen' using errcode = '22023';
  end if;

  select coalesce(array_agg(fp.id_producto order by fp.id_producto), '{}'::uuid[])
    into v_ids
    from interno.fn_precios_proyectados(
      v_tenant,
      array(select id_producto from producto where id_tenant = v_tenant and activo)
    ) fp
    join producto p
      on p.id_producto = fp.id_producto
   where fp.id_regla_margen_resuelta = p_id_regla
     and fp.estado <> 'sin-costo'
     and (
       p.precio_venta is distinct from fp.proyectado
       or p.precio_venta_desactualizado = true
     );

  select count(*)::integer
    into v_count
    from interno.fn_aplicar_precios(v_tenant, v_ids, null);

  return coalesce(v_count, 0);
end;
$$;

create or replace function sp_recalcular_precio_venta(
  p_id_producto uuid,
  p_ip          inet default null
) returns numeric
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant       uuid := auth_tenant_id();
  v_precio_nuevo numeric;
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select ap.precio
    into v_precio_nuevo
    from interno.fn_aplicar_precios(v_tenant, array[p_id_producto], p_ip) ap;

  return v_precio_nuevo;
end;
$$;

create or replace function sp_recalcular_precios_batch(
  p_ids uuid[],
  p_ip  inet default null
) returns table (
  id_producto uuid,
  precio      numeric
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_ids    uuid[];
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id);

  return query
  with ids as (
    select u.id as id_producto
      from unnest(v_ids) as u(id)
  )
  select
    ids.id_producto,
    ap.precio
  from ids
  left join interno.fn_aplicar_precios(v_tenant, v_ids, p_ip) ap
    on ap.id_producto = ids.id_producto;
end;
$$;

create or replace function interno.fn_refrescar_marca_precio(
  p_tenant uuid,
  p_ids    uuid[]
) returns integer
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_marcados integer := 0;
  v_activos  uuid[];
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  select coalesce(array_agg(p.id_producto), '{}'::uuid[])
    into v_activos
    from producto p
   where p.id_tenant = p_tenant
     and p.id_producto = any(p_ids)
     and p.activo = true;

  if coalesce(array_length(v_activos, 1), 0) = 0 then
    return 0;
  end if;

  with calc as (
    select
      fp.id_producto,
      case
        when fp.estado = 'sin-permiso' then true
        when fp.estado = 'sin-costo' then p.precio_venta_desactualizado
        else p.precio_venta is distinct from fp.proyectado
      end as nueva_marca
    from interno.fn_precios_proyectados(p_tenant, v_activos) fp
    join producto p
      on p.id_producto = fp.id_producto
     and p.id_tenant = p_tenant
  ),
  upd as (
    update producto p
       set precio_venta_desactualizado = calc.nueva_marca
      from calc
     where p.id_producto = calc.id_producto
       and p.precio_venta_desactualizado is distinct from calc.nueva_marca
    returning calc.nueva_marca
  )
  select count(*) filter (where nueva_marca = true)
    into v_marcados
    from upd;

  return coalesce(v_marcados, 0);
end;
$$;
