-- 00213_numero_regla.sql
-- UP: número corrido por tienda en regla_precio (REQ-NR-01..02) y regla aplicada
--     en rf_ganancia_por_producto (REQ-NR-03).
--
-- DOWN:
--   drop function if exists public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer);
--   create or replace function public.rf_ganancia_por_producto(
--     p_busqueda     text default null,
--     p_id_producto  uuid default null,
--     p_id_categoria uuid default null,
--     p_filtro       text default '',
--     p_pagina       integer default 1,
--     p_tamano       integer default 20
--   ) returns table (
--     id_producto                 uuid,
--     nombre                      text,
--     sku                         text,
--     id_categoria                uuid,
--     categoria_nombre            text,
--     costo_vigente               numeric,
--     moneda                      text,
--     precio_venta                numeric,
--     ganancia_unitaria           numeric,
--     margen_pct                  numeric,
--     precio_venta_desactualizado boolean,
--     pendiente                   boolean,
--     total_count                 bigint
--   )
--   language plpgsql
--   stable
--   security invoker
--   set search_path = public, interno, pg_temp
--   as $$
--   #variable_conflict use_column
--   declare
--     v_tenant uuid := auth_tenant_id();
--     v_q      text := nullif(trim(coalesce(p_busqueda, '')), '');
--     v_q_like text;
--   begin
--     if v_tenant is null or (select auth_revendedora_id() is not null) then
--       return;
--     end if;
--
--     if v_q is not null then
--       v_q_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
--     end if;
--
--     return query
--     select
--       v.id_producto,
--       v.nombre,
--       v.sku,
--       v.id_categoria,
--       v.categoria_nombre,
--       v.costo_vigente,
--       v.moneda,
--       v.precio_venta,
--       v.ganancia_unitaria,
--       v.margen_pct,
--       v.precio_venta_desactualizado,
--       (ep.tipo = 'pendiente') as pendiente,
--       count(*) over() as total_count
--     from v_ganancia_por_producto v
--     join interno.fn_estado_precios(v_tenant) ep
--       on ep.id_producto = v.id_producto
--     where (v_q_like is null or v.nombre ilike v_q_like escape '\' or coalesce(v.sku, '') ilike v_q_like escape '\')
--       and (p_id_producto is null or v.id_producto = p_id_producto)
--       and (p_id_categoria is null or v.id_categoria = p_id_categoria)
--       and (
--         case coalesce(p_filtro, '')
--           when 'desactualizado' then ep.tipo = 'pendiente'
--           when 'sin_precio' then v.precio_venta is null or v.precio_venta = 0
--           else true
--         end
--       )
--     order by v.margen_pct desc nulls last, v.nombre asc, v.id_producto asc
--     limit greatest(1, least(coalesce(p_tamano, 20), 200))
--     offset (greatest(1, coalesce(p_pagina, 1)) - 1) * greatest(1, least(coalesce(p_tamano, 20), 200));
--   end;
--   $$;
--
--   revoke all on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) from public, anon;
--   grant execute on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) to authenticated;
--   drop trigger if exists regla_precio_numero_tr on regla_precio;
--   drop function if exists interno.tg_asignar_numero_regla();
--   drop index if exists regla_precio_tenant_numero_uk;
--   alter table regla_precio drop constraint if exists regla_precio_numero_positivo_check;
--   alter table regla_precio drop column if exists numero;
--   drop table if exists interno.regla_numero_seq;

alter table regla_precio add column numero integer;

create table interno.regla_numero_seq (
  id_tenant uuid primary key references tenant(id_tenant) on delete cascade,
  ultimo    integer not null default 0
);

alter table interno.regla_numero_seq enable row level security;

create policy regla_numero_seq_tenant_isolation on interno.regla_numero_seq
  for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_regla_numero_seq on interno.regla_numero_seq as restrictive
  for all to authenticated
  using (auth_revendedora_id() is null);

create policy regla_numero_seq_rlsp_select on interno.regla_numero_seq as restrictive
  for select to authenticated
  using ((select auth_tiene_permiso('precios', 'crear')));

create policy regla_numero_seq_rlsp_insert on interno.regla_numero_seq as restrictive
  for insert to authenticated
  with check ((select auth_tiene_permiso('precios', 'crear')));

create policy regla_numero_seq_rlsp_update on interno.regla_numero_seq as restrictive
  for update to authenticated
  using ((select auth_tiene_permiso('precios', 'crear')))
  with check ((select auth_tiene_permiso('precios', 'crear')));

