import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { failPublic } from '~~/server/utils/apiError'
import { repassarAoApp } from '~~/server/utils/repasseApp'

/**
 * Ações no aviso de compra com Pix (Parceiros):
 * - visto: tira da lista. Pedido pago que ainda dá para liberar não sai sem liberar.
 * - liberar: o app confere o pagamento na Woovi de novo e o banco credita, uma vez só.
 * - liberar_manual: quando a conferência não funciona e a Agzap viu o comprovante. Credita os itens
 *   do próprio pedido com a mesma chave da liberação automática, então o aviso da Woovi que chegar
 *   depois não credita de novo.
 */
const ERROS_MANUAL: Record<string, string> = {
  VALUE_MISMATCH: 'O valor pago é diferente do pedido. Lance os créditos pelo botão "+ Créditos".',
  ORDER_NOT_FOUND: 'Pedido não encontrado.',
  ORDER_WITHOUT_PIX: 'Este pedido não chegou a gerar um Pix.',
  FORBIDDEN_ACTION: 'Seu usuário não pode liberar créditos.',
}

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

  if (body?.acao === 'liberar_manual') {
    const { data, error } = await getServiceClient().rpc('parceiro_pedido_credito_liberar_manual', {
      p_pedido_id: id,
      p_admin_user_id: adminId,
    })
    if (error) return failPublic(error, 'admin/pedidos-credito', 'Não consegui liberar. Nada foi creditado.')
    const r = data as { success: boolean; repetida?: boolean; erro?: string }
    if (!r?.success) {
      throw createError({ statusCode: 409, statusMessage: ERROS_MANUAL[r?.erro ?? ''] ?? 'Não consegui liberar. Nada foi creditado.' })
    }
    return { success: true as const, repetida: r.repetida === true }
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
