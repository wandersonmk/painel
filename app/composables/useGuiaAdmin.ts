/**
 * Guia comercial (05/12/2026): tipos, chamadas às rotas /api/admin/guia/*,
 * regras do destaque pago e preparo/envio das imagens do guia.
 * O guia é outro app, no mesmo banco da Agzap (schema `guia`); a administração
 * dele mora no painel, na página /guia.
 */

// ───────── Tipos (o que as rotas devolvem) ─────────

export interface EstadoDestaqueGuia {
  is_featured: boolean
  /** Fim do destaque; null = sem prazo */
  featured_until: string | null
  /** Quando o destaque foi ligado */
  featured_at: string | null
}

export interface LojaGuia extends EstadoDestaqueGuia {
  organization_id: string
  /** false = empresa com o guia liberado que ainda não tem loja criada */
  tem_loja: boolean
  empresa_nome: string | null
  empresa_ativa: boolean | null
  origem_cadastro: string | null
  /** public.empresas.app_agzap_habilitado: false = conta só do guia (sem o app Agzap) */
  app_agzap: boolean
  /** public.empresas.guia_habilitado */
  guia_habilitado: boolean
  loja_nome: string | null
  slug: string | null
  logo_url: string | null
  cidade: string
  estado: string
  segmento_id: string | null
  segmento: string | null
  anuncios: number
  anuncios_publicados: number
  /** Anúncios em análise pela equipe (fora do guia) */
  anuncios_analise: number
  /** Anúncios banidos agora (fora do guia) */
  anuncios_banidos: number
  /** Banimentos que a loja já teve (inclui os retirados depois) */
  banimentos: number
  max_anuncios: number | null
  /** Loja criada, empresa liberada e ativa, tipo de negócio escolhido e assinatura em dia */
  no_ar: boolean
  /** guia.assinaturas (separada da assinatura do app Agzap); null = sem assinatura */
  assinatura: AssinaturaGuia | null
  assinatura_em_dia: boolean
  criada_em: string | null
}

/** Assinatura do Agzap Guia (guia.assinaturas) */
export interface AssinaturaGuia {
  status: 'trial' | 'active' | 'canceled' | 'expired'
  plano: string
  periodo: string | null
  renova_em: string | null
  teste_ate: string | null
  stripe_subscription_id: string | null
  cancela_no_fim: boolean
}

// ───────── Anúncios da loja e moderação (13/12/2026) ─────────

export type MotivoModeracaoGuia = 'produto_proibido' | 'enganoso' | 'improprio' | 'outro'

/** Motivos de moderação: o código vai para o banco; a tela da loja, no guia, mostra o mesmo texto */
export const MOTIVOS_MODERACAO_GUIA: Record<MotivoModeracaoGuia, { rotulo: string; dica: string }> = {
  produto_proibido: { rotulo: 'Produto proibido', dica: 'Armas, munição, drogas, remédios controlados, animais silvestres.' },
  enganoso: { rotulo: 'Conteúdo enganoso', dica: 'Preço falso, produto que não existe, golpe.' },
  improprio: { rotulo: 'Conteúdo impróprio', dica: 'Nudez, violência, ódio ou ofensa.' },
  outro: { rotulo: 'Outro', dica: 'Explique na mensagem para a loja.' },
}
export const rotuloMotivoModeracao = (m: string | null | undefined) => (m && m in MOTIVOS_MODERACAO_GUIA ? MOTIVOS_MODERACAO_GUIA[m as MotivoModeracaoGuia].rotulo : 'Sem motivo')

/** Lojas com essa quantidade de banimentos (ou mais) recebem o aviso de suspensão no painel */
export const BANIMENTOS_PARA_SUSPENDER = 2

export interface FotoAnuncioGuia { id: string; key: string; url: string | null; position: number }

