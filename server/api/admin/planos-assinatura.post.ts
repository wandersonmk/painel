import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'

/**
 * Liga/desliga Marketing Delivery e Marketing Cardápio num plano de
 * `planos_assinatura` (18/11/2026, pedido do dono). Só esses dois campos: o
 * resto do plano (limites, preços, Stripe) não muda por aqui.
 *
 * Vale para a conta que receber este plano daqui pra frente
 * (`aplicar_plano_assinatura` copia para empresas.marketing_*_habilitado). Quem
 * já está no plano não muda, nem ao renovar no mesmo plano: a função não reaplica
 * plano igual, para não apagar ajuste manual. Essas contas se ajustam em Módulos.
 */
const CAMPOS: Record<string, string> = {
  marketingDelivery: 'marketing_delivery',
  marketingCardapio: 'marketing_cardapio',
}

export default defineEventHandler(async (event) => {
  const adminUserId = await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)

  const codigo = body?.codigo
  if (typeof codigo !== 'string' || !/^[a-z0-9_]{1,40}$/.test(codigo)) {
    throw createError({ statusCode: 400, statusMessage: 'Plano inválido' })
  }

  const extras = Object.keys(body ?? {}).filter(k => k !== 'codigo' && !Object.hasOwn(CAMPOS, k))
  if (extras.length) {
    throw createError({ statusCode: 400, statusMessage: `Campo não permitido: ${extras.join(', ')}` })
  }

  const update: Record<string, unknown> = {}
  for (const [campo, coluna] of Object.entries(CAMPOS)) {
    const valor = body[campo]
    if (valor === undefined) continue
    if (typeof valor !== 'boolean') {
      throw createError({ statusCode: 400, statusMessage: `${campo} deve ser boolean` })
    }
    update[coluna] = valor
  }
  if (!Object.keys(update).length) {
    throw createError({ statusCode: 400, statusMessage: 'Nada para alterar' })
  }
  update.updated_at = new Date().toISOString()

  // O filtro pelo código é a trava de "só plano existente": código que não está
  // na tabela não acha linha e volta 404, sem criar nada.
  const { data, error } = await getServiceClient()
    .from('planos_assinatura')
    .update(update)
    .eq('codigo', codigo)
    .select('codigo, marketing_delivery, marketing_cardapio')
    .maybeSingle()
  if (error) return failPublic(error, 'admin/planos-assinatura', 'Não foi possível salvar o plano.')
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Plano não encontrado' })

  console.info('[api:admin/planos-assinatura] plano alterado', { codigo, por: adminUserId, ...update })
  return {
    success: true as const,
    plano: {
      codigo: data.codigo as string,
      marketingDelivery: data.marketing_delivery === true,
      marketingCardapio: data.marketing_cardapio === true,
    },
  }
})
