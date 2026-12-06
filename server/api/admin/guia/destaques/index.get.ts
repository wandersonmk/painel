import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, emLotesGuia } from '~~/server/utils/guia'
import {
  COLUNAS_ANUNCIO_RESUMO,
  COLUNAS_LOJA_RESUMO,
  alvoDaLoja,
  alvoDoAnuncio,
  empresasPorIdGuia,
  type AlvoGuia,
  type LojaResumoGuia,
} from '~~/server/utils/guiaDestaques'

/**
 * GET /api/admin/guia/destaques (aba "Destaques")
 *
 * Tudo o que está marcado como destaque no guia (anúncios e lojas), com a loja e
 * a empresa da Agzap de cada um. A tela chama antes POST .../destaques/expirar,
 * que desliga os prazos vencidos (não há rotina automática).
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()

  const [anunciosR, lojasR] = await Promise.all([
    db.from('catalog_items').select(COLUNAS_ANUNCIO_RESUMO).eq('is_featured', true).limit(1000),
    db.from('marketplace_stores').select(COLUNAS_LOJA_RESUMO).eq('is_featured', true).limit(1000),
  ])
  if (anunciosR.error) return falhaGuia(anunciosR.error, 'destaques:anuncios', 'Não foi possível carregar os anúncios em destaque.')
  if (lojasR.error) return falhaGuia(lojasR.error, 'destaques:lojas', 'Não foi possível carregar as lojas em destaque.')

  const anuncios = (anunciosR.data ?? []) as any[]
  const lojasDestaque = (lojasR.data ?? []) as LojaResumoGuia[]

  // Lojas donas dos anúncios em destaque (podem não estar em destaque)
  const lojas = new Map(lojasDestaque.map(l => [l.organization_id, l]))
  const faltam = [...new Set(anuncios.map(a => a.organization_id as string))].filter(id => !lojas.has(id))
  for (const lote of emLotesGuia(faltam)) {
    const { data, error } = await db.from('marketplace_stores').select(COLUNAS_LOJA_RESUMO).in('organization_id', lote)
    if (error) return falhaGuia(error, 'destaques:lojas-donas', 'Não foi possível carregar as lojas dos anúncios.')
    for (const l of (data ?? []) as LojaResumoGuia[]) lojas.set(l.organization_id, l)
  }

  const { mapa: empresas, error: erroEmpresas } = await empresasPorIdGuia([...lojas.keys()])
  if (erroEmpresas) return falhaGuia(erroEmpresas, 'destaques:empresas', 'Não foi possível carregar as empresas.')

  const itens: AlvoGuia[] = [
    ...anuncios.map(a => alvoDoAnuncio(a, lojas.get(a.organization_id), empresas.get(a.organization_id))),
    ...lojasDestaque.map(l => alvoDaLoja(l, empresas.get(l.organization_id))),
  ]
  return { success: true, data: { itens } }
})
