-- 00190_ingreso_por_partes.sql
-- UP: Permite cargar una factura/remito en múltiples partes correlativas.
--     1. ingreso_mercaderia.numero_parte smallint not null default 1 check (numero_parte >= 1).
--     2. Reemplaza el índice único ingreso_mercaderia_remito_uniq (00038) para
--        incluir numero_parte en la clave de unicidad.
--
-- DOWN:
--   drop index if exists ingreso_mercaderia_remito_uniq;
--   update ingreso_mercaderia
--     set numero_remito = numero_remito || '-parte-' || numero_parte::text
--     where numero_remito is not null and numero_parte > 1;
--   alter table ingreso_mercaderia drop constraint if exists ingreso_mercaderia_numero_parte_check;
--   alter table ingreso_mercaderia drop column if exists numero_parte;
--   create unique index if not exists ingreso_mercaderia_remito_uniq
--     on ingreso_mercaderia (
--       id_tenant,
--       coalesce(id_proveedor, '00000000-0000-0000-0000-000000000000'::uuid),
--       numero_remito
--     )
--     where numero_remito is not null;
--   comment on index ingreso_mercaderia_remito_uniq is
--     'Remito único por (tenant, proveedor); numero_remito null no participa. Un mismo remito puede repetirse entre proveedores distintos, no dentro del mismo.';

alter table ingreso_mercaderia
  add column if not exists numero_parte smallint not null default 1
  constraint ingreso_mercaderia_numero_parte_check check (numero_parte >= 1);

drop index if exists ingreso_mercaderia_remito_uniq;

create unique index ingreso_mercaderia_remito_uniq
  on ingreso_mercaderia (
    id_tenant,
    coalesce(id_proveedor, '00000000-0000-0000-0000-000000000000'::uuid),
    numero_remito,
    numero_parte
  )
  where numero_remito is not null;

comment on index ingreso_mercaderia_remito_uniq is
  'Remito único por (tenant, proveedor, numero_parte); numero_remito null no participa. Permite cargar una factura/remito en múltiples partes correlativas.';
