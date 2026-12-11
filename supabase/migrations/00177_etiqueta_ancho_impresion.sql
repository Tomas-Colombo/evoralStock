-- 00177_etiqueta_ancho_impresion.sql
-- Ancho de impresión por plantilla: cuántos milímetros, desde el borde izquierdo,
-- ocupa el contenido. Hay etiquetas (joyería) de 60 mm donde solo se imprime el
-- primer tercio; el offset de calibración no sirve para eso porque llega a 10 mm
-- y mueve todas las plantillas del negocio a la vez.
-- null = todo el ancho, que es como imprimían todas las plantillas hasta ahora.
--
-- Cambia la firma de las dos funciones: se borra la vieja para no dejar un
-- overload que PostgREST no sabría elegir. El parámetro nuevo tiene default, así
-- que la versión anterior de la app sigue guardando plantillas.
--
-- DOWN:
-- drop function if exists sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet);
-- drop function if exists sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet);
--
-- create or replace function sp_crear_etiqueta_plantilla(
--   p_nombre               text,
--   p_ancho_mm             numeric,
--   p_alto_mm              numeric,
--   p_mostrar_nombre       boolean default true,
--   p_mostrar_talle        boolean default true,
--   p_mostrar_sku          boolean default true,
--   p_mostrar_texto_codigo boolean default true,
--   p_ip                   inet default null
-- ) returns uuid
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant   uuid := auth_tenant_id();
--   v_actor    uuid := auth.uid();
--   v_id       uuid;
--   v_count    integer;
--   v_es_primera boolean;
-- begin
--   if not (select auth_tiene_permiso('administracion', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if p_nombre is null or length(trim(p_nombre)) < 1 or length(trim(p_nombre)) > 40 or trim(p_nombre) <> p_nombre then
--     raise exception 'plantilla-nombre-invalido' using errcode = '22023';
--   end if;
--
--   if p_ancho_mm is null or p_ancho_mm < 15 or p_ancho_mm > 300
--      or p_alto_mm is null or p_alto_mm < 10 or p_alto_mm > 300 then
--     raise exception 'plantilla-medidas-invalidas' using errcode = '22023';
--   end if;
--
--   -- Chequear límite de 20 plantillas
--   select count(*) into v_count
--     from etiqueta_plantilla
--    where id_tenant = v_tenant;
--
--   if v_count >= 20 then
--     raise exception 'plantillas-limite' using errcode = '22023';
--   end if;
--
--   -- Chequear unicidad de nombre case-insensitive
--   if exists (
--     select 1 from etiqueta_plantilla
--      where id_tenant = v_tenant and lower(nombre) = lower(trim(p_nombre))
--   ) then
--     raise exception 'plantilla-nombre-duplicado' using errcode = '23505';
--   end if;
--
--   v_es_primera := (v_count = 0);
--
--   insert into etiqueta_plantilla (
--     id_tenant, nombre, ancho_mm, alto_mm,
--     mostrar_nombre, mostrar_talle, mostrar_sku, mostrar_texto_codigo,
--     predeterminada
--   )
--   values (
--     v_tenant, trim(p_nombre), p_ancho_mm, p_alto_mm,
--     coalesce(p_mostrar_nombre, true),
--     coalesce(p_mostrar_talle, true),
--     coalesce(p_mostrar_sku, true),
--     coalesce(p_mostrar_texto_codigo, true),
--     v_es_primera
--   )
--   returning id_plantilla into v_id;
--
--   insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (
--     v_tenant, v_actor, 'etiqueta_plantilla', v_id::text, 'crear',
--     jsonb_build_object(
--       'nombre', trim(p_nombre),
--       'ancho_mm', p_ancho_mm,
--       'alto_mm', p_alto_mm,
--       'predeterminada', v_es_primera
--     ),
--     p_ip
--   );
--
--   return v_id;
-- end;
-- $$;
-- revoke all on function sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, inet) from anon, public;
-- grant execute on function sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, inet) to authenticated;
--
-- create or replace function sp_editar_etiqueta_plantilla(
--   p_id_plantilla         uuid,
--   p_nombre               text,
--   p_ancho_mm             numeric,
--   p_alto_mm              numeric,
--   p_mostrar_nombre       boolean default true,
--   p_mostrar_talle        boolean default true,
--   p_mostrar_sku          boolean default true,
--   p_mostrar_texto_codigo boolean default true,
--   p_ip                   inet default null
-- ) returns void
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_actor  uuid := auth.uid();
-- begin
--   if not (select auth_tiene_permiso('administracion', 'editar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from etiqueta_plantilla
--      where id_plantilla = p_id_plantilla and id_tenant = v_tenant
--   ) then
--     raise exception 'plantilla-no-encontrada' using errcode = '42704';
--   end if;
--
--   if p_nombre is null or length(trim(p_nombre)) < 1 or length(trim(p_nombre)) > 40 or trim(p_nombre) <> p_nombre then
--     raise exception 'plantilla-nombre-invalido' using errcode = '22023';
--   end if;
--
--   if p_ancho_mm is null or p_ancho_mm < 15 or p_ancho_mm > 300
--      or p_alto_mm is null or p_alto_mm < 10 or p_alto_mm > 300 then
--     raise exception 'plantilla-medidas-invalidas' using errcode = '22023';
--   end if;
--
--   if exists (
--     select 1 from etiqueta_plantilla
--      where id_tenant = v_tenant
--        and id_plantilla <> p_id_plantilla
--        and lower(nombre) = lower(trim(p_nombre))
--   ) then
--     raise exception 'plantilla-nombre-duplicado' using errcode = '23505';
--   end if;
--
--   update etiqueta_plantilla
--      set nombre               = trim(p_nombre),
--          ancho_mm             = p_ancho_mm,
--          alto_mm              = p_alto_mm,
--          mostrar_nombre       = coalesce(p_mostrar_nombre, true),
--          mostrar_talle        = coalesce(p_mostrar_talle, true),
--          mostrar_sku          = coalesce(p_mostrar_sku, true),
--          mostrar_texto_codigo = coalesce(p_mostrar_texto_codigo, true),
--          updated_at           = now()
--    where id_plantilla = p_id_plantilla
--      and id_tenant = v_tenant;
--
--   insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (
--     v_tenant, v_actor, 'etiqueta_plantilla', p_id_plantilla::text, 'actualizar',
--     jsonb_build_object(
--       'nombre', trim(p_nombre),
--       'ancho_mm', p_ancho_mm,
--       'alto_mm', p_alto_mm
--     ),
--     p_ip
--   );
-- end;
-- $$;
-- revoke all on function sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, inet) from anon, public;
-- grant execute on function sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, inet) to authenticated;
--
-- alter table etiqueta_plantilla drop column if exists ancho_impresion_mm;

