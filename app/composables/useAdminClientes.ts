import { ref, computed } from 'vue'

// Dia-calendário no fuso de São Paulo, sem round-trip por Date local (que dava
// resultado errado em servidores/navegadores fora de BRT, ex.: Vercel em UTC).
const fmtDiaSP = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
})
const diaSP = (d: Date): number => {
  const partes = fmtDiaSP.format(d).split('-')
  const y = Number(partes[0])
  const m = Number(partes[1])
  const dd = Number(partes[2])
  return Date.UTC(y, m - 1, dd)
}

export interface AdminCliente {
  id: string
  nome: string
  nome_cliente?: string | null
  email: string
  whatsapp: string | null
  subscription_status: 'trial' | 'active' | 'canceled' | 'expired'
  subscription_plan: 'free' | 'basic' | 'pro' | 'enterprise'
  /** Plano mensal assinado pela tela do app. Nulo = conta antiga. */
  plano_codigo?: string | null
  subscription_period: 'trial' | 'trial1d' | 'trial2d' | 'trial3d' | 'trial5d' | '1month' | '6months' | '12months'
  trial_ends_at: string | null
  subscription_renews_at: string | null
  subscription_price: number | null
  /** Valor fechado do plano de 12 meses. */
  subscription_price_anual?: number | null
  ativo: boolean
  /** Tem assinatura no Stripe (`sub_…`). Sem ela, o mensal paga por Pix. */
  cobranca_stripe?: boolean
  /** Cortesia ou conta interna: fora do faturamento do Dashboard. */
  nao_pagante?: boolean
  created_at: string
  role?: 'user' | 'admin' | 'manager' | 'superAdmin'
  max_instancias?: number
  max_agentes?: number
  max_webhooks_entrada?: number
  max_webhooks_saida?: number
  max_profissionais?: number
  max_clientes?: number
  cancel_at_period_end?: boolean
  parceiro_nome?: string | null
  parceiro_comissao?: number | null
  // Cliente de parceiro marcado como "cobrado pela Agzap" (parceiro_empresas.cobranca_agzap):
  // paga a Agzap direto, não o parceiro.
  parceiro_cobranca_agzap?: boolean
  // Id do parceiro do vínculo (o filtro por parceiro usa o id; nomes podem se repetir).
  parceiro_id?: string | null
  // Afiliado que trouxe a empresa (1ª conexão, afiliado_empresas). null = não veio por afiliado.
  afiliado_id?: string | null
  afiliado_nome?: string | null
  // true = a afiliação dele foi removida (o vínculo com o cliente antigo continua).
  afiliado_removido?: boolean
  // Origem do bloqueio no vínculo (parceiro_empresas.bloqueio_origem):
  // 'parceiro' = bloqueio comercial do parceiro, 'admin' = desativação pela Agzap.
  parceiro_bloqueio_origem?: 'parceiro' | 'admin' | null
  parceiro_bloqueado_em?: string | null
  // Indicação cliente → cliente (empresas.indicado_por_empresa_id): quem
  // indicou ganha 10%/5% da própria mensalidade a cada mês pago por este.
  indicado_por_empresa_id?: string | null
  indicado_por_nome?: string | null
  indicado_por_responsavel?: string | null
  // Papel ativo do dono da conta: parceiro OU afiliado, nunca os dois (09/10/2026).
  dono_parceiro?: boolean
  dono_afiliado?: boolean
  // Papel ainda existente (não removido): ativo ou suspenso/bloqueado. null = sem papel.
  dono_parceiro_situacao?: 'ativo' | 'suspenso' | null
  dono_afiliado_situacao?: 'ativo' | 'bloqueado' | null
  // Gates de módulo do app (Painel Admin). Ausente = true (permissivo).
  // CRM Kanban virou gate comum em 16/11/2026 (ausente = ligado).
  crm_habilitado?: boolean
  roteamento_habilitado?: boolean
  agendamentos_habilitado?: boolean
  pagina_agendamento_habilitada?: boolean
  api_assistente_habilitada?: boolean
  webhooks_habilitado?: boolean
  documentacao_habilitada?: boolean
  // URL personalizada da agenda. Ausente = true: conta antiga continua liberada.
  dominio_agenda_habilitado?: boolean
  // Envios é add-on pago: ausente = false (bloqueado), nunca liberado por omissão.
  envios_habilitado?: boolean
  max_envios_mes?: number
  // Delivery é add-on pago, mesmo padrão de envios: ausente = false (bloqueado).
  delivery_modulo_ativo?: boolean
  max_macros?: number
  max_acoes_macro?: number
  max_pedidos_mes?: number
  max_produtos_vitrine?: number
  // Produtos (vitrine): add-on desde 11/11/2026, só true libera.
  vitrine_habilitada?: boolean
  // Imóveis é add-on pago (01/10/2026): ausente = false (bloqueado).
  imoveis_modulo_ativo?: boolean
  // Limite de imóveis cadastrados. Padrão 100, 0 = sem limite.
  max_imoveis?: number
  // Gravados pelo plano. Nulo = conta antiga: sem limite de funis, e os canais
  // seguem a soma de max_instancias.
  max_funis?: number | null
  max_canais_whatsapp?: number | null
  max_canais_instagram?: number | null
  max_canais_webchat?: number | null
  // Add-ons que nascem FALSE (Grupos de WhatsApp e Formulários).
  grupos_habilitado?: boolean
  formularios_habilitado?: boolean
  clinica_modulo_ativo?: boolean
  // Especialidades do Módulo Clínica (odontologia, estetica, medica...).
  clinica_especialidades?: string[]
  // Infoprodutor: add-on desde 12/11/2026, só true libera.
  infoprodutor_habilitado?: boolean
  // Marketing Delivery e Marketing Cardápio: add-ons do Delivery desde 18/11/2026,
  // só true libera.
  marketing_delivery_habilitado?: boolean
  marketing_cardapio_habilitado?: boolean
  // Guia comercial (05/12/2026): add-on, só true libera.
  guia_habilitado?: boolean
  // Acesso ao app Agzap. Ausente = true: só false explícito corta.
  app_agzap_habilitado?: boolean
  // Por onde a empresa se cadastrou: 'agzap' (padrão) ou 'guia'.
  origem_cadastro?: string
}

