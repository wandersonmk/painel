import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, textoGuia, COLUNAS_ASSINATURA_GUIA, type AssinaturaGuiaDb } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/assinatura/renovar (aba "Lojas" da página Guia comercial)
 *
 * Renovação manual da assinatura do Agzap Guia (Pix, dinheiro ou cortesia), igual à
 * renovação da Agzap (server/api/admin/renovar-assinatura.post.ts), mas gravando só em
 * guia.assinaturas e guia.assinatura_renovacoes. Nunca grava em public.empresas.
 *
 * Corpo: { organizationId, period, ancora?: 'vencimento'|'hoje', vencimento_em?: 'AAAA-MM-DD',
 *          formaPagamento: 'pix'|'dinheiro'|'cortesia', valor?: number, motivo?: string }
 */

// Sem `ancora`: hoje + N dias corridos.
const PERIOD_DAYS: Record<string, number> = {
  trial1d: 1, trial2d: 2, trial3d: 3, trial5d: 5, trial: 7,
  '1month': 30, '6months': 180, '12months': 365,
}
// Com `ancora`: planos somam meses de calendário (mesmo dia do mês) e o teste grátis soma dias.
const PERIOD_MESES: Record<string, number> = { '1month': 1, '6months': 6, '12months': 12 }
// Plano automático pelo período (mesmo mapa da Agzap)
const PLANO_DO_PERIODO: Record<string, string> = {
  trial1d: 'free', trial2d: 'free', trial3d: 'free', trial5d: 'free', trial: 'free',
  '1month': 'basic', '6months': 'pro', '12months': 'enterprise',
}
const FORMAS = ['pix', 'dinheiro', 'cortesia'] as const
type Forma = (typeof FORMAS)[number]
type Ancora = 'vencimento' | 'hoje'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ── Datas no relógio de São Paulo (mesma conta do renovar-assinatura.post.ts) ──
const fmtPartesSP = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})
function paredeSP(t: number): number {
  const p: Record<string, number> = {}
  for (const x of fmtPartesSP.formatToParts(new Date(t))) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!) + (((t % 1000) + 1000) % 1000)
}
function deParedeSP(parede: number): number {
  let t = parede + 3 * 3_600_000
  t += parede - paredeSP(t)
  return t
}
function somarPeriodoSP(base: Date, meses: number, dias: number): Date {
  const w = new Date(paredeSP(base.getTime()))
  const ano = w.getUTCFullYear()
  const mesAlvo = w.getUTCMonth() + meses
  const ultimoDia = new Date(Date.UTC(ano, mesAlvo + 1, 0)).getUTCDate()
  const novo = Date.UTC(ano, mesAlvo, Math.min(w.getUTCDate(), ultimoDia),
    w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds(), w.getUTCMilliseconds()) + dias * 86_400_000
  return new Date(deParedeSP(novo))
}
const diaSP = (d: Date) => Math.floor(paredeSP(d.getTime()) / 86_400_000)

// ── Data escolhida (mesma conta do renovar-assinatura.post.ts) ──
const MAX_MESES_DATA_ESCOLHIDA = 13
const DIA_MS = 86_400_000
function diaDeIso(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3])
  const x = new Date(Date.UTC(ano, mes - 1, dia))
  if (x.getUTCFullYear() !== ano || x.getUTCMonth() !== mes - 1 || x.getUTCDate() !== dia) return null
  return x.getTime() / DIA_MS
}
const isoDeDia = (n: number) => new Date(n * DIA_MS).toISOString().slice(0, 10)
function diaNoMes(ano: number, mes0: number, dia: number): number {
  const ultimo = new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate()
  return Date.UTC(ano, mes0, Math.min(dia, ultimo)) / DIA_MS
}
function somarMesesDia(n: number, meses: number): number {
  const w = new Date(n * DIA_MS)
  return diaNoMes(w.getUTCFullYear(), w.getUTCMonth() + meses, w.getUTCDate())
}
function periodoDataEscolhida(hoje: number, vencimento: number | null, meses: number) {
  const inicio = vencimento !== null && vencimento >= hoje ? vencimento : hoje
  return {
    inicio,
    referencia: somarMesesDia(inicio, meses),
    limite: somarMesesDia(inicio, MAX_MESES_DATA_ESCOLHIDA),
  }
}
const fimDoDiaSP = (n: number) => new Date(deParedeSP(n * DIA_MS + (23 * 3600 + 59 * 60 + 59) * 1000))
const fmtDataBR = (n: number) => isoDeDia(n).split('-').reverse().join('/')