-- ─── 1. Columna ───────────────────────────────────────────────────────
alter table etiqueta_plantilla
  add column ancho_impresion_mm numeric(5, 2)
  constraint etiqueta_plantilla_ancho_impresion_check
  check (ancho_impresion_mm is null or (ancho_impresion_mm >= 10 and ancho_impresion_mm <= ancho_mm));

-- ─── 2. sp_crear_etiqueta_plantilla (INVOKER) ────────────────────────────
drop function if exists sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, inet);

create or replace function sp_crear_etiqueta_plantilla(
  p_nombre               text,
  p_ancho_mm             numeric,
  p_alto_mm              numeric,
  p_mostrar_nombre       boolean default true,
  p_mostrar_talle        boolean default true,
  p_mostrar_sku          boolean default true,
  p_mostrar_texto_codigo boolean default true,
  p_ancho_impresion_mm   numeric default null,
  p_ip                   inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_actor    uuid := auth.uid();
  v_id       uuid;
  v_count    integer;
  v_es_primera boolean;
begin
  if not (select auth_tiene_permiso('administracion', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_nombre is null or length(trim(p_nombre)) < 1 or length(trim(p_nombre)) > 40 or trim(p_nombre) <> p_nombre then
    raise exception 'plantilla-nombre-invalido' using errcode = '22023';
  end if;

  if p_ancho_mm is null or p_ancho_mm < 15 or p_ancho_mm > 300
     or p_alto_mm is null or p_alto_mm < 10 or p_alto_mm > 300 then
    raise exception 'plantilla-medidas-invalidas' using errcode = '22023';
  end if;

  -- null = el contenido usa todo el ancho de la etiqueta.
  if p_ancho_impresion_mm is not null
     and (p_ancho_impresion_mm < 10 or p_ancho_impresion_mm > p_ancho_mm) then
    raise exception 'plantilla-ancho-impresion-invalido' using errcode = '22023';
  end if;

  -- Chequear límite de 20 plantillas
  select count(*) into v_count
    from etiqueta_plantilla
   where id_tenant = v_tenant;

  if v_count >= 20 then
    raise exception 'plantillas-limite' using errcode = '22023';
  end if;

  -- Chequear unicidad de nombre case-insensitive
  if exists (
    select 1 from etiqueta_plantilla
     where id_tenant = v_tenant and lower(nombre) = lower(trim(p_nombre))
  ) then
    raise exception 'plantilla-nombre-duplicado' using errcode = '23505';
  end if;

  v_es_primera := (v_count = 0);

  insert into etiqueta_plantilla (
    id_tenant, nombre, ancho_mm, alto_mm, ancho_impresion_mm,
    mostrar_nombre, mostrar_talle, mostrar_sku, mostrar_texto_codigo,
    predeterminada
  )
  values (
    v_tenant, trim(p_nombre), p_ancho_mm, p_alto_mm, p_ancho_impresion_mm,
    coalesce(p_mostrar_nombre, true),
    coalesce(p_mostrar_talle, true),
    coalesce(p_mostrar_sku, true),
    coalesce(p_mostrar_texto_codigo, true),
    v_es_primera
  )
  returning id_plantilla into v_id;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'etiqueta_plantilla', v_id::text, 'crear',
    jsonb_build_object(
      'nombre', trim(p_nombre),
      'ancho_mm', p_ancho_mm,
      'alto_mm', p_alto_mm,
      'ancho_impresion_mm', p_ancho_impresion_mm,
      'predeterminada', v_es_primera
    ),
    p_ip
  );

  return v_id;
end;
$$;

revoke all on function sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet) from anon, public;
grant execute on function sp_crear_etiqueta_plantilla(text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet) to authenticated;

-- ─── 3. sp_editar_etiqueta_plantilla (INVOKER) ───────────────────────────
drop function if exists sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, inet);

