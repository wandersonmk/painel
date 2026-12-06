import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/eventos/excluir
 * body: { id }
 *
 * Exclui um evento OFICIAL. Evento de loja não é apagado pelo painel (o lojista é o
 * dono): para tirar do guia, use ocultar. O banner continua guardado no armazenamento.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ id?: unknown }>(event)
  const id = String(body?.id ?? '')
  if (!UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })

  const { data, error } = await guiaDb().from('public_events').delete().eq('id', id).is('organization_id', null).select('id')
  if (error) return falhaGuia(error, 'eventos:excluir', 'Não foi possível excluir o evento.')
  if (!data?.length) return { success: false, error: 'Evento não encontrado (evento de loja não é excluído por aqui: use Ocultar).' }
  return { success: true }
})
