import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { APP_URL_LINK_PIX, tokenDoSuperAdmin } from '~~/server/utils/linkPixPainel'

/**
 * POST /api/admin/pix-link
 *
 * Gera (ou devolve, se já existe) o link de pagamento do Pix Automático de um cliente, pela aba
 * "Link de pagamento" do "Renovar assinatura" (07/12/2026). O painel não tem as chaves da Woovi:
 * repassa o pedido para o app (POST /api/admin/pix/link) com o mesmo login do super admin, e o app
 * roda o mesmo código do link que o cliente gera lá. Status, mensagem e `data` do app voltam como
 * vieram (422 com `faltando` e `pagador`, 409 com o motivo).
 *
 * Corpo: { empresaId, plano: código | null (null = o plano e o valor atuais da conta),
 *          periodo: 'mensal' | 'anual', aceitouRegraDelivery?: boolean, pagador?: {...} }
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CAMPOS_PAGADOR = ['documento', 'cep', 'rua', 'numero', 'bairro', 'cidade', 'estado', 'complemento'] as const

function erro(statusCode: number, mensagem: string, data?: unknown): never {
  throw createError({ statusCode, statusMessage: mensagem, message: mensagem, data })
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const token = tokenDoSuperAdmin(event)

  const body = await readBody<Record<string, any> | null>(event).catch(() => null)
  const empresaId = typeof body?.empresaId === 'string' ? body.empresaId.trim() : ''
  if (!UUID.test(empresaId)) erro(400, 'Cliente inválido.')
  const plano = body?.plano == null ? null : body.plano
  if (plano !== null && (typeof plano !== 'string' || !plano.trim() || plano.length > 60)) erro(400, 'Plano inválido.')
  const periodo = body?.periodo === 'anual' ? 'anual' : body?.periodo == null || body.periodo === 'mensal' ? 'mensal' : null
  if (!periodo) erro(400, 'Período inválido: mensal ou anual.')

  let pagador: Record<string, string> | undefined
  if (body?.pagador && typeof body.pagador === 'object') {
    pagador = {}
    for (const c of CAMPOS_PAGADOR) {
      const v = body.pagador[c]
      if (typeof v === 'string') pagador[c] = v.slice(0, 160)
    }
  }

  try {
    return await $fetch(`${APP_URL_LINK_PIX}/api/admin/pix/link`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        empresaId,
        plano,
        periodo,
        aceitouRegraDelivery: body?.aceitouRegraDelivery === true,
        ...(pagador ? { pagador } : {}),
      },
      timeout: 30_000,
      retry: 0,
    })
  }
  catch (e: any) {
    const status = Number(e?.response?.status ?? e?.status ?? 0)
    const resposta = e?.data && typeof e.data === 'object' ? e.data : null
    const mensagem = String(resposta?.message || resposta?.statusMessage || '').trim()
    // 404 sem ser "cliente não encontrado" = o app no ar ainda não tem esta rota
    const rotaAusente = status === 404 && resposta?.data?.motivo !== 'empresa'
    const generica = !mensagem || /^(internal )?server error$/i.test(mensagem)
    if (status >= 400 && status < 600 && !rotaAusente && !generica) erro(status, mensagem, resposta?.data)
    if (rotaAusente) erro(502, 'O app no ar ainda não tem o link de pagamento do painel. Publique o app e tente de novo.')
    if (e?.name === 'TimeoutError' || /timeout|aborted/i.test(String(e?.message ?? ''))) {
      erro(504, 'O app demorou para responder. Tente de novo: se o link já tiver sido gerado, ele volta o mesmo.')
    }
    console.error('[api:admin/pix-link]', status || 'sem resposta', String(e?.message ?? e).slice(0, 200))
    erro(502, 'Não consegui gerar o link no app agora. Tente de novo em instantes.')
  }
})