// Conta só do Guia comercial (05/12/2026): veio pelo guia E não usa o app Agzap.
// Ela nasce com cara de conta em teste e não pode mexer nos números dos clientes
// Agzap, então fica na aba "Guia" e fora das outras abas, das estatísticas, do
// faturamento e do Dashboard. Coluna ausente (servidor antigo) = conta Agzap:
// na dúvida, nada muda para quem já existe. Se a conta do guia ganhar o app,
// volta a contar como cliente Agzap.
export const contaSoDoGuia = (c: Pick<AdminCliente, 'origem_cadastro' | 'app_agzap_habilitado'>): boolean =>
  c.origem_cadastro === 'guia' && c.app_agzap_habilitado === false

// Faturamento do Dashboard (14/10/2026): onde cada cliente entra, ou por que fica de fora.
export type CategoriaFaturamento = 'mensal_stripe' | 'mensal_pix' | 'anual' | 'semestral'
export type MotivoForaFaturamento =
  | 'nao_pagante' | 'cancelado' | 'vencido' | 'teste' | 'desativado' | 'parceiro' | 'sem_valor'
export type Faturamento =
  | { categoria: CategoriaFaturamento; valor: number }
  | { fora: MotivoForaFaturamento }
// Linha da lista "Quem está no faturamento" (modal do Dashboard).
export interface ItemFaturamento {
  id: string
  nome: string
  responsavel: string | null
  /** Valor que entra no card: mensalidade, valor do ano (anual) ou 0 (fora). */
  valor: number
  vencimento: string | null
  dias: number
  motivo?: MotivoForaFaturamento
}
export type AbaFaturamento = 'mensal_stripe' | 'mensal_pix' | 'anual' | 'fora'
// Aba da página Clientes onde cada cliente fica (06/11/2026): sempre uma só, e
// a soma delas é a base inteira. "Pagantes" fica fora: é um recorte, não um estado.
// 'guia' (05/12/2026): contas só do Guia comercial, ver `contaSoDoGuia`.
export type AbaCliente = 'em-dia' | 'vencidos' | 'em-cancelamento' | 'cancelados' | 'desativados' | 'guia'
export type ListasFaturamento = Record<CategoriaFaturamento | 'fora', ItemFaturamento[]>

