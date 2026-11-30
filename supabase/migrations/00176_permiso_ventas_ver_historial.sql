-- 00176_permiso_ventas_ver_historial.sql
-- Backfill del permiso fino ventas.ver_historial:
-- todo rol con ventas 'editar' o 'eliminar' recibe 'ver_historial'.
-- Un rol con solo 'ver' (o 'ver' + 'crear') NO lo recibe.
--
-- DOWN:
-- update rol set permisos = jsonb_set(permisos, '{ventas}', (permisos -> 'ventas') - 'ver_historial') where jsonb_typeof(permisos -> 'ventas') = 'array' and (permisos -> 'ventas') ? 'ver_historial';

update rol
   set permisos = jsonb_set(permisos, '{ventas}', (permisos -> 'ventas') || '["ver_historial"]'::jsonb)
 where jsonb_typeof(permisos -> 'ventas') = 'array'
   and ((permisos -> 'ventas') ? 'editar' or (permisos -> 'ventas') ? 'eliminar')
   and not (permisos -> 'ventas') ? 'ver_historial';
