import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'
import { TIPOS_LOCAL, localParaTela } from '~~/server/utils/guiaLocais'

/**
 * POST /api/admin/guia/locais/salvar
 * body: { id?, ...campos }
 *
 * Sem id: cria o local (em rascunho, a menos que venha is_published = true).
 * Com id: altera só os campos enviados (publicar/despublicar = { id, is_published }).
 * Regras iguais às restrições de guia.public_places. As fotos têm rota própria
 * (upload e locais/fotos), porque ficam na pasta do local: guia/site/locais/<id>/.
 */
type Patch = Record<string, unknown>

class Invalido extends Error {}
const invalido = (msg: string): never => { throw new Invalido(msg) }

function txt(v: unknown, nome: string, max: number, min = 0): string {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : invalido(`${nome}: valor inválido.`)
  if (s.length < min) invalido(min <= 1 ? `Preencha: ${nome}.` : `${nome}: pelo menos ${min} letras.`)
  if (s.length > max) invalido(`${nome}: até ${max} caracteres.`)
  return s
}

function numeroOuNulo(v: unknown, nome: string, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < min || n > max) invalido(`${nome} inválida.`)
  return n
}

function dataOuNula(v: unknown, nome: string): string | null {
  if (v === null || v === undefined || v === '') return null
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) invalido(`${nome} inválida.`)
  return d.toISOString()
}

