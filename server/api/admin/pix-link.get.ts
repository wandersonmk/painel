import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { APP_URL_LINK_PIX, PIX_DIAS_PARA_VENCER, pixPagavelAte } from '~~/server/utils/linkPixPainel'

/**
 * GET /api/admin/pix-link?empresaId=...[&pagamentoId=...]
 *
 * Situação do link de pagamento do Pix Automático de um cliente, para a aba "Link de pagamento"
 * do "Renovar assinatura" (07/12/2026). Só lê o banco (service role); nunca fala com a Woovi.
 * - Sem pagamentoId: o Pix aberto da empresa (QR pendente dentro do prazo, a mesma regra do app),
 *   com o link dele, se tiver. A aba mostra o link que já existe ao abrir.
 * - Com pagamentoId: aquele Pix, para a aba acompanhar o link gerado (a cada 5 s enquanto espera).
 * Situação igual à da página do link no app: aguardando, pago, expirado (passou do prazo) ou
 * indisponível (outro Pix foi gerado para a empresa e este foi cancelado).
 * Também devolve o débito automático (pix_assinaturas) e o último Pix do QR que foi pago.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COLUNAS = 'id, empresa_id, status, valor, periodo, plano_codigo, br_code, created_at, pago_em, vencimento_novo'

type Situacao = 'aguardando' | 'pago' | 'expirado' | 'indisponivel'
interface Pagamento {
  id: string
  empresa_id: string
  status: string
  valor: number | string
  periodo: string | null
  plano_codigo: string | null
  br_code: string | null
  created_at: string
  pago_em: string | null
  vencimento_novo: string | null
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const q = getQuery(event)
  const empresaId = String(q.empresaId ?? '')
  const pagamentoId = q.pagamentoId ? String(q.pagamentoId) : null
  if (!UUID.test(empresaId) || (pagamentoId && !UUID.test(pagamentoId))) {
    throw createError({ statusCode: 400, statusMessage: 'Cliente ou pagamento inválido' })
  }

  const db = getServiceClient()
  // O QR vale até o fim do prazo da Woovi: a mesma busca de /api/pix/status no app
  const desde = new Date(Date.now() - (PIX_DIAS_PARA_VENCER + 1) * 86_400_000).toISOString()
  const [assinaturaR, abertoR, pagoR, alvoR] = await Promise.all([
    db.from('pix_assinaturas')
      .select('debito_status, valor_autorizado, debito_atualizado_em')
      .eq('empresa_id', empresaId)
      .maybeSingle(),
    db.from('pix_pagamentos')
      .select(COLUNAS)
      .eq('empresa_id', empresaId)
      .eq('status', 'pendente')
      .eq('origem', 'qr')
      .not('br_code', 'is', null)
      .gte('created_at', desde)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from('pix_pagamentos')
      .select(COLUNAS)
      .eq('empresa_id', empresaId)
      .eq('status', 'pago')
      .eq('origem', 'qr')
      .order('pago_em', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    pagamentoId
      ? db.from('pix_pagamentos').select(COLUNAS).eq('id', pagamentoId).eq('empresa_id', empresaId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  const falhou = assinaturaR.error ?? abertoR.error ?? pagoR.error ?? alvoR.error
  if (falhou) {
    console.error('[api:admin/pix-link GET]', falhou.message)
    throw createError({ statusCode: 500, statusMessage: 'Não consegui ler o Pix deste cliente' })
  }
  if (pagamentoId && !alvoR.data) throw createError({ statusCode: 404, statusMessage: 'Pagamento não encontrado' })

  const agora = Date.now()
  const abertoPg = abertoR.data as Pagamento | null
  const aberto = abertoPg && new Date(pixPagavelAte(abertoPg.created_at)).getTime() > agora ? abertoPg : null
  const pg = (pagamentoId ? alvoR.data : aberto) as Pagamento | null

  let link = null
  if (pg) {
    const { data: l, error: erroLink } = await db
      .from('pix_links')
      .select('token, plano_nome, origem, aberto_em, created_at')
      .eq('pagamento_id', pg.id)
      .maybeSingle()
    if (erroLink) console.warn('[api:admin/pix-link GET] link', erroLink.message)

    let plano = l?.plano_nome ? String(l.plano_nome) : ''
    if (!plano && pg.plano_codigo) {
      const { data: p } = await db.from('planos_assinatura').select('nome').eq('codigo', pg.plano_codigo).maybeSingle()
      plano = p?.nome ? String(p.nome) : pg.plano_codigo
    }

    // A mesma conta da página do link no app (lerLinkPixPublico)
    const valeAte = pixPagavelAte(pg.created_at)
    const dentroDoPrazo = agora <= new Date(valeAte).getTime()
    const situacao: Situacao = pg.status === 'pago'
      ? 'pago'
      : pg.status === 'pendente' && pg.br_code && dentroDoPrazo
        ? 'aguardando'
        : dentroDoPrazo ? 'indisponivel' : 'expirado'

    link = {
      pagamentoId: pg.id,
      url: l?.token ? `${APP_URL_LINK_PIX}/pagar/${l.token}` : null,
      origem: (l?.origem as 'app' | 'painel' | undefined) ?? null,
      plano: plano || 'Agzap',
      planoCodigo: pg.plano_codigo ?? null,
      valor: Number(pg.valor),
      periodo: pg.periodo === '12months' ? 'anual' as const : 'mensal' as const,
      criadoEm: pg.created_at,
      valeAte,
      abertoEm: (l?.aberto_em as string | null | undefined) ?? null,
      situacao,
      pagoEm: pg.pago_em ?? null,
      vencimentoNovo: pg.vencimento_novo ?? null,
    }
  }

  const a = assinaturaR.data
  const pago = pagoR.data as Pagamento | null
  return {
    debito: a?.debito_status
      ? {
          status: a.debito_status as 'aguardando' | 'ativo' | 'recusado' | 'cancelado' | 'falhou',
          ativo: a.debito_status === 'ativo',
          valor: a.valor_autorizado == null ? null : Number(a.valor_autorizado),
          atualizadoEm: a.debito_atualizado_em ?? null,
        }
      : null,
    link,
    ultimoPago: pago
      ? {
          pagamentoId: pago.id,
          valor: Number(pago.valor),
          periodo: pago.periodo === '12months' ? 'anual' as const : 'mensal' as const,
          pagoEm: pago.pago_em,
          vencimentoNovo: pago.vencimento_novo,
        }
      : null,
  }
})
