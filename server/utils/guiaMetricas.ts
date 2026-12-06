import type { H3Event } from 'h3'
import { falhaGuia } from '~~/server/utils/guia'

/**
 * Métricas do guia no painel (aba "Métricas", 06/12/2026).
 * As contas são feitas no banco, nas funções guia.admin_metricas_* (migração
 * guia_13_metricas_admin, no repo do guia): as rotas só conferem o superAdmin,
 * validam o período e chamam a função com a chave de serviço. Nenhum evento cru
 * sai do servidor.
 */

const DIA_MS = 86_400_000
const BR_OFFSET_MS = 3 * 3_600_000
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/
/** Período mais longo aceito (o mesmo limite das funções do banco) */
export const MAX_DIAS_METRICAS = 366

/** Hoje em Brasília (UTC-3, sem horário de verão desde 2019), AAAA-MM-DD */
export function hojeBrasiliaMetricas(agora = Date.now()): string {
  return new Date(agora - BR_OFFSET_MS).toISOString().slice(0, 10)
}

function dataValida(v: string): boolean {
  if (!DATA_RE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS) + 1

/**
 * Período pedido em ?de=AAAA-MM-DD&ate=AAAA-MM-DD (dias de Brasília).
 * Sem datas: últimos 30 dias. "Até" no futuro vira hoje; mais de 366 dias, erro.
 */
export function periodoMetricasGuia(event: H3Event): { de: string; ate: string } {
  const q = getQuery(event)
  const hoje = hojeBrasiliaMetricas()
  let de = String(q.de ?? '')
  let ate = String(q.ate ?? '')
  if (!de && !ate) {
    ate = hoje
    de = new Date(Date.parse(`${hoje}T00:00:00Z`) - 29 * DIA_MS).toISOString().slice(0, 10)
  }
  if (!dataValida(de) || !dataValida(ate)) {
    throw createError({ statusCode: 400, statusMessage: 'Período inválido. Use datas no formato AAAA-MM-DD.' })
  }
  if (de > ate) [de, ate] = [ate, de]
  if (ate > hoje) ate = hoje
  if (de > ate) de = ate
  if (diasEntre(de, ate) > MAX_DIAS_METRICAS) {
    throw createError({ statusCode: 400, statusMessage: 'Escolha um período de até 366 dias.' })
  }
  return { de, ate }
}

/** Erro das funções de métricas: função ainda não criada no banco vira aviso de configuração */
export function falhaMetricasGuia(error: unknown, contexto: string) {
  const e = error as { code?: string; message?: string } | null
  if (e?.code === 'PGRST202' || (e?.code === '42883' && /admin_metricas/.test(String(e.message ?? '')))) {
    console.error(`[api:admin/guia/${contexto}]`, error)
    return {
      success: false as const,
      error: 'Falta criar no banco as funções das métricas (migração guia_13_metricas_admin, no repo do guia).',
      configuracao: true as const,
    }
  }
  if (e?.code === '22023') {
    console.error(`[api:admin/guia/${contexto}]`, error)
    return { success: false as const, error: 'Período inválido.' }
  }
  return falhaGuia(error, contexto, 'Não foi possível carregar as métricas.')
}
