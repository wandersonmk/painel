import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'
import { localParaTela } from '~~/server/utils/guiaLocais'

/**
 * GET /api/admin/guia/locais (aba "Locais públicos")
 *
 * Todos os locais públicos do guia (guia.public_places), publicados ou em
 * rascunho, com o endereço das fotos (a primeira é a capa).
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const { data, error } = await guiaDb()
    .from('public_places')
    .select('*')
    .order('sort')
    .order('name')
    .limit(1000)
  if (error) return falhaGuia(error, 'locais', 'Não foi possível carregar os locais públicos.')
  return { success: true, data: { locais: (data ?? []).map(localParaTela) } }
})