/** Anúncio de uma loja, como o painel vê (guia.catalog_items) */
export interface AnuncioAdminGuia {
  id: string
  organization_id: string
  kind: 'product' | 'service' | 'vehicle'
  title: string
  description: string
  price: number | null
  price_type: 'fixed' | 'from' | 'on_request'
  category: string
  flavor: string
  size: string
  duration_minutes: number | null
  brand: string | null
  model: string | null
  version: string
  body_type: string
  year_manufacture: number | null
  year_model: number | null
  mileage: number | null
  fuel: string | null
  transmission: string | null
  color: string
  doors: number | null
  plate_end: number | null
  is_published: boolean
  is_available: boolean
  is_featured: boolean
  featured_until: string | null
  photo_count: number
  video_count: number
  pausado_pelo_limite_em: string | null
  created_at: string
  updated_at: string
  moderacao_status: 'analise' | 'banido' | null
  moderacao_motivo: MotivoModeracaoGuia | null
  moderacao_mensagem: string | null
  moderado_em: string | null
  moderado_por: string | null
  moderacao_publicado_antes: boolean | null
  capa_url: string | null
  fotos: FotoAnuncioGuia[]
}

export interface ModeracaoGuia {
  id: string
  item_id: string | null
  item_titulo: string
  acao: 'analise' | 'banido' | 'liberado' | 'desbanido'
  motivo: MotivoModeracaoGuia | null
  mensagem: string | null
  feito_por: string | null
  created_at: string
}

/** GET /api/admin/guia/lojas/detalhe */
export interface DetalheLojaGuia {
  loja: {
    organization_id: string
    slug: string
    name: string
    description: string
    whatsapp: string | null
    instagram: string
    city: string
    state: string
    address: string
    district: string
    business_type: string | null
    max_items: number
    max_photos_per_item: number
    is_featured: boolean
    featured_until: string | null
    featured_at: string | null
    created_at: string
    logo_url: string | null
    segmento: { id: string; label: string; catalog_kind: 'product' | 'service' | 'vehicle'; item_label: string; item_label_plural: string; product_fields: string[] } | null
  } | null
  empresa: {
    id: string
    nome: string | null
    email: string | null
    whatsapp: string | null
    criada_em: string | null
    origem_cadastro: string | null
    app_agzap: boolean
    ativa: boolean
    guia_habilitado: boolean
  } | null
  anuncios: AnuncioAdminGuia[]
  moderacoes: ModeracaoGuia[]
  banimentos: number
}

export type SituacaoAnuncioGuia = 'publicado' | 'pausado' | 'analise' | 'banido'

export function situacaoAnuncioGuia(a: Pick<AnuncioAdminGuia, 'is_published' | 'moderacao_status'>): SituacaoAnuncioGuia {
  if (a.moderacao_status === 'banido') return 'banido'
  if (a.moderacao_status === 'analise') return 'analise'
  return a.is_published ? 'publicado' : 'pausado'
}

const fmtReal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Preço do anúncio como o guia mostra: "R$ 189,90", "a partir de R$ 40,00" ou "Sob consulta" */
export function precoAnuncioGuia(a: Pick<AnuncioAdminGuia, 'price' | 'price_type'>): string {
  if (a.price_type === 'on_request' || a.price == null) return 'Sob consulta'
  const v = fmtReal.format(Number(a.price))
  return a.price_type === 'from' ? `a partir de ${v}` : v
}

/** Nome do anúncio (veículo: marca, modelo e versão) */
export function nomeAnuncioGuia(a: Pick<AnuncioAdminGuia, 'title' | 'kind' | 'brand' | 'model' | 'version'>): string {
  if (a.title) return a.title
  return [a.brand, a.model, a.version].filter(Boolean).join(' ') || 'Anúncio sem nome'
}

/** Telefone/WhatsApp brasileiro para leitura: (15) 99999-0000 */
export function fmtTelefoneGuia(v: string | null | undefined): string {
  if (!v) return ''
  const m = mascaraWhatsapp(v)
  return m || String(v)
}

/** Data e hora curtas (Brasília): 12/12/2026 às 18:40 */
const fmtDataHoraCurta = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export function fmtDataHoraGuia(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return fmtDataHoraCurta.format(d).replace(', ', ' às ')
}

/** Anúncio ou loja numa linha (destaques, busca e destino dos banners) */
export interface AlvoGuia extends EstadoDestaqueGuia {
  tipo: 'anuncio' | 'loja'
  id: string
  organization_id: string
  titulo: string
  tipo_catalogo: string | null
  loja_nome: string | null
  empresa_nome: string | null
  cidade: string
  imagem_url: string | null
  slug: string | null
  no_ar: boolean
}

