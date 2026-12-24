-- 00194_cuenta_corriente_ingresos.sql
-- UP: Tanda 2 (Ingresos / M2) de cuenta-corriente-proveedores (REQ-CCP-04..06, 10..11; DR-CCP-18):
--   1. sp_crear_ingreso_completo: p_moneda default null, p_condicion, p_plazo_dias; candado DR-CCP-18 al agregar parte.
--   2. sp_crear_ingreso_con_stock: p_moneda, p_condicion, p_plazo_dias; candado DR-CCP-18.
--   3. sp_crear_producto_completo: p_moneda default null, p_condicion, p_plazo_dias; candado previo si entra por ingreso.
--   4. sp_confirmar_ingreso: candado DR-CCP-18 y fn_sellar_cargo_ingreso tras confirmar.
--   5. sp_completar_costo_ingreso: candado DR-CCP-18, soporte USD (cotización y fecha) y fn_sellar_cargo_ingreso.
--   6. sp_corregir_costo_ingreso_producto: candado DR-CCP-18 y fn_sellar_cargo_ingreso al final.
--   7. sp_cancelar_ingreso: candado DR-CCP-18 (el bloqueo por pagos lo hace el trigger BEFORE DELETE).
--
-- DOWN:
--   drop function if exists public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer);
--   drop function if exists public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet, text, text, integer);
--   drop function if exists public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet, text, integer);
--   drop function if exists public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date);
--
--   -- NOTE: Restaurar sp_crear_ingreso_completo (00191_altas_atomicas.sql:19)
--   create or replace function public.sp_crear_ingreso_completo(
--     p_id_proveedor           uuid default null,
--     p_tipo_ingreso           tipo_ingreso default 'compra',
--     p_numero_remito          text default null,
--     p_agregar_a_ingreso      uuid default null,
--     p_observaciones          text default null,
--     p_moneda                 text default 'ARS',
--     p_lineas                 jsonb default '[]'::jsonb,
--     p_cotizacion_aplicada    numeric default null,
--     p_cotizacion_fecha_valor date default null,
--     p_ip                     inet default null
--   ) returns jsonb
--   language plpgsql
--   security invoker
--   set search_path = public, extensions, pg_temp
--   as $$
--   declare
--     v_tenant          uuid := auth_tenant_id();
--     v_actor           uuid := auth.uid();
--     v_id_proveedor    uuid := p_id_proveedor;
--     v_tipo_ingreso    tipo_ingreso := coalesce(p_tipo_ingreso, 'compra');
--     v_numero_remito   text := nullif(trim(p_numero_remito), '');
--     v_numero_parte    smallint := 1;
--     v_observaciones   text := nullif(trim(p_observaciones), '');
--     v_origen          record;
--     v_id_ingreso      uuid;
--     v_items_generados integer;
--     v_constraint      text;
--   begin
--     if not (select auth_tiene_permiso('inventario', 'crear')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--
--     if v_tenant is null then
--       raise exception 'no-tenant' using errcode = '42501';
--     end if;
--
--     if p_agregar_a_ingreso is not null then
--       select id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at
--         into v_origen
--         from ingreso_mercaderia
--        where id_ingreso = p_agregar_a_ingreso
--          and id_tenant = v_tenant
--          for update;
--
--       if not found then
--         raise exception 'ingreso-not-found' using errcode = '42704';
--       end if;
--
--       if not v_origen.confirmado then
--         raise exception 'ingreso-no-confirmado' using errcode = '22023';
--       end if;
--
--       if v_origen.cancelado_at is not null then
--         raise exception 'ingreso-ya-cancelado' using errcode = '22023';
--       end if;
--
--       if v_origen.numero_remito is null or trim(v_origen.numero_remito) = '' then
--         raise exception 'ingreso-sin-remito' using errcode = '22023';
--       end if;
--
--       if v_origen.tipo_ingreso = 'consignacion' and not (
--         fn_modulo_habilitado(v_tenant, 'consignaciones') and
--         fn_modulo_habilitado(v_tenant, 'rendiciones')
--       ) then
--         raise exception 'tipo-ingreso-invalido' using errcode = '42501';
--       end if;
--
--       if v_origen.tipo_ingreso = 'consignacion' and v_origen.id_proveedor is null then
--         raise exception 'proveedor-requerido' using errcode = '22023';
--       end if;
--
--       v_id_proveedor  := v_origen.id_proveedor;
--       v_tipo_ingreso  := v_origen.tipo_ingreso;
--       v_numero_remito := v_origen.numero_remito;
--
--       select coalesce(max(numero_parte), 0) + 1
--         into v_numero_parte
--         from ingreso_mercaderia
--        where id_tenant = v_tenant
--          and numero_remito = v_numero_remito
--          and id_proveedor is not distinct from v_id_proveedor;
--     else
--       if v_tipo_ingreso = 'consignacion' and v_id_proveedor is null then
--         raise exception 'proveedor-requerido' using errcode = '22023';
--       end if;
--
--       if v_id_proveedor is not null and not exists (
--         select 1 from proveedor
--          where id_proveedor = v_id_proveedor and id_tenant = v_tenant
--       ) then
--         raise exception 'proveedor-not-found' using errcode = '42704';
--       end if;
--
--       if v_numero_remito is not null and exists (
--         select 1 from ingreso_mercaderia
--          where id_tenant = v_tenant
--            and numero_remito = v_numero_remito
--            and id_proveedor is not distinct from v_id_proveedor
--       ) then
--         raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
--       end if;
--     end if;
--
--     begin
--       insert into ingreso_mercaderia(
--         id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte, observaciones, id_usuario_alta
--       )
--       values (
--         v_tenant, v_id_proveedor, v_tipo_ingreso, v_numero_remito, v_numero_parte, v_observaciones, v_actor
--       )
--       returning id_ingreso into v_id_ingreso;
--     exception
--       when unique_violation then
--         get stacked diagnostics v_constraint = constraint_name;
--         if v_constraint = 'ingreso_mercaderia_remito_uniq' then
--           if p_agregar_a_ingreso is not null then
--             raise exception 'parte-remito-conflicto' using errcode = '23505';
--           else
--             raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
--           end if;
--         end if;
--         raise;
--     end;
--
--     perform sp_importar_remito(
--       v_id_ingreso,
--       coalesce(p_moneda, 'ARS'),
--       coalesce(p_lineas, '[]'::jsonb),
--       p_ip,
--       p_cotizacion_aplicada,
--       p_cotizacion_fecha_valor
--     );
--
--     v_items_generados := sp_confirmar_ingreso(v_id_ingreso, p_ip);
--
--     return jsonb_build_object(
--       'id_ingreso', v_id_ingreso,
--       'items_generados', v_items_generados
--     );
--   end;
--   $$;
--   revoke all on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet) from public, anon;
--   grant execute on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet) to authenticated;
--
--   -- NOTE: Restaurar sp_crear_ingreso_con_stock (00180_sp_crear_ingreso_con_stock.sql:6)
--   create or replace function public.sp_crear_ingreso_con_stock(
--     p_id_proveedor           uuid,
--     p_id_producto            uuid,
--     p_tipo_ingreso           tipo_ingreso default 'compra',
--     p_observaciones          text default null,
--     p_items                  jsonb default '[]',
--     p_costo_unitario         numeric default null,
--     p_costo_original_usd     numeric default null,
--     p_cotizacion_aplicada    numeric default null,
--     p_cotizacion_fecha_valor date default null,
--     p_ip                     inet default null
--   ) returns integer
--   language plpgsql
--   security invoker
--   set search_path = public, extensions, pg_temp
--   as $$
--   declare
--     v_tenant     uuid := auth_tenant_id();
--     v_actor      uuid := auth.uid();
--     v_id_ingreso uuid;
--     v_id_detalle uuid;
--     v_item       jsonb;
--     v_talle      text;
--     v_cant       integer;
--   begin
--     if not (select auth_tiene_permiso('inventario', 'crear')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--     if v_tenant is null then
--       raise exception 'no-tenant' using errcode = '42501';
--     end if;
--     if p_costo_unitario is not null and not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--     if not exists (select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant) then
--       raise exception 'proveedor-not-found' using errcode = '42704';
--     end if;
--     if not exists (select 1 from producto where id_producto = p_id_producto and id_tenant = v_tenant) then
--       raise exception 'producto-not-found' using errcode = '42704';
--     end if;
--     if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
--       raise exception 'items-vacios' using errcode = '22023';
--     end if;
--     insert into ingreso_mercaderia(id_tenant, id_proveedor, tipo_ingreso, observaciones, id_usuario_alta)
--     values (v_tenant, p_id_proveedor, coalesce(p_tipo_ingreso, 'compra'), p_observaciones, v_actor)
--     returning id_ingreso into v_id_ingreso;
--     for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
--       v_talle := nullif(trim(v_item->>'talle'), '');
--       v_cant  := coalesce((v_item->>'cantidad')::integer, 0);
--       if v_cant <= 0 then
--         raise exception 'cantidad-invalida' using errcode = '22023';
--       end if;
--       insert into ingreso_mercaderia_detalle(id_tenant, id_ingreso, id_producto, cantidad, talle)
--       values (v_tenant, v_id_ingreso, p_id_producto, v_cant, v_talle)
--       returning id_detalle into v_id_detalle;
--       if p_costo_unitario is not null then
--         insert into ingreso_detalle_costo(id_detalle, id_tenant, costo_unitario, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor)
--         values (v_id_detalle, v_tenant, p_costo_unitario, p_costo_original_usd, p_cotizacion_aplicada, p_cotizacion_fecha_valor);
--       end if;
--     end loop;
--     return sp_confirmar_ingreso(v_id_ingreso, p_ip);
--   end;
--   $$;
--   revoke all on function public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet) from public, anon;
--   grant execute on function public.sp_crear_ingreso_con_stock(uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet) to authenticated;
--
--   -- NOTE: Restaurar sp_crear_producto_completo (00191_altas_atomicas.sql:171)
--   create or replace function public.sp_crear_producto_completo(
--     p_id_categoria           uuid,
--     p_nombre                 text,
--     p_sku                    text default null,
--     p_stock_minimo           integer default 0,
--     p_descripcion            text default null,
--     p_peso_gramos            numeric default null,
--     p_costo_inicial          numeric default null,
--     p_moneda                 text default 'ARS',
--     p_costo_original_usd     numeric default null,
--     p_cotizacion_aplicada    numeric default null,
--     p_cotizacion_fecha_valor date default null,
--     p_id_proveedor           uuid default null,
--     p_tipo_ingreso           tipo_ingreso default 'compra',
--     p_stock                  jsonb default '[]'::jsonb,
--     p_ip                     inet default null
--   ) returns jsonb
--   language plpgsql
--   security invoker
--   set search_path = public, extensions, pg_temp
--   as $$
--   declare
--     v_tenant            uuid := auth_tenant_id();
--     v_id_producto       uuid;
--     v_tiene_stock       boolean;
--     v_entra_por_ingreso boolean;
--     v_costo_para_stock  numeric;
--     v_items_creados     integer := 0;
--   begin
--     if not (select auth_tiene_permiso('inventario', 'crear')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--     if v_tenant is null then
--       raise exception 'no-tenant' using errcode = '42501';
--     end if;
--     v_id_producto := sp_create_producto(
--       p_id_categoria, trim(p_nombre), nullif(trim(p_sku), ''), coalesce(p_stock_minimo, 0),
--       nullif(trim(p_descripcion), ''), p_ip, p_peso_gramos
--     );
--     v_tiene_stock := jsonb_array_length(coalesce(p_stock, '[]'::jsonb)) > 0;
--     v_entra_por_ingreso := v_tiene_stock and p_id_proveedor is not null;
--     if not v_entra_por_ingreso and p_costo_inicial is not null and p_costo_inicial > 0 then
--       perform sp_set_costo_producto(
--         v_id_producto, p_costo_inicial, coalesce(p_moneda, 'ARS'), 'costo inicial', p_ip,
--         p_costo_original_usd, p_cotizacion_aplicada, p_cotizacion_fecha_valor
--       );
--     end if;
--     if v_tiene_stock then
--       v_costo_para_stock := case when p_costo_inicial is not null and p_costo_inicial > 0 then p_costo_inicial else null end;
--       if p_id_proveedor is not null then
--         v_items_creados := sp_crear_ingreso_con_stock(
--           p_id_proveedor, v_id_producto, coalesce(p_tipo_ingreso, 'compra'),
--           'Ingreso automático al alta del producto', coalesce(p_stock, '[]'::jsonb),
--           v_costo_para_stock, p_costo_original_usd, p_cotizacion_aplicada, p_cotizacion_fecha_valor, p_ip
--         );
--       else
--         v_items_creados := sp_crear_stock_directo(
--           v_id_producto, v_costo_para_stock, 'compra'::tipo_ingreso, coalesce(p_stock, '[]'::jsonb), p_ip
--         );
--       end if;
--     end if;
--     return jsonb_build_object('id_producto', v_id_producto, 'items_creados', v_items_creados);
--   end;
--   $$;
--   revoke all on function public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet) from public, anon;
--   grant execute on function public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet) to authenticated;
--
--   -- NOTE: Restaurar sp_confirmar_ingreso (00192_producto_baja_no_vendible.sql:857)
--   create or replace function sp_confirmar_ingreso(
--     p_id_ingreso uuid,
--     p_ip         inet default null
--   ) returns integer
--   language plpgsql
--   security invoker
--   set search_path = public, extensions, pg_temp
--   as $$
--   declare
--     v_tenant     uuid := auth_tenant_id();
--     v_actor      uuid := auth.uid();
--     v_confirmado boolean;
--     v_tipo       tipo_ingreso;
--     v_count      integer := 0;
--     v_detalle    record;
--     v_i          integer;
--     v_qr         text;
--     v_new_item   uuid;
--     v_prod       record;
--   begin
--     if not (select auth_tiene_permiso('inventario', 'crear')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--     if v_tenant is null then
--       raise exception 'no-tenant' using errcode = '42501';
--     end if;
--     select confirmado, tipo_ingreso into v_confirmado, v_tipo
--       from ingreso_mercaderia
--      where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--      for update;
--     if v_confirmado is null then
--       raise exception 'ingreso-not-found' using errcode = '42704';
--     end if;
--     if v_confirmado then
--       return 0;
--     end if;
--     for v_detalle in
--       select id_detalle, id_producto, cantidad, talle
--         from ingreso_mercaderia_detalle
--        where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--     loop
--       for v_i in 1 .. v_detalle.cantidad loop
--         v_qr := encode(gen_random_bytes(12), 'hex');
--         insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
--                                   qr_code, estado_item, tipo_ingreso, talle)
--         values (v_tenant, v_detalle.id_producto, p_id_ingreso, v_detalle.id_detalle,
--                 v_qr, 'disponible', v_tipo, v_detalle.talle)
--         returning id_item into v_new_item;
--         insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
--                                     estado_desde, estado_hasta,
--                                     referencia_tipo, referencia_id, id_usuario)
--         values (v_tenant, v_new_item, 'alta', null, 'disponible', 'ingreso', p_id_ingreso, v_actor);
--         v_count := v_count + 1;
--       end loop;
--     end loop;
--     if exists (
--       select 1
--         from ingreso_mercaderia_detalle d
--         join producto p on p.id_producto = d.id_producto
--        where d.id_ingreso = p_id_ingreso
--          and d.id_tenant = v_tenant
--          and p.activo = false
--     ) then
--       raise exception 'producto-dado-de-baja' using errcode = '22023';
--     end if;
--     perform fn_sellar_costo_ingreso(p_id_ingreso);
--     if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--       for v_prod in
--         select id_producto, costo_unitario, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor,
--                case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
--           from (
--             select distinct on (d.id_producto)
--                    d.id_producto, c.costo_unitario, c.costo_original_usd, c.cotizacion_aplicada, c.cotizacion_fecha_valor
--               from ingreso_mercaderia_detalle d
--               join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--              where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--              order by d.id_producto, d.id_detalle
--           ) s
--       loop
--         if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--           perform sp_aplicar_ultimo_costo(
--             v_prod.id_producto, v_prod.costo_unitario, v_prod.moneda,
--             v_prod.costo_original_usd, v_prod.cotizacion_aplicada, v_prod.cotizacion_fecha_valor,
--             'ingreso mercaderia', p_ip, v_tipo <> 'consignacion'
--           );
--         end if;
--       end loop;
--     end if;
--     update ingreso_mercaderia set confirmado = true where id_ingreso = p_id_ingreso;
--     if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--       for v_prod in
--         select distinct on (d.id_producto) d.id_producto, c.costo_unitario
--           from ingreso_mercaderia_detalle d
--           join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--          where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--          order by d.id_producto, d.id_detalle
--       loop
--         if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--           perform fn_sellar_precio_inicial(v_prod.id_producto);
--         end if;
--       end loop;
--     end if;
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'confirmar',
--             jsonb_build_object('items_generados', v_count, 'tipo_ingreso', v_tipo), p_ip);
--     return v_count;
--   end;
--   $$;
--   grant execute on function sp_confirmar_ingreso(uuid, inet) to authenticated;
--
--   -- NOTE: Restaurar sp_completar_costo_ingreso (00157_cpc_ingreso_costo.sql:1431)
--   create or replace function sp_completar_costo_ingreso(
--     p_id_ingreso uuid,
--     p_lineas     jsonb,
--     p_ip         inet default null
--   ) returns integer
--   language plpgsql
--   security invoker
--   set search_path = public, extensions, pg_temp
--   as $$
--   declare
--     v_tenant                   uuid := auth_tenant_id();
--     v_actor                    uuid := auth.uid();
--     v_confirmado               boolean;
--     v_tipo                     tipo_ingreso;
--     v_linea                    jsonb;
--     v_id_detalle               uuid;
--     v_costo                    numeric;
--     v_det                      record;
--     v_items_actualizados       integer := 0;
--     v_total_items_actualizados integer := 0;
--     v_prod                     record;
--   begin
--     if not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--       raise exception 'no-permission' using errcode = '42501';
--     end if;
--     if v_tenant is null then
--       raise exception 'no-tenant' using errcode = '42501';
--     end if;
--     select confirmado, tipo_ingreso into v_confirmado, v_tipo
--       from ingreso_mercaderia
--      where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--      for update;
--     if v_confirmado is null then
--       raise exception 'ingreso-not-found' using errcode = '42704';
--     end if;
--     if not v_confirmado then
--       raise exception 'ingreso-no-confirmado' using errcode = '22023';
--     end if;
--     if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
--       return 0;
--     end if;
--     for v_linea in select * from jsonb_array_elements(p_lineas) loop
--       v_id_detalle := coalesce(v_linea->>'id_detalle', v_linea->>'idDetalle')::uuid;
--       v_costo      := coalesce(v_linea->>'costo_unitario', v_linea->>'costoUnitario')::numeric;
--       if v_id_detalle is null then
--         continue;
--       end if;
--       select id_detalle, id_producto into v_det
--         from ingreso_mercaderia_detalle
--        where id_detalle = v_id_detalle and id_ingreso = p_id_ingreso and id_tenant = v_tenant;
--       if v_det.id_detalle is null then
--         raise exception 'detalle-not-found: %', v_id_detalle using errcode = '42704';
--       end if;
--       if not exists (select 1 from ingreso_detalle_costo where id_detalle = v_det.id_detalle) then
--         if v_costo is null or v_costo <= 0 then
--           raise exception 'costo-invalido' using errcode = '22023';
--         end if;
--         insert into ingreso_detalle_costo(id_detalle, id_tenant, costo_unitario)
--         values (v_det.id_detalle, v_tenant, v_costo);
--         with upserted as (
--           insert into item_costo(id_item, id_tenant, costo_ingreso)
--           select ip.id_item, v_tenant, v_costo
--             from item_producto ip
--            where ip.id_ingreso_detalle = v_det.id_detalle and ip.id_tenant = v_tenant and ip.estado_item <> 'vendido'
--           on conflict (id_item) do update set costo_ingreso = excluded.costo_ingreso, updated_at = now()
--           returning id_item
--         )
--         select count(*) into v_items_actualizados from upserted;
--         v_total_items_actualizados := v_total_items_actualizados + v_items_actualizados;
--       end if;
--     end loop;
--     if exists (
--       select 1
--         from ingreso_mercaderia_detalle d
--         left join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--        where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--        group by d.id_producto
--       having count(distinct c.costo_unitario) > 1
--           or (bool_or(c.costo_unitario is null) and bool_or(c.costo_unitario is not null))
--     ) then
--       raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
--     end if;
--     for v_prod in
--       select id_producto, costo_unitario, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor,
--              case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
--         from (
--           select distinct on (d.id_producto)
--                  d.id_producto, c.costo_unitario, c.costo_original_usd, c.cotizacion_aplicada, c.cotizacion_fecha_valor
--             from ingreso_mercaderia_detalle d
--             join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--            where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--              and d.id_detalle in (select coalesce(l->>'id_detalle', l->>'idDetalle')::uuid from jsonb_array_elements(p_lineas) l)
--            order by d.id_producto, d.id_detalle
--         ) s
--     loop
--       if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--         perform sp_aplicar_ultimo_costo(
--           v_prod.id_producto, v_prod.costo_unitario, v_prod.moneda,
--           v_prod.costo_original_usd, v_prod.cotizacion_aplicada, v_prod.cotizacion_fecha_valor,
--           'completar costo ingreso', p_ip, v_tipo <> 'consignacion'
--         );
--       end if;
--     end loop;
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'completar_costo',
--             jsonb_build_object('items_actualizados', v_total_items_actualizados, 'lineas_enviadas', jsonb_array_length(p_lineas)), p_ip);
--     return v_total_items_actualizados;
--   end;
--   $$;
--   grant execute on function sp_completar_costo_ingreso(uuid, jsonb, inet) to authenticated;
--
--   -- NOTE: Restaurar sp_corregir_costo_ingreso_producto (00181_correccion_costo_ingreso.sql:129)
--   -- NOTE: Restaurar sp_cancelar_ingreso (00182_cancelar_ingreso_confirmado.sql:97)

