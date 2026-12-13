import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, emLotesGuia, lerTodasGuia, urlPublicaGuia, assinaturaGuiaEmDia, COLUNAS_ASSINATURA_GUIA, type AssinaturaGuiaDb } from '~~/server/utils/guia'
import { COLUNAS_AGZAP_GUIA, agzapPagaEmDiaGuia, type AgzapAssinaturaGuia } from '~~/server/utils/guiaPlanos'

/**
 * GET /api/admin/guia/lojas (aba "Lojas" da página Guia comercial)
 *
 * Lojas do guia (guia.marketplace_stores) com a empresa da Agzap de cada uma,
 * mais as empresas com o guia liberado que ainda não têm loja.
 *
 * - "Guia liberado" = public.empresas.guia_habilitado (o add-on do modal Módulos).
 * - "No ar" = loja criada, empresa liberada e ativa, tipo de negócio escolhido e
 *   assinatura do guia em dia (mesma regra de guia_private.marketplace_store_enabled).
 * - Assinatura = guia.assinaturas (separada da assinatura do app Agzap).
 * - Anúncios = total da loja, quantos estão publicados, em análise e banidos (guia_37),
 *   e quantos banimentos a loja já teve (guia.moderacoes).
 */
const COLUNAS_LOJA = 'organization_id, slug, name, logo_key, city, state, business_type, max_items, is_featured, featured_until, featured_at, created_at'
// Com as colunas da assinatura do app Agzap (só leitura): quem tem a Agzap paga em dia fica em
// dia no guia também (guia_11, igual a guia_private.assinatura_em_dia)
const COLUNAS_EMPRESA = `id, nome, ativo, guia_habilitado, cidade, estado, origem_cadastro, ${COLUNAS_AGZAP_GUIA}`

interface LojaDb {
  organization_id: string
  slug: string
  name: string
  logo_key: string | null
  city: string
  state: string
  business_type: string | null
  max_items: number
  is_featured: boolean
  featured_until: string | null
  featured_at: string | null
  created_at: string
}
interface LinhaLoja {
  organization_id: string
  tem_loja: boolean
  empresa_nome: string | null
  empresa_ativa: boolean | null
  origem_cadastro: string | null
  /** public.empresas.app_agzap_habilitado: false = conta só do guia (sem o app Agzap) */
  app_agzap: boolean
  guia_habilitado: boolean
  loja_nome: string | null
  slug: string | null
  logo_url: string | null
  cidade: string
  estado: string
  segmento_id: string | null
  segmento: string | null
  anuncios: number
  anuncios_publicados: number
  /** Em análise pela equipe (fora do guia) */
  anuncios_analise: number
  /** Banidos agora (fora do guia) */
  anuncios_banidos: number
  /** Banimentos que a loja já teve (inclui os retirados depois) */
  banimentos: number
  max_anuncios: number | null
  no_ar: boolean
  /** guia.assinaturas da empresa (null = sem assinatura) */
  assinatura: Omit<AssinaturaGuiaDb, 'organization_id'> | null
  assinatura_em_dia: boolean
  is_featured: boolean
  featured_until: string | null
  featured_at: string | null
  criada_em: string | null
}
interface EmpresaDb extends AgzapAssinaturaGuia {
  id: string
  nome: string | null
  ativo: boolean | null
  guia_habilitado: boolean | null
  cidade: string | null
  estado: string | null
  origem_cadastro: string | null
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()
  const publico = getServiceClient()

  const [lojasR, segmentosR, anunciosR, assinaturasR] = await Promise.all([
    lerTodasGuia<LojaDb>((de, ate) => db.from('marketplace_stores').select(COLUNAS_LOJA).order('name').range(de, ate) as any),
    db.from('marketplace_segments').select('id, label, group_label').limit(1000),
    lerTodasGuia<{ organization_id: string; is_published: boolean; moderacao_status: string | null }>((de, ate) =>
      db.from('catalog_items').select('organization_id, is_published, moderacao_status').order('id').range(de, ate) as any),
    lerTodasGuia<AssinaturaGuiaDb>((de, ate) =>
      db.from('assinaturas').select(COLUNAS_ASSINATURA_GUIA).order('organization_id').range(de, ate) as any),
  ])
  if (lojasR.error) return falhaGuia(lojasR.error, 'lojas', 'Não foi possível carregar as lojas do guia.')
  if (segmentosR.error) return falhaGuia(segmentosR.error, 'lojas:segmentos', 'Não foi possível carregar as categorias.')
  if (anunciosR.error) return falhaGuia(anunciosR.error, 'lojas:anuncios', 'Não foi possível contar os anúncios.')
  if (assinaturasR.error) return falhaGuia(assinaturasR.error, 'lojas:assinaturas', 'Não foi possível carregar as assinaturas do guia.')

  const agora = Date.now()
  const assinaturas = new Map(assinaturasR.data.map((a) => {
    const { organization_id, ...resto } = a
    return [organization_id, resto] as const
  }))

  const lojas = lojasR.data
  const segmentos = new Map((segmentosR.data ?? []).map((s: any) => [String(s.id), String(s.label)]))