export interface CategoriaGuia {
  id: string
  label: string
  catalog_kind: 'vehicle' | 'product' | 'service'
  add_label: string
  section_label: string
  item_label: string
  item_label_plural: string
  icon: string
  product_fields: string[]
  sort: number
  active: boolean
  group_label: string
  image_key: string | null
  imagem_url: string | null
  lojas: number
}

export interface BannerGuia {
  key: string
  mobile_key: string | null
  title: string
  subtitle: string
  link: string
  url: string | null
  mobile_url: string | null
  /** Anúncio ou loja do link (quando encontrado) */
  destino: AlvoGuia | null
}

export interface ConfigGuia {
  name: string
  tagline: string
  domain: string | null
  domain_status: string
  whatsapp: string | null
  updated_at: string
}

export interface FotoGuia { key: string; url: string | null }

export interface LocalGuia {
  id: string
  name: string
  kind: string
  description: string
  city: string
  state: string
  district: string
  address: string
  zip: string
  latitude: number | null
  longitude: number | null
  hours: string
  is_free: boolean
  price_info: string
  starts_at: string | null
  ends_at: string | null
  website: string
  instagram: string
  phone: string
  cover_key: string | null
  photo_keys: string[]
  is_published: boolean
  sort: number
  created_at: string
  updated_at: string
  capa_url: string | null
  fotos: FotoGuia[]
  /** guia_15: quem cadastrou (admin, curadoria, api, parceiro), fonte das informações e "O que tem lá" */
  origin?: string
  source_name?: string
  source_url?: string
  attractions?: string[]
  photo_credits?: Array<{ key: string; author: string; license: string; license_url?: string; source_url?: string }>
}

/** Evento do guia (guia.public_events, guia_15): da loja (organization_id) ou oficial (nulo) */
export interface EventoGuia {
  id: string
  organization_id: string | null
  place_id: string | null
  /** loja | admin | api | parceiro */
  origin: string
  title: string
  description: string
  starts_at: string
  ends_at: string
  at_store: boolean
  venue_name: string
  address: string
  district: string
  city: string
  state: string
  zip: string
  latitude: number | null
  longitude: number | null
  banner_key: string | null
  banner_url: string | null
  link_url: string
  is_published: boolean
  is_hidden: boolean
  hidden_reason: string
  hidden_at: string | null
  is_test: boolean
  created_at: string
  updated_at: string
  store: { organization_id: string; name: string; slug: string; city: string } | null
}

// ───────── Chamadas ─────────

/** Erro das rotas do guia. `configuracao` = falta um passo no banco (schema exposto / parte B). */
export class ErroGuia extends Error {
  configuracao: boolean
  constructor(mensagem: string, configuracao = false) {
    super(mensagem)
    this.name = 'ErroGuia'
    this.configuracao = configuracao
  }
}

interface RespostaGuia<T> { success: boolean; data?: T; error?: string; configuracao?: boolean }

export async function guiaApi<T = unknown>(
  url: string,
  opcoes: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; query?: Record<string, unknown> } = {},
): Promise<T> {
  let resp: RespostaGuia<T>
  try {
    resp = await $fetch<RespostaGuia<T>>(url, {
      method: opcoes.method ?? 'GET',
      body: opcoes.body,
      query: opcoes.query,
      headers: await useAdminAuthHeaders(),
    })
  } catch (e: any) {
    throw new ErroGuia(e?.data?.message || e?.data?.statusMessage || e?.message || 'Não foi possível falar com o servidor.')
  }
  if (!resp?.success) throw new ErroGuia(resp?.error || 'Não foi possível concluir.', resp?.configuracao === true)
  return resp.data as T
}

/** Mensagem de um erro qualquer */
export function mensagemGuia(e: unknown, padrao = 'Não foi possível concluir.'): string {
  return (e as Error)?.message || padrao
}

// ───────── Destaque pago ─────────

export const PRAZOS_DESTAQUE = [7, 15, 30, 60, 90] as const
export type PresetDestaque = (typeof PRAZOS_DESTAQUE)[number] | 'sem' | 'data'
export interface EscolhaDestaque { preset: PresetDestaque; data: string | null }

