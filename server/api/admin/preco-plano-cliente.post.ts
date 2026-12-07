import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * POST /api/admin/preco-plano-cliente
 *
 * Valor de UM plano só para este cliente, pela aba "Link de pagamento" do "Renovar assinatura"
 * (07/12/2026). Mesma regra do "Editar cliente" (editar.post.ts): não muda a aba Planos nem outro
 * cliente.
 * - Plano em que a conta está: o valor vai também na conta (subscription_price /
 *   subscription_price_anual, é o que o app cobra hoje) e fica guardado em empresa_precos_planos
 *   (vazio quando igual ao da aba Planos). null = volta ao valor da aba Planos.
 * - Outro plano: só empresa_precos_planos. null = volta ao valor da aba Planos (sem os dois
 *   valores, a linha sai).
 * - codigo null = o valor atual da conta antiga (sem plano): só subscription_price /
 *   subscription_price_anual; aqui não existe "valor da tabela", então null não vale.
 *
 * Corpo: { clienteId, codigo: string | null, mensal?: number | null, anual?: number | null }
 * (ausente = não muda; valor: 0 < v <= 1.000.000, com 2 casas)
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const positivo = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const arredondar = (v: number) => Math.round(v * 100) / 100

function erro(statusCode: number, mensagem: string): never {
  throw createError({ statusCode, statusMessage: mensagem, message: mensagem })
}

/** undefined = não muda; null = volta à tabela; número = o valor (validado e com 2 casas) */
function lerValor(v: unknown, nome: string): number | null | undefined {
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) erro(400, `Valor ${nome} inválido: precisa ser maior que zero e até R$ 1.000.000.`)
  const r = arredondar(v)
  if (r <= 0) erro(400, `Valor ${nome} inválido: precisa ser maior que zero e até R$ 1.000.000.`)
  return r
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, any> | null>(event).catch(() => null)

  const clienteId = typeof body?.clienteId === 'string' ? body.clienteId : ''
  if (!UUID.test(clienteId)) erro(400, 'Cliente inválido.')
  const codigo = body?.codigo == null ? null : body.codigo
  if (codigo !== null && (typeof codigo !== 'string' || !codigo || codigo.length > 60)) erro(400, 'Plano inválido.')
  const mensal = lerValor(body?.mensal, 'mensal')
  const anual = lerValor(body?.anual, 'anual')
  if (mensal === undefined && anual === undefined) erro(400, 'Informe o valor mensal ou anual.')

  const supabase = getServiceClient()
  const { data: empresa, error: erroEmpresa } = await supabase
    .from('empresas')
    .select('id, plano_codigo, subscription_price, subscription_price_anual')
    .eq('id', clienteId)
    .maybeSingle()
  if (erroEmpresa) {
    console.error('[api:admin/preco-plano-cliente]', erroEmpresa.message)
    erro(500, 'Não consegui ler o cliente.')
  }
  if (!empresa) erro(404, 'Cliente não encontrado.')
  const agora = new Date().toISOString()

  // Conta antiga, sem plano: o valor é só o da conta
  if (codigo === null) {
    if (empresa.plano_codigo) erro(400, 'Esta conta já tem plano: escolha o plano dela na lista.')
    if (mensal === null || anual === null) erro(400, 'Informe o valor: a conta antiga não tem valor de tabela para voltar.')
    const { error } = await supabase
      .from('empresas')
      .update({
        ...(mensal !== undefined ? { subscription_price: mensal } : {}),
        ...(anual !== undefined ? { subscription_price_anual: anual } : {}),
        updated_at: agora,
      })
      .eq('id', clienteId)
    if (error) erro(500, `Não consegui salvar o valor: ${error.message}`)
    return { success: true }
  }

  const { data: plano, error: erroPlano } = await supabase
    .from('planos_assinatura')
    .select('codigo, preco_mensal, preco_anual, ativo')
    .eq('codigo', codigo)
    .maybeSingle()
  if (erroPlano) erro(500, 'Não consegui ler o plano.')
  if (!plano || !plano.ativo) erro(400, 'Plano não encontrado ou desativado.')
  const tabelaMensal = Number(plano.preco_mensal)
  const tabelaAnual = Number(plano.preco_anual)

  let linhaMensal: number | null
  let linhaAnual: number | null
  if (codigo === empresa.plano_codigo) {
    // Plano da conta: como no "Editar cliente", o valor da conta (vazio = o da aba Planos) e a linha
    // guardada só quando difere da tabela
    const contaMensal = mensal !== undefined ? (mensal ?? tabelaMensal) : (positivo(empresa.subscription_price) ?? tabelaMensal)
    const contaAnual = anual !== undefined ? (anual ?? tabelaAnual) : (positivo(empresa.subscription_price_anual) ?? tabelaAnual)
    const { error } = await supabase
      .from('empresas')
      .update({
        ...(mensal !== undefined ? { subscription_price: contaMensal } : {}),
        ...(anual !== undefined ? { subscription_price_anual: contaAnual } : {}),
        updated_at: agora,
      })
      .eq('id', clienteId)
    if (error) erro(500, `Não consegui salvar o valor: ${error.message}`)
    linhaMensal = contaMensal && contaMensal !== tabelaMensal ? contaMensal : null
    linhaAnual = contaAnual && contaAnual !== tabelaAnual ? contaAnual : null
  }
  else {
    const { data: atual, error: erroAtual } = await supabase
      .from('empresa_precos_planos')
      .select('preco_mensal, preco_anual')
      .eq('empresa_id', clienteId)
      .eq('plano_codigo', codigo)
      .maybeSingle()
    if (erroAtual) erro(500, 'Não consegui ler os valores deste cliente.')
    linhaMensal = mensal !== undefined ? mensal : positivo(atual?.preco_mensal)
    linhaAnual = anual !== undefined ? anual : positivo(atual?.preco_anual)
  }

  if (linhaMensal == null && linhaAnual == null) {
    const { error } = await supabase
      .from('empresa_precos_planos')
      .delete()
      .eq('empresa_id', clienteId)
      .eq('plano_codigo', codigo)
    if (error) erro(500, `Não consegui salvar o valor: ${error.message}`)
  }
  else {
    const { error } = await supabase
      .from('empresa_precos_planos')
      .upsert({
        empresa_id: clienteId,
        plano_codigo: codigo,
        preco_mensal: linhaMensal == null ? null : arredondar(linhaMensal),
        preco_anual: linhaAnual == null ? null : arredondar(linhaAnual),
        updated_at: agora,
      }, { onConflict: 'empresa_id,plano_codigo' })
    if (error) erro(500, `Não consegui salvar o valor: ${error.message}`)
  }
  return { success: true }
})
