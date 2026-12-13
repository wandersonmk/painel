import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import {
  guiaDb,
  falhaGuia,
  falhaAnuncioGuia,
  textoGuia,
  UUID_GUIA_RE,
  COLUNAS_ANUNCIO_GUIA,
  MOTIVOS_MODERACAO_GUIA,
  anuncioParaTela,
  fotosDosAnunciosGuia,
} from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/anuncios/moderar { org, id, acao, motivo?, mensagem? }
 *
 * Moderação de um anúncio pela equipe do Agzap Guia (guia_37, 13/12/2026):
 * - acao "analise": suspeita; o anúncio sai do guia e a loja não mexe nele até a equipe decidir;
 * - acao "banido": violou os Termos; sai do guia, a loja vê o selo "Banido", o motivo e a
 *   mensagem, e o aviso de que novas violações podem suspender a conta;
 * - acao "liberar": tira a análise ou o banimento; o anúncio volta como estava antes
 *   (publicado ou pausado).
 * Cada ação fica em guia.moderacoes (o painel conta os banimentos da loja).
 */
const ACOES = ['analise', 'banido', 'liberar'] as const

export default defineEventHandler(async (event) => {
  const adminId = await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const org = textoGuia(body?.org)
  const id = textoGuia(body?.id)
  const acao = textoGuia(body?.acao) as (typeof ACOES)[number]
  const motivo = textoGuia(body?.motivo)
  const mensagem = textoGuia(body?.mensagem)
  if (!UUID_GUIA_RE.test(org) || !UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'Anúncio inválido.' })
  if (!ACOES.includes(acao)) throw createError({ statusCode: 400, statusMessage: 'Ação inválida.' })

  const db = guiaDb()
  const { data: atual, error: erroLer } = await db
    .from('catalog_items')
    .select('id, organization_id, title, is_published, moderacao_status, moderacao_publicado_antes')
    .eq('id', id)
    .maybeSingle()
  if (erroLer) return falhaGuia(erroLer, 'anuncios:moderar-ler', 'Não foi possível ler o anúncio.')
  if (!atual || atual.organization_id !== org) return { success: false, error: 'Anúncio não encontrado nesta loja.' }

  let mudanca: Record<string, unknown>
  let registro: 'analise' | 'banido' | 'liberado' | 'desbanido'
  if (acao === 'liberar') {
    if (!atual.moderacao_status) return { success: false, error: 'Este anúncio não está em análise nem banido.' }
    registro = atual.moderacao_status === 'banido' ? 'desbanido' : 'liberado'
    mudanca = {
      moderacao_status: null,
      moderacao_motivo: null,
      moderacao_mensagem: null,
      moderado_em: null,
      moderado_por: null,
      moderacao_publicado_antes: null,
      // Volta como estava antes da moderação
      is_published: atual.moderacao_publicado_antes === true,
    }
  } else {
    if (!(MOTIVOS_MODERACAO_GUIA as readonly string[]).includes(motivo)) return { success: false, error: 'Escolha o motivo.' }
    if (motivo === 'outro' && !mensagem) return { success: false, error: 'Em "Outro", explique o motivo na mensagem para a loja.' }
    if (mensagem.length > 500) return { success: false, error: 'A mensagem para a loja pode ter até 500 caracteres.' }
    if (atual.moderacao_status === acao) return { success: false, error: acao === 'banido' ? 'Este anúncio já está banido.' : 'Este anúncio já está em análise.' }
    registro = acao
    mudanca = {
      moderacao_status: acao,
      moderacao_motivo: motivo,
      moderacao_mensagem: mensagem || null,
      moderado_em: new Date().toISOString(),
      moderado_por: adminId,
      // Guarda como estava antes de entrar na moderação (análise → banido mantém o de antes)
      moderacao_publicado_antes: atual.moderacao_status ? atual.moderacao_publicado_antes === true : atual.is_published === true,
      is_published: false,
    }
  }

  const { data: salvo, error } = await db.from('catalog_items').update(mudanca).eq('id', id).select(COLUNAS_ANUNCIO_GUIA).maybeSingle()
  if (error) return falhaAnuncioGuia(error, 'anuncios:moderar', 'Não foi possível concluir a moderação.')
  if (!salvo) return { success: false, error: 'Anúncio não encontrado.' }

  // Histórico: se falhar, a moderação vale do mesmo jeito (o anúncio já saiu do guia)
  let avisoHistorico: string | null = null
  const { error: erroHistorico } = await db.from('moderacoes').insert({
    organization_id: org,
    item_id: id,
    item_titulo: String(atual.title ?? ''),
    acao: registro,
    motivo: acao === 'liberar' ? null : motivo,
    mensagem: acao === 'liberar' ? null : (mensagem || null),
    feito_por: adminId,
  })
  if (erroHistorico) {
    console.error('[api:admin/guia/anuncios:moderar-historico]', erroHistorico)
    avisoHistorico = 'A moderação foi feita, mas não entrou no histórico da loja.'
  }

  const { count } = await db.from('moderacoes').select('id', { count: 'exact', head: true }).eq('organization_id', org).eq('acao', 'banido')
  const { porAnuncio } = await fotosDosAnunciosGuia([id])
  return {
    success: true,
    data: {
      anuncio: anuncioParaTela(salvo as Record<string, any>, porAnuncio.get(id) ?? []),
      banimentos: count ?? 0,
      aviso: avisoHistorico,
    },
  }
})