/** Vigente: is_featured e (sem prazo ou prazo no futuro) */
export function destaqueVigenteGuia(row: Partial<EstadoDestaqueGuia> | null | undefined): boolean {
  if (!row?.is_featured) return false
  return !row.featured_until || new Date(row.featured_until).getTime() > Date.now()
}

function fimDoDia(d: Date): string {
  const x = new Date(d)
  x.setHours(23, 59, 59, 999)
  return x.toISOString()
}

/** YYYY-MM-DD (data local) */
export function dataIsoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * Prazo escolhido → featured_until. null = sem prazo; undefined = falta a data.
 * Estendendo um destaque que ainda vale, os dias somam a partir do fim atual.
 */
export function fimDoDestaque(escolha: EscolhaDestaque, atual?: Partial<EstadoDestaqueGuia> | null): string | null | undefined {
  if (escolha.preset === 'sem') return null
  if (escolha.preset === 'data') {
    if (!escolha.data || !/^\d{4}-\d{2}-\d{2}$/.test(escolha.data)) return undefined
    const [a, m, d] = escolha.data.split('-').map(Number)
    return fimDoDia(new Date(a!, m! - 1, d!))
  }
  let base = new Date()
  if (atual && destaqueVigenteGuia(atual) && atual.featured_until) base = new Date(atual.featured_until)
  base.setDate(base.getDate() + escolha.preset)
  return fimDoDia(base)
}

/** Dias de calendário de hoje até a data (0 = hoje) */
export function diasAte(iso: string): number {
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  const alvo = new Date(iso)
  alvo.setHours(0, 0, 0, 0)
  return Math.round((alvo.getTime() - hoje.getTime()) / 86_400_000)
}

export interface SituacaoDestaque {
  rotulo: string
  /** classes do selo */
  cls: string
  vencido: boolean
  dias: number | null
}

const SELO = {
  verde: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  amarelo: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400',
  vermelho: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-400',
  neutro: 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300',
}

export function situacaoDestaque(row: Partial<EstadoDestaqueGuia> | null | undefined): SituacaoDestaque {
  if (!row?.is_featured) return { rotulo: 'Sem destaque', cls: SELO.neutro, vencido: false, dias: null }
  if (!row.featured_until) return { rotulo: 'Sem prazo', cls: SELO.neutro, vencido: false, dias: null }
  if (new Date(row.featured_until).getTime() <= Date.now()) return { rotulo: 'Vencido', cls: SELO.vermelho, vencido: true, dias: 0 }
  const dias = Math.max(0, diasAte(row.featured_until))
  const rotulo = dias === 0 ? 'Termina hoje' : dias === 1 ? 'Termina amanhã' : `Termina em ${dias} dias`
  return { rotulo, cls: dias <= 3 ? SELO.amarelo : SELO.verde, vencido: false, dias }
}

// ───────── Assinatura do guia ─────────
// Mesma regra da Agzap (e de guia_private.assinatura_em_dia no banco): vence hoje =
// no ar; venceu ontem = ainda no ar (1 dia de folga); a partir do 2º dia, fora do ar.

const DIA_MS_GUIA = 86_400_000
const BR_OFFSET_MS_GUIA = 3 * 3_600_000
/** Dia de calendário em Brasília (UTC-3; sem horário de verão desde 2019), como número */
const diaBrasiliaGuia = (t: number) => Math.floor((t - BR_OFFSET_MS_GUIA) / DIA_MS_GUIA)

/** Vencimento atual (mesma regra da coluna "Vencimento" da Agzap) */
export function vencimentoAssinaturaGuia(a: Pick<AssinaturaGuia, 'status' | 'renova_em' | 'teste_ate'> | null | undefined): string | null {
  if (!a) return null
  if (a.status === 'active' && a.renova_em) return a.renova_em
  if (a.status === 'trial' && a.teste_ate) return a.teste_ate
  return a.teste_ate || a.renova_em || null
}

export interface SituacaoAssinaturaGuia {
  /** "Faça renovação", "Vence hoje", "Vence amanhã", "N dias", "Sem assinatura"... */
  rotulo: string
  /** classes do texto */
  cls: string
  vencimento: string | null
  dias: number | null
  /** período de teste grátis (trial*) */
  emTeste: boolean
  /** passou da folga: a loja sai do guia */
  foraDoAr: boolean
  /** cobrada pela Stripe (sub_…) */
  stripe: boolean
}

