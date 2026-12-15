import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'
import { ACAO_DELIVERY_LIBERADO, ACAO_TENTATIVA_DELIVERY, origemDoLancamento, saldosZerados } from '~~/server/utils/parceiroLicencas'

/**
 * Visão administrativa do modelo de licenças: saldo por parceiro, carteira,
 * movimentações e renovações. Só leitura — toda escrita tem endpoint próprio.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const supabase = getServiceClient()

  const [parceirosRes, saldosRes, vinculosRes, ledgerRes, renovacoesRes, precosRes, auditoriaRes] = await Promise.all([
    supabase.from('parceiros')
      // removido_em: parceria removida (some da lista por padrão, fora dos totais).
      .select('id, nome, email, telefone, ativo, removido_em, modelo_negocio, migrado_em')
      .order('nome'),
    supabase.from('parceiro_creditos_saldo').select('parceiro_id, tipo_credito, saldo'),
    supabase.from('parceiro_empresas')
      .select(`
        id, parceiro_id, empresa_id, ativo, cobranca_agzap, bloqueio_origem, created_at,
        empresas ( id, nome, ativo, subscription_status, subscription_renews_at, trial_ends_at,
                   delivery_modulo_ativo, max_pedidos_mes )
      `)
      .eq('ativo', true),
    supabase.from('parceiro_creditos_ledger')
      .select('id, parceiro_id, tipo_credito, quantidade, operacao, empresa_nome, referencia, valor_pago, descricao, criado_por, idempotency_key, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    supabase.from('parceiro_renovacoes')
      .select('id, parceiro_id, empresa_id, empresa_nome, tipo_credito, origem, consumiu_credito, vencimento_anterior, vencimento_novo, status, executado_em')
      .order('executado_em', { ascending: false })
      .limit(300),
    supabase.from('parceiro_precos_licenca')
      .select('id, tipo_credito, quantidade_min, preco_unitario, preco_sugerido_revenda')
      .eq('ativo', true)
      .order('tipo_credito').order('quantidade_min'),
    supabase.from('parceiro_auditoria')
      .select('id, parceiro_id, empresa_id, acao, estado_novo, created_at')
      .in('acao', [ACAO_DELIVERY_LIBERADO, ACAO_TENTATIVA_DELIVERY])
      .order('created_at', { ascending: false })
      .limit(300),
  ])
  if (parceirosRes.error) return failPublic(parceirosRes.error, 'admin/parceiros/licencas', 'Não foi possível carregar os parceiros.')

  const agora = Date.now()
  const ledger = (ledgerRes.data ?? []) as any[]
  const vinculos = ((vinculosRes.data ?? []) as any[]).filter(v => v.empresas)

  const saldoPorParceiro = new Map<string, ReturnType<typeof saldosZerados>>()
  for (const s of (saldosRes.data ?? []) as any[]) {
    const atual = saldoPorParceiro.get(s.parceiro_id) ?? saldosZerados()
    if (s.tipo_credito in atual) atual[s.tipo_credito as keyof typeof atual] = Number(s.saldo) || 0
    saldoPorParceiro.set(s.parceiro_id, atual)
  }

  // A lista vem do mais novo para o mais velho: vale a liberação mais recente.
  // Só a auditoria sabe que foi o parceiro; o módulo ligado pela Agzap não aparece aqui.
  const auditoria = (auditoriaRes.data ?? []) as any[]
  if (auditoriaRes.error) console.error('[api:admin/parceiros/licencas] auditoria', auditoriaRes.error)
  const liberadoPeloParceiroEm = new Map<string, string>()
  for (const a of auditoria) {
    if (a.acao === ACAO_DELIVERY_LIBERADO && a.empresa_id && !liberadoPeloParceiroEm.has(a.empresa_id)) {
      liberadoPeloParceiroEm.set(a.empresa_id, a.created_at)
    }
  }

  const parceiros = ((parceirosRes.data ?? []) as any[]).map(p => {
    const carteira = vinculos.filter(v => v.parceiro_id === p.id)
    const situacao = (v: any) => {
      const e = v.empresas
      const venc = e.subscription_renews_at ?? e.trial_ends_at ?? null
      if (v.bloqueio_origem === 'parceiro') return 'bloqueado_parceiro'
      if (v.bloqueio_origem === 'admin' || e.ativo === false) return 'bloqueado_admin'
      if (venc && new Date(venc).getTime() < agora) return 'vencido'
      return 'ativo'
    }
    const ultimoConsumo = ledger.find(l => l.parceiro_id === p.id && l.operacao === 'consumo') ?? null

    return {
      id: p.id,
      nome: p.nome,
      email: p.email,
      telefone: p.telefone,
      ativo: p.ativo,
      removido_em: p.removido_em ?? null,
      modelo_negocio: p.modelo_negocio,
      migrado_em: p.migrado_em,
      saldos: saldoPorParceiro.get(p.id) ?? saldosZerados(),
      clientes_total: carteira.length,
      clientes_ativos: carteira.filter(v => situacao(v) === 'ativo').length,
      clientes_vencidos: carteira.filter(v => situacao(v) === 'vencido').length,
      clientes_bloqueados: carteira.filter(v => situacao(v).startsWith('bloqueado')).length,
      ultimo_consumo_em: ultimoConsumo?.created_at ?? null,
      clientes: carteira.map(v => ({
        vinculo_id: v.id,
        empresa_id: v.empresa_id,
        empresa_nome: v.empresas.nome,
        vinculado_em: v.created_at,
        vencimento: v.empresas.subscription_renews_at ?? v.empresas.trial_ends_at ?? null,
        situacao: situacao(v),
        cobranca_agzap: v.cobranca_agzap === true,
        delivery_ativo: v.empresas.delivery_modulo_ativo === true,
        cota_pedidos: v.empresas.max_pedidos_mes ?? 0,
        delivery_liberado_em: liberadoPeloParceiroEm.get(v.empresa_id) ?? null,
      })),
    }
  })

  // Quem da Agzap lançou cada crédito. O uso é do próprio parceiro e já traz o cliente.
  const autores = [...new Set(ledger.filter(l => l.operacao !== 'consumo').map(l => l.criado_por).filter(Boolean))]
  const { data: usuarios } = autores.length
    ? await supabase.from('usuarios').select('auth_user_id, nome').in('auth_user_id', autores)
    : { data: [] as any[] }
  const nomeDoAutor = new Map(((usuarios ?? []) as any[]).map(u => [u.auth_user_id, u.nome]))

  const movimentacoes = ledger.map(({ idempotency_key, criado_por, ...l }) => ({
    ...l,
    ...origemDoLancamento({ operacao: l.operacao, idempotency_key }),
    lancado_por: l.operacao === 'consumo' ? null : nomeDoAutor.get(criado_por) ?? null,
  }))

  return {
    success: true,
    data: {
      parceiros,
      movimentacoes,
      renovacoes: renovacoesRes.data ?? [],
      precos: precosRes.data ?? [],
      tentativasDelivery: auditoria
        .filter(a => a.acao === ACAO_TENTATIVA_DELIVERY)
        .map(a => ({
          id: a.id,
          parceiro_id: a.parceiro_id,
          empresa_nome: a.estado_novo?.empresa_nome ?? null,
          tipo_credito: a.estado_novo?.tipo_credito ?? null,
          executado_em: a.created_at,
        })),
    },
  }
})
