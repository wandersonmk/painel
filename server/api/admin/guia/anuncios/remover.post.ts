import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaAnuncioGuia, textoGuia, UUID_GUIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/anuncios/remover { org, id }
 *
 * Exclui um anúncio da loja pelo painel (como o "Excluir" da loja no guia): o
 * anúncio sai do guia na hora, as fotos saem do anúncio e os arquivos continuam
 * guardados no armazenamento. O histórico de moderação continua (sem o vínculo).
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const org = textoGuia(body?.org)
  const id = textoGuia(body?.id)
  if (!UUID_GUIA_RE.test(org) || !UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'Anúncio inválido.' })

  const { data, error } = await guiaDb().from('catalog_items').delete().eq('id', id).eq('organization_id', org).select('id')
  if (error) return falhaAnuncioGuia(error, 'anuncios:remover', 'Não foi possível remover o anúncio.')
  if (!data?.length) return { success: false, error: 'Anúncio não encontrado nesta loja.' }
  return { success: true, data: { id } }
})
