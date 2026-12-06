import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, destaqueVigente, UUID_GUIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/destaque
 * body: { tipo: 'anuncio' | 'loja', id, acao: 'ligar' | 'tirar', ate?: ISO | null }
 *
 * Destaque pago no guia: o anúncio (guia.catalog_items) ou a loja
 * (guia.marketplace_stores) aparece primeiro nas listas do guia.
 * - ligar: `ate` = fim do destaque (data futura) ou null (sem prazo). Serve
 *   também para estender: se o destaque ainda vale, "desde" (featured_at) fica;
 *   se não, começa agora.
 * - tirar: desliga e limpa o prazo.
 * Vigente = is_featured e (featured_until nulo ou no futuro).
 */
const LIMITE_PRAZO_MS = 5 * 365 * 24 * 60 * 60 * 1000

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)

  const tipo = body?.tipo
  const id = String(body?.id ?? '')
  const acao = body?.acao
  if (tipo !== 'anuncio' && tipo !== 'loja') throw createError({ statusCode: 400, statusMessage: 'tipo inválido' })
  if (!UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })
  if (acao !== 'ligar' && acao !== 'tirar') throw createError({ statusCode: 400, statusMessage: 'acao inválida' })

  const tabela = tipo === 'anuncio' ? 'catalog_items' : 'marketplace_stores'
  const chave = tipo === 'anuncio' ? 'id' : 'organization_id'
  const db = guiaDb()

  const { data: atual, error: erroAtual } = await db
    .from(tabela)
    .select('is_featured, featured_until, featured_at')
    .eq(chave, id)
    .maybeSingle()
  if (erroAtual) return falhaGuia(erroAtual, 'destaque', 'Não foi possível conferir o destaque.')
  if (!atual) return { success: false, error: tipo === 'anuncio' ? 'Anúncio não encontrado.' : 'Loja não encontrada.' }

  let patch: { is_featured: boolean; featured_until: string | null; featured_at: string | null }
  if (acao === 'tirar') {
    patch = { is_featured: false, featured_until: null, featured_at: null }
  } else {
    let ate: string | null = null
    if (body.ate !== null && body.ate !== undefined && body.ate !== '') {
      const d = new Date(String(body.ate))
      if (Number.isNaN(d.getTime())) throw createError({ statusCode: 400, statusMessage: 'ate inválido' })
      if (d.getTime() <= Date.now()) return { success: false, error: 'O fim do destaque precisa ser depois de agora.' }
      if (d.getTime() > Date.now() + LIMITE_PRAZO_MS) return { success: false, error: 'Escolha um prazo de até 5 anos.' }
      ate = d.toISOString()
    }
    const continua = destaqueVigente(atual as any) && !!(atual as any).featured_at
    patch = {
      is_featured: true,
      featured_until: ate,
      featured_at: continua ? (atual as any).featured_at : new Date().toISOString(),
    }
  }

  const { data: salvo, error } = await db
    .from(tabela)
    .update(patch)
    .eq(chave, id)
    .select('is_featured, featured_until, featured_at')
    .maybeSingle()
  if (error) return falhaGuia(error, 'destaque:salvar', 'Não foi possível salvar o destaque.')
  if (!salvo) return { success: false, error: 'Nada foi alterado.' }

  return { success: true, data: salvo }
})