create policy regla_numero_seq_rlsp_delete on interno.regla_numero_seq as restrictive
  for delete to authenticated
  using (false);

revoke all on interno.regla_numero_seq from anon, public;
grant select, insert, update on interno.regla_numero_seq to authenticated, service_role;

alter table regla_precio disable trigger regla_precio_touch;

with numeradas as (
  select
    id_regla,
    row_number() over (
      partition by id_tenant
      order by created_at asc, id_regla asc
    )::integer as rn
  from regla_precio
)
update regla_precio r
   set numero = n.rn
  from numeradas n
 where r.id_regla = n.id_regla;

alter table regla_precio enable trigger regla_precio_touch;

insert into interno.regla_numero_seq (id_tenant, ultimo)
select id_tenant, max(numero)
  from regla_precio
 group by id_tenant;

alter table regla_precio alter column numero set not null;

alter table regla_precio add constraint regla_precio_numero_positivo_check
  check (numero > 0);

create unique index regla_precio_tenant_numero_uk
  on regla_precio (id_tenant, numero);

create or replace function interno.tg_asignar_numero_regla()
returns trigger
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_num integer;
begin
  if TG_OP = 'UPDATE' then
    if OLD.numero is distinct from NEW.numero then
      raise exception 'regla-numero-inmutable' using errcode = '22023';
    end if;
    return NEW;
  end if;

  insert into interno.regla_numero_seq (id_tenant, ultimo)
  values (NEW.id_tenant, 1)
  on conflict (id_tenant)
  do update set ultimo = interno.regla_numero_seq.ultimo + 1
  returning ultimo into v_num;

  NEW.numero := v_num;
  return NEW;
end;
$$;

revoke all on function interno.tg_asignar_numero_regla() from anon, public;
grant execute on function interno.tg_asignar_numero_regla() to authenticated, service_role;

create trigger regla_precio_numero_tr
  before insert or update on regla_precio
  for each row execute function interno.tg_asignar_numero_regla();

drop function if exists public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer);

create or replace function public.rf_ganancia_por_producto(
  p_busqueda     text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_filtro       text default '',
  p_pagina       integer default 1,
  p_tamano       integer default 20
) returns table (
  id_producto                 uuid,
  nombre                      text,
  sku                         text,
  id_categoria                uuid,
  categoria_nombre            text,
  costo_vigente               numeric,
  moneda                      text,
  precio_venta                numeric,
  ganancia_unitaria           numeric,
  margen_pct                  numeric,
  precio_venta_desactualizado boolean,
  pendiente                   boolean,
  id_regla_aplicada           uuid,
  numero_regla                integer,
  regla_de_baja               boolean,
  total_count                 bigint
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant uuid := auth_tenant_id();
  v_q      text := nullif(trim(coalesce(p_busqueda, '')), '');
  v_q_like text;
begin
  if v_tenant is null or (select auth_revendedora_id() is not null) then
    return;
  end if;

  if v_q is not null then
    v_q_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select
    v.id_producto,
    v.nombre,
    v.sku,
    v.id_categoria,
    v.categoria_nombre,
    v.costo_vigente,
    v.moneda,
    v.precio_venta,
    v.ganancia_unitaria,
    v.margen_pct,
    v.precio_venta_desactualizado,
    (ep.tipo = 'pendiente') as pendiente,
    r.id_regla as id_regla_aplicada,
    r.numero as numero_regla,
    (r.fecha_baja is not null) as regla_de_baja,
    count(*) over() as total_count
  from v_ganancia_por_producto v
  join interno.fn_estado_precios(v_tenant) ep
    on ep.id_producto = v.id_producto
  left join regla_precio r
    on r.id_regla = ep.id_regla_margen_aplicada
   and r.id_tenant = v_tenant
  where (v_q_like is null or v.nombre ilike v_q_like escape '\' or coalesce(v.sku, '') ilike v_q_like escape '\')
    and (p_id_producto is null or v.id_producto = p_id_producto)
    and (p_id_categoria is null or v.id_categoria = p_id_categoria)
    and (
      case coalesce(p_filtro, '')
        when 'desactualizado' then ep.tipo = 'pendiente'
        when 'sin_precio' then v.precio_venta is null or v.precio_venta = 0
        else true
      end
    )
  order by v.margen_pct desc nulls last, v.nombre asc, v.id_producto asc
  limit greatest(1, least(coalesce(p_tamano, 20), 200))
  offset (greatest(1, coalesce(p_pagina, 1)) - 1) * greatest(1, least(coalesce(p_tamano, 20), 200));
end;
$$;

revoke all on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) to authenticated;
