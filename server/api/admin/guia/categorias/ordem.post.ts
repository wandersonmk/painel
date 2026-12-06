import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/categorias/ordem
 * body: { itens: [{ id, sort }] }
 *
 * Nova ordem das categorias (coluna sort). A tela manda só as categorias do
 * grupo que mudou, reaproveitando os números de ordem que o grupo já tinha:
 * a posição dos grupos entre si não muda.
 */
const ID_RE = /^[a-z][a-z0-9_]{1,40}$/

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ itens?: Array<{ id?: unknown; sort?: unknown }> }>(event)
  const itens = Array.isArray(body?.itens) ? body.itens : []
  if (!itens.length || itens.length > 200) throw createError({ statusCode: 400, statusMessage: 'Lista de ordem inválida.' })

  const limpos = itens.map((i) => {
    const id = String(i?.id ?? '')
    const sort = Number(i?.sort)
    if (!ID_RE.test(id) || !Number.isInteger(sort) || sort < 0 || sort > 100_000) {
      throw createError({ statusCode: 400, statusMessage: 'Lista de ordem inválida.' })
    }
    return { id, sort }
  })

  const db = guiaDb()
  for (const item of limpos) {
    const { error } = await db.from('marketplace_segments').update({ sort: item.sort }).eq('id', item.id)
    if (error) return falhaGuia(error, 'categorias:ordem', 'Não foi possível salvar a nova ordem.')
  }
  return { success: true }
})