-- =====================================================================
-- 1. sp_crear_ingreso_completo
-- =====================================================================

drop function if exists public.sp_crear_ingreso_completo(
  uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet
);

create or replace function public.sp_crear_ingreso_completo(
  p_id_proveedor           uuid default null,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_numero_remito          text default null,
  p_agregar_a_ingreso      uuid default null,
  p_observaciones          text default null,
  p_moneda                 text default null,
  p_lineas                 jsonb default '[]'::jsonb,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_ip                     inet default null,
  p_condicion              text default null,
  p_plazo_dias             integer default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant          uuid := auth_tenant_id();
  v_actor           uuid := auth.uid();
  v_id_proveedor    uuid := p_id_proveedor;
  v_tipo_ingreso    tipo_ingreso := coalesce(p_tipo_ingreso, 'compra');
  v_numero_remito   text := nullif(trim(p_numero_remito), '');
  v_numero_parte    smallint := 1;
  v_observaciones   text := nullif(trim(p_observaciones), '');
  v_origen_prov     uuid;
  v_origen          record;
  v_id_ingreso      uuid;
  v_items_generados integer;
  v_constraint      text;
  v_cta_cte_hab     boolean;
  v_condicion       text := 'contado';
  v_moneda          text := 'ARS';
  v_venc            date := null;
  v_hab             record;
  v_hab_cond        text;
  v_hab_plazo       integer;
  v_hab_moneda      text;
  v_zona            text;
  v_tiene_costo     boolean := false;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_condicion is not null and p_condicion not in ('contado', 'cuenta_corriente') then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  if p_condicion = 'contado' and p_plazo_dias is not null then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  v_cta_cte_hab := fn_modulo_habilitado(v_tenant, 'cuenta_corriente');

  select exists (
    select 1
      from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) l
     where nullif(trim(l->>'costoUnitario'), '') is not null
  ) into v_tiene_costo;

  if p_agregar_a_ingreso is not null then
    -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
    select id_proveedor
      into v_origen_prov
      from ingreso_mercaderia
     where id_ingreso = p_agregar_a_ingreso
       and id_tenant = v_tenant;

    if not found then
      raise exception 'ingreso-not-found' using errcode = '42704';
    end if;

    if v_origen_prov is not null then
      perform interno.fn_bloquear_cuenta_proveedor(v_origen_prov);
    end if;

    select id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at,
           condicion_pago, moneda, fecha_vencimiento
      into v_origen
      from ingreso_mercaderia
     where id_ingreso = p_agregar_a_ingreso
       and id_tenant = v_tenant
       for update;

    if not found then
      raise exception 'ingreso-not-found' using errcode = '42704';
    end if;

    if not v_origen.confirmado then
      raise exception 'ingreso-no-confirmado' using errcode = '22023';
    end if;

    if v_origen.cancelado_at is not null then
      raise exception 'ingreso-ya-cancelado' using errcode = '22023';
    end if;

    if v_origen.numero_remito is null or trim(v_origen.numero_remito) = '' then
      raise exception 'ingreso-sin-remito' using errcode = '22023';
    end if;

    if v_origen.tipo_ingreso = 'consignacion' and not (
      fn_modulo_habilitado(v_tenant, 'consignaciones') and
      fn_modulo_habilitado(v_tenant, 'rendiciones')
    ) then
      raise exception 'tipo-ingreso-invalido' using errcode = '42501';
    end if;

    -- Puede haber consignaciones viejas sin proveedor: no se les suman partes.
    if v_origen.tipo_ingreso = 'consignacion' and v_origen.id_proveedor is null then
      raise exception 'proveedor-requerido' using errcode = '22023';
    end if;

    -- Proveedor, tipo y remito salen del ingreso de origen, nunca del input.
    v_id_proveedor  := v_origen.id_proveedor;
    v_tipo_ingreso  := v_origen.tipo_ingreso;
    v_numero_remito := v_origen.numero_remito;

    if not v_cta_cte_hab then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'module-disabled' using errcode = 'P0001';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    else
      v_condicion := v_origen.condicion_pago;
      v_venc      := v_origen.fecha_vencimiento;
      if v_origen.moneda is not null then
        if v_tiene_costo then
          if p_moneda is null then
            if v_origen.moneda <> 'ARS' then
              raise exception 'moneda-requerida' using errcode = '22023';
            end if;
          elsif p_moneda <> v_origen.moneda then
            raise exception 'moneda-ingreso-distinta' using errcode = '22023';
          end if;
        end if;
        v_moneda := v_origen.moneda;
      else
        v_moneda := coalesce(p_moneda, 'ARS');
      end if;
    end if;

    -- Calculada DESPUÉS del lock sobre el origen e incluyendo cancelados
    -- porque ingreso_mercaderia_remito_uniq también los incluye.
    select coalesce(max(numero_parte), 0) + 1
      into v_numero_parte
      from ingreso_mercaderia
     where id_tenant = v_tenant
       and numero_remito = v_numero_remito
       and id_proveedor is not distinct from v_id_proveedor;
  else
    if v_tipo_ingreso = 'consignacion' and v_id_proveedor is null then
      raise exception 'proveedor-requerido' using errcode = '22023';
    end if;

    if v_id_proveedor is not null and not exists (
      select 1 from proveedor
       where id_proveedor = v_id_proveedor and id_tenant = v_tenant
    ) then
      raise exception 'proveedor-not-found' using errcode = '42704';
    end if;

    if v_id_proveedor is not null then
      perform interno.fn_bloquear_cuenta_proveedor(v_id_proveedor);
    end if;

    if v_numero_remito is not null and exists (
      select 1 from ingreso_mercaderia
       where id_tenant = v_tenant
         and numero_remito = v_numero_remito
         and id_proveedor is not distinct from v_id_proveedor
    ) then
      raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
    end if;

    if not v_cta_cte_hab then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'module-disabled' using errcode = 'P0001';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    elsif v_tipo_ingreso = 'consignacion' or v_id_proveedor is null then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'condicion-pago-invalida' using errcode = '22023';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    else
      select condicion_pago, plazo_dias, moneda
        into v_hab
        from proveedor_condicion_pago
       where id_proveedor = v_id_proveedor
         and id_tenant = v_tenant;

      v_hab_cond   := coalesce(v_hab.condicion_pago, 'contado');
      v_hab_plazo  := v_hab.plazo_dias;
      v_hab_moneda := coalesce(v_hab.moneda, 'ARS');

      if p_condicion is not null then
        v_condicion := p_condicion;
        if v_condicion = 'cuenta_corriente' and p_plazo_dias is not null then
          select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
          v_venc := (now() at time zone v_zona)::date + p_plazo_dias;
        else
          v_venc := null;
        end if;
      else
        if p_plazo_dias is not null then
          raise exception 'plazo-invalido' using errcode = '22023';
        end if;
        v_condicion := v_hab_cond;
        if v_condicion = 'cuenta_corriente' and v_hab_plazo is not null then
          select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
          v_venc := (now() at time zone v_zona)::date + v_hab_plazo;
        else
          v_venc := null;
        end if;
      end if;

      if p_moneda is not null then
        v_moneda := p_moneda;
      else
        if v_hab_moneda <> 'ARS' and v_tiene_costo then
          raise exception 'moneda-requerida' using errcode = '22023';
        end if;
        v_moneda := v_hab_moneda;
      end if;
    end if;
  end if;

  begin
    insert into ingreso_mercaderia(
      id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
      observaciones, id_usuario_alta, condicion_pago, moneda, fecha_vencimiento
    )
    values (
      v_tenant, v_id_proveedor, v_tipo_ingreso, v_numero_remito, v_numero_parte,
      v_observaciones, v_actor, v_condicion, v_moneda, v_venc
    )
    returning id_ingreso into v_id_ingreso;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'ingreso_mercaderia_remito_uniq' then
        if p_agregar_a_ingreso is not null then
          raise exception 'parte-remito-conflicto' using errcode = '23505';
        else
          raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
        end if;
      end if;
      raise;
  end;

  perform sp_importar_remito(
    v_id_ingreso,
    v_moneda,
    coalesce(p_lineas, '[]'::jsonb),
    p_ip,
    p_cotizacion_aplicada,
    p_cotizacion_fecha_valor
  );

  v_items_generados := sp_confirmar_ingreso(v_id_ingreso, p_ip);

  return jsonb_build_object(
    'id_ingreso', v_id_ingreso,
    'items_generados', v_items_generados
  );
