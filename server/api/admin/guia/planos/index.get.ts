import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, emLotesGuia, lerTodasGuia, assinaturaGuiaEmDia } from '~~/server/utils/guia'
import { COLUNAS_AGZAP_GUIA, COLUNAS_PLANO_GUIA, agzapPagaEmDiaGuia, type AgzapAssinaturaGuia } from '~~/server/utils/guiaPlanos'

/**
 * GET /api/admin/guia/planos (aba "Planos" da página Guia comercial)
 *
 * - planos: guia.planos (preço do Pix Automático, preço do Pix avulso, limite de anúncios no ar
 *   e se aparece para os lojistas), visíveis e escondidos;
 * - config: limite padrão de quem tem o app Agzap com o guia;
 * - limites: limites específicos por empresa (guia.limites_empresa);
 * - assinaturas: as assinaturas do guia (e as empresas que acompanham a Agzap), com método,
 *   plano, vencimento, estado, débito automático e anúncios no ar / limite.
 * O limite de cada linha segue a mesma ordem de guia_private.limite_anuncios_detalhe:
 * específico da empresa > Agzap (assinatura paga em dia) > plano > Mensal.
 */
interface PlanoDb { codigo: string; nome: string; descricao: string; periodo: string; valor: number | string; valor_avulso: number | string | null; limite_anuncios: number; ativo: boolean; ordem: number; updated_at: string }
interface AssinaturaDb {
  organization_id: string
  status: string
  periodo: string | null
  renova_em: string | null
  teste_ate: string | null
  metodo: string | null
  plano_codigo: string | null
  debito_status: string | null
  valor_autorizado: number | string | null
}
interface LimiteDb { organization_id: string; limite_anuncios: number; motivo: string | null; updated_at: string }
interface EmpresaDb extends AgzapAssinaturaGuia { id: string; nome: string | null }

type Estado = 'em_dia' | 'vence_logo' | 'vencida' | 'teste' | 'agzap'

