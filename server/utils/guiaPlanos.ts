/**
 * Planos e limites do Agzap Guia (guia_11, 06/12/2026).
 *
 * - guia.planos: preço do Pix Automático (valor), preço do Pix avulso (valor_avulso; vazio = o
 *   plano não oferece avulso, guia_11_b/c), limite de anúncios NO AR e "mostrar para os
 *   lojistas" (ativo) de cada plano (Mensal e Anual).
 *   Mudar o valor vale só para assinaturas novas (o valor autorizado no Pix Automático fica
 *   gravado em guia.assinaturas.valor_autorizado).
 * - guia.assinatura_config.limite_agzap_padrao: limite de quem tem o app Agzap com o guia.
 * - guia.limites_empresa: limite específico de uma empresa (vale acima de tudo).
 * - Quem tem o app Agzap com a assinatura PAGA em dia: o guia acompanha a Agzap (mesma regra de
 *   guia_private.agzap_assinatura_paga_em_dia). public.empresas é só leitura.
 */

export const COLUNAS_AGZAP_GUIA = 'app_agzap_habilitado, guia_habilitado, ativo, subscription_status, subscription_plan, subscription_period, subscription_renews_at'

export interface AgzapAssinaturaGuia {
  app_agzap_habilitado: boolean | null
  guia_habilitado: boolean | null
  ativo: boolean | null
  subscription_status: string | null
  subscription_plan: string | null
  subscription_period: string | null
  subscription_renews_at: string | null
}

const DIA_MS = 86_400_000
const BR_OFFSET_MS = 3 * 3_600_000
const diaBrasilia = (t: number) => Math.floor((t - BR_OFFSET_MS) / DIA_MS)

/** Assinatura PAGA do app Agzap em dia (teste grátis da Agzap não conta; 1 dia de folga) */
export function agzapPagaEmDiaGuia(e: Partial<AgzapAssinaturaGuia> | null | undefined, agora = Date.now()): boolean {
  if (!e || e.app_agzap_habilitado !== true || e.guia_habilitado !== true || e.ativo === false) return false
  if (!['active', 'canceled', 'expired'].includes(e.subscription_status ?? '')) return false
  if (!e.subscription_renews_at) return false
  if ((e.subscription_plan ?? 'free') === 'free' || (e.subscription_period ?? '').startsWith('trial')) return false
  return diaBrasilia(new Date(e.subscription_renews_at).getTime()) - diaBrasilia(agora) >= -1
}

export const COLUNAS_PLANO_GUIA = 'codigo, nome, descricao, periodo, valor, valor_avulso, limite_anuncios, ativo, ordem, updated_at'

export const VALOR_PLANO_MIN = 1
export const VALOR_PLANO_MAX = 100_000
export const LIMITE_ANUNCIOS_MIN = 1
export const LIMITE_ANUNCIOS_MAX = 10_000

/** Número inteiro dentro dos limites, ou null */
export function inteiroGuia(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN
  if (!Number.isInteger(n) || n < min || n > max) return null
  return n
}
