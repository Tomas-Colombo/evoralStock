/**
 * Tipos TS de administración (Etapa 9). Contra tablas ya existentes
 * (rol, usuario, modulo, tenant_modulo, auditoria) + 00029.
 */

export type UsuarioEstado = 'activo' | 'inactivo' | 'invitado'

export const USUARIO_ESTADO_LABEL: Record<UsuarioEstado, string> = {
  activo: 'Activo',
  inactivo: 'Inactivo',
  invitado: 'Invitado',
}

export interface RolRow {
  id_rol: string
  id_tenant: string
  nombre: string
  permisos: Record<string, string[]>
  created_at: string
  updated_at: string
}

export interface UsuarioRow {
  id_usuario: string
  id_tenant: string
  email: string
  nombre_completo: string | null
  id_rol: string | null
  estado_usuario: UsuarioEstado
  created_at: string
  updated_at: string
}

export interface UsuarioConRol extends UsuarioRow {
  rol: { id_rol: string; nombre: string } | null
}

export interface AuditoriaRow {
  id_auditoria: string
  id_tenant: string
  id_usuario: string | null
  entidad: string
  entidad_id: string | null
  accion: string
  cambios: Record<string, unknown>
  ts: string
  ip: string | null
}

export interface AuditoriaConActor extends AuditoriaRow {
  actor_email: string | null
  actor_nombre: string | null
}

/**
 * Catálogo de acciones por módulo. Se usa para el editor de permisos:
 * el operador ticka las acciones que el rol puede hacer en cada módulo.
 * Las claves deben coincidir con `moduloCodigo` del seed y los valores
 * con lo que cada guard/action valida.
 */
const _CATALOGO = {
  inventario: ['ver', 'crear', 'editar', 'eliminar', 'ver_ingresos', 'ver_proveedores', 'ver_costos', 'cargar_costos'],
  precios: ['ver', 'crear', 'editar', 'eliminar', 'editar_cotizacion', 'ver_margenes'],
  // `eliminar` = marcar una cuota como incobrable. Faltaba desde el primer
  // commit: la action lo exigía y ningún rol podía tenerlo, ni el admin.
  ventas: ['ver', 'crear', 'editar', 'eliminar', 'ver_historial'],
  consignaciones: ['ver', 'crear', 'editar', 'eliminar'],
  rendiciones: ['ver', 'crear', 'editar'],
  gastos: ['ver', 'crear', 'editar'],
  reportes: ['ver'],
  administracion: ['ver', 'crear', 'editar', 'eliminar'],
  revendedoras: ['ver', 'crear', 'editar', 'eliminar', 'liquidar', 'ver_propio', 'vender'],
  ayuda: ['consultar'],
  cuenta_corriente: ['ver', 'pagar', 'editar'],
} as const satisfies Record<string, readonly string[]>

export const CATALOGO_PERMISOS: typeof _CATALOGO & Record<string, readonly string[]> = _CATALOGO

export type ModuloPermiso = keyof typeof _CATALOGO

export type Permiso = {
  [M in ModuloPermiso]: `${M}.${(typeof _CATALOGO)[M][number]}`
}[ModuloPermiso]

/**
 * Helper tipado para consumidores que indexan con string (ej. scripts o e2e).
 */
export function accionesDelModulo(modulo: string): readonly string[] | undefined {
  if (Object.hasOwn(CATALOGO_PERMISOS, modulo)) {
    return CATALOGO_PERMISOS[modulo as ModuloPermiso]
  }
  return undefined
}

export const MODULO_NOMBRE: Record<string, string> = {
  inventario: 'Inventario',
  precios: 'Precios y cuentas',
  ventas: 'Ventas',
  consignaciones: 'Consignaciones',
  rendiciones: 'Rendiciones',
  gastos: 'Gastos',
  reportes: 'Reportes',
  administracion: 'Administración',
  revendedoras: 'Revendedores',
  ayuda: 'Ayuda',
  cuenta_corriente: 'Cuenta corriente',
}

export const ACCION_LABEL: Record<string, string> = {
  ver: 'Ver',
  crear: 'Crear',
  editar: 'Editar',
  eliminar: 'Eliminar',
  ver_ingresos: 'Ver ingresos',
  ver_proveedores: 'Ver proveedores',
  ver_costos: 'Ver costos',
  cargar_costos: 'Cargar costos',
  ver_margenes: 'Ver márgenes',
  editar_cotizacion: 'Editar cotización',
  ver_historial: 'Ver historial',
  liquidar: 'Liquidar',
  ver_propio: 'Ver propio',
  vender: 'Vender',
  consultar: 'Consultar',
  pagar: 'Pagar',
}

export const ACCION_AYUDA: Record<string, string> = {
  'inventario.crear':
    'Permite cargar productos nuevos y registrar ingresos de mercadería.',
  'precios.ver':
    'Abre la configuración de precios (reglas, cuentas de cobro, cotización y control). No hace falta para vender.',
  ver_ingresos: 'Permite ver el historial y detalle de ingresos de mercadería.',
  ver_proveedores:
    'Permite ver el listado y fichas de proveedores y seleccionarlos en formularios.',
  ver_costos: 'Permite ver los costos de compra en el catálogo, fichas y remitos.',
  cargar_costos:
    'Permite ingresar costos en altas y remitos. Requiere que también tengas permiso para ver costos.',
  ver_margenes:
    'Permite ver márgenes comerciales y reglas de precio en listados y reportes.',
  editar_cotizacion:
    'Permite modificar la cotización del dólar y alternar entre modo automático o manual.',
  ver_historial:
    'Permite ver ventas, devoluciones y totales de días anteriores. Con acceso a Precios y cuentas, también los descuentos otorgados. Sin este permiso solo se ve lo de hoy y se puede buscar una venta puntual.',
  liquidar: 'Permite generar liquidaciones de comisiones para revendedores.',
  consultar: 'Permite consultar al asistente de ayuda.',
  'cuenta_corriente.ver': 'Permite ver saldos, vencimientos y pagos de cuenta corriente.',
  pagar: 'Permite registrar y anular pagos a proveedores.',
  'cuenta_corriente.editar':
    'Permite definir la condición de pago del proveedor, cambiar la de un ingreso y cargar saldos iniciales.',
}
