import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, lerTodasGuia, urlPublicaGuia } from '~~/server/utils/guia'

/**
 * GET /api/admin/guia/categorias (aba "Categorias")
 *
 * Categorias do guia (guia.marketplace_segments = tipo de negócio da loja), na
 * ordem do guia, com a foto e quantas lojas usam cada uma.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const db = guiaDb()

  const [segR, lojasR] = await Promise.all([
    db.from('marketplace_segments')
      .select('id, label, catalog_kind, add_label, section_label, item_label, item_label_plural, icon, product_fields, sort, active, group_label, image_key')
      .order('sort')
      .order('label')
      .limit(1000),
    lerTodasGuia<{ business_type: string | null }>((de, ate) =>
      db.from('marketplace_stores').select('business_type').not('business_type', 'is', null).order('organization_id').range(de, ate) as any),
  ])
  if (segR.error) return falhaGuia(segR.error, 'categorias', 'Não foi possível carregar as categorias.')
  if (lojasR.error) return falhaGuia(lojasR.error, 'categorias:lojas', 'Não foi possível contar as lojas por categoria.')

  const lojasPorCategoria = new Map<string, number>()
  for (const l of lojasR.data) {
    if (l.business_type) lojasPorCategoria.set(l.business_type, (lojasPorCategoria.get(l.business_type) ?? 0) + 1)
  }

  const categorias = (segR.data ?? []).map((s: any) => ({
    ...s,
    product_fields: Array.isArray(s.product_fields) ? s.product_fields : [],
    imagem_url: urlPublicaGuia(s.image_key),
    lojas: lojasPorCategoria.get(s.id) ?? 0,
  }))
  return { success: true, data: { categorias } }
})
