import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'
import { repassarAoApp } from '~~/server/utils/repasseApp'

/**
 * Ações no aviso de compra com Pix (Parceiros):
 * - visto: tira da lista. Pedido pago que ainda dá para liberar não sai sem liberar.
 * - liberar: o app confere o pagamento na Woovi de novo e o banco credita, uma vez só.
 */
export default defineEventHandler(async (event) => {
  const adminId = await requireSuperAdmin(event)
  const body = await readBody<{ id?: string; acao?: string }>(event)
  const id = String(body?.id ?? '').trim()
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Pedido inválido' })

  if (body?.acao === 'liberar') {
    await repassarAoApp(event, '/api/admin/pix/creditos-liberar', {
      method: 'POST',
      body: { pedidoId: id },
      falha: 'Não consegui liberar agora. Nada foi creditado. Tente de novo em instantes.',
    })
    return { success: true as const }
  }

  if (body?.acao !== 'visto') throw createError({ statusCode: 400, statusMessage: 'Ação inválida' })
  const { error } = await getServiceClient()
    .from('parceiro_pedidos_credito')
    .update({ visto_em: new Date().toISOString(), visto_por: adminId })
    .eq('id', id)
    .is('visto_em', null)
    .or('status.eq.liberado,problema.eq.valor_diferente')
  if (error) return failPublic(error, 'admin/pedidos-credito', 'Não foi possível marcar como visto.')
  return { success: true as const }
})
