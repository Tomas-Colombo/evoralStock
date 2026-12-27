-- 00202_alertas_cuenta_corriente.sql
-- Deuda vencida con proveedores para el aviso de Cuenta corriente.
--
-- DOWN:
-- drop function if exists rf_alertas_cta_cte_vencidas(integer);

-- Una fila por proveedor y moneda (pesos y dólares no se suman), de lo vencido
-- hace más tiempo a lo más reciente. Sin plazo cargado no hay vencimiento y no
-- aparece. Qué está vencido lo decide rf_cta_cte_proveedor_cargos, que además
-- controla el permiso y que el módulo esté habilitado.
create or replace function rf_alertas_cta_cte_vencidas(
  p_limite integer default 50
)
returns table (
  id_proveedor          uuid,
  nombre                text,
  moneda                text,
  vencimientos          bigint,
  monto_vencido         numeric,
  vencimiento_mas_viejo date,
  dias_vencido          integer,
  total_count           bigint
)
language sql
stable
security invoker
set search_path = public, extensions, pg_temp
as $$
  select
    c.id_proveedor,
    p.nombre,
    c.moneda,
    -- Las partes de un mismo remito son una sola factura.
    count(distinct coalesce(nullif(c.numero_remito, ''), c.id_cargo::text)),
    sum(c.resta),
    min(c.fecha_vencimiento),
    fn_hoy_tenant() - min(c.fecha_vencimiento),
    count(*) over ()
  from rf_cta_cte_proveedor_cargos(null) c
  join proveedor p on p.id_proveedor = c.id_proveedor
  where c.vencido
  group by c.id_proveedor, p.nombre, c.moneda
  order by min(c.fecha_vencimiento), sum(c.resta) desc, c.id_proveedor, c.moneda
  limit least(greatest(coalesce(p_limite, 50), 1), 100);
$$;

revoke all on function rf_alertas_cta_cte_vencidas(integer) from public, anon;
grant execute on function rf_alertas_cta_cte_vencidas(integer) to authenticated;