const DIA_MS = 86_400_000
const BR_OFFSET_MS = 3 * 3_600_000
const diaBrasilia = (t: number) => Math.floor((t - BR_OFFSET_MS) / DIA_MS)

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()
  const publico = getServiceClient()

  const [planosR, configR, limitesR, assinaturasR, lojasR, anunciosR] = await Promise.all([
    db.from('planos').select(COLUNAS_PLANO_GUIA).order('ordem').order('codigo'),
    db.from('assinatura_config').select('limite_agzap_padrao, updated_at').eq('id', true).maybeSingle(),
    lerTodasGuia<LimiteDb>((de, ate) => db.from('limites_empresa').select('organization_id, limite_anuncios, motivo, updated_at').order('organization_id').range(de, ate) as any),
    lerTodasGuia<AssinaturaDb>((de, ate) => db.from('assinaturas')
      .select('organization_id, status, periodo, renova_em, teste_ate, metodo, plano_codigo, debito_status, valor_autorizado')
      .order('organization_id').range(de, ate) as any),
    lerTodasGuia<{ organization_id: string; name: string }>((de, ate) => db.from('marketplace_stores').select('organization_id, name').order('organization_id').range(de, ate) as any),
    lerTodasGuia<{ organization_id: string; is_published: boolean; pausado_pelo_limite_em: string | null }>((de, ate) =>
      db.from('catalog_items').select('organization_id, is_published, pausado_pelo_limite_em').order('id').range(de, ate) as any),
  ])
  if (planosR.error) return falhaGuia(planosR.error, 'planos', 'Não foi possível carregar os planos do guia.')
  if (configR.error) return falhaGuia(configR.error, 'planos:config', 'Não foi possível carregar o limite da Agzap.')
  if (limitesR.error) return falhaGuia(limitesR.error, 'planos:limites', 'Não foi possível carregar os limites das empresas.')
  if (assinaturasR.error) return falhaGuia(assinaturasR.error, 'planos:assinaturas', 'Não foi possível carregar as assinaturas do guia.')
  if (lojasR.error) return falhaGuia(lojasR.error, 'planos:lojas', 'Não foi possível carregar as lojas.')
  if (anunciosR.error) return falhaGuia(anunciosR.error, 'planos:anuncios', 'Não foi possível contar os anúncios.')

  const planos = ((planosR.data ?? []) as PlanoDb[]).map(p => ({ ...p, valor: Number(p.valor), valor_avulso: p.valor_avulso == null ? null : Number(p.valor_avulso) }))
  const limiteAgzap = Number((configR.data as { limite_agzap_padrao?: number } | null)?.limite_agzap_padrao ?? 50)
  const limites = new Map(limitesR.data.map(l => [l.organization_id, l]))
  const lojas = new Map(lojasR.data.map(l => [l.organization_id, l.name]))
  const contagem = new Map<string, { no_ar: number; pausados: number }>()
  for (const a of anunciosR.data) {
    const c = contagem.get(a.organization_id) ?? { no_ar: 0, pausados: 0 }
    if (a.is_published) c.no_ar++
    else if (a.pausado_pelo_limite_em) c.pausados++
    contagem.set(a.organization_id, c)
  }

  // Empresas (só leitura em public.empresas): as das assinaturas, das lojas e as com o guia liberado
  const empresas = new Map<string, EmpresaDb>()
  const colunas = `id, nome, ${COLUNAS_AGZAP_GUIA}`
  const ids = [...new Set([...assinaturasR.data.map(a => a.organization_id), ...lojas.keys(), ...limites.keys()])]
  for (const lote of emLotesGuia(ids)) {
    const { data, error } = await publico.from('empresas').select(colunas).in('id', lote)
    if (error) return falhaGuia(error, 'planos:empresas', 'Não foi possível carregar as empresas.')
    for (const e of (data ?? []) as unknown as EmpresaDb[]) empresas.set(e.id, e)
  }
  const liberadas = await lerTodasGuia<EmpresaDb>((de, ate) =>
    publico.from('empresas').select(colunas).eq('guia_habilitado', true).order('id').range(de, ate) as any)
  if (liberadas.error) return falhaGuia(liberadas.error, 'planos:liberadas', 'Não foi possível carregar as empresas com o guia liberado.')
  for (const e of liberadas.data) empresas.set(e.id, e)

  const agora = Date.now()
  const hoje = diaBrasilia(agora)
  const nomePlano = (codigo: string | null | undefined) => planos.find(p => p.codigo === codigo)?.nome ?? null
  const planoDoPeriodo = (periodo: string | null) => planos.filter(p => p.periodo === periodo).sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.ordem - b.ordem)[0]?.codigo ?? null
  const limiteMensal = planos.find(p => p.codigo === 'mensal')?.limite_anuncios ?? 10

  const assinaturas = new Map(assinaturasR.data.map(a => [a.organization_id, a]))
  // Linhas: toda assinatura do guia + quem acompanha a Agzap sem linha no guia
  const orgs = new Set(assinaturas.keys())
  for (const e of empresas.values()) if (agzapPagaEmDiaGuia(e, agora)) orgs.add(e.id)

  const linhas = [...orgs].map((org) => {
    const a = assinaturas.get(org) ?? null
    const e = empresas.get(org) ?? null
    const agzap = agzapPagaEmDiaGuia(e, agora)
    const especifico = limites.get(org) ?? null
    const ehTeste = !!a && (a.periodo ?? '').startsWith('trial')

    // Limite (mesma ordem do banco)
    let limite: number
    let origemLimite: 'empresa' | 'agzap' | 'plano' | 'teste'
    const codigoPlano = a?.plano_codigo ?? (a?.periodo && !ehTeste ? planoDoPeriodo(a.periodo) : null)
    if (especifico) {
      limite = especifico.limite_anuncios
      origemLimite = 'empresa'
    } else if (agzap) {
      limite = limiteAgzap
      origemLimite = 'agzap'
    } else if (codigoPlano && planos.some(p => p.codigo === codigoPlano)) {
      limite = planos.find(p => p.codigo === codigoPlano)!.limite_anuncios
      origemLimite = 'plano'
    } else {
      limite = limiteMensal
      origemLimite = 'teste'
    }

    // Vencimento e estado
    const vencimento = agzap
      ? e?.subscription_renews_at ?? null
      : a ? ((a.status === 'active' && a.renova_em) ? a.renova_em : (a.teste_ate || a.renova_em || null)) : null
    let estado: Estado
    if (agzap) estado = 'agzap'
    else if (!a || !assinaturaGuiaEmDia(a as any, agora)) estado = 'vencida'
    else if (ehTeste) estado = 'teste'
    else if (vencimento && diaBrasilia(new Date(vencimento).getTime()) - hoje <= 3) estado = 'vence_logo'
    else estado = 'em_dia'

    const c = contagem.get(org) ?? { no_ar: 0, pausados: 0 }
    return {
      organization_id: org,
      empresa_nome: e?.nome ?? null,
      loja_nome: lojas.get(org) ?? null,
      tem_app_agzap: e?.app_agzap_habilitado === true,
      metodo: agzap ? 'agzap' : ehTeste ? 'teste' : (a?.metodo ?? null),
      plano: agzap ? 'App Agzap' : ehTeste ? 'Teste grátis' : (nomePlano(codigoPlano) ?? (a?.periodo === '6months' ? 'Semestral' : null)),
      vencimento,
      estado,
      debito_status: agzap ? null : (a?.debito_status ?? null),
      valor_autorizado: a?.valor_autorizado == null ? null : Number(a.valor_autorizado),
      limite,
      origem_limite: origemLimite,
      no_ar: c.no_ar,
      pausados: c.pausados,
    }
  })
  linhas.sort((x, y) => (x.empresa_nome ?? x.loja_nome ?? '').localeCompare(y.empresa_nome ?? y.loja_nome ?? '', 'pt-BR'))

  const limitesLista = limitesR.data.map(l => ({
    organization_id: l.organization_id,
    empresa_nome: empresas.get(l.organization_id)?.nome ?? null,
    loja_nome: lojas.get(l.organization_id) ?? null,
    limite_anuncios: l.limite_anuncios,
    motivo: l.motivo,
    updated_at: l.updated_at,
    no_ar: contagem.get(l.organization_id)?.no_ar ?? 0,
  })).sort((x, y) => (x.empresa_nome ?? '').localeCompare(y.empresa_nome ?? '', 'pt-BR'))

  return {
    success: true,
    data: {
      planos,
      config: { limite_agzap_padrao: limiteAgzap, updated_at: (configR.data as { updated_at?: string } | null)?.updated_at ?? null },
      limites: limitesLista,
      assinaturas: linhas,
    },
  }
})
