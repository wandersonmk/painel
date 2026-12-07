import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * GET /api/admin/precos-cliente?clienteId=...
 *
 * Valores dos planos só deste cliente, para o "Editar cliente" (07/12/2026, pedido do dono).
 * - Plano em que a conta está: vale o valor gravado na conta (subscription_price e
 *   subscription_price_anual), o mesmo que o app cobra hoje.
 * - Demais planos: o valor deste cliente (empresa_precos_planos) ou, vazio, o da aba Planos.
 * A tela de assinatura do app continua a mesma; só os valores mudam (server/utils/precosPlanos.ts
 * no app lê a mesma tabela).
 */

// 06/11/2026 00:00 em SP: lançamento dos planos (o mesmo corte do app e da renovação)
const LANCAMENTO_PLANOS = Date.parse('2026-11-06T03:00:00Z')
// Conta da própria Agzap: vê os planos (mesmo id de server/utils/empresaContext.ts no app)
const EMPRESA_AGZAP = '99697f55-b291-4b0d-80bc-b4f07367164d'

const positivo = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const clienteId = String(getQuery(event).clienteId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(clienteId)) {
    throw createError({ statusCode: 400, statusMessage: 'clienteId inválido' })
  }

  const supabase = getServiceClient()
  const [empresaR, planosR, propriosR] = await Promise.all([
    supabase.from('empresas')
      .select('id, created_at, subscription_plan, plano_codigo, subscription_price, subscription_price_anual')
      .eq('id', clienteId)
      .maybeSingle(),
    supabase.from('planos_assinatura')
      .select('codigo, nome, preco_mensal, preco_anual')
      .eq('ativo', true)
      .order('ordem'),
    supabase.from('empresa_precos_planos')
      .select('plano_codigo, preco_mensal, preco_anual')
      .eq('empresa_id', clienteId),
  ])
  if (empresaR.error || planosR.error || propriosR.error) {
    console.error('[api:admin/precos-cliente]', empresaR.error ?? planosR.error ?? propriosR.error)
    throw createError({ statusCode: 500, statusMessage: 'Não consegui carregar os valores dos planos' })
  }
  const e = empresaR.data
  if (!e) throw createError({ statusCode: 404, statusMessage: 'Cliente não encontrado' })

  // Mesma regra do app: só o cliente antigo (de antes dos planos, pagante, sem plano) fica na tela antiga
  const criada = e.created_at ? Date.parse(e.created_at) : 0
  const telaDePlanos = e.id === EMPRESA_AGZAP
    || !!e.plano_codigo
    || (e.subscription_plan ?? 'free') === 'free'
    || criada >= LANCAMENTO_PLANOS

  const proprios = new Map((propriosR.data ?? []).map(p => [p.plano_codigo as string, p]))
  return {
    planoCodigo: e.plano_codigo ?? null,
    telaDePlanos,
    // Valor gravado na conta (o do plano em que ela está; na conta antiga, o que ela paga). Usado
    // pela aba "Link de pagamento" do "Renovar assinatura" (07/12/2026).
    subscriptionPlan: e.subscription_plan ?? null,
    precoConta: { mensal: positivo(e.subscription_price), anual: positivo(e.subscription_price_anual) },
    planos: (planosR.data ?? []).map((p) => {
      const proprio = proprios.get(p.codigo)
      return {
        codigo: p.codigo as string,
        nome: p.nome as string,
        tabelaMensal: Number(p.preco_mensal),
        tabelaAnual: Number(p.preco_anual),
        proprioMensal: positivo(proprio?.preco_mensal),
        proprioAnual: positivo(proprio?.preco_anual),
      }
    }),
  }
})
