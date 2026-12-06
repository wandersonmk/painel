import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'
import { localParaTela } from '~~/server/utils/guiaLocais'

/**
 * POST /api/admin/guia/locais/fotos
 * body: { id, photo_keys: string[] }
 *
 * Nova ordem das fotos do local, ou a lista sem as que saíram. A primeira vira
 * a capa (cover_key). Só aceita fotos que o local já tem: foto nova entra pelo
 * envio (/api/admin/guia/upload). A foto tirada continua guardada no armazenamento.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ id?: unknown; photo_keys?: unknown }>(event)
  const id = String(body?.id ?? '')
  if (!UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })
  if (!Array.isArray(body?.photo_keys) || body.photo_keys.some(k => typeof k !== 'string')) {
    throw createError({ statusCode: 400, statusMessage: 'photo_keys inválido' })
  }
  const novas = [...new Set(body.photo_keys as string[])]

  const db = guiaDb()
  const { data: atual, error: erroAtual } = await db.from('public_places').select('photo_keys').eq('id', id).maybeSingle()
  if (erroAtual) return falhaGuia(erroAtual, 'locais:fotos', 'Não foi possível conferir as fotos do local.')
  if (!atual) return { success: false, error: 'Local não encontrado.' }
  const existentes = new Set<string>(Array.isArray((atual as any).photo_keys) ? (atual as any).photo_keys : [])
  if (novas.some(k => !existentes.has(k))) {
    return { success: false, error: 'As fotos mudaram enquanto você editava. Recarregue a lista e tente de novo.' }
  }

  const { data, error } = await db
    .from('public_places')
    .update({ photo_keys: novas, cover_key: novas[0] ?? null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle()
  if (error) return falhaGuia(error, 'locais:fotos-salvar', 'Não foi possível salvar as fotos do local.')
  if (!data) return { success: false, error: 'Local não encontrado.' }
  return { success: true, data: { local: localParaTela(data) } }
})
