import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'
import { LIMITE_ANUNCIOS_MAX, LIMITE_ANUNCIOS_MIN, inteiroGuia } from '~~/server/utils/guiaPlanos'

/**
 * POST /api/admin/guia/planos/limite-agzap
 * body: { limite }
 *
 * Limite de anúncios no ar de quem tem o app Agzap com o guia (assinatura paga da Agzap em
 * dia). Vale na hora para todas essas lojas (o banco ajusta os anúncios no ar). O limite
 * específico de uma empresa continua valendo acima deste.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const limite = inteiroGuia(body?.limite, LIMITE_ANUNCIOS_MIN, LIMITE_ANUNCIOS_MAX)
  if (limite === null) return { success: false, error: `Limite inválido: de ${LIMITE_ANUNCIOS_MIN} a ${LIMITE_ANUNCIOS_MAX}.` }

  const { data, error } = await guiaDb()
    .from('assinatura_config')
    .update({ limite_agzap_padrao: limite })
    .eq('id', true)
    .select('limite_agzap_padrao, updated_at')
    .maybeSingle()
  if (error) return falhaGuia(error, 'planos:limite-agzap', 'Não foi possível salvar o limite da Agzap.')
  if (!data) return { success: false, error: 'A configuração da assinatura do guia não foi encontrada no banco.' }
  return { success: true, data: { config: data } }
})
