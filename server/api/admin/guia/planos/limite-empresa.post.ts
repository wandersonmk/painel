import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, textoGuia } from '~~/server/utils/guia'
import { LIMITE_ANUNCIOS_MAX, LIMITE_ANUNCIOS_MIN, inteiroGuia } from '~~/server/utils/guiaPlanos'

/**
 * POST /api/admin/guia/planos/limite-empresa
 * body: { organizationId, limite: number | null, motivo? }
 *
 * Limite específico de anúncios no ar de uma empresa (vale no lugar do plano e do padrão da
 * Agzap). limite null = tira o específico e volta a valer o limite normal.
 * A empresa precisa ter loja no guia (o limite fica preso à loja).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default defineEventHandler(async (event) => {
  const adminId = await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)

  const organizationId = textoGuia(body?.organizationId)
  if (!UUID.test(organizationId)) return { success: false, error: 'Escolha a empresa.' }
  const motivo = textoGuia(body?.motivo).slice(0, 300)
  const db = guiaDb()

  if (body?.limite === null || body?.limite === '') {
    const { error } = await db.from('limites_empresa').delete().eq('organization_id', organizationId)
    if (error) return falhaGuia(error, 'planos:limite-empresa', 'Não foi possível tirar o limite da empresa.')
    return { success: true, data: { removido: true } }
  }

  const limite = inteiroGuia(body?.limite, LIMITE_ANUNCIOS_MIN, LIMITE_ANUNCIOS_MAX)
  if (limite === null) return { success: false, error: `Limite inválido: de ${LIMITE_ANUNCIOS_MIN} a ${LIMITE_ANUNCIOS_MAX}.` }

  const { data: loja, error: erroLoja } = await db.from('marketplace_stores').select('organization_id').eq('organization_id', organizationId).maybeSingle()
  if (erroLoja) return falhaGuia(erroLoja, 'planos:limite-empresa:loja', 'Não foi possível conferir a loja da empresa.')
  if (!loja) return { success: false, error: 'Esta empresa ainda não tem loja no guia.' }

  const { data, error } = await db
    .from('limites_empresa')
    .upsert({ organization_id: organizationId, limite_anuncios: limite, motivo, definido_por: adminId }, { onConflict: 'organization_id' })
    .select('organization_id, limite_anuncios, motivo, updated_at')
    .maybeSingle()
  if (error) return falhaGuia(error, 'planos:limite-empresa', 'Não foi possível salvar o limite da empresa.')
  return { success: true, data: { limite: data } }
})
