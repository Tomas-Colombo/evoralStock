-- 00189_numero_venta.sql
-- UP: Número corrido por tienda en venta (REQ-NV-01..02).
--     1. venta.numero integer (nullable inicialmente para backfill).
--     2. interno.venta_numero_seq: contador por tenant en schema interno
--        (no expuesto por PostgREST), con FK a tenant on delete cascade, RLS y grants mínimos.
--     3. Backfill cronológico (fecha, created_at, id_venta) en una sola sentencia
--        con row_number() por tenant, desactivando venta_touch para preservar updated_at.
--     4. NOT NULL, check > 0 y unique (id_tenant, numero).
--     5. Trigger BEFORE INSERT OR UPDATE (INVOKER, search_path fijo) que asigna
--        siempre al insertar e impide modificar numero al actualizar ('venta-inmutable').
--
-- DOWN:
--   drop trigger if exists venta_numero_tr on venta;
--   drop function if exists interno.tg_asignar_numero_venta();
--   drop index if exists venta_tenant_numero_uk;
--   alter table venta drop constraint if exists venta_numero_positivo_check;
--   alter table venta drop column if exists numero;
--   drop policy if exists venta_numero_seq_rlsp_delete on interno.venta_numero_seq;
--   drop policy if exists venta_numero_seq_rlsp_update on interno.venta_numero_seq;
--   drop policy if exists venta_numero_seq_rlsp_insert on interno.venta_numero_seq;
--   drop policy if exists venta_numero_seq_rlsp_select on interno.venta_numero_seq;
--   drop policy if exists restrict_revendedora_venta_numero_seq on interno.venta_numero_seq;
--   drop policy if exists venta_numero_seq_tenant_isolation on interno.venta_numero_seq;
--   drop table if exists interno.venta_numero_seq;

-- ─── 1. Columna numero en venta ──────────────────────────────────────
alter table venta add column if not exists numero integer;

-- ─── 2. Contador por tenant en schema interno ────────────────────────
create table if not exists interno.venta_numero_seq (
  id_tenant uuid primary key references tenant(id_tenant) on delete cascade,
  ultimo    integer not null default 0
);

alter table interno.venta_numero_seq enable row level security;

create policy venta_numero_seq_tenant_isolation on interno.venta_numero_seq
  for all to authenticated
  using (id_tenant = auth_tenant_id())
  with check (id_tenant = auth_tenant_id());

create policy restrict_revendedora_venta_numero_seq on interno.venta_numero_seq as restrictive
  for all to authenticated
  using (auth_revendedora_id() is null);

create policy venta_numero_seq_rlsp_select on interno.venta_numero_seq as restrictive
  for select to authenticated
  using ((select auth_tiene_permiso('ventas', 'crear')));

create policy venta_numero_seq_rlsp_insert on interno.venta_numero_seq as restrictive
  for insert to authenticated
  with check ((select auth_tiene_permiso('ventas', 'crear')));

create policy venta_numero_seq_rlsp_update on interno.venta_numero_seq as restrictive
  for update to authenticated
  using ((select auth_tiene_permiso('ventas', 'crear')))
  with check ((select auth_tiene_permiso('ventas', 'crear')));

create policy venta_numero_seq_rlsp_delete on interno.venta_numero_seq as restrictive
  for delete to authenticated
  using (false);

revoke all on interno.venta_numero_seq from anon, public;
grant usage on schema interno to service_role;
grant select, insert, update on interno.venta_numero_seq to authenticated, service_role;

-- ─── 3. Backfill cronológico preservando updated_at ──────────────────
alter table venta disable trigger venta_touch;

with numeradas as (
  select
    id_venta,
    row_number() over (
      partition by id_tenant
      order by fecha asc, created_at asc, id_venta asc
    )::integer as rn
  from venta
  where numero is null
)
update venta v
   set numero = n.rn
  from numeradas n
 where v.id_venta = n.id_venta;

alter table venta enable trigger venta_touch;

insert into interno.venta_numero_seq (id_tenant, ultimo)
select id_tenant, max(numero)
  from venta
 group by id_tenant
on conflict (id_tenant)
do update set ultimo = greatest(interno.venta_numero_seq.ultimo, excluded.ultimo);

-- ─── 4. Restricciones e índice único ─────────────────────────────────
alter table venta alter column numero set not null;

alter table venta add constraint venta_numero_positivo_check
  check (numero > 0);

create unique index if not exists venta_tenant_numero_uk
  on venta (id_tenant, numero);

-- ─── 5. Trigger de asignación e inmutabilidad ────────────────────────
create or replace function interno.tg_asignar_numero_venta()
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
      raise exception 'venta-inmutable: no se puede modificar el numero de venta'
        using errcode = '22023';
    end if;
    return NEW;
  end if;

  -- TG_OP = 'INSERT': asigna siempre e ignora cualquier valor recibido.
  insert into interno.venta_numero_seq (id_tenant, ultimo)
  values (NEW.id_tenant, 1)
  on conflict (id_tenant)
  do update set ultimo = interno.venta_numero_seq.ultimo + 1
  returning ultimo into v_num;

  NEW.numero := v_num;
  return NEW;
end;
$$;

revoke all on function interno.tg_asignar_numero_venta() from anon, public;
grant execute on function interno.tg_asignar_numero_venta() to authenticated, service_role;

drop trigger if exists venta_numero_tr on venta;
create trigger venta_numero_tr
  before insert or update on venta
  for each row execute function interno.tg_asignar_numero_venta();
