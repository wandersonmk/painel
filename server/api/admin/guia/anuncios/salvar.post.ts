import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import {
  guiaDb,
  falhaGuia,
  falhaAnuncioGuia,
  textoGuia,
  UUID_GUIA_RE,
  COLUNAS_ANUNCIO_GUIA,
  anuncioParaTela,
  fotosDosAnunciosGuia,
} from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/anuncios/salvar { org, id?, campos }
 *
 * Cria (sem id) ou edita um anúncio de uma loja do guia pelo painel. Os mesmos
 * campos do formulário da loja, conforme o tipo do anúncio (produto, serviço ou
 * veículo). O tipo de um anúncio novo é o do tipo de negócio da loja; o banco
 * confere o limite de anúncios da loja e as regras de cada campo.
 *
 * Anúncio em análise ou banido continua fora do guia: o "Publicado" do formulário
 * não vale até a moderação ser retirada.
 */
const TIPOS_CARROCERIA = ['hatch', 'sedan', 'suv', 'pickup', 'van', 'coupe', 'convertible', 'wagon', 'minivan', 'utility', 'motorcycle', 'truck', 'other']
const COMBUSTIVEIS = ['flex', 'gasoline', 'ethanol', 'diesel', 'electric', 'hybrid', 'cng']
const CAMBIOS = ['manual', 'automatic', 'cvt', 'automated']

type Kind = 'product' | 'service' | 'vehicle'

class ErroCampo extends Error {}

function inteiro(v: unknown, min: number, max: number, rotulo: string): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\D/g, ''))
  if (!Number.isInteger(n) || n < min || n > max) throw new ErroCampo(`${rotulo}: informe um número de ${min} a ${max.toLocaleString('pt-BR')}.`)
  return n
}

function limite(v: string, max: number, rotulo: string): string {
  if (v.length > max) throw new ErroCampo(`${rotulo}: no máximo ${max} caracteres.`)
  return v
}

function opcao(v: unknown, lista: string[], rotulo: string): string | null {
  const s = textoGuia(v)
  if (!s) return null
  if (!lista.includes(s)) throw new ErroCampo(`${rotulo}: opção inválida.`)
  return s
}