create or replace function sp_editar_etiqueta_plantilla(
  p_id_plantilla         uuid,
  p_nombre               text,
  p_ancho_mm             numeric,
  p_alto_mm              numeric,
  p_mostrar_nombre       boolean default true,
  p_mostrar_talle        boolean default true,
  p_mostrar_sku          boolean default true,
  p_mostrar_texto_codigo boolean default true,
  p_ancho_impresion_mm   numeric default null,
  p_ip                   inet default null
) returns void
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
begin
  if not (select auth_tiene_permiso('administracion', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not exists (
    select 1 from etiqueta_plantilla
     where id_plantilla = p_id_plantilla and id_tenant = v_tenant
  ) then
    raise exception 'plantilla-no-encontrada' using errcode = '42704';
  end if;

  if p_nombre is null or length(trim(p_nombre)) < 1 or length(trim(p_nombre)) > 40 or trim(p_nombre) <> p_nombre then
    raise exception 'plantilla-nombre-invalido' using errcode = '22023';
  end if;

  if p_ancho_mm is null or p_ancho_mm < 15 or p_ancho_mm > 300
     or p_alto_mm is null or p_alto_mm < 10 or p_alto_mm > 300 then
    raise exception 'plantilla-medidas-invalidas' using errcode = '22023';
  end if;

  -- null = el contenido usa todo el ancho de la etiqueta.
  if p_ancho_impresion_mm is not null
     and (p_ancho_impresion_mm < 10 or p_ancho_impresion_mm > p_ancho_mm) then
    raise exception 'plantilla-ancho-impresion-invalido' using errcode = '22023';
  end if;

  if exists (
    select 1 from etiqueta_plantilla
     where id_tenant = v_tenant
       and id_plantilla <> p_id_plantilla
       and lower(nombre) = lower(trim(p_nombre))
  ) then
    raise exception 'plantilla-nombre-duplicado' using errcode = '23505';
  end if;

  update etiqueta_plantilla
     set nombre               = trim(p_nombre),
         ancho_mm             = p_ancho_mm,
         alto_mm              = p_alto_mm,
         ancho_impresion_mm   = p_ancho_impresion_mm,
         mostrar_nombre       = coalesce(p_mostrar_nombre, true),
         mostrar_talle        = coalesce(p_mostrar_talle, true),
         mostrar_sku          = coalesce(p_mostrar_sku, true),
         mostrar_texto_codigo = coalesce(p_mostrar_texto_codigo, true),
         updated_at           = now()
   where id_plantilla = p_id_plantilla
     and id_tenant = v_tenant;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'etiqueta_plantilla', p_id_plantilla::text, 'actualizar',
    jsonb_build_object(
      'nombre', trim(p_nombre),
      'ancho_mm', p_ancho_mm,
      'alto_mm', p_alto_mm,
      'ancho_impresion_mm', p_ancho_impresion_mm
    ),
    p_ip
  );
end;
$$;

revoke all on function sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet) from anon, public;
grant execute on function sp_editar_etiqueta_plantilla(uuid, text, numeric, numeric, boolean, boolean, boolean, boolean, numeric, inet) to authenticated;
