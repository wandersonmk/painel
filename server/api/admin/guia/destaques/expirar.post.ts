import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/destaques/expirar
 *
 * Desliga os destaques com prazo vencido (anúncios e lojas): is_featured e
 * featured_until <= agora. Não há rotina automática: a aba Destaques chama
 * esta rota sempre que abre (mesmo comportamento do admin antigo do guia).
 * Devolve quantos saíram de cada tipo.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()
  const agora = new Date().toISOString()
  const desligar = { is_featured: false, featured_until: null, featured_at: null }

  const [anuncios, lojas] = await Promise.all([
    db.from('catalog_items').update(desligar).eq('is_featured', true).lte('featured_until', agora).select('id'),
    db.from('marketplace_stores').update(desligar).eq('is_featured', true).lte('featured_until', agora).select('organization_id'),
  ])
  if (anuncios.error) return falhaGuia(anuncios.error, 'destaques:expirar-anuncios', 'Não foi possível desligar os anúncios com destaque vencido.')
  if (lojas.error) return falhaGuia(lojas.error, 'destaques:expirar-lojas', 'Não foi possível desligar as lojas com destaque vencido.')

  return { success: true, data: { anuncios: anuncios.data?.length ?? 0, lojas: lojas.data?.length ?? 0 } }
})
