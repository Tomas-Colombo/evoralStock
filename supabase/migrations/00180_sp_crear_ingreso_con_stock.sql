-- DOWN: drop function if exists public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet);

-- Crea el borrador de ingreso, inserta todos los detalles (y su costo en
-- `ingreso_detalle_costo` cuando corresponde) y confirma vía
-- `sp_confirmar_ingreso` en una única transacción.
create or replace function public.sp_crear_ingreso_con_stock(
  p_id_proveedor           uuid,
  p_id_producto            uuid,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_observaciones          text default null,
  p_items                  jsonb default '[]',
  p_costo_unitario         numeric default null,
  p_costo_original_usd     numeric default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_ip                     inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_id_ingreso uuid;
  v_id_detalle uuid;
  v_item       jsonb;
  v_talle      text;
  v_cant       integer;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_costo_unitario is not null and not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant
  ) then
    raise exception 'proveedor-not-found' using errcode = '42704';
  end if;

  if not exists (
    select 1 from producto where id_producto = p_id_producto and id_tenant = v_tenant
  ) then
    raise exception 'producto-not-found' using errcode = '42704';
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'items-vacios' using errcode = '22023';
  end if;

  insert into ingreso_mercaderia(
    id_tenant, id_proveedor, tipo_ingreso, observaciones, id_usuario_alta
  )
  values (
    v_tenant, p_id_proveedor, coalesce(p_tipo_ingreso, 'compra'), p_observaciones, v_actor
  )
  returning id_ingreso into v_id_ingreso;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_talle := nullif(trim(v_item->>'talle'), '');
    v_cant  := coalesce((v_item->>'cantidad')::integer, 0);
    if v_cant <= 0 then
      raise exception 'cantidad-invalida' using errcode = '22023';
    end if;

    insert into ingreso_mercaderia_detalle(
      id_tenant, id_ingreso, id_producto, cantidad, talle
    )
    values (
      v_tenant, v_id_ingreso, p_id_producto, v_cant, v_talle
    )
    returning id_detalle into v_id_detalle;

    if p_costo_unitario is not null then
      insert into ingreso_detalle_costo(
        id_detalle, id_tenant, costo_unitario,
        costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
      )
      values (
        v_id_detalle, v_tenant, p_costo_unitario,
        p_costo_original_usd, p_cotizacion_aplicada, p_cotizacion_fecha_valor
      );
    end if;
  end loop;

  return sp_confirmar_ingreso(v_id_ingreso, p_ip);
end;
$$;

revoke all on function public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet) from public, anon;
grant execute on function public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet) to authenticated;
