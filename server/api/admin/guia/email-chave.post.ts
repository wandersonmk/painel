import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * POST /api/admin/guia/email-chave (aba "Configurações" do Guia comercial, 07/12/2026)
 *
 * Chave da API do Brevo usada pelo app do guia para mandar os próprios e-mails, com a marca
 * Agzap Guia e o remetente contato@agzap.com.br (primeiro: "Esqueci minha senha", em
 * /api/auth/recuperar-senha do guia). Sem a chave, o guia manda o e-mail do Supabase, o
 * mesmo do app Agzap.
 *
 * Guardada em public.admin_settings (RLS ligado e sem política: só o service role lê), na
 * chave 'guia_brevo_api_key', a mesma que o guia lê. A chave nunca volta para a tela: o
 * painel recebe só os 4 últimos caracteres.
 *
 * action: get | save | remove | testar
 */
const CHAVE = 'guia_brevo_api_key'
const REMETENTE = 'contato@agzap.com.br'
const DOMINIO = 'agzap.com.br'
const BREVO = 'https://api.brevo.com/v3'

const FORMATO_RE = /^xkeysib-[A-Za-z0-9-]{20,200}$/

interface TesteBrevo {
  ok: boolean
  recusada?: boolean
  erro?: string
  /** contato@agzap.com.br cadastrado e ativo como remetente no Brevo (null = não deu para ver) */
  remetente_ativo?: boolean | null
  /** agzap.com.br autenticado no Brevo (sem isso o e-mail sai como ...@brevosend.com) */
  dominio_autenticado?: boolean | null
}

async function brevo(apiKey: string, caminho: string) {
  return await fetch(`${BREVO}${caminho}`, {
    headers: { 'api-key': apiKey, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  })
}

/** Pergunta ao Brevo se a chave vale e confere o remetente e o domínio (não envia nada) */
async function testarChave(apiKey: string): Promise<TesteBrevo> {
  try {
    const conta = await brevo(apiKey, '/account')
    if (conta.status === 401 || conta.status === 403) {
      const corpo = await conta.json().catch(() => null) as { message?: string } | null
      const msg = String(corpo?.message ?? '')
      if (/ip/i.test(msg)) {
        return { ok: false, erro: 'O Brevo bloqueou o endereço do servidor. Em Brevo › Segurança › IPs autorizados, desative o bloqueio por IP (os servidores do guia e do painel mudam de endereço).' }
      }
      return { ok: false, recusada: true, erro: 'O Brevo recusou a chave: ela está errada ou foi apagada.' }
    }
    if (!conta.ok) return { ok: false, erro: `O Brevo respondeu com erro ${conta.status}.` }

    let remetente_ativo: boolean | null = null
    const senders = await brevo(apiKey, `/senders?domain=${DOMINIO}`).catch(() => null)
    if (senders?.ok) {
      const lista = (await senders.json().catch(() => null) as { senders?: { email?: string; active?: boolean }[] } | null)?.senders ?? []
      remetente_ativo = lista.some(s => s.email?.toLowerCase() === REMETENTE && s.active === true)
    }

    let dominio_autenticado: boolean | null = null
    const dominio = await brevo(apiKey, `/senders/domains/${DOMINIO}`).catch(() => null)
    if (dominio?.status === 404) dominio_autenticado = false
    else if (dominio?.ok) {
      const d = await dominio.json().catch(() => null) as { authenticated?: boolean } | null
      dominio_autenticado = d?.authenticated === true
    }

    if (remetente_ativo === false) {
      return { ok: false, remetente_ativo, dominio_autenticado, erro: `A chave vale, mas ${REMETENTE} não está ativo como remetente no Brevo (Remetentes, domínios e IPs › Remetentes).` }
    }
    return { ok: true, remetente_ativo, dominio_autenticado }
  } catch (e) {
    console.error('[api:admin/guia/email-chave] teste:', (e as Error)?.name)
    return { ok: false, erro: 'Não consegui falar com o Brevo. Teste de novo em instantes.' }
  }
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ action?: string; chave?: string }>(event)
  const action = body?.action
  const supabase = getServiceClient()

  const ler = async () => {
    const { data, error } = await supabase.from('admin_settings').select('valor, updated_at').eq('chave', CHAVE).maybeSingle()
    if (error) throw createError({ statusCode: 500, statusMessage: 'Não foi possível ler a chave do Brevo' })
    return data as { valor: string | null; updated_at: string | null } | null
  }
  const resumo = (valor: string | null | undefined, atualizadaEm: string | null | undefined) => ({
    tem_chave: !!valor,
    final: valor && valor.length > 4 ? valor.slice(-4) : null,
    atualizada_em: atualizadaEm ?? null,
    remetente: REMETENTE,
  })

  if (action === 'get') {
    const atual = await ler()
    return { success: true, data: resumo(atual?.valor, atual?.updated_at) }
  }

  if (action === 'save') {
    const chave = String(body?.chave ?? '').trim()
    if (chave.startsWith('xsmtpsib-')) {
      return { success: false, error: 'Essa é a chave SMTP. Use a chave de API do Brevo, que começa com "xkeysib-".' }
    }
    if (!FORMATO_RE.test(chave)) {
      return { success: false, error: 'Chave em formato inválido. A chave de API do Brevo começa com "xkeysib-".' }
    }
    // Chave que o Brevo recusa não é gravada; falha de rede ou de remetente não impede
    const teste = await testarChave(chave)
    if (teste.recusada) return { success: false, error: teste.erro }

    const agora = new Date().toISOString()
    const { error } = await supabase
      .from('admin_settings')
      .upsert({ chave: CHAVE, valor: chave, updated_at: agora }, { onConflict: 'chave' })
    if (error) {
      console.error('[api:admin/guia/email-chave] save:', error.code, error.message)
      return { success: false, error: 'Não foi possível gravar a chave.' }
    }
    return { success: true, data: { ...resumo(chave, agora), teste } }
  }

  if (action === 'testar') {
    const atual = await ler()
    if (!atual?.valor) return { success: false, error: 'Nenhuma chave do Brevo gravada para o guia.' }
    return { success: true, data: { ...resumo(atual.valor, atual.updated_at), teste: await testarChave(atual.valor) } }
  }

  if (action === 'remove') {
    const { error } = await supabase.from('admin_settings').delete().eq('chave', CHAVE)
    if (error) return { success: false, error: 'Não foi possível remover a chave.' }
    return { success: true, data: resumo(null, null) }
  }

  throw createError({ statusCode: 400, statusMessage: 'action inválida' })
})
