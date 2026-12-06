import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, urlPublicaGuia, emLotesGuia } from '~~/server/utils/guia'
import { COLUNAS_LOJA_RESUMO, alvoDaLoja, alvoDoAnuncio, empresasPorIdGuia, type AlvoGuia, type LojaResumoGuia } from '~~/server/utils/guiaDestaques'

/**
 * GET /api/admin/guia/config (abas "Banners" e "Configurações")
 *
 * A linha única de guia.marketplace_settings: nome, frase, WhatsApp, domínio,
 * IDs de rastreamento (Meta Pixel, GTM, GA4) e os banners do topo do guia. Cada banner volta com o endereço das imagens e,
 * quando leva a um anúncio ou a uma loja, com o nome do destino.
 */
const ANUNCIO_RE = /^\/marketplace\/anuncio\/([0-9a-f-]{36})\/?$/i
const LOJA_RE = /^\/marketplace\/loja\/([a-z0-9-]+)\/?$/i

interface BannerDb { key: string; mobile_key?: string; title?: string; subtitle?: string; link?: string }

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()

  const { data: config, error } = await db
    .from('marketplace_settings')
    .select('name, tagline, domain, domain_status, whatsapp, meta_pixel_id, gtm_id, ga4_id, banners, updated_at')
    .eq('id', true)
    .maybeSingle()
  if (error) return falhaGuia(error, 'config', 'Não foi possível carregar a configuração do guia.')
  if (!config) return { success: false, error: 'A configuração do guia não foi encontrada no banco.' }

  const banners: BannerDb[] = Array.isArray((config as any).banners) ? (config as any).banners : []

  // Destinos dos banners (anúncio por id, loja por endereço)
  const ids = new Set<string>()
  const slugs = new Set<string>()
  for (const b of banners) {
    const link = String(b.link ?? '').trim()
    const a = ANUNCIO_RE.exec(link)
    if (a) ids.add(a[1]!.toLowerCase())
    const l = LOJA_RE.exec(link)
    if (l) slugs.add(l[1]!.toLowerCase())
  }
  const anuncios = new Map<string, AlvoGuia>()
  const lojasPorSlug = new Map<string, AlvoGuia>()
  if (ids.size || slugs.size) {
    const [anunciosR, lojasR] = await Promise.all([
      ids.size
        ? db.from('catalog_items').select('id, organization_id, kind, title, cover_key, is_published, is_featured, featured_until, featured_at').in('id', [...ids])
        : Promise.resolve({ data: [], error: null }),
      slugs.size
        ? db.from('marketplace_stores').select(COLUNAS_LOJA_RESUMO).in('slug', [...slugs])
        : Promise.resolve({ data: [], error: null }),
    ])
    // Só serve para o rótulo: sem ele, a tela mostra o endereço
    if (!anunciosR.error && !lojasR.error) {
      const lojas = new Map(((lojasR.data ?? []) as LojaResumoGuia[]).map(l => [l.organization_id, l]))
      const faltam = [...new Set(((anunciosR.data ?? []) as any[]).map(a => a.organization_id as string))].filter(id => !lojas.has(id))
      for (const lote of emLotesGuia(faltam)) {
        const { data } = await db.from('marketplace_stores').select(COLUNAS_LOJA_RESUMO).in('organization_id', lote)
        for (const l of (data ?? []) as LojaResumoGuia[]) lojas.set(l.organization_id, l)
      }
      const { mapa: empresas } = await empresasPorIdGuia([...lojas.keys()])
      for (const a of (anunciosR.data ?? []) as any[]) anuncios.set(a.id, alvoDoAnuncio(a, lojas.get(a.organization_id), empresas.get(a.organization_id)))
      for (const l of (lojasR.data ?? []) as LojaResumoGuia[]) lojasPorSlug.set(l.slug, alvoDaLoja(l, empresas.get(l.organization_id)))
    } else {
      console.error('[api:admin/guia/config] destinos dos banners', anunciosR.error || lojasR.error)
    }
  }

  return {
    success: true,
    data: {
      config: {
        name: (config as any).name,
        tagline: (config as any).tagline,
        domain: (config as any).domain,
        domain_status: (config as any).domain_status,
        whatsapp: (config as any).whatsapp,
        // Rastreamento (pixels): IDs públicos; vazio = desligado
        meta_pixel_id: (config as any).meta_pixel_id ?? null,
        gtm_id: (config as any).gtm_id ?? null,
        ga4_id: (config as any).ga4_id ?? null,
        updated_at: (config as any).updated_at,
      },
      banners: banners.map((b) => {
        const link = String(b.link ?? '').trim()
        const a = ANUNCIO_RE.exec(link)
        const l = LOJA_RE.exec(link)
        return {
          key: b.key,
          mobile_key: b.mobile_key || null,
          title: b.title || '',
          subtitle: b.subtitle || '',
          link,
          url: urlPublicaGuia(b.key),
          mobile_url: urlPublicaGuia(b.mobile_key || null),
          destino: a ? (anuncios.get(a[1]!.toLowerCase()) ?? null) : l ? (lojasPorSlug.get(l[1]!.toLowerCase()) ?? null) : null,
        }
      }),
    },
  }
})
