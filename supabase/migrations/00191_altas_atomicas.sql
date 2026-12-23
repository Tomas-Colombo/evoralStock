-- 00191_altas_atomicas.sql
-- UP: Etapa 3b — Stored procedures atómicos para las cinco altas multipaso:
--     1. sp_crear_ingreso_completo
--     2. sp_crear_producto_completo
--     3. sp_crear_cuenta_destino
--     4. sp_marcar_cuenta_predeterminada
--     5. sp_crear_revendedora_con_comision y sp_descartar_alta_revendedora
--
-- DOWN:
--   drop function if exists public.sp_descartar_alta_revendedora(uuid, inet);
--   drop function if exists public.sp_crear_revendedora_con_comision(text, text, text, text, text, numeric, text, inet);
--   drop function if exists public.sp_marcar_cuenta_predeterminada(uuid, inet);
--   drop function if exists public.sp_crear_cuenta_destino(text, tipo_cuenta_destino, text, text, numeric, numeric, numeric, numeric, jsonb, inet);
--   drop function if exists public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet);
--   drop function if exists public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet);

-- ─── 1. REQ-ALTA-01: sp_crear_ingreso_completo ──────────────────────

create or replace function public.sp_crear_ingreso_completo(
  p_id_proveedor           uuid default null,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_numero_remito          text default null,
  p_agregar_a_ingreso      uuid default null,
  p_observaciones          text default null,
  p_moneda                 text default 'ARS',
  p_lineas                 jsonb default '[]'::jsonb,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_ip                     inet default null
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
  v_origen          record;
  v_id_ingreso      uuid;
  v_items_generados integer;
  v_constraint      text;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_agregar_a_ingreso is not null then
    select id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at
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

    if v_numero_remito is not null and exists (
      select 1 from ingreso_mercaderia
       where id_tenant = v_tenant
         and numero_remito = v_numero_remito
         and id_proveedor is not distinct from v_id_proveedor
    ) then
      raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
    end if;
  end if;

  begin
    insert into ingreso_mercaderia(
      id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte, observaciones, id_usuario_alta
    )
    values (
      v_tenant, v_id_proveedor, v_tipo_ingreso, v_numero_remito, v_numero_parte, v_observaciones, v_actor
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
    coalesce(p_moneda, 'ARS'),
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

revoke all on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet) from public, anon;
grant execute on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet) to authenticated;

-- ─── 2. REQ-ALTA-02: sp_crear_producto_completo ─────────────────────

create or replace function public.sp_crear_producto_completo(
  p_id_categoria           uuid,
  p_nombre                 text,
  p_sku                    text default null,
  p_stock_minimo           integer default 0,
  p_descripcion            text default null,
  p_peso_gramos            numeric default null,
  p_costo_inicial          numeric default null,
  p_moneda                 text default 'ARS',
  p_costo_original_usd     numeric default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_id_proveedor           uuid default null,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_stock                  jsonb default '[]'::jsonb,
  p_ip                     inet default null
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

  v_id_producto := sp_create_producto(
    p_id_categoria,
    trim(p_nombre),
    nullif(trim(p_sku), ''),
    coalesce(p_stock_minimo, 0),
    nullif(trim(p_descripcion), ''),
    p_ip,
    p_peso_gramos
  );

  v_tiene_stock := jsonb_array_length(coalesce(p_stock, '[]'::jsonb)) > 0;
  v_entra_por_ingreso := v_tiene_stock and p_id_proveedor is not null;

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
        p_ip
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

revoke all on function public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet) from public, anon;
grant execute on function public.sp_crear_producto_completo(uuid, text, text, integer, text, numeric, numeric, text, numeric, numeric, date, uuid, tipo_ingreso, jsonb, inet) to authenticated;

-- ─── 3. REQ-ALTA-03: sp_crear_cuenta_destino ────────────────────────