export function situacaoAssinaturaGuia(a: AssinaturaGuia | null | undefined, agora = Date.now()): SituacaoAssinaturaGuia {
  const hoje = diaBrasiliaGuia(agora)
  const diasAte = (iso: string) => diaBrasiliaGuia(new Date(iso).getTime()) - hoje
  let foraDoAr = true
  if (a?.status === 'active') foraDoAr = a.renova_em ? diasAte(a.renova_em) < -1 : a.teste_ate ? diasAte(a.teste_ate) < -1 : false
  else if (a?.status === 'canceled' || a?.status === 'expired') foraDoAr = !a.renova_em || diasAte(a.renova_em) < -1
  const vencimento = vencimentoAssinaturaGuia(a)
  const dias = vencimento ? diasAte(vencimento) : null
  const rotulo = !a ? 'Sem assinatura'
    : dias === null ? (foraDoAr ? 'Faça renovação' : 'Sem vencimento')
    : dias < 0 ? 'Faça renovação'
    : dias === 0 ? 'Vence hoje'
    : dias === 1 ? 'Vence amanhã'
    : `${dias} dias`
  const cls = !a || foraDoAr || (dias !== null && dias < 0)
    ? 'text-red-600 dark:text-red-400'
    : dias !== null && dias <= 3 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'
  return {
    rotulo,
    cls,
    vencimento,
    dias,
    emTeste: !!a?.periodo?.startsWith('trial'),
    foraDoAr,
    stripe: !!a?.stripe_subscription_id?.startsWith('sub_'),
  }
}

// ───────── Formatação ─────────

const fmtData = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const fmtDataLonga = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
const fmtDiaMes = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })

export function fmtDataGuia(iso: string | null | undefined, estilo: 'curta' | 'longa' | 'diaMes' = 'curta'): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  if (estilo === 'longa') return fmtDataLonga.format(d)
  if (estilo === 'diaMes') return fmtDiaMes.format(d).replace('.', '')
  return fmtData.format(d)
}

export const TIPO_CATALOGO: Record<string, { rotulo: string; plural: string; icone: string }> = {
  product: { rotulo: 'Produto', plural: 'Produtos', icone: 'fa-bag-shopping' },
  service: { rotulo: 'Serviço', plural: 'Serviços', icone: 'fa-screwdriver-wrench' },
  vehicle: { rotulo: 'Veículo', plural: 'Veículos', icone: 'fa-car' },
}

/** Busca sem acento e sem diferença de maiúsculas */
export function normalizarGuia(v: string | null | undefined): string {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

// ───────── Locais públicos ─────────

/** Tipos de local (mesmos códigos e nomes do guia) */
export const TIPOS_LOCAL_GUIA: Record<string, { rotulo: string; icone: string }> = {
  parque: { rotulo: 'Parque', icone: 'fa-tree' },
  praca: { rotulo: 'Praça', icone: 'fa-seedling' },
  evento: { rotulo: 'Evento', icone: 'fa-champagne-glasses' },
  turismo: { rotulo: 'Ponto turístico', icone: 'fa-camera' },
  cultura: { rotulo: 'Cultura', icone: 'fa-masks-theater' },
  esporte: { rotulo: 'Esporte', icone: 'fa-volleyball' },
  natureza: { rotulo: 'Natureza', icone: 'fa-mountain-sun' },
  religioso: { rotulo: 'Religioso', icone: 'fa-church' },
  feira: { rotulo: 'Feira', icone: 'fa-basket-shopping' },
  lazer: { rotulo: 'Lazer', icone: 'fa-umbrella-beach' },
  servico: { rotulo: 'Serviço público', icone: 'fa-landmark' },
  outro: { rotulo: 'Outro', icone: 'fa-location-dot' },
}
/** Ordem dos tipos na escolha (a mesma do guia) */
export const ORDEM_TIPOS_LOCAL = ['turismo', 'parque', 'natureza', 'praca', 'cultura', 'lazer', 'esporte', 'religioso', 'feira', 'evento', 'servico', 'outro']
export const MAX_FOTOS_LOCAL_GUIA = 20

// Datas dos eventos: o guia grava e mostra no horário de Brasília (UTC-3 fixo)
const FUSO_LOCAL = 'America/Sao_Paulo'
const DESLOCAMENTO_LOCAL = '-03:00'
const fmtDiaBrasilia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_LOCAL, year: 'numeric', month: '2-digit', day: '2-digit' })
const fmtHoraBrasilia = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_LOCAL, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fmtDataHoraBrasilia = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_LOCAL, day: '2-digit', month: '2-digit', year: 'numeric' })