end;
$$;

revoke all on function public.sp_crear_ingreso_completo(
  uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer
) from public, anon;
grant execute on function public.sp_crear_ingreso_completo(
  uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer
) to authenticated;

-- =====================================================================
-- 2. sp_crear_ingreso_con_stock
-- =====================================================================

drop function if exists public.sp_crear_ingreso_con_stock(
  uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet
);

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
  p_ip                     inet default null,
  p_moneda                 text default null,
  p_condicion              text default null,
  p_plazo_dias             integer default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant      uuid := auth_tenant_id();
  v_actor       uuid := auth.uid();
  v_id_ingreso  uuid;
  v_id_detalle  uuid;
  v_item        jsonb;
  v_talle       text;
  v_cant        integer;
  v_tipo        tipo_ingreso := coalesce(p_tipo_ingreso, 'compra');
  v_cta_cte_hab boolean;
  v_condicion   text := 'contado';
  v_moneda      text := 'ARS';
  v_venc        date := null;
  v_hab         record;
  v_hab_cond    text;
  v_hab_plazo   integer;
  v_hab_moneda  text;
  v_zona        text;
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

  if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_condicion is not null and p_condicion not in ('contado', 'cuenta_corriente') then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  if p_condicion = 'contado' and p_plazo_dias is not null then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if not exists (
    select 1 from proveedor where id_proveedor = p_id_proveedor and id_tenant = v_tenant
  ) then
    raise exception 'proveedor-not-found' using errcode = '42704';
  end if;

  perform interno.fn_bloquear_cuenta_proveedor(p_id_proveedor);

  if not exists (
    select 1 from producto where id_producto = p_id_producto and id_tenant = v_tenant
  ) then
    raise exception 'producto-not-found' using errcode = '42704';
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'items-vacios' using errcode = '22023';
  end if;

  v_cta_cte_hab := fn_modulo_habilitado(v_tenant, 'cuenta_corriente');

  if not v_cta_cte_hab then
    if p_condicion = 'cuenta_corriente' then
      raise exception 'module-disabled' using errcode = 'P0001';
    end if;
    v_condicion := 'contado';
    v_venc      := null;
    v_moneda    := coalesce(p_moneda, 'ARS');
  elsif v_tipo = 'consignacion' then
    if p_condicion = 'cuenta_corriente' then
      raise exception 'condicion-pago-invalida' using errcode = '22023';
    end if;
    v_condicion := 'contado';
    v_venc      := null;
    v_moneda    := coalesce(p_moneda, 'ARS');
  else
    select condicion_pago, plazo_dias, moneda
      into v_hab
      from proveedor_condicion_pago
     where id_proveedor = p_id_proveedor
       and id_tenant = v_tenant;

    v_hab_cond   := coalesce(v_hab.condicion_pago, 'contado');
    v_hab_plazo  := v_hab.plazo_dias;
    v_hab_moneda := coalesce(v_hab.moneda, 'ARS');

    if p_condicion is not null then
      v_condicion := p_condicion;
      if v_condicion = 'cuenta_corriente' and p_plazo_dias is not null then
        select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
        v_venc := (now() at time zone v_zona)::date + p_plazo_dias;
      else
        v_venc := null;
      end if;
    else
      if p_plazo_dias is not null then
        raise exception 'plazo-invalido' using errcode = '22023';
      end if;
      v_condicion := v_hab_cond;
      if v_condicion = 'cuenta_corriente' and v_hab_plazo is not null then
        select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
        v_venc := (now() at time zone v_zona)::date + v_hab_plazo;
      else
        v_venc := null;
      end if;
    end if;

    if p_moneda is not null then
      v_moneda := p_moneda;
    else
      if v_hab_moneda <> 'ARS' and p_costo_unitario is not null then
        raise exception 'moneda-requerida' using errcode = '22023';
      end if;
      v_moneda := v_hab_moneda;
    end if;
  end if;

  insert into ingreso_mercaderia(
    id_tenant, id_proveedor, tipo_ingreso, observaciones, id_usuario_alta,
    condicion_pago, moneda, fecha_vencimiento
  )
  values (
    v_tenant, p_id_proveedor, v_tipo, p_observaciones, v_actor,
    v_condicion, v_moneda, v_venc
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

revoke all on function public.sp_crear_ingreso_con_stock(
  uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet, text, text, integer
) from public, anon;
grant execute on function public.sp_crear_ingreso_con_stock(
  uuid, uuid, tipo_ingreso, text, jsonb, numeric, numeric, numeric, date, inet, text, text, integer
) to authenticated;

-- =====================================================================
-- 3. sp_crear_producto_completo
-- =====================================================================

drop function if exists public.sp_crear_producto_completo(
  uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet
);

create or replace function public.sp_crear_producto_completo(
  p_id_categoria           uuid,
  p_nombre                 text,
  p_sku                    text default null,
  p_stock_minimo           integer default 0,
  p_descripcion            text default null,
  p_peso_gramos            numeric default null,
  p_costo_inicial          numeric default null,
  p_moneda                 text default null,
  p_costo_original_usd     numeric default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_id_proveedor           uuid default null,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_stock                  jsonb default '[]'::jsonb,
  p_ip                     inet default null,
  p_condicion              text default null,
  p_plazo_dias             integer default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant            uuid := auth_tenant_id();
  v_id_producto       uuid;
  v_tiene_stock       boolean;
  v_entra_por_ingreso boolean;
  v_costo_para_stock  numeric;
  v_items_creados     integer := 0;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  v_tiene_stock := jsonb_array_length(coalesce(p_stock, '[]'::jsonb)) > 0;
  v_entra_por_ingreso := v_tiene_stock and p_id_proveedor is not null;

  if not v_entra_por_ingreso and p_condicion = 'cuenta_corriente' then
    if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
      raise exception 'module-disabled' using errcode = 'P0001';
    end if;
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  -- DR-CCP-18: si entra por ingreso, tomar candado del proveedor antes de crear el producto.
  if v_entra_por_ingreso then
    perform interno.fn_bloquear_cuenta_proveedor(p_id_proveedor);
  end if;

  v_id_producto := sp_create_producto(
    p_id_categoria,
    trim(p_nombre),
    nullif(trim(p_sku), ''),
    coalesce(p_stock_minimo, 0),
    nullif(trim(p_descripcion), ''),
    p_ip,
    p_peso_gramos
  );

  if not v_entra_por_ingreso and p_costo_inicial is not null and p_costo_inicial > 0 then
    perform sp_set_costo_producto(
      v_id_producto,
      p_costo_inicial,
      coalesce(p_moneda, 'ARS'),
      'costo inicial',
      p_ip,
      p_costo_original_usd,
      p_cotizacion_aplicada,
      p_cotizacion_fecha_valor
    );
  end if;

  if v_tiene_stock then
    v_costo_para_stock := case
      when p_costo_inicial is not null and p_costo_inicial > 0 then p_costo_inicial
      else null
    end;

    if p_id_proveedor is not null then
      v_items_creados := sp_crear_ingreso_con_stock(
        p_id_proveedor,
        v_id_producto,
        coalesce(p_tipo_ingreso, 'compra'),
        'Ingreso automático al alta del producto',
        coalesce(p_stock, '[]'::jsonb),
        v_costo_para_stock,
        p_costo_original_usd,
        p_cotizacion_aplicada,
        p_cotizacion_fecha_valor,
        p_ip,
        p_moneda,
        p_condicion,
        p_plazo_dias
      );
    else
      v_items_creados := sp_crear_stock_directo(
        v_id_producto,
        v_costo_para_stock,
        'compra'::tipo_ingreso,
        coalesce(p_stock, '[]'::jsonb),
        p_ip
      );
    end if;
  end if;

  return jsonb_build_object(
    'id_producto', v_id_producto,
    'items_creados', v_items_creados
  );
end;
$$;

revoke all on function public.sp_crear_producto_completo(
  uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet, text, integer
) from public, anon;
grant execute on function public.sp_crear_producto_completo(
  uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet, text, integer
) to authenticated;

-- =====================================================================
-- 4. sp_confirmar_ingreso
-- =====================================================================

create or replace function sp_confirmar_ingreso(
  p_id_ingreso uuid,
  p_ip         inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_id_prov    uuid;
  v_confirmado boolean;
  v_tipo       tipo_ingreso;
  v_count      integer := 0;
  v_detalle    record;
  v_i          integer;
  v_qr         text;
  v_new_item   uuid;
  v_prod       record;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select confirmado, tipo_ingreso into v_confirmado, v_tipo
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;

  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_confirmado then
    return 0;  -- idempotente
  end if;

  for v_detalle in
    select id_detalle, id_producto, cantidad, talle
      from ingreso_mercaderia_detalle
     where id_ingreso = p_id_ingreso and id_tenant = v_tenant
  loop
    for v_i in 1 .. v_detalle.cantidad loop
      v_qr := encode(gen_random_bytes(12), 'hex');

      insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
                                qr_code, estado_item, tipo_ingreso, talle)
      values (v_tenant, v_detalle.id_producto, p_id_ingreso, v_detalle.id_detalle,
              v_qr, 'disponible', v_tipo, v_detalle.talle)
      returning id_item into v_new_item;

      insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
                                  estado_desde, estado_hasta,
                                  referencia_tipo, referencia_id, id_usuario)
      values (v_tenant, v_new_item, 'alta',
              null, 'disponible',
              'ingreso', p_id_ingreso, v_actor);

      v_count := v_count + 1;
    end loop;
  end loop;

  -- REQ-PBAJA-08: después de insertar las unidades, en sentencia aparte
  if exists (
    select 1
      from ingreso_mercaderia_detalle d
      join producto p on p.id_producto = d.id_producto
     where d.id_ingreso = p_id_ingreso
       and d.id_tenant = v_tenant
       and p.activo = false
  ) then
    raise exception 'producto-dado-de-baja' using errcode = '22023';
  end if;

  perform fn_sellar_costo_ingreso(p_id_ingreso);

  if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    for v_prod in
      select id_producto,
             costo_unitario,
             costo_original_usd,
             cotizacion_aplicada,
             cotizacion_fecha_valor,
             case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
        from (
          select distinct on (d.id_producto)
                 d.id_producto,
                 c.costo_unitario,
                 c.costo_original_usd,
                 c.cotizacion_aplicada,
                 c.cotizacion_fecha_valor
            from ingreso_mercaderia_detalle d
            join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
           where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
           order by d.id_producto, d.id_detalle
        ) s
    loop
      if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
        perform sp_aplicar_ultimo_costo(
          v_prod.id_producto,
          v_prod.costo_unitario,
          v_prod.moneda,
          v_prod.costo_original_usd,
          v_prod.cotizacion_aplicada,
          v_prod.cotizacion_fecha_valor,
          'ingreso mercaderia',
          p_ip,
          v_tipo <> 'consignacion'
        );
      end if;
    end loop;
  end if;

  update ingreso_mercaderia
     set confirmado = true
   where id_ingreso = p_id_ingreso;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    for v_prod in
      select distinct on (d.id_producto)
             d.id_producto,
             c.costo_unitario
        from ingreso_mercaderia_detalle d
        join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
       where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
       order by d.id_producto, d.id_detalle
    loop
      if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
        perform fn_sellar_precio_inicial(v_prod.id_producto);
      end if;
    end loop;
  end if;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'confirmar',
          jsonb_build_object('items_generados', v_count, 'tipo_ingreso', v_tipo),
          p_ip);

  return v_count;
