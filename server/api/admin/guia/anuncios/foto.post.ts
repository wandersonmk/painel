import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, falhaAnuncioGuia, fotosDosAnunciosGuia, textoGuia, UUID_GUIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/anuncios/foto { org, itemId, fotoId, acao: 'remover' | 'capa' }
 *
 * - remover: tira a foto do anúncio (o arquivo continua guardado, como no guia);
 * - capa: a foto vai para o primeiro lugar e vira a capa do anúncio.
 * O banco atualiza a capa e a contagem de fotos sozinho.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const org = textoGuia(body?.org)
  const itemId = textoGuia(body?.itemId)
  const fotoId = textoGuia(body?.fotoId)
  const acao = textoGuia(body?.acao)
  if (!UUID_GUIA_RE.test(org) || !UUID_GUIA_RE.test(itemId) || !UUID_GUIA_RE.test(fotoId)) throw createError({ statusCode: 400, statusMessage: 'Foto inválida.' })
  if (acao !== 'remover' && acao !== 'capa') throw createError({ statusCode: 400, statusMessage: 'Ação inválida.' })

  const db = guiaDb()
  const { data: fotos, error: erroLer } = await db
    .from('catalog_item_media')
    .select('id, organization_id, position')
    .eq('item_id', itemId)
    .eq('kind', 'photo')
    .order('position')
    .order('created_at')
  if (erroLer) return falhaGuia(erroLer, 'anuncios:foto-ler', 'Não foi possível ler as fotos do anúncio.')
  const lista = (fotos ?? []) as Array<{ id: string; organization_id: string; position: number }>
  const alvo = lista.find(f => f.id === fotoId)
  if (!alvo || alvo.organization_id !== org) return { success: false, error: 'Foto não encontrada neste anúncio.' }

  if (acao === 'remover') {
    const { error } = await db.from('catalog_item_media').delete().eq('id', fotoId)
    if (error) return falhaAnuncioGuia(error, 'anuncios:foto-remover', 'Não foi possível remover a foto.')
  } else {
    const ordem = [alvo, ...lista.filter(f => f.id !== fotoId)]
    for (let i = 0; i < ordem.length; i++) {
      if (ordem[i]!.position === i) continue
      const { error } = await db.from('catalog_item_media').update({ position: i }).eq('id', ordem[i]!.id)
      if (error) return falhaAnuncioGuia(error, 'anuncios:foto-capa', 'Não foi possível trocar a capa.')
    }
  }

  const { porAnuncio } = await fotosDosAnunciosGuia([itemId])
  const atuais = porAnuncio.get(itemId) ?? []
  return { success: true, data: { fotos: atuais, capa_url: atuais[0]?.url ?? null } }
})
