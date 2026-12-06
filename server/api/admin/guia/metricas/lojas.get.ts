import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, urlPublicaGuia } from '~~/server/utils/guia'
import { periodoMetricasGuia, falhaMetricasGuia } from '~~/server/utils/guiaMetricas'

/**
 * GET /api/admin/guia/metricas/lojas?de=AAAA-MM-DD&ate=AAAA-MM-DD (aba "Métricas" › Ranking)
 *
 * Uma linha por loja do guia (inclusive as sem movimento): visitas, visitantes,
 * anúncios vistos, contatos por canal, pedidos de horário, o período anterior e
 * a situação (no ar, assinatura em dia). Contas no banco: guia.admin_metricas_lojas.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const { de, ate } = periodoMetricasGuia(event)
  setResponseHeader(event, 'cache-control', 'no-store')

  const { data, error } = await guiaDb().rpc('admin_metricas_lojas', { p_de: de, p_ate: ate })
  if (error) return falhaMetricasGuia(error, 'metricas:lojas')

  const lojas = ((data ?? []) as Array<Record<string, unknown> & { logo_key?: string | null }>).map(({ logo_key, ...l }) => ({
    ...l,
    logo_url: urlPublicaGuia(logo_key),
  }))
  return { success: true, data: { de, ate, lojas } }
})