end;
$$;

-- =====================================================================
-- 5. sp_completar_costo_ingreso
-- =====================================================================

drop function if exists public.sp_completar_costo_ingreso(uuid, jsonb, inet);

create or replace function sp_completar_costo_ingreso(
  p_id_ingreso             uuid,
  p_lineas                 jsonb,
  p_ip                     inet default null,
  p_moneda                 text default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant                   uuid := auth_tenant_id();
  v_actor                    uuid := auth.uid();
  v_id_prov                  uuid;
  v_confirmado               boolean;
  v_tipo                     tipo_ingreso;
  v_moneda_ing               text;
  v_linea                    jsonb;
  v_id_detalle               uuid;
  v_costo                    numeric;
  v_costo_usd                numeric;
  v_det                      record;
  v_items_actualizados       integer := 0;
  v_total_items_actualizados integer := 0;
  v_prod                     record;
begin
  if not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select confirmado, tipo_ingreso, moneda
    into v_confirmado, v_tipo, v_moneda_ing
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;

  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if not v_confirmado then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    return 0;
  end if;

  -- Validar coherencia de moneda con el ingreso (REQ-CCP-06)
  if v_moneda_ing = 'USD' then
    if p_moneda is not null and p_moneda <> 'USD' then
      raise exception 'moneda-ingreso-distinta' using errcode = '22023';
    end if;
    if p_moneda is null and exists (
      select 1
        from jsonb_array_elements(p_lineas) l
       where nullif(trim(coalesce(l->>'costo_original_usd', l->>'costoOriginalUsd')), '') is null
    ) then
      raise exception 'moneda-ingreso-distinta' using errcode = '22023';
    end if;
    if p_cotizacion_aplicada is null or p_cotizacion_aplicada = 'NaN'::numeric or p_cotizacion_aplicada <= 0 then
      raise exception 'sin-cotizacion-dolar' using errcode = '22023';
    end if;
  elsif p_moneda = 'USD' then
    raise exception 'moneda-ingreso-distinta' using errcode = '22023';
  end if;

  -- Iterar y completar cada línea indicada
  for v_linea in select * from jsonb_array_elements(p_lineas)
  loop
    v_id_detalle := coalesce(v_linea->>'id_detalle', v_linea->>'idDetalle')::uuid;

    if v_id_detalle is null then
      continue;
    end if;

    select id_detalle, id_producto
      into v_det
      from ingreso_mercaderia_detalle
     where id_detalle = v_id_detalle
       and id_ingreso = p_id_ingreso
       and id_tenant = v_tenant;

    if v_det.id_detalle is null then
      raise exception 'detalle-not-found: %', v_id_detalle using errcode = '42704';
    end if;

    -- Solo completa líneas con costo pendiente (sin fila en ingreso_detalle_costo)
    if not exists (
      select 1 from ingreso_detalle_costo where id_detalle = v_det.id_detalle
    ) then
      if v_moneda_ing = 'USD' then
        v_costo_usd := coalesce(
          nullif(trim(v_linea->>'costo_original_usd'), ''),
          nullif(trim(v_linea->>'costoOriginalUsd'), '')
        )::numeric;

        if v_costo_usd is null then
          if p_moneda = 'USD' then
            v_costo_usd := coalesce(
              nullif(trim(v_linea->>'costo_unitario'), ''),
              nullif(trim(v_linea->>'costoUnitario'), '')
            )::numeric;
          else
            raise exception 'moneda-ingreso-distinta' using errcode = '22023';
          end if;
        end if;

        if v_costo_usd is null or v_costo_usd = 'NaN'::numeric or v_costo_usd <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        v_costo := round(v_costo_usd * p_cotizacion_aplicada, 2);
        if v_costo is null or v_costo <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        insert into ingreso_detalle_costo(
          id_detalle, id_tenant, costo_unitario,
          costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
        )
        values (
          v_det.id_detalle, v_tenant, v_costo,
          round(v_costo_usd, 2), p_cotizacion_aplicada, p_cotizacion_fecha_valor
        );
      else
        v_costo := coalesce(v_linea->>'costo_unitario', v_linea->>'costoUnitario')::numeric;

        if v_costo is null or v_costo = 'NaN'::numeric or v_costo <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        insert into ingreso_detalle_costo(id_detalle, id_tenant, costo_unitario)
        values (v_det.id_detalle, v_tenant, v_costo);
      end if;

      with upserted as (
        insert into item_costo(id_item, id_tenant, costo_ingreso)
        select ip.id_item, v_tenant, v_costo
          from item_producto ip
         where ip.id_ingreso_detalle = v_det.id_detalle
           and ip.id_tenant = v_tenant
           and ip.estado_item <> 'vendido'
        on conflict (id_item) do update
          set costo_ingreso = excluded.costo_ingreso,
              updated_at = now()
        returning id_item
      )
      select count(*) into v_items_actualizados from upserted;

      v_total_items_actualizados := v_total_items_actualizados + v_items_actualizados;
    end if;
  end loop;

  -- Validar que no queden costos distintos o inconsistentes para un mismo producto
  if exists (
    select 1
      from ingreso_mercaderia_detalle d
      left join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
     where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
     group by d.id_producto
    having count(distinct c.costo_unitario) > 1
        or (bool_or(c.costo_unitario is null) and bool_or(c.costo_unitario is not null))
  ) then
    raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
  end if;

  -- Llamar a sp_aplicar_ultimo_costo una vez por producto de las líneas completadas
  for v_prod in
    select id_producto,
           costo_unitario,
           costo_original_usd,
           cotizacion_aplicada,
           cotizacion_fecha_valor,
           case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
      from (
        select distinct on (d.id_producto)
               d.id_producto,
               c.costo_unitario,
               c.costo_original_usd,
               c.cotizacion_aplicada,
               c.cotizacion_fecha_valor
          from ingreso_mercaderia_detalle d
          join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
         where d.id_ingreso = p_id_ingreso
           and d.id_tenant = v_tenant
           and d.id_detalle in (
             select coalesce(l->>'id_detalle', l->>'idDetalle')::uuid
               from jsonb_array_elements(p_lineas) l
           )
         order by d.id_producto, d.id_detalle
      ) s
  loop
    if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
      perform sp_aplicar_ultimo_costo(
        v_prod.id_producto,
        v_prod.costo_unitario,
        v_prod.moneda,
        v_prod.costo_original_usd,
        v_prod.cotizacion_aplicada,
        v_prod.cotizacion_fecha_valor,
        'completar costo ingreso',
        p_ip,
        v_tipo <> 'consignacion'
      );
    end if;
  end loop;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'completar_costo',
          jsonb_build_object('items_actualizados', v_total_items_actualizados,
                             'lineas_enviadas', jsonb_array_length(p_lineas)),
          p_ip);

  return v_total_items_actualizados;
