import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'

/**
 * Compras de créditos pagas com Pix que a Agzap ainda não viu (aviso em Parceiros).
 * - liberado: pago e creditado sozinho; some com "Marcar como visto".
 * - problema: pago e NÃO creditado. liberacao_falhou = dá para liberar aqui; valor_diferente = o
 *   banco recusou porque o valor pago não é o do pedido.
 * ?resumo=1 devolve só a contagem, para o número ao lado de "Parceiros" no menu.
 * ?parceiroId= devolve os pedidos recentes de um parceiro, vistos ou não, para a janela
 * "Lançar créditos" avisar que aquele Pix já entrou ou ainda pode entrar sozinho.
 */
const DIAS_RECENTES = 7
const COLUNAS = 'id, parceiro_id, status, problema, itens, quantidade_total, total, valor_pago_centavos, pago_em, expira_em, created_at'

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const supabase = getServiceClient()

  if (getQuery(event).resumo) {
    const { count, error } = await supabase
      .from('parceiro_pedidos_credito')
      .select('id', { count: 'exact', head: true })
      .in('status', ['liberado', 'problema'])
      .is('visto_em', null)
    if (error) return failPublic(error, 'admin/pedidos-credito', 'Não foi possível contar as compras.')
    return { success: true as const, data: { novos: count ?? 0 } }
  }

  const parceiroId = String(getQuery(event).parceiroId ?? '').trim()
  if (parceiroId && !/^[0-9a-f-]{36}$/i.test(parceiroId)) {
    throw createError({ statusCode: 400, statusMessage: 'Parceiro inválido' })
  }

  let consulta = supabase.from('parceiro_pedidos_credito').select(COLUNAS)
  consulta = parceiroId
    ? consulta
        .eq('parceiro_id', parceiroId)
        // Sem QR ninguém pagou
        .not('br_code', 'is', null)
        .gte('created_at', new Date(Date.now() - DIAS_RECENTES * 86_400_000).toISOString())
    : consulta.in('status', ['liberado', 'problema']).is('visto_em', null)
  const { data, error } = await consulta.order('created_at', { ascending: false }).limit(50)
  if (error) return failPublic(error, 'admin/pedidos-credito', 'Não foi possível carregar as compras com Pix.')

  const ids = [...new Set((data ?? []).map(p => p.parceiro_id as string))]
  const { data: parceiros } = ids.length
    ? await supabase.from('parceiros').select('id, nome').in('id', ids)
    : { data: [] as { id: string; nome: string }[] }
  const nomes = new Map((parceiros ?? []).map(p => [p.id, p.nome]))

  const pedidos = (data ?? [])
    .map(p => ({
      id: p.id,
      parceiro_id: p.parceiro_id,
      parceiro_nome: nomes.get(p.parceiro_id) ?? 'Parceiro',
      status: p.status as 'aguardando' | 'liberado' | 'problema' | 'expirado',
      problema: p.problema as 'liberacao_falhou' | 'valor_diferente' | null,
      itens: (p.itens as { tipo_credito: string; quantidade: number }[]).map(i => ({ tipo_credito: i.tipo_credito, quantidade: i.quantidade })),
      quantidade: p.quantidade_total,
      total: Number(p.total),
      valor_pago: p.valor_pago_centavos === null ? null : Number(p.valor_pago_centavos) / 100,
      pago_em: p.pago_em,
      criado_em: p.created_at,
      expira_em: p.expira_em,
    }))
    // Quem pagou e não recebeu vem primeiro
    .sort((a, b) => Number(b.status === 'problema') - Number(a.status === 'problema'))

  return { success: true as const, data: { pedidos } }
})
