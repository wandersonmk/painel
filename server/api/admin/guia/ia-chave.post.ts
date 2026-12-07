import Anthropic from '@anthropic-ai/sdk'
import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * POST /api/admin/guia/ia-chave (aba "Configurações" do Guia comercial, 07/12/2026)
 *
 * Chave da API do Claude (Anthropic) usada só pelo app do guia: gerar e melhorar
 * textos das lojas (descrição pelo título, legenda, título). Não vale para o app
 * Agzap, que segue com o token da OpenAI (token-global.post.ts).
 *
 * Guardada em public.admin_settings (RLS ligado e sem política: só o service role
 * lê), na chave 'guia_claude_api_key', a mesma que o guia lê. A chave nunca volta
 * para a tela: o painel recebe só os 4 últimos caracteres.
 *
 * action: get | save | remove | testar
 */
const CHAVE = 'guia_claude_api_key'
// O mesmo modelo que o guia usa (server/utils/ia-guia.ts no guia)
const MODELO_GUIA = 'claude-haiku-5-5'

const FORMATO_RE = /^sk-ant-[A-Za-z0-9_-]{20,300}$/

/** Pergunta à Anthropic se a chave vale e enxerga o modelo do guia (não gasta tokens) */
async function testarChave(apiKey: string): Promise<{ ok: boolean; recusada?: boolean; erro?: string }> {
  const client = new Anthropic({ apiKey, authToken: null, maxRetries: 0, timeout: 15_000 })
  try {
    await client.models.retrieve(MODELO_GUIA)
    return { ok: true }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, recusada: true, erro: 'A Anthropic recusou a chave: ela está errada ou foi revogada.' }
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, recusada: true, erro: 'A chave não tem permissão para usar a API.' }
    if (e instanceof Anthropic.PaymentRequiredError) return { ok: false, erro: 'A conta da Anthropic está sem crédito.' }
    if (e instanceof Anthropic.NotFoundError) return { ok: false, erro: `A chave vale, mas o modelo ${MODELO_GUIA} não está liberado nela.` }
    if (e instanceof Anthropic.RateLimitError) return { ok: false, erro: 'A conta da Anthropic atingiu o limite de uso agora. Teste de novo em instantes.' }
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, erro: 'Não consegui falar com a Anthropic. Teste de novo em instantes.' }
    if (e instanceof Anthropic.APIError) return { ok: false, erro: `A Anthropic respondeu com erro ${e.status ?? ''}.`.trim() }
    console.error('[api:admin/guia/ia-chave] teste:', (e as Error)?.name)
    return { ok: false, erro: 'Não foi possível testar a chave.' }
  }
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ action?: string; chave?: string }>(event)
  const action = body?.action
  const supabase = getServiceClient()

  const ler = async () => {
    const { data, error } = await supabase.from('admin_settings').select('valor, updated_at').eq('chave', CHAVE).maybeSingle()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Não foi possível ler a chave do guia' })
    return data as { valor: string | null; updated_at: string | null } | null
  }
  const resumo = (valor: string | null | undefined, atualizadaEm: string | null | undefined) => ({
    tem_chave: !!valor,
    final: valor && valor.length > 4 ? valor.slice(-4) : null,
    atualizada_em: atualizadaEm ?? null,
    modelo: MODELO_GUIA,
  })

  if (action === 'get') {
    const atual = await ler()
    return { success: true, data: resumo(atual?.valor, atual?.updated_at) }
  }

  if (action === 'save') {
    const chave = String(body?.chave ?? '').trim()
    if (!FORMATO_RE.test(chave)) {
      return { success: false, error: 'Chave em formato inválido. A chave da API do Claude começa com "sk-ant-".' }
    }
    // Chave que a Anthropic recusa não é gravada; falha de rede ou de limite não impede
    const teste = await testarChave(chave)
    if (teste.recusada) return { success: false, error: teste.erro }

    const agora = new Date().toISOString()
    const { error } = await supabase
      .from('admin_settings')
      .upsert({ chave: CHAVE, valor: chave, updated_at: agora }, { onConflict: 'chave' })
    if (error) {
      console.error('[api:admin/guia/ia-chave] save:', error.code, error.message)
      return { success: false, error: 'Não foi possível gravar a chave.' }
    }
    return { success: true, data: { ...resumo(chave, agora), teste } }
  }

  if (action === 'testar') {
    const atual = await ler()
    if (!atual?.valor) return { success: false, error: 'Nenhuma chave gravada para o guia.' }
    return { success: true, data: { ...resumo(atual.valor, atual.updated_at), teste: await testarChave(atual.valor) } }
  }

  if (action === 'remove') {
    const { error } = await supabase.from('admin_settings').delete().eq('chave', CHAVE)
    if (error) return { success: false, error: 'Não foi possível remover a chave.' }
    return { success: true, data: resumo(null, null) }
  }

  throw createError({ statusCode: 400, statusMessage: 'action inválida' })
})
