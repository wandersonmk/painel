import type { H3Event } from 'h3'

/**
 * Link de pagamento do Pix Automático pelo painel (aba "Link de pagamento" do "Renovar
 * assinatura", 07/12/2026). Quem cria a cobrança na Woovi é o app (só ele tem as chaves): o painel
 * repassa o pedido para `${APP_URL_LINK_PIX}/api/admin/pix/link` com o login do super admin. Aqui
 * fica só o que o painel precisa para ler a situação do link no banco.
 */
export const APP_URL_LINK_PIX = 'https://app.agzap.com.br'

/** Dias para a parcela vencer depois de gerada: o mesmo número de server/utils/pixAssinatura.ts no app */
export const PIX_DIAS_PARA_VENCER = 7

/**
 * Até quando o QR pode ser pago: o fim do dia (São Paulo) da geração + 7 dias. Cópia exata de
 * pixPagavelAte em server/utils/pixAssinatura.ts no app (mudou lá, muda aqui).
 */
export function pixPagavelAte(criadoEm: string): string {
  const sp = new Date(new Date(criadoEm).getTime() - 3 * 3_600_000)
  // 23:59:59 em São Paulo = 02:59:59 UTC do dia seguinte
  return new Date(Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate() + PIX_DIAS_PARA_VENCER + 1, 2, 59, 59)).toISOString()
}

/** O mesmo token que requireSuperAdmin conferiu (cabeçalho Authorization ou o cookie da sessão) */
export function tokenDoSuperAdmin(event: H3Event): string {
  const authHeader = getHeader(event, 'authorization')
  return (authHeader?.replace('Bearer ', '') || getCookie(event, 'sb-access-token') || '').trim()
}
