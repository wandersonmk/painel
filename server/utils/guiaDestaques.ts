import { getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { emLotesGuia, urlPublicaGuia } from '~~/server/utils/guia'

/**
 * Peças comuns da aba Destaques e da escolha do destino dos banners:
 * a loja e a empresa (public.empresas) de cada anúncio, e quem está "no ar".
 */
export interface LojaResumoGuia {
  organization_id: string
  name: string
  slug: string
  logo_key: string | null
  city: string
  state: string
  business_type: string | null
  is_featured?: boolean
  featured_until?: string | null
  featured_at?: string | null
}

export interface EmpresaResumoGuia {
  id: string
  nome: string | null
  ativo: boolean | null
  guia_habilitado: boolean | null
}

/** Anúncio ou loja numa linha (destaques, busca e destino de banner) */
export interface AlvoGuia {
  tipo: 'anuncio' | 'loja'
  /** id do anúncio ou organization_id da loja */
  id: string
  organization_id: string
  titulo: string
  /** Anúncio: product, service ou vehicle */
  tipo_catalogo: string | null
  loja_nome: string | null
  empresa_nome: string | null
  cidade: string
  imagem_url: string | null
  slug: string | null
  /** Aparece no guia agora (anúncio publicado de loja no ar / loja no ar) */
  no_ar: boolean
  is_featured: boolean
  featured_until: string | null
  featured_at: string | null
}

export const COLUNAS_LOJA_RESUMO = 'organization_id, name, slug, logo_key, city, state, business_type, is_featured, featured_until, featured_at'
export const COLUNAS_ANUNCIO_RESUMO = 'id, organization_id, kind, title, cover_key, is_published, is_featured, featured_until, featured_at, created_at'

/** Empresas (public.empresas) por id, em lotes */
export async function empresasPorIdGuia(ids: string[]): Promise<{ mapa: Map<string, EmpresaResumoGuia>; error: unknown }> {
  const mapa = new Map<string, EmpresaResumoGuia>()
  const unicos = [...new Set(ids)]
  for (const lote of emLotesGuia(unicos)) {
    const { data, error } = await getServiceClient().from('empresas').select('id, nome, ativo, guia_habilitado').in('id', lote)
    if (error) return { mapa, error }
    for (const e of (data ?? []) as EmpresaResumoGuia[]) mapa.set(e.id, e)
  }
  return { mapa, error: null }
}

/** Empresa liberada para o guia: guia_habilitado e ativa (mesma regra do banco) */
export function empresaLiberadaGuia(e: EmpresaResumoGuia | undefined): boolean {
  return !!e && e.guia_habilitado === true && e.ativo !== false
}

export function cidadeGuia(l: { city?: string | null; state?: string | null } | null | undefined): string {
  return [l?.city, l?.state].filter(Boolean).join('/')
}

export function alvoDaLoja(l: LojaResumoGuia, e: EmpresaResumoGuia | undefined): AlvoGuia {
  return {
    tipo: 'loja',
    id: l.organization_id,
    organization_id: l.organization_id,
    titulo: l.name || 'Loja sem nome',
    tipo_catalogo: null,
    loja_nome: l.name || null,
    empresa_nome: e?.nome ?? null,
    cidade: cidadeGuia(l),
    imagem_url: urlPublicaGuia(l.logo_key),
    slug: l.slug,
    no_ar: empresaLiberadaGuia(e) && !!l.business_type,
    is_featured: l.is_featured === true,
    featured_until: l.featured_until ?? null,
    featured_at: l.featured_at ?? null,
  }
}

export function alvoDoAnuncio(
  a: { id: string; organization_id: string; kind: string; title: string; cover_key: string | null; is_published: boolean; is_featured: boolean; featured_until: string | null; featured_at: string | null },
  l: LojaResumoGuia | undefined,
  e: EmpresaResumoGuia | undefined,
): AlvoGuia {
  return {
    tipo: 'anuncio',
    id: a.id,
    organization_id: a.organization_id,
    titulo: a.title || 'Sem título',
    tipo_catalogo: a.kind,
    loja_nome: l?.name ?? null,
    empresa_nome: e?.nome ?? null,
    cidade: cidadeGuia(l),
    imagem_url: urlPublicaGuia(a.cover_key),
    slug: l?.slug ?? null,
    no_ar: a.is_published === true && !!l?.business_type && empresaLiberadaGuia(e),
    is_featured: a.is_featured === true,
    featured_until: a.featured_until,
    featured_at: a.featured_at,
  }
}

/** Busca sem acento e sem diferença de maiúsculas */
export function normalizarBuscaGuia(v: string | null | undefined): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}