/** Instante ISO -> data (AAAA-MM-DD) e hora (HH:MM) em Brasília, para os campos do formulário */
export function partesBrasilia(iso: string | null | undefined): { data: string; hora: string } {
  if (!iso) return { data: '', hora: '' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { data: '', hora: '' }
  const hora = fmtHoraBrasilia.format(d)
  // 00:00 e 23:59 são os valores gravados quando a hora não foi informada
  return { data: fmtDiaBrasilia.format(d), hora: hora === '00:00' || hora === '23:59' ? '' : hora }
}

/** Data e hora de Brasília -> instante ISO. Sem hora: início do dia (ou fim, com fimDoDia) */
export function isoDeBrasilia(data: string, hora: string, fimDoDia = false): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return null
  const h = /^\d{2}:\d{2}$/.test(hora) ? `${hora}:00` : fimDoDia ? '23:59:00' : '00:00:00'
  const d = new Date(`${data}T${h}${DESLOCAMENTO_LOCAL}`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export type SituacaoEventoGuia = 'proximo' | 'acontecendo' | 'encerrado'

/** Evento com data: próximo, acontecendo ou encerrado (encerrado some do guia sozinho). null = sem data */
export function situacaoEventoGuia(l: Pick<LocalGuia, 'starts_at' | 'ends_at'>, agora = Date.now()): SituacaoEventoGuia | null {
  if (!l.starts_at && !l.ends_at) return null
  let fim: number | null = null
  if (l.ends_at) fim = Date.parse(l.ends_at)
  else if (l.starts_at) fim = Date.parse(`${fmtDiaBrasilia.format(new Date(l.starts_at))}T23:59:59${DESLOCAMENTO_LOCAL}`)
  if (fim !== null && agora > fim) return 'encerrado'
  if (l.starts_at && agora < Date.parse(l.starts_at)) return 'proximo'
  return 'acontecendo'
}

/** Data do evento numa linha ("06/12/2026 10:00 a 06/12/2026 18:00") */
export function datasDoEventoGuia(l: Pick<LocalGuia, 'starts_at' | 'ends_at'>): string {
  const parte = (iso: string) => {
    const d = new Date(iso)
    const { hora } = partesBrasilia(iso)
    return `${fmtDataHoraBrasilia.format(d)}${hora ? ` ${hora}` : ''}`
  }
  if (l.starts_at && l.ends_at) return `${parte(l.starts_at)} a ${parte(l.ends_at)}`
  if (l.starts_at) return `A partir de ${parte(l.starts_at)}`
  if (l.ends_at) return `Até ${parte(l.ends_at)}`
  return ''
}

// ───────── Imagens (redução no navegador + envio) ─────────

export const LIMITE_ENVIO_GUIA = 4 * 1024 * 1024
const ALVO_ENVIO = Math.floor(3.6 * 1024 * 1024)
const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp']

function abrirImagem(arquivo: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível abrir esta imagem. Tente outro arquivo.')) }
    img.src = url
  })
}

function paraBlob(canvas: HTMLCanvasElement, tipo: string, qualidade: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, tipo, qualidade))
}

/**
 * Deixa a imagem pronta para o envio: JPG, PNG ou WEBP; maior lado até `ladoMax`
 * e até ~3,6 MB. Imagem que já cabe vai como está. Reduzida vira WEBP (ou JPEG
 * com fundo branco no navegador que não gera WEBP).
 */
