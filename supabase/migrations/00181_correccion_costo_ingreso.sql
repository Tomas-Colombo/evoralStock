-- 00181_correccion_costo_ingreso.sql
-- UP: Satélite inmutable `ingreso_detalle_costo_correccion` + RLS restrictiva +
--     trigger `correccion-inmutable` + `sp_corregir_costo_ingreso_producto` (INVOKER).
--     Spec: openspec/changes/correccion-costo/specs/REQ-CORR.md (REQ-CORR-02, 03, 04, 07).
-- DOWN:
-- revoke all on function sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet) from authenticated;
-- drop function if exists sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet);
-- drop trigger if exists ingreso_detalle_costo_correccion_inmutable on ingreso_detalle_costo_correccion;
-- drop function if exists ingreso_detalle_costo_correccion_bloquea_mutacion();
-- drop policy if exists rlsp_ingreso_detalle_costo_correccion_delete on ingreso_detalle_costo_correccion;
-- drop policy if exists rlsp_ingreso_detalle_costo_correccion_update on ingreso_detalle_costo_correccion;
-- drop policy if exists rlsp_ingreso_detalle_costo_correccion_insert on ingreso_detalle_costo_correccion;
-- drop policy if exists rlsp_ingreso_detalle_costo_correccion_select on ingreso_detalle_costo_correccion;
-- drop policy if exists restrict_revendedora_ingreso_detalle_costo_correccion on ingreso_detalle_costo_correccion;
-- drop policy if exists ingreso_detalle_costo_correccion_own_tenant on ingreso_detalle_costo_correccion;
-- drop index if exists ingreso_detalle_costo_correccion_tenant_idx;
-- drop index if exists ingreso_detalle_costo_correccion_detalle_idx;
-- drop table if exists ingreso_detalle_costo_correccion;

-- =====================================================================
-- 1. Tabla satélite ingreso_detalle_costo_correccion
-- =====================================================================

create table ingreso_detalle_costo_correccion (
  id_correccion       uuid primary key default gen_random_uuid(),
  id_tenant           uuid not null references tenant(id_tenant) on delete cascade,
  id_detalle          uuid not null references ingreso_mercaderia_detalle(id_detalle) on delete cascade,
  moneda              text not null check (moneda in ('ARS', 'USD')),
  costo_anterior      numeric(14, 2) not null check (costo_anterior >= 0 and costo_anterior <> 'NaN'::numeric),
  costo_nuevo         numeric(14, 2) not null check (costo_nuevo > 0 and costo_nuevo <> 'NaN'::numeric),
  costo_anterior_usd  numeric(14, 2) check (costo_anterior_usd is null or (costo_anterior_usd >= 0 and costo_anterior_usd <> 'NaN'::numeric)),
  costo_nuevo_usd     numeric(14, 2) check (costo_nuevo_usd is null or (costo_nuevo_usd > 0 and costo_nuevo_usd <> 'NaN'::numeric)),
  cotizacion_aplicada numeric(14, 4) check (cotizacion_aplicada is null or (cotizacion_aplicada > 0 and cotizacion_aplicada <> 'NaN'::numeric)),
  motivo              text check (motivo is null or (length(btrim(motivo)) > 0 and char_length(motivo) <= 200)),
  id_usuario          uuid references usuario(id_usuario) on delete set null,
  created_at          timestamptz not null default now(),
  constraint ingreso_detalle_costo_correccion_moneda_usd_chk check (
    (moneda = 'ARS' and costo_anterior_usd is null and costo_nuevo_usd is null and cotizacion_aplicada is null)
    or
    (moneda = 'USD' and costo_anterior_usd is not null and costo_nuevo_usd is not null and cotizacion_aplicada is not null)
  )
);

create index ingreso_detalle_costo_correccion_detalle_idx
  on ingreso_detalle_costo_correccion(id_detalle, created_at desc);

create index ingreso_detalle_costo_correccion_tenant_idx
  on ingreso_detalle_costo_correccion(id_tenant);

alter table ingreso_detalle_costo_correccion enable row level security;
revoke all on table ingreso_detalle_costo_correccion from anon;
grant select, insert on table ingreso_detalle_costo_correccion to authenticated;

create policy ingreso_detalle_costo_correccion_own_tenant
  on ingreso_detalle_costo_correccion for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_ingreso_detalle_costo_correccion
  on ingreso_detalle_costo_correccion as restrictive for all to authenticated
  using (auth_revendedora_id() is null);

create policy rlsp_ingreso_detalle_costo_correccion_select
  on ingreso_detalle_costo_correccion as restrictive for select to authenticated
  using ((select auth_tiene_permiso('inventario', 'ver_costos')));

create policy rlsp_ingreso_detalle_costo_correccion_insert
  on ingreso_detalle_costo_correccion as restrictive for insert to authenticated
  with check ((select auth_tiene_permiso('inventario', 'cargar_costos')));

create policy rlsp_ingreso_detalle_costo_correccion_update
  on ingreso_detalle_costo_correccion as restrictive for update to authenticated
  using (false)
  with check (false);

create policy rlsp_ingreso_detalle_costo_correccion_delete
  on ingreso_detalle_costo_correccion as restrictive for delete to authenticated
  using (false);

-- =====================================================================
-- 2. Inmutabilidad: rechaza UPDATE y DELETE directo
--    Deja pasar cascada de tenant/línea (REQ-CORR-04 N3) e id_usuario -> NULL (N4)
-- =====================================================================

create or replace function ingreso_detalle_costo_correccion_bloquea_mutacion()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' and (
    not exists (select 1 from tenant where id_tenant = old.id_tenant)
    or not exists (select 1 from ingreso_mercaderia_detalle where id_detalle = old.id_detalle)
  ) then
    return old;
  end if;

  if tg_op = 'UPDATE'
     and new.id_usuario is null
     and old.id_usuario is not null
     and not exists (select 1 from usuario where id_usuario = old.id_usuario)
     and new.id_correccion = old.id_correccion
     and new.id_tenant = old.id_tenant
     and new.id_detalle = old.id_detalle
     and new.moneda = old.moneda
     and new.costo_anterior = old.costo_anterior
     and new.costo_nuevo = old.costo_nuevo
     and new.costo_anterior_usd is not distinct from old.costo_anterior_usd
     and new.costo_nuevo_usd is not distinct from old.costo_nuevo_usd
     and new.cotizacion_aplicada is not distinct from old.cotizacion_aplicada
     and new.motivo is not distinct from old.motivo
     and new.created_at = old.created_at then
    return new;
  end if;

  raise exception 'correccion-inmutable: las correcciones de costo no se modifican ni eliminan'
    using errcode = '22023';
end;
$$;

drop trigger if exists ingreso_detalle_costo_correccion_inmutable on ingreso_detalle_costo_correccion;
create trigger ingreso_detalle_costo_correccion_inmutable
  before update or delete on ingreso_detalle_costo_correccion
  for each row execute function ingreso_detalle_costo_correccion_bloquea_mutacion();

-- =====================================================================
-- 3. sp_corregir_costo_ingreso_producto (INVOKER)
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

    insert into ingreso_detalle_costo_correccion(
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

  return jsonb_build_object(
    'lineas_corregidas', v_lineas_corregidas,
    'unidades_actualizadas', v_unidades_actualizadas,
    'unidades_vendidas', v_unidades_vendidas,
    'costo_producto_actualizado', v_costo_producto_actualizado
  );
end;
$$;

revoke all on function sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet) from public, anon;
grant execute on function sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet) to authenticated;