function montarPatch(body: Record<string, unknown>, novo: boolean): Patch {
  const p: Patch = {}
  const tem = (k: string) => novo || body[k] !== undefined

  if (tem('name')) p.name = txt(body.name, 'Nome do local', 120, 2)
  if (tem('kind')) {
    const k = body.kind ?? 'outro'
    if (!TIPOS_LOCAL.includes(k as any)) invalido('Tipo de local inválido.')
    p.kind = k
  }
  if (tem('description')) p.description = txt(body.description, 'Descrição', 4000)
  if (tem('city')) p.city = txt(body.city, 'Cidade', 80, 2)
  if (tem('state')) {
    const uf = txt(body.state, 'UF', 2, 2).toUpperCase()
    if (!/^[A-Z]{2}$/.test(uf)) invalido('UF inválida.')
    p.state = uf
  }
  if (tem('district')) p.district = txt(body.district, 'Bairro', 80)
  if (tem('address')) p.address = txt(body.address, 'Endereço', 200)
  if (tem('zip')) {
    const cep = String(body.zip ?? '').replace(/\D/g, '')
    if (cep && cep.length !== 8) invalido('O CEP tem 8 números.')
    p.zip = cep
  }
  if (tem('latitude') || tem('longitude')) {
    const lat = numeroOuNulo(body.latitude, 'Latitude', -90, 90)
    const lon = numeroOuNulo(body.longitude, 'Longitude', -180, 180)
    if ((lat === null) !== (lon === null)) invalido('Informe latitude e longitude juntas (ou nenhuma).')
    p.latitude = lat
    p.longitude = lon
  }
  if (tem('hours')) p.hours = txt(body.hours, 'Horário', 200)
  if (tem('is_free')) {
    if (novo && body.is_free === undefined) p.is_free = true
    else if (typeof body.is_free !== 'boolean') invalido('Entrada gratuita: valor inválido.')
    else p.is_free = body.is_free
  }
  if (tem('price_info')) p.price_info = txt(body.price_info, 'Preço', 120)
  if (tem('starts_at')) p.starts_at = dataOuNula(body.starts_at, 'Data de início')
  if (tem('ends_at')) p.ends_at = dataOuNula(body.ends_at, 'Data de fim')
  if (tem('website')) {
    const site = txt(body.website, 'Site', 300)
    if (site && !/^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(site)) invalido('Endereço do site inválido. Ex.: www.salto.sp.gov.br')
    p.website = site
  }
  if (tem('instagram')) {
    const ig = txt(body.instagram, 'Instagram', 80)
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
      .replace(/[/?#].*$/, '')
      .replace(/^@/, '')
    if (ig && !/^[\w.]{1,30}$/.test(ig)) invalido('Perfil do Instagram inválido. Ex.: @prefeituradesalto')
    p.instagram = ig
  }
  if (tem('phone')) {
    let tel = String(body.phone ?? '').replace(/\D/g, '')
    if (tel.length > 11 && tel.startsWith('55')) tel = tel.slice(2)
    if (tel && tel.length !== 10 && tel.length !== 11) invalido('Telefone: informe o DDD e o número.')
    p.phone = tel
  }
  if (tem('is_published')) {
    if (novo && body.is_published === undefined) p.is_published = false
    else if (typeof body.is_published !== 'boolean') invalido('Publicação: valor inválido.')
    else p.is_published = body.is_published
  }
  // guia_15: fonte das informações e "O que tem lá" (atrações, até 12)
  if (tem('source_name')) p.source_name = txt(body.source_name, 'Fonte', 120)
  if (tem('source_url')) {
    const u = txt(body.source_url, 'Link da fonte', 500)
    if (u && !/^https:\/\/\S+$/i.test(u)) invalido('Link da fonte: use um endereço completo com https://')
    p.source_url = u
  }
  if (tem('attractions')) {
    const lista = body.attractions == null ? [] : Array.isArray(body.attractions) ? body.attractions : invalido('Atrações: valor inválido.')
    const itens = lista.map(a => txt(a, 'Atração', 200)).filter(Boolean)
    if (itens.length > 12) invalido('Atrações: até 12 itens.')
    if (itens.join('').length > 1200) invalido('Atrações: texto longo demais (até 1200 letras no total).')
    p.attractions = itens
  }
  if (tem('sort')) {
    const n = body.sort === undefined || body.sort === null || body.sort === '' ? 0 : Number(body.sort)
    if (!Number.isInteger(n) || n < 0 || n > 9999) invalido('Ordem: número inteiro de 0 a 9999.')
    p.sort = n
  }
  return p
}

export default defineEventHandler(async (event) => {
  const userId = await requireSuperAdmin(event)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const id = body.id ? String(body.id) : ''
  if (id && !UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })
  const novo = !id

  let patch: Patch
  try {
    patch = montarPatch(body, novo)
  } catch (e) {
    if (e instanceof Invalido) return { success: false, error: e.message }
    throw e
  }

  const db = guiaDb()

  // Datas do evento: o fim não pode ser antes do início (confere com o que já está salvo)
  if (patch.starts_at !== undefined || patch.ends_at !== undefined) {
    let inicio = patch.starts_at as string | null | undefined
    let fim = patch.ends_at as string | null | undefined
    if (!novo && (inicio === undefined || fim === undefined)) {
      const { data: atual } = await db.from('public_places').select('starts_at, ends_at').eq('id', id).maybeSingle()
      if (inicio === undefined) inicio = (atual as any)?.starts_at ?? null
      if (fim === undefined) fim = (atual as any)?.ends_at ?? null
    }
    if (inicio && fim && Date.parse(fim) < Date.parse(inicio)) return { success: false, error: 'O fim deve ser depois do início.' }
  }

  if (novo) {
    const { data, error } = await db
      .from('public_places')
      .insert({ ...patch, created_by: userId })
      .select('*')
      .single()
    if (error) return falhaGuia(error, 'locais:criar', 'Não foi possível criar o local.')
    return { success: true, data: { local: localParaTela(data) } }
  }

  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: 'Nada para salvar.' })
  const { data, error } = await db
    .from('public_places')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle()
  if (error) return falhaGuia(error, 'locais:salvar', 'Não foi possível salvar o local.')
  if (!data) return { success: false, error: 'Local não encontrado.' }
  return { success: true, data: { local: localParaTela(data) } }
})
