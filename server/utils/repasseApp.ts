import type { H3Event } from 'h3'

/**
 * Pagamentos (15/12/2026): só o app tem as chaves da Woovi. O painel repassa o pedido para ele com
 * o mesmo login de quem está na tela, e devolve o status e a mensagem como vieram.
 * NUXT_APP_AGZAP_URL serve só para testar no computador; no ar fica o endereço público.
 */
const APP_URL = (process.env.NUXT_APP_AGZAP_URL || 'https://app.agzap.com.br').replace(/\/+$/, '')

export async function repassarAoApp<T>(event: H3Event, caminho: string, opcoes: {
  method?: 'GET' | 'POST'
  body?: Record<string, unknown>
  query?: Record<string, string>
  /** Mensagem quando o app não responde ou falha sem explicar */
  falha: string
}): Promise<T> {
  const token = (getHeader(event, 'authorization') || '').replace('Bearer ', '').trim()
  try {
    return await $fetch(`${APP_URL}${caminho}`, {
      method: opcoes.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}` },
      body: opcoes.body,
      query: opcoes.query,
      timeout: 30_000,
      retry: 0,
    }) as T
  }
  catch (e: any) {
    const status = Number(e?.response?.status ?? e?.status ?? 0)
    const resposta = e?.data && typeof e.data === 'object' ? e.data : null
    const mensagem = String(resposta?.message || '').trim()
    const doApp = status >= 400 && status < 600 && !!mensagem
      && !/^(internal )?server error$/i.test(mensagem)
      // 404 sem motivo = o app no ar ainda não tem esta rota
      && (status !== 404 || !!resposta?.data?.motivo)
    if (doApp) throw createError({ statusCode: status, statusMessage: mensagem, message: mensagem, data: resposta?.data })
    console.error(`[repasse:${caminho}]`, status || 'sem resposta', String(e?.message ?? e).slice(0, 200))
    throw createError({ statusCode: 502, statusMessage: opcoes.falha, message: opcoes.falha })
  }
}