/** Campos do formulário → colunas do banco, conforme o tipo */
function montarLinha(kind: Kind, c: Record<string, unknown>): Record<string, unknown> {
  const linha: Record<string, unknown> = {
    description: limite(textoGuia(c.description), 5000, 'Descrição'),
    is_available: c.is_available !== false,
  }

  // Preço: produto é sempre valor fixo; veículo, fixo ou sob consulta; serviço, os três
  let tipoPreco = textoGuia(c.price_type) || 'fixed'
  if (kind === 'product') tipoPreco = 'fixed'
  const aceitos = kind === 'service' ? ['fixed', 'from', 'on_request'] : kind === 'vehicle' ? ['fixed', 'on_request'] : ['fixed']
  if (!aceitos.includes(tipoPreco)) throw new ErroCampo('Tipo de preço inválido.')
  linha.price_type = tipoPreco
  if (tipoPreco === 'on_request') {
    linha.price = null
  } else {
    const p = typeof c.price === 'number' ? c.price : Number(String(c.price ?? '').replace(/\./g, '').replace(',', '.'))
    if (c.price === null || c.price === undefined || c.price === '' || !Number.isFinite(p)) throw new ErroCampo('Informe o valor ou escolha "Sob consulta".')
    if (p < 0 || p > 100_000_000) throw new ErroCampo('Valor fora do aceito (de R$ 0 a R$ 100 milhões).')
    linha.price = Math.round(p * 100) / 100
  }

  if (kind === 'vehicle') {
    const marca = textoGuia(c.brand)
    const modelo = textoGuia(c.model)
    if (!marca) throw new ErroCampo('Informe a marca.')
    if (!modelo) throw new ErroCampo('Informe o modelo.')
    const fab = inteiro(c.year_manufacture, 1900, 2100, 'Ano de fabricação')
    const mod = inteiro(c.year_model, 1900, 2100, 'Ano do modelo')
    if (fab !== null && mod !== null && (mod < fab || mod > fab + 1)) throw new ErroCampo('O ano do modelo é o de fabricação ou o seguinte.')
    Object.assign(linha, {
      brand: limite(marca, 60, 'Marca'),
      model: limite(modelo, 80, 'Modelo'),
      version: limite(textoGuia(c.version), 120, 'Versão'),
      body_type: opcao(c.body_type, TIPOS_CARROCERIA, 'Carroceria') ?? 'other',
      year_manufacture: fab,
      year_model: mod,
      mileage: inteiro(c.mileage, 0, 5_000_000, 'Quilometragem'),
      fuel: opcao(c.fuel, COMBUSTIVEIS, 'Combustível'),
      transmission: opcao(c.transmission, CAMBIOS, 'Câmbio'),
      color: limite(textoGuia(c.color), 40, 'Cor'),
      doors: inteiro(c.doors, 0, 6, 'Portas'),
    })
    return linha
  }

  const titulo = textoGuia(c.title)
  if (!titulo) throw new ErroCampo('Informe o nome do anúncio.')
  linha.title = limite(titulo, 160, 'Nome')
  linha.category = limite(textoGuia(c.category), 60, 'Seção na loja')
  if (kind === 'product') {
    linha.flavor = limite(textoGuia(c.flavor), 80, 'Sabor ou variação')
    linha.size = limite(textoGuia(c.size), 40, 'Tamanho')
  }
  if (kind === 'service') linha.duration_minutes = inteiro(c.duration_minutes, 5, 600, 'Duração (minutos)')
  return linha
}

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const org = textoGuia(body?.org)
  const id = textoGuia(body?.id)
  const campos = (body?.campos && typeof body.campos === 'object' ? body.campos : {}) as Record<string, unknown>
  if (!UUID_GUIA_RE.test(org)) throw createError({ statusCode: 400, statusMessage: 'Escolha a loja.' })
  if (id && !UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'Anúncio inválido.' })

  const db = guiaDb()
  let kind: Kind
  let moderado = false
  if (id) {
    const { data: atual, error } = await db.from('catalog_items').select('id, organization_id, kind, moderacao_status').eq('id', id).maybeSingle()
    if (error) return falhaGuia(error, 'anuncios:salvar-ler', 'Não foi possível ler o anúncio.')
    if (!atual || atual.organization_id !== org) return { success: false, error: 'Anúncio não encontrado nesta loja.' }
    kind = atual.kind as Kind
    moderado = !!atual.moderacao_status
  } else {
    const { data: loja, error } = await db.from('marketplace_stores').select('business_type').eq('organization_id', org).maybeSingle()
    if (error) return falhaGuia(error, 'anuncios:salvar-loja', 'Não foi possível ler a loja.')
    if (!loja) return { success: false, error: 'Loja não encontrada.' }
    if (!loja.business_type) return { success: false, error: 'A loja ainda não escolheu o tipo de negócio. Sem ele não dá para cadastrar anúncios.' }
    const { data: seg, error: erroSeg } = await db.from('marketplace_segments').select('catalog_kind').eq('id', loja.business_type).maybeSingle()
    if (erroSeg) return falhaGuia(erroSeg, 'anuncios:salvar-segmento', 'Não foi possível ler o tipo de negócio da loja.')
    if (!seg) return { success: false, error: 'O tipo de negócio da loja não existe mais. Peça para a loja escolher outro.' }
    kind = seg.catalog_kind as Kind
  }

  let linha: Record<string, unknown>
  try {
    linha = montarLinha(kind, campos)
  } catch (e) {
    if (e instanceof ErroCampo) return { success: false, error: e.message }
    throw e
  }
  // Em análise ou banido: continua fora do guia (quem tira a moderação decide)
  if (!moderado) linha.is_published = campos.is_published !== false

  const consulta = id
    ? db.from('catalog_items').update(linha).eq('id', id).select(COLUNAS_ANUNCIO_GUIA).maybeSingle()
    : db.from('catalog_items').insert({ ...linha, organization_id: org, kind }).select(COLUNAS_ANUNCIO_GUIA).maybeSingle()
  const { data: salvo, error } = await consulta
  if (error) return falhaAnuncioGuia(error, 'anuncios:salvar', 'Não foi possível salvar o anúncio.')
  if (!salvo) return { success: false, error: 'Anúncio não encontrado.' }

  const { porAnuncio } = await fotosDosAnunciosGuia([String((salvo as any).id)])
  return { success: true, data: { anuncio: anuncioParaTela(salvo as Record<string, any>, porAnuncio.get(String((salvo as any).id)) ?? []), criado: !id } }
})
