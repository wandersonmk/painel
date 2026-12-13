import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import {
  guiaDb,
  falhaGuia,
  urlPublicaGuia,
  lerTodasGuia,
  UUID_GUIA_RE,
  COLUNAS_ANUNCIO_GUIA,
  anuncioParaTela,
  fotosDosAnunciosGuia,
} from '~~/server/utils/guia'

/**
 * GET /api/admin/guia/lojas/detalhe?org=<organization_id> (aba "Lojas" › detalhe da loja)
 *
 * Tudo de uma loja para o painel lateral: a loja no guia, a empresa da Agzap
 * (nome, e-mail, WhatsApp, cadastro), todos os anúncios (publicados, pausados, em
 * análise e banidos) com as fotos, e o histórico de moderação com quantos anúncios
 * já foram banidos (base para o aviso de suspensão).
 * A assinatura e o destaque continuam vindo da lista (/api/admin/guia/lojas).
 */
const COLUNAS_LOJA = 'organization_id, slug, name, description, logo_key, whatsapp, instagram, city, state, address, district, business_type, max_items, max_photos_per_item, is_featured, featured_until, featured_at, created_at'

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const org = String(getQuery(event).org ?? '')
  if (!UUID_GUIA_RE.test(org)) throw createError({ statusCode: 400, statusMessage: 'Escolha a loja.' })
  setResponseHeader(event, 'cache-control', 'no-store')

  const db = guiaDb()
  const [lojaR, empresaR, anunciosR, moderacoesR, banidosR] = await Promise.all([
    db.from('marketplace_stores').select(COLUNAS_LOJA).eq('organization_id', org).maybeSingle(),
    getServiceClient().from('empresas').select('id, nome, email, whatsapp, created_at, origem_cadastro, app_agzap_habilitado, ativo, guia_habilitado').eq('id', org).maybeSingle(),
    lerTodasGuia<Record<string, any>>((de, ate) =>
      db.from('catalog_items').select(COLUNAS_ANUNCIO_GUIA).eq('organization_id', org).order('created_at', { ascending: false }).range(de, ate) as any),
    db.from('moderacoes').select('id, item_id, item_titulo, acao, motivo, mensagem, feito_por, created_at').eq('organization_id', org).order('created_at', { ascending: false }).limit(50),
    db.from('moderacoes').select('id', { count: 'exact', head: true }).eq('organization_id', org).eq('acao', 'banido'),
  ])
  if (lojaR.error) return falhaGuia(lojaR.error, 'lojas:detalhe', 'Não foi possível carregar a loja.')
  if (empresaR.error) return falhaGuia(empresaR.error, 'lojas:detalhe-empresa', 'Não foi possível carregar a empresa.')
  if (anunciosR.error) return falhaGuia(anunciosR.error, 'lojas:detalhe-anuncios', 'Não foi possível carregar os anúncios da loja.')
  // O histórico não derruba a tela: sem ele, a loja abre sem a contagem de banimentos
  if (moderacoesR.error) console.error('[api:admin/guia/lojas:detalhe-moderacoes]', moderacoesR.error)
  if (banidosR.error) console.error('[api:admin/guia/lojas:detalhe-banidos]', banidosR.error)
  if (!lojaR.data && !empresaR.data) return { success: false, error: 'Loja não encontrada.' }

  const l = lojaR.data as Record<string, any> | null
  let segmento: Record<string, any> | null = null
  if (l?.business_type) {
    const { data, error } = await db.from('marketplace_segments')
      .select('id, label, catalog_kind, item_label, item_label_plural, product_fields')
      .eq('id', l.business_type)
      .maybeSingle()
    if (error) return falhaGuia(error, 'lojas:detalhe-segmento', 'Não foi possível carregar o tipo de negócio da loja.')
    segmento = data
  }

  const anuncios = anunciosR.data
  const { porAnuncio, error: erroFotos } = await fotosDosAnunciosGuia(anuncios.map(a => String(a.id)))
  if (erroFotos) return falhaGuia(erroFotos, 'lojas:detalhe-fotos', 'Não foi possível carregar as fotos dos anúncios.')

  const e = empresaR.data as Record<string, any> | null
  const { logo_key, ...loja } = l ?? {}
  return {
    success: true,
    data: {
      loja: l ? { ...loja, logo_url: urlPublicaGuia(logo_key), segmento } : null,
      empresa: e
        ? {
            id: e.id,
            nome: e.nome ?? null,
            email: e.email ?? null,
            whatsapp: e.whatsapp ?? null,
            criada_em: e.created_at ?? null,
            origem_cadastro: e.origem_cadastro ?? null,
            app_agzap: e.app_agzap_habilitado !== false,
            ativa: e.ativo !== false,
            guia_habilitado: e.guia_habilitado === true,
          }
        : null,
      anuncios: anuncios.map(a => anuncioParaTela(a, porAnuncio.get(String(a.id)) ?? [])),
      moderacoes: moderacoesR.error ? [] : (moderacoesR.data ?? []),
      banimentos: banidosR.error ? 0 : (banidosR.count ?? 0),
    },
  }
})