export async function prepararImagemGuia(file: File, ladoMax: number): Promise<{ blob: Blob; nome: string }> {
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  const aceito = TIPOS_ACEITOS.includes(file.type) || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)
  if (!aceito) throw new Error('Formato não aceito. Envie JPG, PNG ou WEBP.')

  const img = await abrirImagem(file)
  const w0 = img.naturalWidth
  const h0 = img.naturalHeight
  if (!w0 || !h0) throw new Error('Não foi possível abrir esta imagem. Tente outro arquivo.')
  if (Math.max(w0, h0) <= ladoMax && file.size <= ALVO_ENVIO) return { blob: file, nome: file.name || 'imagem.jpg' }

  const base = (file.name || 'imagem').replace(/\.[^.]+$/, '') || 'imagem'
  let lado = ladoMax
  let qualidade = 0.86
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const escala = Math.min(1, lado / Math.max(w0, h0))
    const w = Math.max(1, Math.round(w0 * escala))
    const h = Math.max(1, Math.round(h0 * escala))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Não foi possível preparar a imagem neste navegador.')
    ctx.drawImage(img, 0, 0, w, h)
    let saida = await paraBlob(canvas, 'image/webp', qualidade)
    let extSaida = 'webp'
    if (!saida || saida.type !== 'image/webp') {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      saida = await paraBlob(canvas, 'image/jpeg', qualidade)
      extSaida = 'jpg'
    }
    if (!saida) throw new Error('Não foi possível preparar a imagem neste navegador.')
    if (saida.size <= ALVO_ENVIO) return { blob: saida, nome: `${base}.${extSaida}` }
    lado = Math.round(lado * 0.85)
    qualidade = Math.max(0.6, qualidade - 0.08)
  }
  throw new Error('A imagem continua grande demais mesmo reduzida. Envie uma imagem menor.')
}

export interface EnvioGuia { key: string; url: string | null; local?: LocalGuia }

/** Sobe a imagem (multipart) com progresso. finalidade: banner, categoria, evento ou local (com localId). */
export async function enviarImagemGuia(
  finalidade: 'banner' | 'categoria' | 'evento' | 'local',
  imagem: { blob: Blob; nome: string },
  opcoes: { localId?: string; aoProgredir?: (pct: number) => void } = {},
): Promise<EnvioGuia> {
  const headers = await useAdminAuthHeaders()
  const form = new FormData()
  form.append('finalidade', finalidade)
  if (opcoes.localId) form.append('localId', opcoes.localId)
  form.append('arquivo', imagem.blob, imagem.nome)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/admin/guia/upload')
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && opcoes.aoProgredir) opcoes.aoProgredir(Math.min(100, Math.round((e.loaded / e.total) * 100)))
    }
    xhr.onload = () => {
      const r = xhr.response as any
      if (xhr.status === 413) return reject(new Error('A imagem é grande demais para enviar. O limite é 4 MB.'))
      if (xhr.status >= 400) return reject(new Error(r?.message || r?.statusMessage || 'Não foi possível enviar a imagem.'))
      if (!r?.success || !r?.data?.key) return reject(new ErroGuia(r?.error || 'Não foi possível enviar a imagem.', r?.configuracao === true))
      resolve(r.data as EnvioGuia)
    }
    xhr.onerror = () => reject(new Error('Falha de conexão ao enviar a imagem. Tente de novo.'))
    xhr.send(form)
  })
}

/** Foto nova num anúncio de uma loja (multipart, com progresso). Devolve as fotos do anúncio na ordem. */
export async function enviarFotoAnuncioGuia(
  org: string,
  itemId: string,
  imagem: { blob: Blob; nome: string },
  aoProgredir?: (pct: number) => void,
): Promise<{ fotos: FotoAnuncioGuia[]; capa_url: string | null }> {
  const headers = await useAdminAuthHeaders()
  const form = new FormData()
  form.append('org', org)
  form.append('itemId', itemId)
  form.append('arquivo', imagem.blob, imagem.nome)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/admin/guia/anuncios/foto-enviar')
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aoProgredir) aoProgredir(Math.min(100, Math.round((e.loaded / e.total) * 100)))
    }
    xhr.onload = () => {
      const r = xhr.response as any
      if (xhr.status === 413) return reject(new Error('A foto é grande demais para enviar. O limite é 4 MB.'))
      if (xhr.status >= 400) return reject(new Error(r?.message || r?.statusMessage || 'Não foi possível enviar a foto.'))
      if (!r?.success) return reject(new ErroGuia(r?.error || 'Não foi possível enviar a foto.', r?.configuracao === true))
      resolve(r.data)
    }
    xhr.onerror = () => reject(new Error('Falha de conexão ao enviar a foto. Tente de novo.'))
    xhr.send(form)
  })
}