  // Empresas das lojas + empresas com o guia liberado (mesmo sem loja)
  const empresas = new Map<string, EmpresaDb>()
  for (const lote of emLotesGuia(lojas.map(l => l.organization_id))) {
    const { data, error } = await publico.from('empresas').select(COLUNAS_EMPRESA).in('id', lote)
    if (error) return falhaGuia(error, 'lojas:empresas', 'Não foi possível carregar as empresas das lojas.')
    for (const e of (data ?? []) as EmpresaDb[]) empresas.set(e.id, e)
  }
  const liberadas = await lerTodasGuia<EmpresaDb>((de, ate) =>
    publico.from('empresas').select(COLUNAS_EMPRESA).eq('guia_habilitado', true).order('nome').range(de, ate) as any)
  if (liberadas.error) return falhaGuia(liberadas.error, 'lojas:liberadas', 'Não foi possível carregar as empresas com o guia liberado.')
  for (const e of liberadas.data) empresas.set(e.id, e)

  const contagem = new Map<string, { total: number; publicados: number; analise: number; banidos: number }>()
  for (const a of anunciosR.data) {
    const c = contagem.get(a.organization_id) ?? { total: 0, publicados: 0, analise: 0, banidos: 0 }
    c.total++
    if (a.is_published) c.publicados++
    if (a.moderacao_status === 'analise') c.analise++
    if (a.moderacao_status === 'banido') c.banidos++
    contagem.set(a.organization_id, c)
  }

  // Banimentos de cada loja (histórico). Sem o histórico, a lista abre sem a contagem.
  const banimentos = new Map<string, number>()
  const historico = await lerTodasGuia<{ organization_id: string }>((de, ate) =>
    db.from('moderacoes').select('organization_id').eq('acao', 'banido').order('created_at').range(de, ate) as any)
  if (historico.error) console.error('[api:admin/guia/lojas:banimentos]', historico.error)
  for (const h of historico.data) banimentos.set(h.organization_id, (banimentos.get(h.organization_id) ?? 0) + 1)

  const comLoja = new Set(lojas.map(l => l.organization_id))
  const linhas: LinhaLoja[] = lojas.map((l) => {
    const e = empresas.get(l.organization_id)
    const liberado = e?.guia_habilitado === true
    const ativa = e ? e.ativo !== false : null
    const c = contagem.get(l.organization_id) ?? { total: 0, publicados: 0, analise: 0, banidos: 0 }
    const assinatura = assinaturas.get(l.organization_id) ?? null
    const emDia = assinaturaGuiaEmDia(assinatura, agora) || agzapPagaEmDiaGuia(e, agora)
    return {
      organization_id: l.organization_id,
      tem_loja: true,
      empresa_nome: e?.nome ?? null,
      empresa_ativa: ativa,
      origem_cadastro: e?.origem_cadastro ?? null,
      app_agzap: !!e && e.app_agzap_habilitado !== false,
      guia_habilitado: liberado,
      loja_nome: l.name,
      slug: l.slug,
      logo_url: urlPublicaGuia(l.logo_key),
      cidade: l.city || e?.cidade || '',
      estado: l.state || e?.estado || '',
      segmento_id: l.business_type,
      segmento: l.business_type ? (segmentos.get(l.business_type) ?? l.business_type) : null,
      anuncios: c.total,
      anuncios_publicados: c.publicados,
      anuncios_analise: c.analise,
      anuncios_banidos: c.banidos,
      banimentos: banimentos.get(l.organization_id) ?? 0,
      max_anuncios: l.max_items,
      no_ar: liberado && ativa !== false && !!l.business_type && emDia,
      assinatura,
      assinatura_em_dia: emDia,
      is_featured: l.is_featured === true,
      featured_until: l.featured_until,
      featured_at: l.featured_at,
      criada_em: l.created_at,
    }
  })

  // Liberadas sem loja: aparecem para o admin ver (e poder desligar), sem dados de loja
  for (const e of liberadas.data) {
    if (comLoja.has(e.id)) continue
    const assinatura = assinaturas.get(e.id) ?? null
    linhas.push({
      organization_id: e.id,
      tem_loja: false,
      empresa_nome: e.nome,
      empresa_ativa: e.ativo !== false,
      origem_cadastro: e.origem_cadastro,
      app_agzap: e.app_agzap_habilitado !== false,
      guia_habilitado: true,
      loja_nome: null,
      slug: null,
      logo_url: null,
      cidade: e.cidade || '',
      estado: e.estado || '',
      segmento_id: null,
      segmento: null,
      anuncios: 0,
      anuncios_publicados: 0,
      anuncios_analise: 0,
      anuncios_banidos: 0,
      banimentos: banimentos.get(e.id) ?? 0,
      max_anuncios: null,
      no_ar: false,
      assinatura,
      assinatura_em_dia: assinaturaGuiaEmDia(assinatura, agora) || agzapPagaEmDiaGuia(e, agora),
      is_featured: false,
      featured_until: null,
      featured_at: null,
      criada_em: null,
    })
  }

  return { success: true, data: { lojas: linhas } }
})
