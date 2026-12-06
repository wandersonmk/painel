import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'
import { COLUNAS_EVENTO_ADMIN, eventoParaTela } from '~~/server/utils/guiaEventos'

/**
 * GET /api/admin/guia/eventos (aba "Eventos e locais" > Eventos)
 *
 * Eventos do guia: os oficiais e os das lojas, por vir e encerrados (os encerrados há
 * mais de 120 dias ficam de fora da tela, mas continuam no banco), com a loja de cada um
 * e o endereço do banner.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const desde = new Date(Date.now() - 120 * 86_400_000).toISOString()
  const { data, error } = await guiaDb()
    .from('public_events')
    .select(COLUNAS_EVENTO_ADMIN)
    .gt('ends_at', desde)
    .order('starts_at', { ascending: true })
    .limit(2000)
  if (error) return falhaGuia(error, 'eventos', 'Não foi possível carregar os eventos.')
  return { success: true, data: { eventos: (data ?? []).map(eventoParaTela) } }
})