create or replace function public.sp_crear_cuenta_destino(
  p_nombre            text,
  p_tipo              tipo_cuenta_destino,
  p_titular           text default null,
  p_identificador     text default null,
  p_ret_iva_pct       numeric default 0,
  p_ret_ganancias_pct numeric default 0,
  p_ret_iibb_pct      numeric default 0,
  p_imp_deb_cred_pct  numeric default 0,
  p_aranceles         jsonb default '[]'::jsonb,
  p_ip                inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
  v_id     uuid;
  v_hoy    date;
begin
  if not (select auth_tiene_permiso('precios', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  -- Generado antes del insert para evitar RETURNING: rlsp_cuenta_destino_select exige precios.ver.
  v_id := gen_random_uuid();

  insert into cuenta_destino(
    id_cuenta_destino, id_tenant, nombre, tipo, titular, identificador,
    ret_iva_pct, ret_ganancias_pct, ret_iibb_pct, imp_deb_cred_pct
  )
  values (
    v_id, v_tenant, trim(p_nombre), p_tipo, nullif(trim(p_titular), ''), nullif(trim(p_identificador), ''),
    coalesce(p_ret_iva_pct, 0), coalesce(p_ret_ganancias_pct, 0),
    coalesce(p_ret_iibb_pct, 0), coalesce(p_imp_deb_cred_pct, 0)
  );

  if jsonb_array_length(coalesce(p_aranceles, '[]'::jsonb)) > 0 then
    v_hoy := fn_hoy_tenant();

    insert into arancel_cobro(
      id_tenant, id_cuenta_destino, medio, cuotas,
      arancel_pct, iva_arancel_pct, dias_acreditacion, vigente_desde
    )
    select
      v_tenant,
      v_id,
      (elem->>'medio')::medio_pago,
      null,
      (elem->>'arancelPct')::numeric,
      coalesce((elem->>'ivaArancelPct')::numeric, 21),
      coalesce((elem->>'diasAcreditacion')::smallint, 0),
      v_hoy
    from jsonb_array_elements(p_aranceles) as elem;
  end if;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'cuenta_destino', v_id::text, 'crear',
    jsonb_build_object(
      'nombre', trim(p_nombre),
      'tipo', p_tipo,
      'aranceles_count', jsonb_array_length(coalesce(p_aranceles, '[]'::jsonb))
    ),
    p_ip
  );

  return v_id;
end;
$$;

revoke all on function public.sp_crear_cuenta_destino(text, tipo_cuenta_destino, text, text, numeric, numeric, numeric, numeric, jsonb, inet) from public, anon;
grant execute on function public.sp_crear_cuenta_destino(text, tipo_cuenta_destino, text, text, numeric, numeric, numeric, numeric, jsonb, inet) to authenticated;

-- ─── 4. REQ-ALTA-04: sp_marcar_cuenta_predeterminada ──────────────

create or replace function public.sp_marcar_cuenta_predeterminada(
  p_id uuid,
  p_ip inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
begin
  if not (select auth_tiene_permiso('precios', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  perform 1
    from cuenta_destino
   where id_tenant = v_tenant
   order by id_cuenta_destino
     for update;

  if not exists (
    select 1 from cuenta_destino
     where id_tenant = v_tenant and id_cuenta_destino = p_id
  ) then
    raise exception 'cuenta-not-found' using errcode = '42704';
  end if;

  update cuenta_destino
     set es_predeterminada = false
   where id_tenant = v_tenant
     and es_predeterminada = true
     and id_cuenta_destino <> p_id;

  update cuenta_destino
     set es_predeterminada = true,
         activo = true
   where id_tenant = v_tenant
     and id_cuenta_destino = p_id;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'cuenta_destino', p_id::text, 'marcar-predeterminada', '{}'::jsonb, p_ip);
end;
$$;

revoke all on function public.sp_marcar_cuenta_predeterminada(uuid, inet) from public, anon;
grant execute on function public.sp_marcar_cuenta_predeterminada(uuid, inet) to authenticated;

-- ─── 5. REQ-ALTA-05: sp_crear_revendedora_con_comision y sp_descartar_alta_revendedora ──

create or replace function public.sp_crear_revendedora_con_comision(
  p_nombre          text,
  p_apellido        text,
  p_telefono        text default null,
  p_email           text default null,
  p_notas           text default null,
  p_porcentaje_fijo numeric default null,
  p_nombre_regla    text default null,
  p_ip              inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_id     uuid;
begin
  if not (select auth_tiene_permiso('revendedoras', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  v_id := sp_crear_revendedora(
    p_nombre,
    p_apellido,
    p_telefono,
    p_email,
    p_notas,
    p_ip
  );

  if p_porcentaje_fijo is not null then
    perform sp_crear_regla_comision(
      'revendedora'::ambito_comision,
      coalesce(nullif(trim(p_nombre_regla), ''), 'Comisión fija ' || p_porcentaje_fijo::text || '%'),
      v_id,
      fn_hoy_tenant(),
      null,
      jsonb_build_array(jsonb_build_object('objetivo_desde', 0, 'porcentaje', p_porcentaje_fijo)),
      p_ip
    );
  end if;

  return v_id;
end;
$$;

revoke all on function public.sp_crear_revendedora_con_comision(text, text, text, text, text, numeric, text, inet) from public, anon;
grant execute on function public.sp_crear_revendedora_con_comision(text, text, text, text, text, numeric, text, inet) to authenticated;

create or replace function public.sp_descartar_alta_revendedora(
  p_id uuid,
  p_ip inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_id_usuario uuid;
begin
  if not (select auth_tiene_permiso('revendedoras', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  select id_usuario
    into v_id_usuario
    from revendedora
   where id_revendedora = p_id
     and id_tenant = v_tenant
     for update;

  if not found then
    raise exception 'revendedora-not-found' using errcode = '42704';
  end if;

  if v_id_usuario is not null then
    raise exception 'acceso-duplicado' using errcode = '23505';
  end if;

  begin
    delete from revendedora
     where id_revendedora = p_id
       and id_tenant = v_tenant;
  exception
    when foreign_key_violation then
      raise exception 'revendedora-con-movimientos' using errcode = '23503';
  end;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'revendedora', p_id::text, 'descartar-alta', '{}'::jsonb, p_ip);
end;
$$;

revoke all on function public.sp_descartar_alta_revendedora(uuid, inet) from public, anon;
grant execute on function public.sp_descartar_alta_revendedora(uuid, inet) to authenticated;