/** Vencimento atual, na mesma regra da coluna "Vencimento" */
function vencimentoAtual(a: Pick<AssinaturaGuiaDb, 'status' | 'renova_em' | 'teste_ate'> | null): Date | null {
  if (!a) return null
  const s = (a.status === 'active' && a.renova_em) ? a.renova_em
    : (a.status === 'trial' && a.teste_ate) ? a.teste_ate
    : a.teste_ate || a.renova_em || null
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

export default defineEventHandler(async (event) => {
  const adminUserId = await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)

  const organizationId = textoGuia(body?.organizationId)
  const period = textoGuia(body?.period)
  if (!UUID.test(organizationId) || !period) {
    throw createError({ statusCode: 400, statusMessage: 'Dados incompletos' })
  }
  const days = PERIOD_DAYS[period]
  const plano = PLANO_DO_PERIODO[period]
  if (!days || !plano) throw createError({ statusCode: 400, statusMessage: 'Período inválido' })
  const ehTeste = period.startsWith('trial')

  const ancoraBruta = body?.ancora
  const ancora: Ancora | null = ancoraBruta === 'vencimento' || ancoraBruta === 'hoje' ? ancoraBruta : null
  if (body?.vencimento_em != null && typeof body.vencimento_em !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Data do novo vencimento inválida.' })
  }
  const vencimentoEm = textoGuia(body?.vencimento_em) || null
  if (vencimentoEm && ehTeste) {
    throw createError({ statusCode: 400, statusMessage: 'A data do vencimento só pode ser escolhida nos planos, não no teste grátis.' })
  }

  // Teste grátis não tem pagamento; nos planos a forma é obrigatória.
  let forma: Forma | null = null
  let valor: number | null = null
  if (!ehTeste) {
    const f = textoGuia(body?.formaPagamento)
    if (!(FORMAS as readonly string[]).includes(f)) {
      throw createError({ statusCode: 400, statusMessage: 'Escolha a forma de pagamento: Pix, dinheiro ou cortesia.' })
    }
    forma = f as Forma
    if (body?.valor != null && body.valor !== '') {
      const v = Number(body.valor)
      if (!Number.isFinite(v) || v < 0 || v > 1_000_000) {
        throw createError({ statusCode: 400, statusMessage: 'Valor inválido.' })
      }
      valor = forma === 'cortesia' ? null : Math.round(v * 100) / 100
    }
  }
  const motivo = textoGuia(body?.motivo).slice(0, 300)

  // Empresa precisa existir (a assinatura é presa a public.empresas): só leitura.
  const { data: empresa, error: erroEmpresa } = await getServiceClient()
    .from('empresas')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle()
  if (erroEmpresa) return falhaGuia(erroEmpresa, 'assinatura:empresa', 'Não foi possível conferir a empresa.')
  if (!empresa) throw createError({ statusCode: 404, statusMessage: 'Empresa não encontrada' })

  const db = guiaDb()
  const { data: antes, error: erroAntes } = await db
    .from('assinaturas')
    .select(COLUNAS_ASSINATURA_GUIA)
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (erroAntes) return falhaGuia(erroAntes, 'assinatura:ler', 'Não consegui ler o vencimento atual.')
  const atualRow = (antes ?? null) as AssinaturaGuiaDb | null

  const agora = new Date()
  let renewDate: Date
  if (vencimentoEm) {
    // Assinatura viva na Stripe: o webhook regrava o vencimento com a data da cobrança.
    const subId = atualRow?.stripe_subscription_id
    if (typeof subId === 'string' && subId.startsWith('sub_')) {
      throw createError({ statusCode: 400, statusMessage: 'Cliente cobrado pela Stripe: o vencimento segue a data da cobrança na Stripe.' })
    }
    const escolhido = diaDeIso(vencimentoEm)
    if (escolhido === null) throw createError({ statusCode: 400, statusMessage: 'Data do novo vencimento inválida.' })
    const hoje = diaSP(agora)
    const atual = vencimentoAtual(atualRow)
    const { limite } = periodoDataEscolhida(hoje, atual ? diaSP(atual) : null, PERIOD_MESES[period] ?? 1)
    if (escolhido <= hoje) {
      throw createError({ statusCode: 400, statusMessage: 'O novo vencimento precisa ser depois de hoje.' })
    }
    if (escolhido > limite) {
      throw createError({ statusCode: 400, statusMessage: `O novo vencimento passa de ${MAX_MESES_DATA_ESCOLHIDA} meses: escolha até ${fmtDataBR(limite)}.` })
    }
    renewDate = fimDoDiaSP(escolhido)
  } else if (!ancora) {
    renewDate = new Date()
    renewDate.setDate(renewDate.getDate() + days)
  } else {
    let base = agora
    if (ancora === 'vencimento') {
      const atual = vencimentoAtual(atualRow)
      if (!atual) throw createError({ statusCode: 400, statusMessage: 'Loja sem vencimento atual. Renove a partir de hoje.' })
      base = atual
    }
    renewDate = somarPeriodoSP(base, ehTeste ? 0 : (PERIOD_MESES[period] ?? 1), ehTeste ? days : 0)
    if (ancora === 'vencimento' && diaSP(renewDate) <= diaSP(agora)) {
      throw createError({ statusCode: 400, statusMessage: 'Contando do vencimento atual, a nova data já passou. Renove a partir de hoje.' })
    }
  }

  // Preenche uma data e zera a outra (como na Agzap). As colunas da Stripe ficam como estão.
  const update = {
    organization_id: organizationId,
    status: 'active' as const,
    plano,
    periodo: period,
    renova_em: ehTeste ? null : renewDate.toISOString(),
    teste_ate: ehTeste ? renewDate.toISOString() : null,
    // Forma do período atual (guia_11): renovado pelo painel. O plano (guia.planos) vem do período.
    ...(ehTeste ? {} : { metodo: 'admin' as const }),
  }
  const { error: erroSalvar } = await db.from('assinaturas').upsert(update, { onConflict: 'organization_id' })
  if (erroSalvar) return falhaGuia(erroSalvar, 'assinatura:salvar', 'Não foi possível renovar a assinatura.')

  // Histórico: a renovação já valeu; uma falha aqui só vai para o log.
  const vencimentoAnterior = vencimentoAtual(atualRow)
  const { data: renovacao, error: erroHistorico } = await db.from('assinatura_renovacoes').insert({
    organization_id: organizationId,
    origem: 'admin',
    forma_pagamento: forma,
    periodo: period,
    vencimento_anterior: vencimentoAnterior ? vencimentoAnterior.toISOString() : null,
    vencimento_novo: renewDate.toISOString(),
    valor,
    motivo: (vencimentoEm
      ? `Vencimento escolhido no painel: ${vencimentoEm.split('-').reverse().join('/')}${motivo ? `. ${motivo}` : ''}`
      : motivo).slice(0, 300) || null,
    executado_por: adminUserId,
  }).select('id').single()
  if (erroHistorico) console.error('[api:admin/guia/assinatura/renovar] histórico', erroHistorico)

  // Comissão do afiliado que trouxe a loja (07/12/2026): o banco decide pela renovação (só Pix ou
  // dinheiro com valor; cortesia e teste não geram) e grava uma vez só. Falha só vai para o log.
  if (renovacao?.id && !ehTeste && forma !== 'cortesia' && valor) {
    const { error: erroComissao } = await getServiceClient()
      .rpc('afiliado_registrar_comissao_guia', { p_renovacao: renovacao.id })
    if (erroComissao) console.error('[api:admin/guia/assinatura/renovar] comissão do afiliado', erroComissao)
  }

  return {
    success: true,
    data: {
      status: update.status,
      plano: update.plano,
      periodo: update.periodo,
      renova_em: update.renova_em,
      teste_ate: update.teste_ate,
    },
  }
})
