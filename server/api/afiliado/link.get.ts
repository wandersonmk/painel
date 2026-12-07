import { primeiroNome, requireAfiliado } from '~~/server/utils/requireAfiliado'
import { getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * GET /api/afiliado/link — links fixos do afiliado logado. Nunca mudam: são o
 * codigo_indicacao gravado no cadastro.
 * - App da Agzap: quem cria a conta por ele vira a 1ª conexão deste afiliado
 *   (o app grava afiliado_empresas no cadastro).
 * - Agzap Guia (07/12/2026): a loja que se cadastra por ele nasce ligada ao
 *   afiliado, que ganha o % configurado na aba Regras sobre cada pagamento do guia.
 */
const APP_URL = 'https://app.agzap.com.br'
const GUIA_URL_PADRAO = 'https://guia.agzap.com.br'

export default defineEventHandler(async (event) => {
  const { afiliado } = await requireAfiliado(event)
  const codigo = afiliado.codigo_indicacao
  if (!codigo) {
    return { success: false as const, error: 'Seu link ainda não foi gerado. Fale com a Agzap.' }
  }
  const guiaBase = String(useRuntimeConfig(event).public.guiaUrl || GUIA_URL_PADRAO).trim().replace(/\/+$/, '')

  // Percentuais do guia (aba Regras); sem leitura, a página só não mostra os números
  let guia: { percentual_primeira: number; percentual_recorrente: number } | null = null
  const { data: cfg } = await getServiceClient()
    .from('afiliado_config')
    .select('guia_percentual_primeira, guia_percentual_recorrente')
    .eq('id', true)
    .maybeSingle()
  if (cfg) {
    guia = {
      percentual_primeira: Number((cfg as any).guia_percentual_primeira),
      percentual_recorrente: Number((cfg as any).guia_percentual_recorrente),
    }
  }

  return {
    success: true as const,
    data: {
      codigo,
      url: `${APP_URL}/login?afiliado=${encodeURIComponent(codigo)}`,
      url_guia: `${guiaBase}/auth/cadastro?afiliado=${encodeURIComponent(codigo)}`,
      guia,
      primeiro_nome: primeiroNome(afiliado.nome) ?? afiliado.nome,
    },
  }
})
