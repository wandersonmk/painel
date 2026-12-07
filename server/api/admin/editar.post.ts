import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{
    clienteId: string
    nome: string
    email: string
    whatsapp: string | null
    subscription_price: number | null
    /** Só é enviado pelo modal para clientes de parceiro. */
    preco_anual?: number | null
    /** Cortesia ou conta interna: fica fora do faturamento do Dashboard. */
    nao_pagante?: boolean
    /**
     * Valor de cada plano só para este cliente (empresa_precos_planos), só das linhas mudadas no
     * modal. null nos dois = volta ao valor da aba Planos. O plano em que a conta está também vai
     * em subscription_price / preco_anual (é o que o app cobra hoje).
     */
    precos_planos?: { codigo: string; mensal: number | null; anual: number | null }[]
  }>(event)

  if (!body?.clienteId) {
    throw createError({ statusCode: 400, statusMessage: 'clienteId obrigatório' })
  }

  const nome = (body.nome ?? '').trim()
  if (!nome || nome.length > 200) {
    throw createError({ statusCode: 400, statusMessage: 'Nome inválido' })
  }
  const email = (body.email ?? '').trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw createError({ statusCode: 400, statusMessage: 'E-mail inválido' })
  }
  const price = body.subscription_price
  if (price != null && (!Number.isFinite(price) || price < 0 || price > 1_000_000)) {
    throw createError({ statusCode: 400, statusMessage: 'Preço inválido' })
  }
  const precoAnualRecebido = body.preco_anual
  if (precoAnualRecebido != null && (!Number.isFinite(precoAnualRecebido) || precoAnualRecebido < 0 || precoAnualRecebido > 1_000_000)) {
    throw createError({ statusCode: 400, statusMessage: 'Preço anual inválido' })
  }
  // Limpar/zerar restaura o preço padrão em vez de deixar o app sem anual.
  // Padrão = tabela do plano anual para clientes novos (R$ 2.499 desde 06/11/2026).
  const precoAnual = precoAnualRecebido != null && precoAnualRecebido > 0
    ? Number(precoAnualRecebido.toFixed(2))
    : 2499

  const valorValido = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1_000_000)
  const precosPlanos = Array.isArray(body.precos_planos) ? body.precos_planos : []
  if (precosPlanos.length > 30 || precosPlanos.some(p =>
    !p || typeof p.codigo !== 'string' || !p.codigo || p.codigo.length > 60
    || !valorValido(p.mensal ?? null) || !valorValido(p.anual ?? null))) {
    throw createError({ statusCode: 400, statusMessage: 'Valores dos planos inválidos' })
  }

  const supabase = getServiceClient()
  const { error } = await supabase
    .from('empresas')
    .update({
      nome,
      email,
      whatsapp: body.whatsapp,
      subscription_price: price,
      // Ausente no corpo = preserva o preço anual atual.
      ...(body.preco_anual !== undefined
        ? { subscription_price_anual: precoAnual }
        : {}),
      // Ausente no corpo = preserva a marca atual.
      ...(typeof body.nao_pagante === 'boolean'
        ? { nao_pagante: body.nao_pagante }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', body.clienteId)

  if (error) {
    return { success: false, error: error.message }
  }

  // Valores dos planos só deste cliente: a tela de assinatura do app não muda, só os valores
  const arredondar = (v: number | null | undefined) => (v == null ? null : Number(v.toFixed(2)))
  const limpar = precosPlanos.filter(p => p.mensal == null && p.anual == null).map(p => p.codigo)
  const gravar = precosPlanos
    .filter(p => p.mensal != null || p.anual != null)
    .map(p => ({
      empresa_id: body.clienteId,
      plano_codigo: p.codigo,
      preco_mensal: arredondar(p.mensal),
      preco_anual: arredondar(p.anual),
      updated_at: new Date().toISOString(),
    }))
  if (limpar.length) {
    const { error: erroLimpar } = await supabase
      .from('empresa_precos_planos')
      .delete()
      .eq('empresa_id', body.clienteId)
      .in('plano_codigo', limpar)
    if (erroLimpar) return { success: false, error: erroLimpar.message }
  }
  if (gravar.length) {
    const { error: erroGravar } = await supabase
      .from('empresa_precos_planos')
      .upsert(gravar, { onConflict: 'empresa_id,plano_codigo' })
    if (erroGravar) return { success: false, error: erroGravar.message }
  }

  return { success: true }
})
