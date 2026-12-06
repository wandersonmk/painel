import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, urlPublicaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'
import { periodoMetricasGuia, falhaMetricasGuia } from '~~/server/utils/guiaMetricas'

/**
 * GET /api/admin/guia/metricas/loja?org=<organization_id>&de=AAAA-MM-DD&ate=AAAA-MM-DD
 * (aba "Métricas" › Loja)
 *
 * Tudo de uma loja no período: os números com o período anterior, a série, os
 * anúncios (com cliques por canal), os canais (página da loja x anúncios), as
 * origens, os dias e horários com mais movimento, os pedidos de horário, a situação
 * e o que falta na loja. Contas no banco: guia.admin_metricas_loja.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const org = String(getQuery(event).org ?? '')
  if (!UUID_GUIA_RE.test(org)) {
    throw createError({ statusCode: 400, statusMessage: 'Escolha a loja.' })
  }
  const { de, ate } = periodoMetricasGuia(event)
  setResponseHeader(event, 'cache-control', 'no-store')

  const { data, error } = await guiaDb().rpc('admin_metricas_loja', { p_org: org, p_de: de, p_ate: ate })
  if (error) return falhaMetricasGuia(error, 'metricas:loja')
  if (!data) return { success: false, error: 'Loja não encontrada no guia.' }

  const m = data as Record<string, any>
  const { logo_key, ...loja } = m.loja ?? {}
  return {
    success: true,
    data: {
      ...m,
      loja: { ...loja, logo_url: urlPublicaGuia(logo_key) },
      anuncios: ((m.anuncios ?? []) as Array<Record<string, any>>).map(({ capa_key, ...a }) => ({
        ...a,
        capa_url: urlPublicaGuia(capa_key),
      })),
    },
  }
})
