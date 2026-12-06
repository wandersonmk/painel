import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, UUID_GUIA_RE } from '~~/server/utils/guia'
import { CHAVE_EVENTO_RE, COLUNAS_EVENTO_ADMIN, eventoParaTela } from '~~/server/utils/guiaEventos'

/**
 * POST /api/admin/guia/eventos/salvar
 * body: { id?, title, description, starts_at, ends_at?, place_id?, venue_name, address,
 *         district, city, state, zip, latitude?, longitude?, banner_key?, link_url, is_published }
 *
 * Cria ou altera um evento OFICIAL do guia (organization_id nulo, origem "admin").
 * Evento de loja não muda por aqui: o lojista edita no portal; o painel só oculta
 * (eventos/ocultar). Sem ends_at, o banco põe 23h59 do dia do início (São Paulo).
 * Com place_id, o banco completa com o endereço do local o que vier vazio.
 */
class Invalido extends Error {}
const invalido = (msg: string): never => { throw new Invalido(msg) }

function txt(v: unknown, nome: string, max: number, min = 0): string {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : invalido(`${nome}: valor inválido.`)
  if (s.length < min) invalido(min <= 1 ? `Preencha: ${nome}.` : `${nome}: pelo menos ${min} letras.`)
  if (s.length > max) invalido(`${nome}: até ${max} caracteres.`)
  return s
}

function data(v: unknown, nome: string, obrigatoria: boolean): string | null {
  if (v === null || v === undefined || v === '') return obrigatoria ? invalido(`Informe: ${nome}.`) : null
  const d = new Date(String(v))
  if (Number.isNaN(d.getTime())) invalido(`${nome} inválida.`)
  return d.toISOString()
}

function numero(v: unknown, nome: string, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n < min || n > max) invalido(`${nome} inválida.`)
  return n
}

function montar(body: Record<string, unknown>) {
  const placeId = body.place_id ? String(body.place_id) : null
  if (placeId && !UUID_GUIA_RE.test(placeId)) invalido('Local público inválido.')
  const starts = data(body.starts_at, 'Início', true)!
  const ends = data(body.ends_at, 'Fim', false)
  if (ends && Date.parse(ends) <= Date.parse(starts)) invalido('O fim deve ser depois do início.')
  const city = txt(body.city, 'Cidade', 80)
  if (!placeId && city.length < 2) invalido('Informe a cidade (ou escolha um local público).')
  const uf = (txt(body.state, 'UF', 2) || 'SP').toUpperCase()
  if (!/^[A-Z]{2}$/.test(uf)) invalido('UF inválida.')
  const cep = String(body.zip ?? '').replace(/\D/g, '')
  if (cep && cep.length !== 8) invalido('O CEP tem 8 números.')
  const lat = numero(body.latitude, 'Latitude', -90, 90)
  const lon = numero(body.longitude, 'Longitude', -180, 180)
  if ((lat === null) !== (lon === null)) invalido('Informe latitude e longitude juntas (ou nenhuma).')
  const banner = body.banner_key ? String(body.banner_key) : null
  if (banner && (!CHAVE_EVENTO_RE.test(banner) || banner.includes('..'))) invalido('Banner inválido. Envie a imagem de novo.')
  let link = txt(body.link_url, 'Link', 500)
  if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`
  if (link && !/^https?:\/\/[^\s<>"]+\.[^\s<>"]+$/i.test(link)) invalido('Link inválido. Ex.: https://www.salto.sp.gov.br/agenda')
  if (typeof body.is_published !== 'boolean') invalido('Publicação: valor inválido.')
  return {
    title: txt(body.title, 'Nome do evento', 120, 3),
    description: txt(body.description, 'Descrição', 3000),
    starts_at: starts,
    ends_at: ends,
    at_store: false,
    place_id: placeId,
    venue_name: txt(body.venue_name, 'Nome do local', 120),
    address: txt(body.address, 'Endereço', 200),
    district: txt(body.district, 'Bairro', 80),
    city,
    state: uf,
    zip: cep,
    latitude: lat,
    longitude: lon,
    banner_key: banner,
    link_url: link,
    is_published: body.is_published as boolean,
  }
}

export default defineEventHandler(async (event) => {
  const userId = await requireSuperAdmin(event)
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const id = body.id ? String(body.id) : ''
  if (id && !UUID_GUIA_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'id inválido' })

  let campos: ReturnType<typeof montar>
  try {
    campos = montar(body)
  } catch (e) {
    if (e instanceof Invalido) return { success: false, error: e.message }
    throw e
  }

  const db = guiaDb()
  if (!id) {
    const { data: criado, error } = await db
      .from('public_events')
      .insert({ ...campos, organization_id: null, origin: 'admin', created_by: userId })
      .select(COLUNAS_EVENTO_ADMIN)
      .single()
    if (error) return falhaGuia(error, 'eventos:criar', (error as any)?.code === 'P0001' ? (error as any).message : 'Não foi possível criar o evento.')
    return { success: true, data: { evento: eventoParaTela(criado) } }
  }

  const { data: atual, error: erroAtual } = await db.from('public_events').select('id, organization_id').eq('id', id).maybeSingle()
  if (erroAtual) return falhaGuia(erroAtual, 'eventos:conferir', 'Não foi possível conferir o evento.')
  if (!atual) return { success: false, error: 'Evento não encontrado.' }
  if ((atual as any).organization_id) return { success: false, error: 'Evento de loja: quem edita é o lojista. Aqui dá para ocultar.' }

  const { data: salvo, error } = await db
    .from('public_events')
    .update(campos)
    .eq('id', id)
    .select(COLUNAS_EVENTO_ADMIN)
    .maybeSingle()
  if (error) return falhaGuia(error, 'eventos:salvar', (error as any)?.code === 'P0001' ? (error as any).message : 'Não foi possível salvar o evento.')
  if (!salvo) return { success: false, error: 'Evento não encontrado.' }
  return { success: true, data: { evento: eventoParaTela(salvo) } }
})
