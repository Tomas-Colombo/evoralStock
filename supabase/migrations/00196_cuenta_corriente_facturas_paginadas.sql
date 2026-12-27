-- 00196_cuenta_corriente_facturas_paginadas.sql
-- Facturas de la cuenta de un proveedor, filtradas y paginadas en la base.
-- La pantalla traía todos los cargos del proveedor y cortaba la página en memoria.
--
-- DOWN:
-- drop function if exists rf_cta_cte_proveedor_facturas_paginado(uuid, text, text, text, date, date, integer, integer);

-- Pagina por FACTURA (mismo remito y moneda), no por cargo: una factura en partes
-- nunca queda cortada entre dos páginas. Devuelve las filas de los grupos de la
-- página; el agrupado visual lo hace `agruparCargos`, con el mismo criterio y orden.
--
-- Los filtros se aplican DESPUÉS de imputar: la imputación reparte los pagos entre
-- todas las facturas, así que filtrar antes cambiaría cuánto resta de cada una.
create or replace function rf_cta_cte_proveedor_facturas_paginado(
  p_id_proveedor   uuid,
  p_estado         text default 'todas',
  p_moneda         text default null,
  p_remito         text default null,
  p_desde          date default null,
  p_hasta          date default null,
  p_limite         integer default 25,
  p_desplazamiento integer default 0
)
returns table (
  sin_valorizar     boolean,
  id_cargo          uuid,
  id_proveedor      uuid,
  origen            text,
  id_ingreso        uuid,
  numero_remito     text,
  numero_parte      integer,
  fecha             date,
  fecha_vencimiento date,
  moneda            text,
  total             numeric,
  dirigido          numeric,
  a_cuenta          numeric,
  pagado            numeric,
  resta             numeric,
  vencido           boolean,
  total_count       bigint
)
language plpgsql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_limite integer := least(greatest(coalesce(p_limite, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_estado text := coalesce(nullif(btrim(p_estado), ''), 'todas');
  v_moneda text := nullif(btrim(coalesce(p_moneda, '')), '');
  v_remito text := nullif(btrim(coalesce(p_remito, '')), '');
begin
  if not (select auth_tiene_permiso('cuenta_corriente', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  -- Con proveedor null, rf_cta_cte_proveedor_cargos devuelve los de todos.
  if p_id_proveedor is null
     or v_estado not in ('todas', 'pendientes', 'vencidas', 'pagadas', 'falta_costo')
     or (v_moneda is not null and v_moneda not in ('ARS', 'USD')) then
    raise exception 'payload-invalido' using errcode = '22023';
  end if;

  if not fn_modulo_habilitado(v_tenant, 'cuenta_corriente') then
    return;
  end if;

  return query
  with filas as (
    select
      false as sin_valorizar,
      case
        when c.origen = 'saldo_inicial' then 'si::' || c.id_cargo
        when nullif(c.numero_remito, '') is not null
          then 'remito::' || c.numero_remito || '::' || c.moneda
        else 'ingreso::' || c.id_cargo
      end as clave,
      c.id_cargo, c.id_proveedor, c.origen, c.id_ingreso, c.numero_remito,
      c.numero_parte::integer as numero_parte, c.fecha, c.fecha_vencimiento, c.moneda,
      c.total, c.dirigido, c.a_cuenta, c.pagado, c.resta, c.vencido
    from rf_cta_cte_proveedor_cargos(p_id_proveedor) c
    union all
    select
      true,
      'sv::' || s.id_ingreso,
      null::uuid, p_id_proveedor, 'ingreso', s.id_ingreso, s.numero_remito,
      s.numero_parte, s.fecha, s.fecha_vencimiento, s.moneda,
      null::numeric, null::numeric, null::numeric, null::numeric, null::numeric, false
    from rf_cta_cte_proveedor_sin_valorizar(p_id_proveedor) s
  ),
  grupos as (
    select
      f.clave,
      min(f.fecha) as fecha,
      min(f.moneda) as moneda,
      min(f.numero_remito) as numero_remito,
      bool_or(f.sin_valorizar) as falta_costo,
      bool_or(f.vencido) as vencido,
      coalesce(sum(f.resta), 0) as resta
    from filas f
    group by f.clave
  ),
  filtrados as (
    select g.clave, g.fecha, (g.falta_costo or g.resta > 0) as abierta
    from grupos g
    where (v_moneda is null or g.moneda = v_moneda)
      and (p_desde is null or g.fecha >= p_desde)
      and (p_hasta is null or g.fecha <= p_hasta)
      and (
        v_remito is null
        or g.numero_remito ilike '%' || replace(replace(replace(v_remito, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
      and case v_estado
        when 'pendientes'  then not g.falta_costo and g.resta > 0
        when 'vencidas'    then g.vencido
        when 'pagadas'     then not g.falta_costo and g.resta <= 0
        when 'falta_costo' then g.falta_costo
        else true
      end
  ),
  -- Abiertas de la más vieja a la más nueva; después las pagadas, al revés.
  numerados as (
    select
      x.clave,
      row_number() over (
        order by
          x.abierta desc,
          case when x.abierta then x.fecha end asc,
          case when not x.abierta then x.fecha end desc,
          x.clave collate "C" asc
      ) as posicion,
      count(*) over () as total_count
    from filtrados x
  )
  select
    f.sin_valorizar, f.id_cargo, f.id_proveedor, f.origen, f.id_ingreso,
    f.numero_remito, f.numero_parte, f.fecha, f.fecha_vencimiento, f.moneda,
    f.total, f.dirigido, f.a_cuenta, f.pagado, f.resta, f.vencido,
    n.total_count
  from numerados n
  join filas f on f.clave = n.clave
  where n.posicion > v_offset
    and n.posicion <= v_offset + v_limite
  order by n.posicion asc, f.fecha asc, f.id_cargo asc;
end;
$$;

revoke all on function rf_cta_cte_proveedor_facturas_paginado(uuid, text, text, text, date, date, integer, integer) from public, anon;
grant execute on function rf_cta_cte_proveedor_facturas_paginado(uuid, text, text, text, date, date, integer, integer) to authenticated;