end;
$$;

revoke all on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date) from public, anon;
grant execute on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date) to authenticated;

-- =====================================================================
-- 6. sp_corregir_costo_ingreso_producto
-- =====================================================================

create or replace function sp_corregir_costo_ingreso_producto(
  p_id_ingreso  uuid,
  p_id_producto uuid,
  p_costo       numeric,
  p_motivo      text default null,
  p_ip          inet default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant                     uuid := auth_tenant_id();
  v_actor                      uuid := auth.uid();
  v_id_prov                    uuid;
  v_motivo                     text;
  v_ing                        record;
  v_linea                      record;
  v_ult                        record;
  v_moneda_ref                 text;
  v_cotiz_ref                  numeric(14, 4);
  v_fecha_val_ref              date;
  v_tiene_ref                  boolean := false;
  v_moneda                     text;
  v_cotizacion                 numeric(14, 4);
  v_costo_anterior_ars         numeric(14, 2);
  v_costo_nuevo_ars            numeric(14, 2);
  v_costo_anterior_usd         numeric(14, 2);
  v_costo_nuevo_usd            numeric(14, 2);
  v_id_correccion              uuid;
  v_lineas_total               integer := 0;
  v_lineas_corregidas          integer := 0;
  v_es_mas_reciente            boolean := false;
  v_unidades_actualizadas      integer := 0;
  v_unidades_vendidas          integer := 0;
  v_costo_producto_actualizado boolean := false;
  v_motivo_producto            text;
  v_cp                         record;
  v_prod_cotizacion            numeric(14, 4);
  v_prod_fecha_valor           date;
  v_prod_costo_ars             numeric(14, 2);
  v_id_costo_despues           uuid;
begin
  -- Gate: crear AND cargar_costos AND ver_costos (DR-CORR-05; revendedoras reciben false)
  if not (
    (select auth_tiene_permiso('inventario', 'crear'))
    and (select auth_tiene_permiso('inventario', 'cargar_costos'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_costo is null or p_costo = 'NaN'::numeric or p_costo <= 0 then
    raise exception 'costo-invalido' using errcode = '22023';
  end if;

  v_motivo := nullif(btrim(p_motivo), '');
  if v_motivo is not null and char_length(v_motivo) > 200 then
    raise exception 'motivo-invalido' using errcode = '22023';
  end if;

  -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  -- Lock sobre la cabecera del ingreso para serializar correcciones concurrentes (REQ-CORR-02 N7)
  select im.id_ingreso, im.confirmado, im.tipo_ingreso, im.fecha, im.created_at
    into v_ing
    from ingreso_mercaderia im
   where im.id_ingreso = p_id_ingreso
     and im.id_tenant = v_tenant
     for update;

  if v_ing.id_ingreso is null then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if not exists (
    select 1
      from ingreso_mercaderia_detalle d
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
  ) then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if not coalesce(v_ing.confirmado, false) then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  -- 1. Validar que todas las líneas del producto tengan costo cargado y misma moneda/cotización
  for v_linea in
    select d.id_detalle,
           idc.id_detalle as id_detalle_costo,
           idc.costo_unitario,
           idc.costo_original_usd,
           idc.cotizacion_aplicada,
           idc.cotizacion_fecha_valor
      from ingreso_mercaderia_detalle d
      left join ingreso_detalle_costo idc
        on idc.id_detalle = d.id_detalle
       and idc.id_tenant = v_tenant
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
     order by d.id_detalle
  loop
    v_lineas_total := v_lineas_total + 1;

    if v_linea.id_detalle_costo is null then
      raise exception 'costo-pendiente' using errcode = '22023';
    end if;

    if v_linea.costo_original_usd is not null and v_linea.cotizacion_aplicada is not null then
      v_moneda := 'USD';
      v_cotizacion := v_linea.cotizacion_aplicada;
    else
      v_moneda := 'ARS';
      v_cotizacion := null;
    end if;

    if not v_tiene_ref then
      v_moneda_ref := v_moneda;
      v_cotiz_ref := v_cotizacion;
      v_fecha_val_ref := v_linea.cotizacion_fecha_valor;
      v_tiene_ref := true;
    else
      if v_moneda <> v_moneda_ref or v_cotizacion is distinct from v_cotiz_ref then
        raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
      end if;
    end if;
  end loop;

  -- 2. Calcular montos nuevos en la moneda original de las líneas (REQ-CORR-07)
  if v_moneda_ref = 'USD' then
    v_costo_nuevo_usd := round(p_costo, 2);
    if v_costo_nuevo_usd <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
    v_costo_nuevo_ars := round(v_costo_nuevo_usd * v_cotiz_ref, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
  else
    v_costo_nuevo_usd := null;
    v_costo_nuevo_ars := round(p_costo, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
  end if;

  -- 3. Registrar corrección por cada línea que cambia
  for v_linea in
    select d.id_detalle,
           idc.costo_unitario,
           idc.costo_original_usd,
           idc.cotizacion_aplicada
      from ingreso_mercaderia_detalle d
      join ingreso_detalle_costo idc
        on idc.id_detalle = d.id_detalle
       and idc.id_tenant = v_tenant
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
     order by d.id_detalle
  loop
    select moneda, costo_nuevo, costo_nuevo_usd
      into v_ult
      from ingreso_detalle_costo_correccion
     where id_detalle = v_linea.id_detalle
       and id_tenant = v_tenant
     order by created_at desc, id_correccion desc
     limit 1;

    if v_moneda_ref = 'USD' then
      v_costo_anterior_usd := coalesce(v_ult.costo_nuevo_usd, v_linea.costo_original_usd);
      v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
      if v_costo_nuevo_usd = v_costo_anterior_usd then
        continue;
      end if;
    else
      v_costo_anterior_usd := null;
      v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
      if v_costo_nuevo_ars = v_costo_anterior_ars then
        continue;
      end if;
    end if;

    insert into ingreso_detalle_costo_correccion (
      id_tenant, id_detalle, moneda,
      costo_anterior, costo_nuevo,
      costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada,
      motivo, id_usuario, created_at
    )
    values (
      v_tenant, v_linea.id_detalle, v_moneda_ref,
      v_costo_anterior_ars, v_costo_nuevo_ars,
      v_costo_anterior_usd, v_costo_nuevo_usd, v_cotiz_ref,
      v_motivo, v_actor, clock_timestamp()
    )
    returning id_correccion into v_id_correccion;

    v_lineas_corregidas := v_lineas_corregidas + 1;

    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (
      v_tenant, v_actor, 'ingreso_detalle_costo_correccion', v_id_correccion::text, 'crear',
      jsonb_build_object(
        'id_detalle', v_linea.id_detalle,
        'id_ingreso', p_id_ingreso,
        'id_producto', p_id_producto,
        'moneda', v_moneda_ref,
        'costo_anterior', v_costo_anterior_ars,
        'costo_nuevo', v_costo_nuevo_ars,
        'costo_anterior_usd', v_costo_anterior_usd,
        'costo_nuevo_usd', v_costo_nuevo_usd,
        'cotizacion_aplicada', v_cotiz_ref,
        'motivo', v_motivo
      ),
      p_ip
    );
  end loop;

  if v_lineas_corregidas = 0 then
    raise exception 'costo-sin-cambios' using errcode = '22023';
  end if;

  -- 4. Contar unidades vendidas de este producto en este ingreso
  select count(*)::integer
    into v_unidades_vendidas
    from item_producto ip
   where ip.id_tenant = v_tenant
     and ip.id_ingreso = p_id_ingreso
     and ip.id_producto = p_id_producto
     and ip.estado_item = 'vendido';

  -- 5. Consignación: actualiza siempre las unidades sin vender de ESTE ingreso (DR-CORR-01/04)
  if v_ing.tipo_ingreso = 'consignacion' then
    with upserted as (
      insert into item_costo(id_item, id_tenant, costo_ingreso)
      select ip.id_item, v_tenant, v_costo_nuevo_ars
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_ingreso = p_id_ingreso
         and ip.id_producto = p_id_producto
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
      on conflict (id_item) do update
        set costo_ingreso = excluded.costo_ingreso,
            updated_at = now()
      returning id_item
    )
    select count(*)::integer into v_unidades_actualizadas from upserted;
  end if;

  -- 6. ¿Es el ingreso confirmado con costo más reciente del producto? (DR-CORR-01, REQ-CORR-03)
  select not exists (
    select 1
      from ingreso_mercaderia_detalle d2
      join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso
      join ingreso_detalle_costo idc2 on idc2.id_detalle = d2.id_detalle
     where d2.id_tenant = v_tenant
       and d2.id_producto = p_id_producto
       and im2.id_ingreso <> p_id_ingreso
       and im2.confirmado = true
       and (
         im2.fecha > v_ing.fecha
         or (im2.fecha = v_ing.fecha and im2.created_at > v_ing.created_at)
         or (im2.fecha = v_ing.fecha and im2.created_at = v_ing.created_at and im2.id_ingreso > v_ing.id_ingreso)
       )
  ) into v_es_mas_reciente;

  if v_es_mas_reciente then
    select id_costo, moneda, cotizacion_aplicada, cotizacion_fecha_valor
      into v_cp
      from costo_producto
     where id_tenant = v_tenant
       and id_producto = p_id_producto
       and vigente_hasta is null;

    if v_moneda_ref = 'USD' then
      -- DR-CORR-07: costo_producto conserva su cotización vigente (si ya fue revaluado); si no, usa la del ingreso
      if v_cp.id_costo is not null and v_cp.moneda = 'USD' and v_cp.cotizacion_aplicada is not null then
        v_prod_cotizacion := v_cp.cotizacion_aplicada;
        v_prod_fecha_valor := v_cp.cotizacion_fecha_valor;
      else
        v_prod_cotizacion := v_cotiz_ref;
        v_prod_fecha_valor := v_fecha_val_ref;
      end if;
      v_prod_costo_ars := round(v_costo_nuevo_usd * v_prod_cotizacion, 2);
    else
      v_prod_cotizacion := null;
      v_prod_fecha_valor := null;
      v_prod_costo_ars := v_costo_nuevo_ars;
    end if;

    v_motivo_producto := case
      when v_motivo is not null then 'corrección ingreso: ' || v_motivo
      else 'corrección ingreso'
    end;

    v_id_costo_despues := sp_aplicar_ultimo_costo(
      p_id_producto,
      v_prod_costo_ars,
      v_moneda_ref,
      v_costo_nuevo_usd,
      v_prod_cotizacion,
      v_prod_fecha_valor,
      v_motivo_producto,
      p_ip,
      v_ing.tipo_ingreso <> 'consignacion'
    );

    v_costo_producto_actualizado := (v_id_costo_despues is not null and v_id_costo_despues is distinct from v_cp.id_costo);

    if v_ing.tipo_ingreso <> 'consignacion' then
      select count(*)::integer
        into v_unidades_actualizadas
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_producto = p_id_producto
         and ip.tipo_ingreso = 'compra'
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
    end if;
  end if;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  return jsonb_build_object(
    'lineas_corregidas', v_lineas_corregidas,
    'unidades_actualizadas', v_unidades_actualizadas,
    'unidades_vendidas', v_unidades_vendidas,
    'costo_producto_actualizado', v_costo_producto_actualizado
  );
end;
$$;

-- =====================================================================
-- 7. sp_cancelar_ingreso
-- =====================================================================

create or replace function sp_cancelar_ingreso(
  p_id_ingreso uuid,
  p_motivo     text default null,
  p_ip         inet default null
) returns jsonb language plpgsql as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_id_prov    uuid;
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

  -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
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
  --    e ingreso_detalle_costo_correccion. El trigger BEFORE DELETE bloquea si tiene pagos.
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
