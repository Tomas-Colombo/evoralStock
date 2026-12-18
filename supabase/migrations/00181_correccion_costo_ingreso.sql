-- 00181_correccion_costo_ingreso.sql
-- UP: Satélite inmutable `ingreso_detalle_costo_correccion` + RLS restrictiva +
--     trigger `correccion-inmutable` + `sp_corregir_costo_ingreso_linea` (INVOKER).
--     Spec: openspec/changes/correccion-costo/specs/REQ-CORR.md (REQ-CORR-02, 03, 04, 07).
-- DOWN:
-- revoke all on function sp_corregir_costo_ingreso_linea(uuid, numeric, text, inet) from authenticated;
-- drop function if exists sp_corregir_costo_ingreso_linea(uuid, numeric, text, inet);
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
-- 2. Inmutabilidad: rechaza UPDATE y DELETE directo (salvo cascada de tenant)
-- =====================================================================

create or replace function ingreso_detalle_costo_correccion_bloquea_mutacion()
returns trigger
language plpgsql
as $$
begin
  -- Permitir borrado en cascada cuando se elimina el tenant completo (patrón 00065/00157)
  if tg_op = 'DELETE'
     and not exists (select 1 from tenant where id_tenant = old.id_tenant) then
    return old;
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
-- 3. sp_corregir_costo_ingreso_linea (INVOKER)
-- =====================================================================

