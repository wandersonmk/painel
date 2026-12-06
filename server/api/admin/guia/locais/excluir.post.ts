import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/locais/excluir
 * body: { id }
 *
 * Exclui o local público. As fotos continuam guardadas no armazenamento
 * (mesmo comportamento do admin antigo do guia).
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ id?: unknown }>(event)
  const id = String(body?.id ?? '')
  if (!UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })

  const { data, error } = await guiaDb().from('public_places').delete().eq('id', id).select('id')
  if (error) return falhaGuia(error, 'locais:excluir', 'Não foi possível excluir o local.')
  if (!data?.length) return { success: false, error: 'Local não encontrado.' }
  return { success: true }
})
