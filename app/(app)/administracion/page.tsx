import Link from 'next/link'
import { Topbar } from '@/components/shell/Topbar'
import { hasModuleAccess } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { capacidades, modulosDePermisoVisibles } from '@/lib/modulos/capacidades'
import {
  listRoles,
  listUsuarios,
} from '@/lib/dal/administracion/administracion'
import {
  getEtiquetaConfig,
  listEtiquetaPlantillas,
} from '@/lib/dal/etiquetas/etiquetas'
import { getAnchoTicket } from '@/lib/dal/configuracion/ticket'
import { CambiarPasswordCard } from './_components/CambiarPasswordCard'
import { ConfiguracionLogoCard } from './_components/ConfiguracionLogoCard'
import { ConfiguracionEtiquetasCard } from './_components/ConfiguracionEtiquetasCard'
import { ConfiguracionTicketCard } from './_components/ConfiguracionTicketCard'
import { PlantillasEtiquetaCard } from './_components/PlantillasEtiquetaCard'
import { RolesModal } from './_components/RolesModal'
import { TARJETA_ACCESO_CLASS, TarjetaAccesoContenido } from './_components/TarjetaAcceso'

function cardLink(c: { href: string; label: string; value: string }) {
  return (
    <Link key={c.href} href={c.href} className={TARJETA_ACCESO_CLASS}>
      <TarjetaAccesoContenido label={c.label} value={c.value} />
    </Link>
  )
}

export default async function AdministracionHome() {
  const session = await verifySession()
  const cap = capacidades(session.modulosHabilitados)
  const modulosVisibles = modulosDePermisoVisibles(cap)
  const [usuarios, roles, etiquetaConfig, plantillas, anchoTicket] = await Promise.all([
    listUsuarios(),
    listRoles(),
    getEtiquetaConfig(),
    listEtiquetaPlantillas(),
    getAnchoTicket(),
  ])
  const canCreate = hasModuleAccess(session, 'administracion', 'crear')
  const canEdit = hasModuleAccess(session, 'administracion', 'editar')
  const canDelete = hasModuleAccess(session, 'administracion', 'eliminar')

  // Roles no está acá: es un pop-up (`RolesModal`), no una ruta. Módulos
  // tampoco: lo que el cliente contrató lo decide el operador, no el admin
  // del tenant (antes podía habilitarse un módulo que no pagó).
  const cards = [
    { href: '/administracion/usuarios', label: 'Usuarios', value: usuarios.length.toString() },
    { href: '/administracion/auditoria', label: 'Auditoría', value: 'Ver' },
  ]

  return (
    <>
      <Topbar title="Configuración" session={session} />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {cards.slice(0, 1).map(cardLink)}
          <RolesModal
            roles={cap.revendedoras ? roles : roles.filter((r) => r.nombre !== 'Revendedora')}
            modulosVisibles={modulosVisibles}
          />
          {cards.slice(1).map(cardLink)}
        </section>

        <ConfiguracionLogoCard logoActual={session.marca.logoUrl} canEdit={canEdit} />
        <ConfiguracionTicketCard inicial={anchoTicket} canEdit={canEdit} />
        <ConfiguracionEtiquetasCard inicial={etiquetaConfig} canEdit={canEdit} />
        <PlantillasEtiquetaCard
          plantillas={plantillas}
          config={etiquetaConfig}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
        <CambiarPasswordCard />
      </main>
    </>
  )
}