// ───────── Convite e cadastro de empresas no guia ─────────

/** Cidades do guia (as mesmas do cadastro do guia) */
export const CIDADES_GUIA = ['Itu', 'Salto', 'Indaiatuba', 'Sorocaba'] as const

/**
 * Endereço do app do guia (NUXT_PUBLIC_GUIA_URL). Em desenvolvimento, sem a
 * variável, usa http://localhost:3000. Vazio = não configurado (produção).
 */
export function enderecoGuia(): string {
  const base = String(useRuntimeConfig().public.guiaUrl || '').trim().replace(/\/+$/, '')
  if (base) return base
  return import.meta.dev ? 'http://localhost:3000' : ''
}

/** Só os dígitos do WhatsApp, sem o 55 na frente (o guia acrescenta) */
export function whatsappNacional(valor: string): string {
  let d = String(valor || '').replace(/\D/g, '')
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return d.slice(0, 11)
}

/** (11) 99999-0000 enquanto digita */
export function mascaraWhatsapp(valor: string): string {
  const d = whatsappNacional(valor)
  if (d.length <= 2) return d ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

/** CPF ou CNPJ com a máscara, enquanto digita */
export function mascaraDocumento(valor: string): string {
  const d = String(valor || '').replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2')
}

export interface DadosConviteGuia {
  nome?: string
  empresa?: string
  documento?: string
  whatsapp?: string
  email?: string
  cidade?: string
  segmento?: string
}

/**
 * Link de convite: a página de cadastro do guia com ?convite=<base64url de um
 * JSON> (n, e, d, w, m, c, s). O guia lê e deixa o cadastro preenchido; o
 * cadastro do guia é aberto, então o link não dá acesso a nada além disso.
 */
export function linkConviteGuia(base: string, dados: DadosConviteGuia): string {
  const json: Record<string, string> = {}
  const pares: [keyof DadosConviteGuia, string][] = [['nome', 'n'], ['empresa', 'e'], ['documento', 'd'], ['whatsapp', 'w'], ['email', 'm'], ['cidade', 'c'], ['segmento', 's']]
  for (const [campo, chave] of pares) {
    let v = String(dados[campo] ?? '').trim()
    if (campo === 'documento' || campo === 'whatsapp') v = v.replace(/\D/g, '')
    if (campo === 'email') v = v.toLowerCase()
    if (v) json[chave] = v
  }
  const url = `${base}/auth/cadastro`
  if (!Object.keys(json).length) return url
  const bytes = new TextEncoder().encode(JSON.stringify(json))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${url}?convite=${b64}`
}

/** Link do WhatsApp com a mensagem pronta (para o número, quando houver) */
export function linkWhatsappGuia(whatsapp: string, mensagem: string): string {
  const d = whatsappNacional(whatsapp)
  const para = d.length >= 10 ? `55${d}` : ''
  return `https://wa.me/${para}?text=${encodeURIComponent(mensagem)}`
}

/** Copia um texto (com o recurso antigo para navegador sem permissão de área de transferência) */
export async function copiarTextoGuia(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = texto
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}

// ───────── Estilos comuns das abas ─────────

export const guiaUi = {
  card: 'rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm dark:shadow-none',
  colHead: 'text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider',
  rotulo: 'block text-xs font-normal text-slate-500 dark:text-slate-400 mb-1',
  input: 'w-full h-10 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60',
  textarea: 'w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:opacity-60',
  botao: 'inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-md text-sm font-normal border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
  botaoPrimario: 'inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-md text-sm font-normal bg-purple-600 hover:bg-purple-700 text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
  botaoAviso: 'inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-md text-sm font-normal bg-amber-600 hover:bg-amber-700 text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
  botaoPerigo: 'inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-md text-sm font-normal bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
  icone: 'size-8 shrink-0 rounded-md flex items-center justify-center text-slate-400 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
  selo: 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] whitespace-nowrap',
  seloNeutro: 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300',
  seloVerde: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  seloAmarelo: 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400',
  seloVermelho: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-400',
  seloRoxo: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300',
}
