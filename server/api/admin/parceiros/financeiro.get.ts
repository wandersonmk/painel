import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'
import {
  ACAO_DELIVERY_LIBERADO, ACAO_TENTATIVA_DELIVERY, LABEL_CREDITO, TIPOS_CREDITO, origemDoLancamento, saldosZerados,
  type TipoCredito,
} from '~~/server/utils/parceiroLicencas'

/**
 * Visão financeira do programa de parceiros para a página /financeiro.
 *
 * Responde três perguntas de controle que o extrato solto não respondia:
 *   1. quanto entrou de venda de crédito e quanto saiu em estorno (com motivo);
 *   2. quem consumiu crédito, em qual cliente e até quando vale;
 *   3. quanto de crédito já pago ainda não virou entrega (passivo) e o que vence.
 *
 * Só leitura — nenhuma escrita mora aqui.
 */

const DIA_MS = 86_400_000

type Tipo = TipoCredito

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const supabase = getServiceClient()

  const query = getQuery(event)
  const parseData = (valor: unknown, padrao: Date): Date => {
    const data = new Date(String(valor ?? ''))
    return Number.isNaN(data.getTime()) ? padrao : data
  }
  const agoraData = new Date()
  const trintaDias = new Date(agoraData.getTime() - 30 * DIA_MS)
  const de = parseData(query.de, trintaDias)
  const ate = parseData(query.ate, agoraData)
  if (de > ate) {
    throw createError({ statusCode: 400, statusMessage: 'Data inicial maior que a final' })
  }
  const noPeriodo = (iso: string | null) => {
    if (!iso) return false
    const tempo = new Date(iso).getTime()
    return tempo >= de.getTime() && tempo <= ate.getTime()
  }

  // O FIFO e a posição atual dependem do histórico inteiro. Paginar evita que
  // o limite do Data API corte os lotes antigos silenciosamente.
  async function carregarTodasAsPaginas(tabela: 'parceiro_creditos_ledger' | 'parceiro_renovacoes', colunas: string, ordem: string) {
    const tamanho = 1_000
    const dados: any[] = []
    for (let inicio = 0; ; inicio += tamanho) {
      let consulta = supabase.from(tabela).select(colunas)
        .order(ordem, { ascending: false })
        .order('id', { ascending: false })
        .range(inicio, inicio + tamanho - 1)
      if (tabela === 'parceiro_renovacoes') consulta = consulta.eq('status', 'concluida')
      const resposta = await consulta
      if (resposta.error) return { data: dados, error: resposta.error }
      dados.push(...(resposta.data ?? []))
      if ((resposta.data?.length ?? 0) < tamanho) return { data: dados, error: null }
    }
  }

  const [parceirosRes, ledgerRes, saldosRes, renovacoesRes, vinculosRes, precosRes, auditoriaRes] = await Promise.all([
    supabase.from('parceiros').select('id, nome, email, ativo, modelo_negocio'),
    carregarTodasAsPaginas(
      'parceiro_creditos_ledger',
      'id, parceiro_id, tipo_credito, quantidade, operacao, empresa_id, empresa_nome, renovacao_id, referencia, valor_pago, descricao, criado_por_papel, idempotency_key, created_at',
      'created_at',
    ),
    supabase.from('parceiro_creditos_saldo').select('parceiro_id, tipo_credito, saldo'),
    carregarTodasAsPaginas(
      'parceiro_renovacoes',
      'id, parceiro_id, empresa_id, empresa_nome, tipo_credito, origem, consumiu_credito, vencimento_anterior, vencimento_novo, status, executado_em',
      'executado_em',
    ),
    supabase.from('parceiro_empresas')
      .select('parceiro_id, empresa_id, ativo, cobranca_agzap, bloqueio_origem, empresas ( nome, ativo, subscription_renews_at, trial_ends_at )')
      .eq('ativo', true),
    supabase.from('parceiro_precos_licenca')
      .select('tipo_credito, quantidade_min, preco_unitario, preco_sugerido_revenda')
      .eq('ativo', true)
      .order('tipo_credito').order('quantidade_min'),
    supabase.from('parceiro_auditoria')
      .select('acao')
      .in('acao', [ACAO_DELIVERY_LIBERADO, ACAO_TENTATIVA_DELIVERY])
      .gte('created_at', de.toISOString())
      .lte('created_at', ate.toISOString())
      .limit(1000),
  ])

  const erroConsulta = parceirosRes.error || ledgerRes.error || saldosRes.error
    || renovacoesRes.error || vinculosRes.error || precosRes.error
  if (erroConsulta) return failPublic(erroConsulta, 'admin/parceiros/financeiro', 'Não foi possível carregar o financeiro de parceiros.')

  const parceiros = (parceirosRes.data ?? []) as any[]
  const ledger = (ledgerRes.data ?? []) as any[]
  const renovacoes = (renovacoesRes.data ?? []) as any[]
  const vinculos = ((vinculosRes.data ?? []) as any[]).filter(v => v.empresas)
  const precos = (precosRes.data ?? []) as any[]
  // Falha aqui só deixa os avisos de Delivery zerados; o financeiro segue carregando.
  if (auditoriaRes.error) console.error('[api:admin/parceiros/financeiro] auditoria', auditoriaRes.error)
  const acoesAuditoria = (auditoriaRes.data ?? []) as { acao: string }[]

  const nomePorParceiro = new Map<string, string>(parceiros.map(p => [p.id, p.nome]))

  const agora = agoraData.getTime()
  const valor = (l: any) => Number(l.valor_pago ?? 0) || 0

  // ───────── Preço de tabela (fallback do passivo quando não há compra) ─────────
  const precoTabela = (tipo: Tipo): number => {
    const faixas = precos.filter(p => p.tipo_credito === tipo)
    if (!faixas.length) return 0
    // Faixa de menor volume = preço cheio: passivo estimado por baixo do risco.
    return Number(faixas[0].preco_unitario) || 0
  }

  // ───────── Rateio do saldo: o que tem dinheiro atrás e o que é cortesia ─────────
  // O ledger não marca lote, então reconstruímos: cada entrada vira um lote com
  // origem e preço unitário, cada saída consome do lote mais antigo (FIFO).
  // Sem isso, "passivo" mistura receita adiantada (dívida de verdade) com
  // cortesia concedida (serviço prometido sem dinheiro nenhum recebido).
  interface Lote { origem: 'pago' | 'cortesia'; unitario: number; qtd: number }
  const lotesPorChave = new Map<string, Lote[]>()

  /**
   * Baixa `quantidade` da fila, começando pelos lotes da origem preferida (do
   * mais antigo para o mais novo) e caindo no FIFO puro se não bastar — assim
   * o saldo rateado nunca fica negativo.
   */
  function consumirDaFila(fila: Lote[], quantidade: number, preferencia: 'pago' | 'cortesia' | null) {
    let restante = quantidade
    const ordens = preferencia ? [preferencia, null] : [null]
    for (const origem of ordens) {
      for (const lote of fila) {
        if (restante <= 0) break
        if (origem && lote.origem !== origem) continue
        const usa = Math.min(lote.qtd, restante)
        lote.qtd -= usa
        restante -= usa
      }
    }
    return fila.filter(l => l.qtd > 0)
  }

  // O ledger vem do mais novo para o mais velho; o FIFO precisa do contrário.
  for (const l of [...ledger].reverse()) {
    const chave = `${l.parceiro_id}:${l.tipo_credito}`
    let fila = lotesPorChave.get(chave) ?? []
    const qtd = Number(l.quantidade)

    if (qtd > 0) {
      // Entrada com valor lançado = dinheiro entrou. Sem valor (concessão,
      // migração, correção a favor) = crédito dado, avaliado a preço de tabela.
      const pago = valor(l) > 0
      fila.push({
        origem: pago ? 'pago' : 'cortesia',
        unitario: pago ? valor(l) / qtd : precoTabela(l.tipo_credito),
        qtd,
      })
    }
    else {
      // Correção negativa COM valor é reembolso: tira primeiro do lote pago.
      // Sem reembolso, a retirada apenas baixa o saldo seguindo o FIFO real.
      // Consumo de verdade (renovação) também gasta o mais antigo.
      const preferencia = l.operacao === 'correcao'
        ? (valor(l) > 0 ? 'pago' : null)
        : null
      fila = consumirDaFila(fila, -qtd, preferencia)
    }
    lotesPorChave.set(chave, fila)
  }

  /**
   * Saldo rateado, conferido contra parceiro_creditos_saldo — que é a fonte da
   * verdade. Divergência (ledger truncado, ajuste fora do fluxo) entra como
   * cortesia: na dúvida, nunca inflar o que consta como pago.
   */
  function ratearSaldo(parceiroId: string, tipo: Tipo, saldoReal: number) {
    const fila = (lotesPorChave.get(`${parceiroId}:${tipo}`) ?? []).map(l => ({ ...l }))
    let sobrando = fila.reduce((acc, l) => acc + l.qtd, 0) - saldoReal
    // Ledger diz mais que o saldo: consome o excedente do lote mais antigo.
    while (sobrando > 0 && fila.length) {
      const lote = fila[0]!
      const usa = Math.min(lote.qtd, sobrando)
      lote.qtd -= usa
      sobrando -= usa
      if (lote.qtd === 0) fila.shift()
    }

    const pago = fila.filter(l => l.origem === 'pago')
    const cortesia = fila.filter(l => l.origem === 'cortesia')
    const qtdPago = pago.reduce((acc, l) => acc + l.qtd, 0)
    const qtdCortesia = cortesia.reduce((acc, l) => acc + l.qtd, 0)
    // Saldo diz mais que o ledger: a diferença não tem origem conhecida.
    const semOrigem = Math.max(0, saldoReal - qtdPago - qtdCortesia)

    return {
      qtdPago,
      qtdCortesia: qtdCortesia + semOrigem,
      valorPago: pago.reduce((acc, l) => acc + l.qtd * l.unitario, 0),
      valorCortesia: cortesia.reduce((acc, l) => acc + l.qtd * l.unitario, 0)
        + semOrigem * precoTabela(tipo),
    }
  }

  // ───────── Listas detalhadas ─────────
  const enriquecer = (l: any) => ({
    id: l.id,
    data: l.created_at,
    parceiro_id: l.parceiro_id,
    parceiro_nome: nomePorParceiro.get(l.parceiro_id) ?? '—',
    tipo_credito: l.tipo_credito,
    quantidade: Number(l.quantidade),
    operacao: l.operacao,
    empresa_id: l.empresa_id ?? null,
    empresa_nome: l.empresa_nome,
    renovacao_id: l.renovacao_id ?? null,
    referencia: l.referencia,
    origem: origemDoLancamento(l).origem,
    valor_pago: l.valor_pago === null ? null : Number(l.valor_pago),
    // O motivo é o que faltava na tela: correção sem justificativa não passa
    // pelo endpoint de lançamento, então aqui ele sempre existe.
    motivo: l.descricao,
    criado_por_papel: l.criado_por_papel,
  })

  const vendasTodas = ledger.filter(l => l.operacao === 'compra').map(enriquecer)
  const concessoesTodas = ledger.filter(l => l.operacao === 'concessao_admin').map(enriquecer)
  const migracoesTodas = ledger.filter(l => l.operacao === 'migracao').map(enriquecer)
  const correcoesTodas = ledger.filter(l => l.operacao === 'correcao').map(enriquecer)
  const retiradasTodas = correcoesTodas.filter(l => l.quantidade < 0)
  const estornosFinanceirosTodos = retiradasTodas.filter(l => valor(l) > 0)
  const ajustesPositivosTodos = correcoesTodas.filter(l => l.quantidade > 0)
  const consumosTodos = ledger.filter(l => l.operacao === 'consumo').map(enriquecer)

  // Listas devolvidas à tela e métricas de fluxo obedecem ao período escolhido.
  const vendas = vendasTodas.filter(l => noPeriodo(l.data))
  const concessoes = concessoesTodas.filter(l => noPeriodo(l.data))
  const migracoes = migracoesTodas.filter(l => noPeriodo(l.data))
  const retiradas = retiradasTodas.filter(l => noPeriodo(l.data))
  const estornosFinanceiros = estornosFinanceirosTodos.filter(l => noPeriodo(l.data))
  const ajustesPositivos = ajustesPositivosTodos.filter(l => noPeriodo(l.data))
  const consumos = consumosTodos.filter(l => noPeriodo(l.data))

  // Cada consumo aponta para a SUA renovação (ledger.renovacao_id). Casar por
  // parceiro+empresa faria todas as linhas do cliente herdarem a data da
  // renovação mais recente e o histórico viraria mentira.
  const renovPorId = new Map<string, any>()
  for (const r of renovacoes) renovPorId.set(r.id, r)

  // Só para a coluna "última renovação" da lista de vencendo, onde a pergunta
  // é mesmo "quando esse cliente foi renovado pela última vez".
  const renovPorEmpresa = new Map<string, any>()
  for (const r of renovacoes) {
    const chave = `${r.parceiro_id}:${r.empresa_id}`
    if (!renovPorEmpresa.has(chave)) renovPorEmpresa.set(chave, r)
  }

  const soma = (ls: any[], f: (l: any) => number) => ls.reduce((acc, l) => acc + f(l), 0)
  const abs = (n: number) => Math.abs(n)

  // ───────── Consolidado por parceiro ─────────
  const porParceiro = parceiros.map((p) => {
    const doP = (ls: any[]) => ls.filter(l => l.parceiro_id === p.id)
    const vendasP = doP(vendas)
    const estornosP = doP(estornosFinanceiros)
    const retiradasP = doP(retiradas)
    const ajustesP = doP(ajustesPositivos)
    const concessoesP = doP(concessoes)
    const consumosP = doP(consumos)

    const saldo = saldosZerados()
    for (const s of (saldosRes.data ?? []) as any[]) {
      if (s.parceiro_id === p.id && s.tipo_credito in saldo) {
        saldo[s.tipo_credito as Tipo] = Number(s.saldo) || 0
      }
    }

    const carteira = vinculos.filter(v => v.parceiro_id === p.id)
    const vencimentoDe = (v: any) => v.empresas.subscription_renews_at ?? v.empresas.trial_ends_at ?? null
    const diasAte = (iso: string | null) => iso === null ? null : Math.ceil((new Date(iso).getTime() - agora) / DIA_MS)

    const rateios = TIPOS_CREDITO.map(tipo => ({ tipo, ...ratearSaldo(p.id, tipo, saldo[tipo]) }))
    const passivoPago = soma(rateios, r => r.valorPago)
    const passivoCortesia = soma(rateios, r => r.valorCortesia)

    return {
      id: p.id,
      nome: p.nome,
      email: p.email,
      ativo: p.ativo,
      modelo_negocio: p.modelo_negocio,
      // Dinheiro
      vendido_periodo: soma(vendasP, valor),
      estornado_periodo: soma(estornosP, valor),
      liquido_periodo: soma(vendasP, valor) - soma(estornosP, valor),
      // Passivo pago = dinheiro que entrou e ainda não virou entrega.
      // Cortesia = serviço prometido sem nenhum dinheiro atrás. São coisas
      // diferentes; somar as duas num número só engana.
      passivo_pago: passivoPago,
      passivo_cortesia: passivoCortesia,
      passivo_estimado: passivoPago + passivoCortesia,
      saldo_pago: soma(rateios, r => r.qtdPago),
      saldo_cortesia: soma(rateios, r => r.qtdCortesia),
      // Só para o quadro por tipo de crédito: não vai para a tela do parceiro.
      rateios,
      // Créditos
      creditos_comprados_periodo: soma(vendasP, l => l.quantidade),
      creditos_concedidos_periodo: soma(concessoesP, l => l.quantidade),
      creditos_estornados_periodo: abs(soma(estornosP, l => l.quantidade)),
      creditos_retirados_periodo: abs(soma(retiradasP, l => l.quantidade)),
      creditos_ajustados_periodo: soma(ajustesP, l => l.quantidade),
      creditos_consumidos_periodo: abs(soma(consumosP, l => l.quantidade)),
      saldo,
      saldo_total: Object.values(saldo).reduce((acc, s) => acc + s, 0),
      // Carteira
      clientes_total: carteira.length,
      clientes_vencendo_7d: carteira.filter((v) => {
        const d = diasAte(vencimentoDe(v))
        return d !== null && d >= 0 && d <= 7
      }).length,
      clientes_vencidos: carteira.filter((v) => {
        const d = diasAte(vencimentoDe(v))
        return d !== null && d < 0
      }).length,
      ultimo_consumo_periodo_em: consumosP[0]?.data ?? null,
    }
  })

  // ───────── Clientes vencendo / vencidos (visão de cobrança) ─────────
  const vencendo = vinculos.map((v) => {
    const venc = v.empresas.subscription_renews_at ?? v.empresas.trial_ends_at ?? null
    const dias = venc === null ? null : Math.ceil((new Date(venc).getTime() - agora) / DIA_MS)
    const ultima = renovPorEmpresa.get(`${v.parceiro_id}:${v.empresa_id}`) ?? null
    return {
      parceiro_id: v.parceiro_id,
      parceiro_nome: nomePorParceiro.get(v.parceiro_id) ?? '—',
      empresa_id: v.empresa_id,
      empresa_nome: v.empresas.nome,
      vencimento: venc,
      dias_restantes: dias,
      bloqueio_origem: v.bloqueio_origem ?? null,
      cobranca_agzap: v.cobranca_agzap === true,
      empresa_ativa: v.empresas.ativo !== false,
      ultima_renovacao_em: ultima?.executado_em ?? null,
    }
  })
    .filter(c => c.dias_restantes !== null && c.dias_restantes <= 7)
    .sort((a, b) => (a.dias_restantes ?? 0) - (b.dias_restantes ?? 0))

  // ───────── Consumo detalhado (quem gastou, com quem) ─────────
  const consumoDetalhado = consumos.map((c) => {
    const r = c.renovacao_id ? renovPorId.get(c.renovacao_id) : null
    return {
      ...c,
      renovou_de: r?.vencimento_anterior ?? null,
      renovou_ate: r?.vencimento_novo ?? null,
    }
  })

  // ───────── Resumo geral ─────────
  const resumo = {
    vendido_periodo: soma(vendas, valor),
    estornado_periodo: soma(estornosFinanceiros, valor),
    liquido_periodo: soma(vendas, valor) - soma(estornosFinanceiros, valor),
    creditos_vendidos_periodo: soma(vendas, l => l.quantidade),
    creditos_estornados_periodo: abs(soma(estornosFinanceiros, l => l.quantidade)),
    creditos_retirados_periodo: abs(soma(retiradas, l => l.quantidade)),
    creditos_concedidos_periodo: soma(concessoes, l => l.quantidade),
    // Cortesia tem custo: o que foi dado de graça, avaliado a preço de tabela.
    concedido_valor_tabela_periodo: soma(concessoes, l => l.quantidade * precoTabela(l.tipo_credito)),
    creditos_consumidos_periodo: abs(soma(consumos, l => l.quantidade)),
    ticket_medio_credito: soma(vendas, l => l.quantidade) > 0
      ? soma(vendas, valor) / soma(vendas, l => l.quantidade)
      : 0,
    // Passivo pago: dinheiro no caixa que ainda não virou renovação entregue.
    passivo_pago: porParceiro.reduce((acc, p) => acc + p.passivo_pago, 0),
    saldo_pago: porParceiro.reduce((acc, p) => acc + p.saldo_pago, 0),
    // Cortesia a executar: serviço prometido sem dinheiro recebido.
    passivo_cortesia: porParceiro.reduce((acc, p) => acc + p.passivo_cortesia, 0),
    saldo_cortesia: porParceiro.reduce((acc, p) => acc + p.saldo_cortesia, 0),
    passivo_estimado: porParceiro.reduce((acc, p) => acc + p.passivo_estimado, 0),
    saldo_creditos_aberto: porParceiro.reduce((acc, p) => acc + p.saldo_total, 0),
    clientes_vencendo_7d: vencendo.filter(c => (c.dias_restantes ?? 0) >= 0).length,
    clientes_vencidos: vencendo.filter(c => (c.dias_restantes ?? 0) < 0).length,
    // Sinal de alerta operacional, não acusação: renovação sem consumo de
    // crédito é sempre a Agzap pagando a conta no lugar do parceiro.
    renovacoes_sem_credito_periodo: renovacoes.filter(r => !r.consumiu_credito && noPeriodo(r.executado_em)).length,
    // Crédito de Delivery em empresa sem o módulo, barrado antes de consumir.
    tentativas_delivery_periodo: acoesAuditoria.filter(a => a.acao === ACAO_TENTATIVA_DELIVERY).length,
    modulos_delivery_liberados_periodo: acoesAuditoria.filter(a => a.acao === ACAO_DELIVERY_LIBERADO).length,
  }

  // ───────── Por tipo de crédito: movimentos do período e posição atual ─────────
  const porTipo = TIPOS_CREDITO.map((tipo) => {
    const doTipo = (ls: any[]) => ls.filter(l => l.tipo_credito === tipo)
    const rateiosDoTipo = porParceiro.flatMap(p => p.rateios).filter(r => r.tipo === tipo)
    return {
      tipo_credito: tipo,
      rotulo: LABEL_CREDITO[tipo],
      vendidos: soma(doTipo(vendas), l => l.quantidade),
      valor_vendido: soma(doTipo(vendas), valor),
      consumidos: abs(soma(doTipo(consumos), l => l.quantidade)),
      saldo: porParceiro.reduce((acc, p) => acc + p.saldo[tipo], 0),
      pago_nao_usado: soma(rateiosDoTipo, r => r.valorPago),
    }
  })

  return {
    success: true,
    data: {
      periodo: { de: de.toISOString(), ate: ate.toISOString() },
      resumo,
      porTipo,
      porParceiro: porParceiro
        .map(({ rateios: _rateios, ...p }) => p)
        .sort((a, b) => b.liquido_periodo - a.liquido_periodo),
      vendas,
      // Mantém o nome do contrato da API; a lista contém retiradas com e sem
      // reembolso, enquanto as métricas financeiras usam apenas reembolsos.
      estornos: retiradas,
      ajustesPositivos,
      concessoes,
      migracoes,
      consumos: consumoDetalhado,
      vencendo,
      precos,
    },
  }
})
