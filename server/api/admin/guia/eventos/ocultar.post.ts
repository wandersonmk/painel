import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'
import { COLUNAS_EVENTO_ADMIN, eventoParaTela } from '~~/server/utils/guiaEventos'

/**
 * POST /api/admin/guia/eventos/ocultar
 * body: { id, oculto: boolean, motivo? }
 *
 * Moderação: oculta do guia um evento impróprio (de loja ou oficial) ou mostra de novo.
 * O lojista vê "Oculto pela administração" com o motivo e não consegue desfazer.
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = (await readBody<{ id?: unknown; oculto?: unknown; motivo?: unknown }>(event)) ?? {}
  const id = String(body.id ?? '')
  if (!UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })
  if (typeof body.oculto !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'oculto inválido' })
  const motivo = typeof body.motivo === 'string' ? body.motivo.trim().slice(0, 300) : ''

  const { data, error } = await guiaDb()
    .from('public_events')
    .update(body.oculto ? { is_hidden: true, hidden_reason: motivo } : { is_hidden: false })
    .eq('id', id)
    .select(COLUNAS_EVENTO_ADMIN)
    .maybeSingle()
  if (error) return falhaGuia(error, 'eventos:ocultar', 'Não foi possível mudar o evento.')
  if (!data) return { success: false, error: 'Evento não encontrado.' }
  return { success: true, data: { evento: eventoParaTela(data) } }
})
