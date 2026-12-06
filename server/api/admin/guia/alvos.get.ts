import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, lerTodasGuia } from '~~/server/utils/guia'
import {
  COLUNAS_ANUNCIO_RESUMO,
  COLUNAS_LOJA_RESUMO,
  alvoDaLoja,
  alvoDoAnuncio,
  empresaLiberadaGuia,
  empresasPorIdGuia,
  normalizarBuscaGuia,
  type LojaResumoGuia,
} from '~~/server/utils/guiaDestaques'

/**
 * GET /api/admin/guia/alvos?tipo=anuncio|loja&q=texto
 *
 * Busca para o "Novo destaque" e para o destino dos banners:
 * - anuncio: anúncios publicados de lojas no ar, pelo título (marca, modelo) ou
 *   pelo nome da loja/empresa. Sem texto: os mais recentes.
 * - loja: lojas no ar, pelo nome da loja, da empresa ou pela cidade.
 * "No ar" = empresa com o guia liberado e ativa, e tipo de negócio escolhido.
 * A busca é feita aqui (sem acento), sem depender da coluna search_text.
 */
const LIMITE = 40

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const query = getQuery(event)
  const tipo = query.tipo === 'loja' ? 'loja' : 'anuncio'
  const q = normalizarBuscaGuia(String(query.q ?? '')).slice(0, 80)
  const palavras = q.split(' ').filter(p => p.length >= 2).slice(0, 6)
  const db = guiaDb()

  // Lojas com tipo de negócio + empresas liberadas = lojas no ar
  const lojasR = await lerTodasGuia<LojaResumoGuia>((de, ate) =>
    db.from('marketplace_stores').select(COLUNAS_LOJA_RESUMO).not('business_type', 'is', null).order('name').range(de, ate) as any)
  if (lojasR.error) return falhaGuia(lojasR.error, 'alvos:lojas', 'Não foi possível buscar as lojas.')
  const { mapa: empresas, error: erroEmpresas } = await empresasPorIdGuia(lojasR.data.map(l => l.organization_id))
  if (erroEmpresas) return falhaGuia(erroEmpresas, 'alvos:empresas', 'Não foi possível buscar as empresas.')
  const lojasNoAr = lojasR.data.filter(l => empresaLiberadaGuia(empresas.get(l.organization_id)))
  const lojaPorOrg = new Map(lojasNoAr.map(l => [l.organization_id, l]))

  const casa = (alvo: string) => palavras.every(p => alvo.includes(p))

  if (tipo === 'loja') {
    const itens = lojasNoAr
      .filter((l) => {
        if (!palavras.length) return true
        const e = empresas.get(l.organization_id)
        return casa(normalizarBuscaGuia(`${l.name} ${e?.nome ?? ''} ${l.city}`))
      })
      .slice(0, LIMITE)
      .map(l => alvoDaLoja(l, empresas.get(l.organization_id)))
    return { success: true, data: { itens } }
  }

  if (!lojasNoAr.length) return { success: true, data: { itens: [] } }

  const anunciosR = await lerTodasGuia<any>((de, ate) =>
    db.from('catalog_items')
      .select(`${COLUNAS_ANUNCIO_RESUMO}, brand, model`)
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .range(de, ate) as any)
  if (anunciosR.error) return falhaGuia(anunciosR.error, 'alvos:anuncios', 'Não foi possível buscar os anúncios.')

  const itens = anunciosR.data
    .filter((a) => {
      const l = lojaPorOrg.get(a.organization_id)
      if (!l) return false
      if (!palavras.length) return true
      const e = empresas.get(a.organization_id)
      return casa(normalizarBuscaGuia(`${a.title} ${a.brand ?? ''} ${a.model ?? ''} ${l.name} ${e?.nome ?? ''}`))
    })
    .slice(0, LIMITE)
    .map(a => alvoDoAnuncio(a, lojaPorOrg.get(a.organization_id), empresas.get(a.organization_id)))

  return { success: true, data: { itens } }
})