create or replace function sp_corregir_costo_ingreso_linea(
  p_id_detalle uuid,
  p_costo      numeric,
  p_motivo     text default null,
  p_ip         inet default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant                   uuid := auth_tenant_id();
  v_actor                    uuid := auth.uid();
  v_motivo                   text;
  v_det                      record;
  v_orig                     record;
  v_ult                      record;
  v_moneda                   text;
  v_cotizacion               numeric(14, 4);
  v_costo_anterior_ars       numeric(14, 2);
  v_costo_nuevo_ars          numeric(14, 2);
  v_costo_anterior_usd       numeric(14, 2);
  v_costo_nuevo_usd          numeric(14, 2);
  v_id_correccion            uuid;
  v_es_mas_reciente          boolean := false;
  v_unidades_actualizadas    integer := 0;
  v_unidades_vendidas        integer := 0;
  v_costo_producto_actualizado boolean := false;
  v_motivo_producto          text;
begin
  -- Gate: cargar_costos AND ver_costos (revendedoras reciben false en auth_tiene_permiso)
  if not (
    (select auth_tiene_permiso('inventario', 'cargar_costos'))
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
  -- (authenticated tiene UPDATE sobre ingreso_mercaderia, no sobre ingreso_mercaderia_detalle)
  select d.id_detalle, d.id_ingreso, d.id_producto, d.created_at,
         im.confirmado, im.tipo_ingreso, im.fecha
    into v_det
    from ingreso_mercaderia_detalle d
    join ingreso_mercaderia im on im.id_ingreso = d.id_ingreso
   where d.id_detalle = p_id_detalle
     and d.id_tenant = v_tenant
     for update of im;

  if v_det.id_detalle is null then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if not coalesce(v_det.confirmado, false) then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  -- Costo original de la línea (satélite ingreso_detalle_costo)
  select costo_unitario, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
    into v_orig
    from ingreso_detalle_costo
   where id_detalle = p_id_detalle
     and id_tenant = v_tenant;

  if not found then
    raise exception 'costo-pendiente' using errcode = '22023';
  end if;

  -- Última corrección previa (si existe)
  select moneda, costo_nuevo, costo_nuevo_usd, cotizacion_aplicada
    into v_ult
    from ingreso_detalle_costo_correccion
   where id_detalle = p_id_detalle
     and id_tenant = v_tenant
   order by created_at desc, id_correccion desc
   limit 1;

  -- Moneda original: USD solo si tiene costo_original_usd y cotizacion_aplicada (REQ-CORR-07 N2)
  if v_orig.costo_original_usd is not null and v_orig.cotizacion_aplicada is not null then
    v_moneda := 'USD';
    v_cotizacion := v_orig.cotizacion_aplicada;
    v_costo_anterior_usd := coalesce(v_ult.costo_nuevo_usd, v_orig.costo_original_usd);
    v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_orig.costo_unitario);
    v_costo_nuevo_usd := round(p_costo, 2);
    if v_costo_nuevo_usd <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
    v_costo_nuevo_ars := round(v_costo_nuevo_usd * v_cotizacion, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
    if v_costo_nuevo_usd = v_costo_anterior_usd then
      raise exception 'costo-sin-cambios' using errcode = '22023';
    end if;
  else
    v_moneda := 'ARS';
    v_cotizacion := null;
    v_costo_anterior_usd := null;
    v_costo_nuevo_usd := null;
    v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_orig.costo_unitario);
    v_costo_nuevo_ars := round(p_costo, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
    if v_costo_nuevo_ars = v_costo_anterior_ars then
      raise exception 'costo-sin-cambios' using errcode = '22023';
    end if;
  end if;

  insert into ingreso_detalle_costo_correccion(
    id_tenant, id_detalle, moneda,
    costo_anterior, costo_nuevo,
    costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada,
    motivo, id_usuario, created_at
  )
  values (
    v_tenant, p_id_detalle, v_moneda,
    v_costo_anterior_ars, v_costo_nuevo_ars,
    v_costo_anterior_usd, v_costo_nuevo_usd, v_cotizacion,
    v_motivo, v_actor, clock_timestamp()
  )
  returning id_correccion into v_id_correccion;

  -- Contar unidades ya vendidas de esta línea (no cambian)
  select count(*)::integer
    into v_unidades_vendidas
    from item_producto ip
   where ip.id_tenant = v_tenant
     and ip.id_ingreso_detalle = p_id_detalle
     and ip.estado_item = 'vendido';

  -- ¿Es la línea confirmada más reciente del producto? (DR-CORR-01)
  select not exists (
    select 1
      from ingreso_mercaderia_detalle d2
      join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso
     where d2.id_tenant = v_tenant
       and d2.id_producto = v_det.id_producto
       and im2.confirmado = true
       and (
         im2.fecha > v_det.fecha
         or (im2.fecha = v_det.fecha and d2.created_at > v_det.created_at)
         or (im2.fecha = v_det.fecha and d2.created_at = v_det.created_at and d2.id_detalle > v_det.id_detalle)
       )
  ) into v_es_mas_reciente;

  if v_det.tipo_ingreso = 'consignacion' then
    -- Consignación: actualiza siempre las unidades sin vender de ESTA línea (DR-CORR-04)
    with upserted as (
      insert into item_costo(id_item, id_tenant, costo_ingreso)
      select ip.id_item, v_tenant, v_costo_nuevo_ars
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_ingreso_detalle = p_id_detalle
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
      on conflict (id_item) do update
        set costo_ingreso = excluded.costo_ingreso,
            updated_at = now()
      returning id_item
    )
    select count(*)::integer into v_unidades_actualizadas from upserted;
  end if;

  if v_es_mas_reciente then
    v_motivo_producto := case
      when v_motivo is not null then 'corrección ingreso: ' || v_motivo
      else 'corrección ingreso'
    end;

    perform sp_aplicar_ultimo_costo(
      v_det.id_producto,
      v_costo_nuevo_ars,
      v_moneda,
      v_costo_nuevo_usd,
      v_cotizacion,
      case when v_moneda = 'USD' then v_orig.cotizacion_fecha_valor else null end,
      v_motivo_producto,
      p_ip,
      v_det.tipo_ingreso <> 'consignacion'
    );

    v_costo_producto_actualizado := true;

    if v_det.tipo_ingreso <> 'consignacion' then
      select count(*)::integer
        into v_unidades_actualizadas
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_producto = v_det.id_producto
         and ip.tipo_ingreso = 'compra'
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
    end if;
  end if;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'ingreso_detalle_costo_correccion', v_id_correccion::text, 'crear',
    jsonb_build_object(
      'id_detalle', p_id_detalle,
      'id_ingreso', v_det.id_ingreso,
      'id_producto', v_det.id_producto,
      'moneda', v_moneda,
      'costo_anterior', v_costo_anterior_ars,
      'costo_nuevo', v_costo_nuevo_ars,
      'costo_anterior_usd', v_costo_anterior_usd,
      'costo_nuevo_usd', v_costo_nuevo_usd,
      'cotizacion_aplicada', v_cotizacion,
      'motivo', v_motivo,
      'unidades_actualizadas', v_unidades_actualizadas,
      'unidades_vendidas', v_unidades_vendidas,
      'costo_producto_actualizado', v_costo_producto_actualizado
    ),
    p_ip
  );

  return jsonb_build_object(
    'id_correccion', v_id_correccion,
    'unidades_actualizadas', v_unidades_actualizadas,
    'unidades_vendidas', v_unidades_vendidas,
    'costo_producto_actualizado', v_costo_producto_actualizado
  );
end;
$$;

revoke all on function sp_corregir_costo_ingreso_linea(uuid, numeric, text, inet) from public, anon;
grant execute on function sp_corregir_costo_ingreso_linea(uuid, numeric, text, inet) to authenticated;
