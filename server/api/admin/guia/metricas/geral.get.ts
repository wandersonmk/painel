import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb } from '~~/server/utils/guia'
import { periodoMetricasGuia, falhaMetricasGuia } from '~~/server/utils/guiaMetricas'

/**
 * GET /api/admin/guia/metricas/geral?de=AAAA-MM-DD&ate=AAAA-MM-DD (aba "Métricas")
 *
 * O guia todo no período: visitas, visitantes, anúncios vistos, contatos por canal,
 * o mesmo período anterior (para a comparação), a série por dia (por hora num dia
 * só), as origens das visitas e os dias e horários com mais movimento.
 * Contas no banco: guia.admin_metricas_geral.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const { de, ate } = periodoMetricasGuia(event)
  setResponseHeader(event, 'cache-control', 'no-store')

  const { data, error } = await guiaDb().rpc('admin_metricas_geral', { p_de: de, p_ate: ate })
  if (error) return falhaMetricasGuia(error, 'metricas:geral')
  return { success: true, data }
})
