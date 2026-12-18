-- 00182_cancelar_ingreso_confirmado.sql
-- UP: Arregla sp_cancelar_ingreso para permitir cancelar ingresos confirmados sin
--     unidades movidas: borra primero item_producto (capturando foreign_key_violation
--     como ingreso-con-items-movidos), luego la cabecera ingreso_mercaderia (cascada a
--     líneas, costos y correcciones, sin disparar ingreso-confirmado) y por último los
--     productos huérfanos creados en ese ingreso.
-- DOWN:
-- create or replace function sp_cancelar_ingreso(
--   p_id_ingreso uuid,
--   p_motivo     text default null,
--   p_ip         inet default null
-- ) returns jsonb language plpgsql as $$
-- declare
--   v_tenant     uuid := auth_tenant_id();
--   v_actor      uuid := auth.uid();
--   v_confirmado boolean;
--   v_cancelado  timestamptz;
--   v_movidos    integer;
--   v_items      integer := 0;
--   v_prods      integer := 0;
--   v_prod_ids   uuid[];
-- begin
--   if not (
--     (select auth_tiene_permiso('inventario', 'eliminar'))
--     or (select auth_tiene_permiso('inventario', 'crear'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   select confirmado, cancelado_at into v_confirmado, v_cancelado
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--    for update;
--   if v_confirmado is null then
--     raise exception 'ingreso-not-found' using errcode = '42704';
--   end if;
--   if v_cancelado is not null then
--     raise exception 'ingreso-ya-cancelado' using errcode = '22023';
--   end if;
--
--   if v_confirmado then
--     select count(*) into v_movidos
--       from item_producto
--      where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--        and estado_item <> 'disponible';
--     if v_movidos > 0 then
--       raise exception 'ingreso-con-items-movidos: %', v_movidos using errcode = '22023';
--     end if;
--   end if;
--
--   select array_agg(distinct id_producto) into v_prod_ids
--     from ingreso_mercaderia_detalle
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
--
--   delete from item_producto
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
--   get diagnostics v_items = row_count;
--
--   delete from ingreso_mercaderia_detalle
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
--
--   if v_prod_ids is not null then
--     delete from producto p
--      where p.id_tenant = v_tenant
--        and p.es_nuevo
--        and p.id_producto = any(v_prod_ids)
--        and not exists (select 1 from item_producto i where i.id_producto = p.id_producto)
--        and not exists (
--          select 1 from ingreso_mercaderia_detalle d where d.id_producto = p.id_producto
--        );
--     get diagnostics v_prods = row_count;
--   end if;
--
--   delete from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text,
--           case when v_confirmado then 'cancelar' else 'cancelar-borrador' end,
--           jsonb_build_object(
--             'items_eliminados', v_items,
--             'productos_eliminados', v_prods,
--             'motivo', p_motivo
--           ), p_ip);
--
--   return jsonb_build_object(
--     'modo', case when v_confirmado then 'confirmado' else 'borrador' end,
--     'items_baja', v_items,
--     'productos_eliminados', v_prods
--   );
-- end $$;

create or replace function sp_cancelar_ingreso(
  p_id_ingreso uuid,
  p_motivo     text default null,
  p_ip         inet default null
) returns jsonb language plpgsql as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_confirmado boolean;
  v_cancelado  timestamptz;
  v_movidos    integer;
  v_items      integer := 0;
  v_prods      integer := 0;
  v_prod_ids   uuid[];
begin
  if not (
    (select auth_tiene_permiso('inventario', 'eliminar'))
    or (select auth_tiene_permiso('inventario', 'crear'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select confirmado, cancelado_at into v_confirmado, v_cancelado
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;
  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;
  if v_cancelado is not null then
    raise exception 'ingreso-ya-cancelado' using errcode = '22023';
  end if;

  -- Confirmado: solo si TODOS los ítems siguen 'disponible'. Si alguno se
  -- movió, no se puede revertir sin deshacer esa operación primero.
  if v_confirmado then
    select count(*) into v_movidos
      from item_producto
     where id_ingreso = p_id_ingreso and id_tenant = v_tenant
       and estado_item <> 'disponible';
    if v_movidos > 0 then
      raise exception 'ingreso-con-items-movidos: %', v_movidos using errcode = '22023';
    end if;
  end if;

  -- Productos tocados por este ingreso (para evaluar el borrado de los creados acá).
  select array_agg(distinct id_producto) into v_prod_ids
    from ingreso_mercaderia_detalle
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  -- 1) Borrar los ítems generados por este ingreso (el stock agregado).
  --    movimiento_item cascada por FK. Si algún ítem tuvo venta/reserva anulada
  --    (FK viva en otro módulo no visible por RLS), capturar foreign_key_violation.
  begin
    delete from item_producto
     where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
    get diagnostics v_items = row_count;
  exception
    when foreign_key_violation then
      raise exception 'ingreso-con-items-movidos' using errcode = '22023';
  end;

  -- 2) Borrar la cabecera: cascada a ingreso_mercaderia_detalle, ingreso_detalle_costo
  --    e ingreso_detalle_costo_correccion (con la cabecera ausente el trigger deja pasar).
  delete from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  -- 3) Borrar los productos creados en este ingreso (es_nuevo) que quedaron
  --    huérfanos: sin ítems y sin otro detalle de ingreso. Los preexistentes
  --    se conservan. costo_producto / precios cascadean.
  if v_prod_ids is not null then
    delete from producto p
     where p.id_tenant = v_tenant
       and p.es_nuevo
       and p.id_producto = any(v_prod_ids)
       and not exists (select 1 from item_producto i where i.id_producto = p.id_producto)
       and not exists (
         select 1 from ingreso_mercaderia_detalle d where d.id_producto = p.id_producto
       );
    get diagnostics v_prods = row_count;
  end if;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text,
          case when v_confirmado then 'cancelar' else 'cancelar-borrador' end,
          jsonb_build_object(
            'items_eliminados', v_items,
            'productos_eliminados', v_prods,
            'motivo', p_motivo
          ), p_ip);

  return jsonb_build_object(
    'modo', case when v_confirmado then 'confirmado' else 'borrador' end,
    'items_baja', v_items,
    'productos_eliminados', v_prods
  );
end $$;
