import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, textoGuia } from '~~/server/utils/guia'
import { COLUNAS_PLANO_GUIA, LIMITE_ANUNCIOS_MAX, LIMITE_ANUNCIOS_MIN, VALOR_PLANO_MAX, VALOR_PLANO_MIN, inteiroGuia } from '~~/server/utils/guiaPlanos'

/**
 * POST /api/admin/guia/planos/salvar
 * body: { codigo, nome, descricao, valor, valor_avulso, limite_anuncios, ativo }
 *
 * Edita um plano do guia (não cria plano novo: o período de cada um é fixo).
 * - valor = preço do Pix Automático, em reais (R$ 1 a R$ 100.000): vale só para assinaturas
 *   NOVAS; quem já tem o Pix Automático continua pagando o valor autorizado;
 * - valor_avulso = preço do Pix avulso ("pagar só este mês"); vazio/null = o plano não oferece
 *   pagamento avulso;
 * - limite de anúncios no ar (1 a 10.000): vale na hora para todas as lojas do plano (o banco
 *   pausa o que passar do limite ou devolve ao site os pausados, se sobrar vaga);
 * - ativo = "mostrar para os lojistas": escondido, some da tela de Assinatura e não aceita
 *   assinatura nova (quem já assinou continua).
 */
export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)

  const codigo = textoGuia(body?.codigo)
  const nome = textoGuia(body?.nome)
  const descricao = textoGuia(body?.descricao)
  const valor = Math.round(Number(body?.valor) * 100) / 100
  const avulsoVazio = body?.valor_avulso === null || body?.valor_avulso === undefined || String(body.valor_avulso).trim() === ''
  const valorAvulso = avulsoVazio ? null : Math.round(Number(body?.valor_avulso) * 100) / 100
  const limite = inteiroGuia(body?.limite_anuncios, LIMITE_ANUNCIOS_MIN, LIMITE_ANUNCIOS_MAX)
  const ativo = body?.ativo !== false

  if (!/^[a-z0-9_]{2,30}$/.test(codigo)) return { success: false, error: 'Plano inválido.' }
  if (!nome || nome.length > 40) return { success: false, error: 'O nome do plano tem de 1 a 40 caracteres.' }
  if (descricao.length > 200) return { success: false, error: 'A descrição tem no máximo 200 caracteres.' }
  if (!Number.isFinite(valor) || valor < VALOR_PLANO_MIN || valor > VALOR_PLANO_MAX) {
    return { success: false, error: 'Valor inválido: de R$ 1,00 a R$ 100.000,00.' }
  }
  if (valorAvulso !== null && (!Number.isFinite(valorAvulso) || valorAvulso < VALOR_PLANO_MIN || valorAvulso > VALOR_PLANO_MAX)) {
    return { success: false, error: 'Preço do Pix avulso inválido: de R$ 1,00 a R$ 100.000,00, ou deixe vazio para não oferecer.' }
  }
  if (limite === null) return { success: false, error: `Limite de anúncios inválido: de ${LIMITE_ANUNCIOS_MIN} a ${LIMITE_ANUNCIOS_MAX}.` }

  const db = guiaDb()
  if (!ativo) {
    const { data: outros, error } = await db.from('planos').select('codigo').eq('ativo', true).neq('codigo', codigo)
    if (error) return falhaGuia(error, 'planos:salvar', 'Não foi possível salvar o plano.')
    if (!outros?.length) return { success: false, error: 'Deixe pelo menos um plano visível para os lojistas poderem assinar.' }
  }

  const { data, error } = await db
    .from('planos')
    .update({ nome, descricao, valor, valor_avulso: valorAvulso, limite_anuncios: limite, ativo })
    .eq('codigo', codigo)
    .select(COLUNAS_PLANO_GUIA)
    .maybeSingle()
  if (error) return falhaGuia(error, 'planos:salvar', 'Não foi possível salvar o plano.')
  if (!data) return { success: false, error: 'Plano não encontrado.' }
  const linha = data as { valor: number | string, valor_avulso: number | string | null }
  return { success: true, data: { plano: { ...data, valor: Number(linha.valor), valor_avulso: linha.valor_avulso == null ? null : Number(linha.valor_avulso) } } }
})
