import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, urlPublicaGuia, CHAVE_CATEGORIA_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/categorias/salvar
 * body: { novo: boolean, id, ...campos }
 *
 * Cria (novo = true, todos os campos) ou altera (só os campos enviados) uma
 * categoria do guia (guia.marketplace_segments). Ativar/desativar = { id, active }.
 * Ninguém apaga categoria (regra do banco): desativada, ela some do guia.
 *
 * Regras iguais às restrições da tabela:
 * - id: ^[a-z][a-z0-9_]{1,40}$ (não muda depois de criada);
 * - catalog_kind: vehicle, product ou service; não muda se alguma loja já usa;
 * - product_fields: só 'flavor' e 'size' (campos extras do produto);
 * - image_key: nula ou em guia/site/categorias/.
 */
const ID_RE = /^[a-z][a-z0-9_]{1,40}$/
const TIPOS = ['vehicle', 'product', 'service'] as const
const CAMPOS_PRODUTO = ['flavor', 'size'] as const
const ICONE_RE = /^i-lucide-[a-z0-9-]{1,50}$/

type Patch = Record<string, unknown>

function textoObrigatorio(valor: unknown, nome: string, max: number): string {
  if (typeof valor !== 'string' || !valor.trim()) throw createError({ statusCode: 400, statusMessage: `Preencha: ${nome}.` })
  const v = valor.trim().replace(/\s+/g, ' ')
  if (v.length > max) throw createError({ statusCode: 400, statusMessage: `${nome}: até ${max} caracteres.` })
  return v
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const novo = body?.novo === true
  const id = String(body?.id ?? '').trim()
  if (!ID_RE.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Código inválido: use letras minúsculas sem acento, números e _ (começando por letra).' })
  }

  const patch: Patch = {}
  const tem = (k: string) => novo || body[k] !== undefined

  if (tem('label')) patch.label = textoObrigatorio(body.label, 'Nome', 60)
  if (tem('group_label')) patch.group_label = textoObrigatorio(body.group_label, 'Grupo', 40)
  if (tem('add_label')) patch.add_label = textoObrigatorio(body.add_label, 'Botão de adicionar', 60)
  if (tem('section_label')) patch.section_label = textoObrigatorio(body.section_label, 'Título da seção', 60)
  if (tem('item_label')) patch.item_label = textoObrigatorio(body.item_label, 'Nome do item', 40)
  if (tem('item_label_plural')) patch.item_label_plural = textoObrigatorio(body.item_label_plural, 'Nome do item no plural', 40)
  if (tem('catalog_kind')) {
    if (!TIPOS.includes(body.catalog_kind as any)) throw createError({ statusCode: 400, statusMessage: 'Tipo de catálogo inválido.' })
    patch.catalog_kind = body.catalog_kind
  }
  if (tem('icon')) {
    const icone = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'i-lucide-store'
    if (!ICONE_RE.test(icone)) throw createError({ statusCode: 400, statusMessage: 'Ícone inválido: use o nome do ícone Lucide, ex.: i-lucide-store.' })
    patch.icon = icone
  }
  if (tem('product_fields')) {
    const lista = Array.isArray(body.product_fields) ? body.product_fields : []
    if (lista.some(c => !CAMPOS_PRODUTO.includes(c as any))) throw createError({ statusCode: 400, statusMessage: 'Campos extras inválidos.' })
    patch.product_fields = [...new Set(lista as string[])]
  }
  if (tem('image_key')) {
    const chave = body.image_key === null || body.image_key === '' || body.image_key === undefined ? null : String(body.image_key)
    if (chave && !CHAVE_CATEGORIA_RE.test(chave)) throw createError({ statusCode: 400, statusMessage: 'Foto inválida para categoria.' })
    patch.image_key = chave
  }
  if (tem('active')) {
    if (novo && body.active === undefined) patch.active = true
    else if (typeof body.active !== 'boolean') throw createError({ statusCode: 400, statusMessage: 'active deve ser boolean' })
    else patch.active = body.active
  }
  if (body.sort !== undefined) {
    const n = Number(body.sort)
    if (!Number.isInteger(n) || n < 0 || n > 100_000) throw createError({ statusCode: 400, statusMessage: 'Ordem inválida.' })
    patch.sort = n
  }
  // Campos extras só valem para produto
  if (patch.catalog_kind && patch.catalog_kind !== 'product') patch.product_fields = []

  const db = guiaDb()

  if (novo) {
    // Sem ordem informada: vai para o fim do grupo (ou do guia, se o grupo é novo)
    if (patch.sort === undefined) {
      const { data: ultimo, error } = await db.from('marketplace_segments')
        .select('sort').eq('group_label', patch.group_label as string).order('sort', { ascending: false }).limit(1).maybeSingle()
      if (error) return falhaGuia(error, 'categorias:ordem', 'Não foi possível calcular a ordem da categoria.')
      if (ultimo) patch.sort = Number((ultimo as any).sort) + 1
      else {
        const { data: geral, error: erroGeral } = await db.from('marketplace_segments')
          .select('sort').order('sort', { ascending: false }).limit(1).maybeSingle()
        if (erroGeral) return falhaGuia(erroGeral, 'categorias:ordem', 'Não foi possível calcular a ordem da categoria.')
        patch.sort = geral ? Number((geral as any).sort) + 100 : 0
      }
    }
    const { data, error } = await db.from('marketplace_segments').insert({ id, ...patch }).select('*').single()
    if ((error as any)?.code === '23505') return { success: false, error: 'Já existe uma categoria com este código.' }
    if (error) return falhaGuia(error, 'categorias:criar', 'Não foi possível criar a categoria.')
    return { success: true, data: { categoria: { ...data, imagem_url: urlPublicaGuia((data as any).image_key), lojas: 0 } } }
  }

  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: 'Nada para salvar.' })

  // O tipo de catálogo define o formulário dos anúncios: não muda com lojas usando
  if (patch.catalog_kind !== undefined) {
    const { data: atual, error: erroAtual } = await db.from('marketplace_segments').select('catalog_kind').eq('id', id).maybeSingle()
    if (erroAtual) return falhaGuia(erroAtual, 'categorias:atual', 'Não foi possível conferir a categoria.')
    if (!atual) return { success: false, error: 'Categoria não encontrada.' }
    if ((atual as any).catalog_kind !== patch.catalog_kind) {
      const { count, error: erroLojas } = await db.from('marketplace_stores').select('organization_id', { count: 'exact', head: true }).eq('business_type', id)
      if (erroLojas) return falhaGuia(erroLojas, 'categorias:lojas', 'Não foi possível conferir as lojas da categoria.')
      if ((count ?? 0) > 0) {
        return { success: false, error: `Esta categoria já tem ${count} ${count === 1 ? 'loja' : 'lojas'}: o tipo de catálogo não pode mudar.` }
      }
    }
  }

  const { data, error } = await db.from('marketplace_segments').update(patch).eq('id', id).select('*').maybeSingle()
  if (error) return falhaGuia(error, 'categorias:salvar', 'Não foi possível salvar a categoria.')
  if (!data) return { success: false, error: 'Categoria não encontrada.' }
  return { success: true, data: { categoria: { ...data, imagem_url: urlPublicaGuia((data as any).image_key) } } }
})