export interface AdminStats {
  totalClientes: number
  clientesTrial: number
  clientesPro: number
  clientesBasic: number
  clientesEnterprise: number
  clientesVencidos: number
  clientesAtivos: number
  clientesEssaSemana: number
  clientesVencendoHoje: number
}

// Parceiro ou afiliado cadastrado, com ou sem cliente (filtros da página Clientes).
export interface PapelCadastrado { id: string; nome: string; ativo: boolean; removido: boolean }

export const useAdminClientes = () => {
  const clientes = ref<AdminCliente[]>([])
  const parceirosCadastrados = ref<PapelCadastrado[]>([])
  const afiliadosCadastrados = ref<PapelCadastrado[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  const getAuthHeaders = async () => useAdminAuthHeaders()

  const diasParaVencimento = (c: AdminCliente): number => {
    let dataVenc: Date | null = null
    if (c.subscription_status === 'active' && c.subscription_renews_at) dataVenc = new Date(c.subscription_renews_at)
    else if (c.subscription_status === 'trial' && c.trial_ends_at) dataVenc = new Date(c.trial_ends_at)
    else if (c.trial_ends_at) dataVenc = new Date(c.trial_ends_at)
    else if (c.subscription_renews_at) dataVenc = new Date(c.subscription_renews_at)
    if (!dataVenc) return Number.POSITIVE_INFINITY

    return Math.round((diaSP(dataVenc) - diaSP(new Date())) / 86_400_000)
  }

  // Só clientes Agzap: tira as contas só do Guia comercial (ver `contaSoDoGuia`).
  // Estatísticas, resumo e Dashboard contam sobre esta lista; `clientes` segue
  // com todo mundo, porque as ações e a aba "Guia" precisam achar essas contas.
  const clientesAgzap = computed(() => clientes.value.filter(c => !contaSoDoGuia(c)))

  const stats = computed<AdminStats>(() => {
    const base = clientesAgzap.value
    const total = base.length
    const trial = base.filter(c => c.subscription_status === 'trial').length
    const pro = base.filter(c => c.subscription_plan === 'pro').length
    const basic = base.filter(c => c.subscription_plan === 'basic').length
    const enterprise = base.filter(c => c.subscription_plan === 'enterprise').length
    const ativos = base.filter(c => c.ativo).length
    // Mesma regra da aba Vencidos, para o aviso do Dashboard não abrir aba vazia.
    const vencidos = base.filter(c => abaDoCliente(c) === 'vencidos').length

    const umaSemanaAtras = new Date()
    umaSemanaAtras.setDate(umaSemanaAtras.getDate() - 7)
    const essaSemana = base.filter(c => new Date(c.created_at) >= umaSemanaAtras).length
    const vencendoHoje = base.filter(c => diasParaVencimento(c) === 0).length

    return {
      totalClientes: total,
      clientesTrial: trial,
      clientesPro: pro,
      clientesBasic: basic,
      clientesEnterprise: enterprise,
      clientesVencidos: vencidos,
      clientesAtivos: ativos,
      clientesEssaSemana: essaSemana,
      clientesVencendoHoje: vencendoHoje,
    }
  })

  const loadClientes = async () => {
    loading.value = true
    error.value = null
    try {
      const headers = await getAuthHeaders()
      const resp = await $fetch<{ success: boolean; data?: AdminCliente[]; parceiros?: PapelCadastrado[]; afiliados?: PapelCadastrado[]; error?: string }>('/api/admin/clientes', { headers })
      if (!resp.success || !resp.data) throw new Error(resp.error || 'Erro ao carregar clientes')
      clientes.value = resp.data
      parceirosCadastrados.value = resp.parceiros || []
      afiliadosCadastrados.value = resp.afiliados || []
    } catch (err: any) {
      error.value = err.message || 'Erro ao carregar clientes'
    } finally {
      loading.value = false
    }
  }

  const desativarCliente = async (id: string) => {
    const resp = await $fetch<{ success: boolean }>('/api/admin/desativar', { method: 'POST', body: { clienteId: id }, headers: await getAuthHeaders() })
    if (!resp.success) throw new Error('Erro ao desativar')
    const c = clientes.value.find(x => x.id === id)
    if (c) { c.ativo = false; c.subscription_status = 'canceled' }
  }

  const reativarCliente = async (id: string) => {
    const resp = await $fetch<{ success: boolean; subscription_status?: AdminCliente['subscription_status'] }>('/api/admin/reativar', { method: 'POST', body: { clienteId: id }, headers: await getAuthHeaders() })
    if (!resp.success) throw new Error('Erro ao reativar')
    const c = clientes.value.find(x => x.id === id)
    if (c) { c.ativo = true; if (resp.subscription_status) c.subscription_status = resp.subscription_status }
  }

  // ancora: de onde o novo período conta — 'vencimento' (mantém o dia do
  // vencimento atual) ou 'hoje'. Ausente = regra antiga do servidor (hoje + dias).
  // vencimentoEm ('AAAA-MM-DD', só planos): data escolhida do novo vencimento;
  // quando vem, o servidor usa ela e ignora a âncora.
  const renovarAssinatura = async (
    id: string,
    plan: 'free' | 'basic' | 'pro' | 'enterprise',
    period: AdminCliente['subscription_period'],
    ancora?: 'vencimento' | 'hoje',
    vencimentoEm?: string | null,
    planoCodigo?: string | null,
  ) => {
    const resp = await $fetch<{ success: boolean; error?: string; subscription_renews_at?: string | null; trial_ends_at?: string | null }>('/api/admin/renovar-assinatura', {
      method: 'POST',
      body: { clienteId: id, plan, period, ...(ancora ? { ancora } : {}), ...(vencimentoEm ? { vencimento_em: vencimentoEm } : {}), ...(planoCodigo ? { planoCodigo } : {}) },
      headers: await getAuthHeaders(),
    })
    if (!resp.success) throw new Error(resp.error || 'Erro ao renovar assinatura')

    const c = clientes.value.find(x => x.id === id)
    if (c) {
      c.subscription_plan = plan
      c.subscription_period = period
      c.subscription_status = 'active'
      c.ativo = true
      if (resp.subscription_renews_at !== undefined || resp.trial_ends_at !== undefined) {
        // Datas que o servidor gravou: a tabela já mostra o vencimento certo.
        c.subscription_renews_at = resp.subscription_renews_at ?? null
        c.trial_ends_at = resp.trial_ends_at ?? null
      } else {
        // Resposta sem as datas (servidor antigo): estimativa local.
        const days: Record<string, number> = { trial1d: 1, trial2d: 2, trial3d: 3, trial5d: 5, trial: 7, '1month': 30, '6months': 180, '12months': 365 }
        const renewDate = new Date()
        renewDate.setDate(renewDate.getDate() + (days[period] ?? 30))
        c.trial_ends_at = period.startsWith('trial') ? renewDate.toISOString() : null
        c.subscription_renews_at = period.startsWith('trial') ? null : renewDate.toISOString()
      }
    }
  }

  // Permuta, cortesia ou conta interna: fora do faturamento do Dashboard.
  const marcarNaoPagante = async (id: string, naoPagante: boolean) => {
    const resp = await $fetch<{ success: boolean; error?: string }>('/api/admin/nao-pagante', {
      method: 'POST',
      body: { clienteId: id, naoPagante },
      headers: await getAuthHeaders(),
    })
    if (!resp.success) throw new Error(resp.error || 'Erro ao atualizar')
    const c = clientes.value.find(x => x.id === id)
    if (c) c.nao_pagante = naoPagante
  }

  const excluirCliente = async (id: string) => {
    const resp = await $fetch<{ success: boolean }>('/api/admin/excluir', { method: 'POST', body: { clienteId: id }, headers: await getAuthHeaders() })
    if (!resp.success) throw new Error('Erro ao excluir')
    const idx = clientes.value.findIndex(x => x.id === id)
    if (idx !== -1) clientes.value.splice(idx, 1)
  }

  const editarCliente = async (
    id: string,
    dados: {
      nome: string
      email: string
      whatsapp: string | null
      subscription_price: number | null
      // Só vai no corpo para cliente com parceiro; ausente preserva o valor.
      preco_anual?: number | null
      nao_pagante?: boolean
      // Valores dos planos só deste cliente (linhas mudadas no modal)
      precos_planos?: { codigo: string; mensal: number | null; anual: number | null }[]
    },
  ) => {
    const resp = await $fetch<{ success: boolean }>('/api/admin/editar', { method: 'POST', body: { clienteId: id, ...dados }, headers: await getAuthHeaders() })
    if (!resp.success) throw new Error('Erro ao editar')
    const c = clientes.value.find(x => x.id === id)
    if (c) {
      const { preco_anual, precos_planos: _precosPlanos, ...demaisDados } = dados
      Object.assign(c, demaisDados)
      if (preco_anual !== undefined) c.subscription_price_anual = preco_anual
    }
  }

  const isVencido = (c: AdminCliente) => c.subscription_status === 'expired' || diasParaVencimento(c) < 0

  // Desativar pelo painel (ou o bloqueio do parceiro) grava `ativo = false` e
  // também status `canceled`; o Stripe, ao encerrar a assinatura, só muda o
  // status. Por isso `ativo` é olhado primeiro: é ele que separa os dois casos.
  // Quem pediu cancelamento e já passou da data continua aqui até o Stripe
  // encerrar: não adianta cobrar quem já avisou que vai sair.
  // Conta só do Guia comercial vem antes de tudo: nasce com cara de teste e,
  // sem isso, cairia em Clientes em dia ou Vencidos (05/12/2026).
  const abaDoCliente = (c: AdminCliente): AbaCliente => {
    if (contaSoDoGuia(c)) return 'guia'
    if (!c.ativo) return 'desativados'
    if (c.subscription_status === 'canceled') return 'cancelados'
    if (c.cancel_at_period_end) return 'em-cancelamento'
    if (isVencido(c)) return 'vencidos'
    return 'em-dia'
  }
  const formatDiasVencimento = (c: AdminCliente) => {
    const d = diasParaVencimento(c)
    if (!Number.isFinite(d)) return '—'
    if (d < 0) return 'Faça renovação'
    if (d === 0) return 'Vence hoje'
    if (d === 1) return 'Vence amanhã'
    return `${d} dias`
  }
  const formatDate = (s: string | null) => s ? new Date(s).toLocaleDateString('pt-BR') : '-'
  const getPlanLabel = (p: string) => ({ free: 'Gratuito', basic: 'Básico', pro: 'Pro', enterprise: 'Enterprise' }[p] || p)
  const PLANOS_DA_TELA: Record<string, string> = {
    start: 'Start', pro: 'PRO', enterprise: 'Enterprise',
    delivery_ate500: 'Delivery até 500', delivery_acima500: 'Delivery acima de 500',
  }
  const rotuloDoPlano = (c: { plano_codigo?: string | null; subscription_plan: string }) =>
    (c.plano_codigo && PLANOS_DA_TELA[c.plano_codigo]) || getPlanLabel(c.subscription_plan)
  const getDataVencimento = (c: AdminCliente) =>
    (c.subscription_status === 'active' && c.subscription_renews_at) ? c.subscription_renews_at :
    (c.subscription_status === 'trial' && c.trial_ends_at) ? c.trial_ends_at :
    c.trial_ends_at || c.subscription_renews_at || null

  // Valor cadastrado da assinatura, na mesma regra do bloco "Cobrança" do
  // modal de uso: plano de 12 meses usa o valor anual; os demais, a
  // mensalidade (subscription_price). É o valor CADASTRADO, não o que entrou
  // no caixa. null = sem valor cadastrado.
  const valorAssinatura = (c: AdminCliente): { valor: number; anual: boolean } | null => {
    const positivo = (v: unknown) => (v != null && Number(v) > 0 ? Number(v) : null)
    const anual = c.subscription_period === '12months'
    const valor = anual ? positivo(c.subscription_price_anual) : positivo(c.subscription_price)
    return valor == null ? null : { valor, anual }
  }
  // Equivalente mensal do valor cadastrado (anual ÷ 12).
  const valorMensalEquivalente = (c: AdminCliente): number => {
    const v = valorAssinatura(c)
    if (!v) return 0
    return v.anual ? v.valor / 12 : v.valor
  }
  // Cliente de parceiro paga o PARCEIRO (o parceiro compra crédito da Agzap),
  // exceto quando o vínculo está marcado como "cobrado pela Agzap".
  const pagaParceiro = (c: AdminCliente) => !!c.parceiro_nome && !c.parceiro_cobranca_agzap

  // Onde o cliente entra no faturamento do Dashboard, ou por que fica de fora.
  // Só conta quem paga a Agzap de verdade: assinatura ativa, em dia, conta
  // ligada, sem marca de não pagante e sem ser cliente que paga o parceiro.
  // Mensal se divide por Stripe (tem `sub_…`) e Pix (renovação manual). Anual
  // conta o valor fechado do ano, sem dividir por 12.
  const faturamento = (c: AdminCliente): Faturamento => {
    if (c.nao_pagante || c.role === 'superAdmin') return { fora: 'nao_pagante' }
    // Antes do status: desativar grava `canceled` junto (ver abaDoCliente).
    if (!c.ativo) return { fora: 'desativado' }
    if (c.subscription_status === 'canceled') return { fora: 'cancelado' }
    if (isVencido(c)) return { fora: 'vencido' }
    if (c.subscription_status !== 'active') return { fora: 'teste' }
    if (pagaParceiro(c)) return { fora: 'parceiro' }
    const positivo = (v: unknown) => (v != null && Number(v) > 0 ? Number(v) : 0)
    if (c.subscription_period === '12months') {
      const valor = positivo(c.subscription_price_anual)
      return valor ? { categoria: 'anual', valor } : { fora: 'sem_valor' }
    }
    if (c.subscription_period === '6months') {
      const valor = positivo(c.subscription_price)
      return valor ? { categoria: 'semestral', valor } : { fora: 'sem_valor' }
    }
    if (c.subscription_period === '1month') {
      const valor = positivo(c.subscription_price)
      if (!valor) return { fora: 'sem_valor' }
      return { categoria: c.cobranca_stripe ? 'mensal_stripe' : 'mensal_pix', valor }
    }
    // Períodos de teste (trial, trial1d…) com status ativo não são pagamento.
    return { fora: 'teste' }
  }

  const formatBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  return {
    clientes,
    clientesAgzap,
    contaSoDoGuia,
    parceirosCadastrados,
    afiliadosCadastrados,
    stats,
    loading,
    error,
    loadClientes,
    desativarCliente,
    reativarCliente,
    renovarAssinatura,
    marcarNaoPagante,
    excluirCliente,
    editarCliente,
    isVencido,
    abaDoCliente,
    diasParaVencimento,
    formatDiasVencimento,
    formatDate,
    getPlanLabel,
    rotuloDoPlano,
    getDataVencimento,
    valorAssinatura,
    valorMensalEquivalente,
    pagaParceiro,
    faturamento,
    formatBRL,
  }
}
