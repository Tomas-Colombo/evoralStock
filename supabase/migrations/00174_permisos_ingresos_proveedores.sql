-- 00174_permisos_ingresos_proveedores.sql
-- Backfill de permisos finos inventario.ver_ingresos e inventario.ver_proveedores:
-- todo rol con inventario 'crear' o 'editar' recibe ambos permisos.
-- Un rol con solo 'ver' NO los recibe.
--
-- DOWN:
-- update rol set permisos = jsonb_set(permisos, '{inventario}', (permisos -> 'inventario') - 'ver_ingresos') where jsonb_typeof(permisos -> 'inventario') = 'array' and (permisos -> 'inventario') ? 'ver_ingresos';
-- update rol set permisos = jsonb_set(permisos, '{inventario}', (permisos -> 'inventario') - 'ver_proveedores') where jsonb_typeof(permisos -> 'inventario') = 'array' and (permisos -> 'inventario') ? 'ver_proveedores';

update rol
   set permisos = jsonb_set(permisos, '{inventario}', (permisos -> 'inventario') || '["ver_ingresos"]'::jsonb)
 where jsonb_typeof(permisos -> 'inventario') = 'array'
   and ((permisos -> 'inventario') ? 'crear' or (permisos -> 'inventario') ? 'editar')
   and not (permisos -> 'inventario') ? 'ver_ingresos';

update rol
   set permisos = jsonb_set(permisos, '{inventario}', (permisos -> 'inventario') || '["ver_proveedores"]'::jsonb)
 where jsonb_typeof(permisos -> 'inventario') = 'array'
   and ((permisos -> 'inventario') ? 'crear' or (permisos -> 'inventario') ? 'editar')
   and not (permisos -> 'inventario') ? 'ver_proveedores';
