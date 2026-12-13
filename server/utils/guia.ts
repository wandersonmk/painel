import { randomUUID } from 'node:crypto'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getServiceClient } from '~~/server/utils/requireSuperAdmin'

/**
 * Guia comercial (05/12/2026). O app do guia usa o mesmo banco da Agzap, com as
 * tabelas no schema `guia` e as funções internas em `guia_private` (não exposto).
 * Contrato do banco: docs/guia-no-banco-agzap.md, no repo do guia (wsfilms).
 *
 * A administração do guia mora aqui no painel: tudo passa por rotas de servidor
 * com a service_role (que ignora o RLS), sempre com .schema('guia').
 *
 * O painel NÃO depende da parte B do guia (campo calculado `enabled`, coluna
 * `search_text`, gatilhos): "liberada" é lido em public.empresas e as buscas
 * são feitas aqui no servidor.
 */
export function guiaDb() {
  return getServiceClient().schema('guia')
}

type ErroBanco = { code?: string; message?: string } | null | undefined

/**
 * Banco ainda sem o passo de configuração do guia. Devolve o aviso para a tela
 * ou null quando o erro é outro.
 */
export function avisoConfiguracaoGuia(error: unknown): string | null {
  const e = error as ErroBanco
  if (!e) return null
  const msg = String(e.message ?? '')
  if (e.code === 'PGRST106' || /invalid schema:?\s*guia/i.test(msg)) {
    return 'O schema "guia" ainda não está exposto na API do Supabase. Em Project Settings › Data API › Exposed schemas, acrescente "guia" (não o guia_private) e salve.'
  }
  if (e.code === '42501' && /schema\s+"?guia"?/i.test(msg)) {
    return 'Falta colar a parte B do guia no SQL Editor do Supabase (arquivo guia-agzap-colar-no-sql-editor.sql). É ela que libera o uso do schema "guia" pelo servidor.'
  }
  if (e.code === 'PGRST205') {
    return 'A API do Supabase ainda não enxerga as tabelas do guia. Confira se o schema "guia" está exposto em Data API › Exposed schemas.'
  }
  return null
}

/**
 * Resposta de erro das rotas do guia: o aviso de configuração vai como está
 * (com `configuracao: true`); qualquer outro erro vira a mensagem genérica e o
 * detalhe fica só no log.
 */
export function falhaGuia(error: unknown, contexto: string, mensagem: string) {
  console.error(`[api:admin/guia/${contexto}]`, error)
  const aviso = avisoConfiguracaoGuia(error)
  if (aviso) return { success: false as const, error: aviso, configuracao: true as const }
  return { success: false as const, error: mensagem }
}

export type ResultadoLojaGuia = 'criada' | 'existente' | 'falhou'

/**
 * Cria a loja da empresa no guia, se ainda não existe (ao ligar o guia no painel).
 * Vai só o id: o gatilho guia_private.marketplace_store_defaults copia nome, WhatsApp,
 * cidade e endereço da empresa e gera o endereço da página. Sem tipo de negócio, a
 * loja fica fora do site até a empresa escolher no primeiro acesso ao guia.
 * Nunca derruba quem chamou: falha volta como 'falhou', com o aviso para a tela.
 */
export async function garantirLojaGuia(empresaId: string): Promise<{ loja: ResultadoLojaGuia; aviso: string | null }> {
  const db = guiaDb()
  const falha = (error: unknown) => {
    console.error('[guia] criar loja da empresa', empresaId, error)
    return {
      loja: 'falhou' as const,
      aviso: avisoConfiguracaoGuia(error) ?? 'O guia foi ligado, mas a loja não foi criada agora. A empresa cria a loja no primeiro acesso ao guia.',
    }
  }
  const { data: existe, error: erroLer } = await db.from('marketplace_stores').select('organization_id').eq('organization_id', empresaId).maybeSingle()
  if (erroLer) return falha(erroLer)
  if (existe) return { loja: 'existente', aviso: null }

  const { error } = await db.from('marketplace_stores').insert({ organization_id: empresaId, slug: '', name: '' })
  if (error) {
    // Criada ao mesmo tempo por outro caminho (primeiro acesso no guia)
    if ((error as ErroBanco)?.code === '23505') {
      const { data: criada } = await db.from('marketplace_stores').select('organization_id').eq('organization_id', empresaId).maybeSingle()
      if (criada) return { loja: 'existente', aviso: null }
    }
    return falha(error)
  }
  return { loja: 'criada', aviso: null }
}

/** Divide uma lista em lotes (filtros .in() com muitos ids estouram o tamanho da URL) */
export function emLotesGuia<T>(lista: T[], tamanho = 150): T[][] {
  const out: T[][] = []
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho))
  return out
}

/**
 * Lê todas as linhas de uma consulta, de 1000 em 1000 (o PostgREST devolve no
 * máximo 1000 por pedido). `montar` recebe o intervalo e devolve a consulta.
 */
export async function lerTodasGuia<T>(
  montar: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  teto = 20_000,
): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = []
  for (let de = 0; de < teto; de += 1000) {
    const { data, error } = await montar(de, de + 999)
    if (error) return { data: out, error }
    const lote = data ?? []
    out.push(...lote)
    if (lote.length < 1000) break
  }
  return { data: out, error: null }
}

/** Destaque valendo agora: is_featured e (sem prazo ou prazo no futuro) */
export function destaqueVigente(row: { is_featured?: boolean | null; featured_until?: string | null } | null | undefined): boolean {
  if (!row?.is_featured) return false
  return !row.featured_until || new Date(row.featured_until).getTime() > Date.now()
}

// ───────── R2 (bucket da Agzap, mesmas variáveis R2_* do resto do painel) ─────────

/** Endereço público de um arquivo do bucket (R2_PUBLIC_URL). null sem chave ou sem a variável. */
export function urlPublicaGuia(key: string | null | undefined): string | null {
  const base = (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '')
  if (!key || !base) return null
  return `${base}/${key.split('/').map(encodeURIComponent).join('/')}`
}

export function configR2Guia() {
  const accountId = process.env.R2_ACCOUNT_ID || ''
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || ''
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || ''
  const bucket = process.env.R2_BUCKET_NAME || ''
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null
  return {
    bucket,
    client: new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    }),
  }
}

export type TipoImagemGuia = { ext: 'jpg' | 'png' | 'webp'; contentType: string }

/** Tipo real da imagem pelos primeiros bytes (não pelo que o navegador diz) */
export function detectarImagemGuia(b: Buffer): TipoImagemGuia | null {
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return { ext: 'jpg', contentType: 'image/jpeg' }
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return { ext: 'png', contentType: 'image/png' }
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', contentType: 'image/webp' }
  return null
}

/** Trecho legível para nome de arquivo: minúsculas, sem acento, hífens */
export function slugArquivo(valor: string, max = 50): string {
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

/** Nome no bucket: <uuid>-<nome-limpo>.<ext do tipo real> */
export function nomeArquivoGuia(original: string, ext: string): string {
  const semExt = original.replace(/\.[^.]*$/, '')
  const base = slugArquivo(semExt) || 'imagem'
  return `${randomUUID()}-${base}.${ext}`
}

export async function enviarArquivoGuia(key: string, corpo: Buffer, contentType: string) {
  const r2 = configR2Guia()
  if (!r2) {
    console.error('[api:admin/guia/upload] variaveis R2_* faltando no ambiente')
    throw createError({ statusCode: 503, statusMessage: 'O armazenamento de arquivos não está configurado.' })
  }
  await r2.client.send(new PutObjectCommand({
    Bucket: r2.bucket,
    Key: key,
    Body: corpo,
    ContentType: contentType,
    CacheControl: 'public, max-age=31536000, immutable',
  }))
}

// ───────── Formatos aceitos pelo banco (iguais às restrições do schema guia) ─────────

export const UUID_GUIA_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const CHAVE_BANNER_RE = /^guia\/site\/banners\/[A-Za-z0-9_./-]+$/
export const CHAVE_CATEGORIA_RE = /^guia\/site\/categorias\/[A-Za-z0-9_./-]+$/
export const chaveDoLocalRe = (localId: string) => new RegExp(`^guia/site/locais/${localId}/[A-Za-z0-9_./-]+$`)

/** Texto do corpo da requisição: string aparada (ou '' quando não veio texto) */
export function textoGuia(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

// ───────── Assinatura do guia (guia.assinaturas, 05/12/2026) ─────────
// Separada da assinatura do app Agzap (public.empresas.subscription_*): nada aqui
// lê ou grava aquelas colunas. Mesma regra da Agzap (status.get.ts do app Agzap e
// guia_private.assinatura_em_dia no banco): vence hoje = no ar; venceu ontem =
// ainda no ar (1 dia de folga); a partir do 2º dia depois, fora do ar.

export interface AssinaturaGuiaDb {
  organization_id: string
  status: 'trial' | 'active' | 'canceled' | 'expired'
  plano: string
  periodo: string | null
  renova_em: string | null
  teste_ate: string | null
  stripe_subscription_id: string | null
  cancela_no_fim: boolean
}

export const COLUNAS_ASSINATURA_GUIA = 'organization_id, status, plano, periodo, renova_em, teste_ate, stripe_subscription_id, cancela_no_fim'

const DIA_MS_GUIA = 86_400_000
const BR_OFFSET_MS_GUIA = 3 * 3_600_000
/** Dia de calendário em Brasília (UTC-3; sem horário de verão desde 2019), como número */
const diaBrasiliaGuia = (t: number) => Math.floor((t - BR_OFFSET_MS_GUIA) / DIA_MS_GUIA)

/** Assinatura em dia (sem linha = fora do ar, como o status 'trial' da Agzap) */
export function assinaturaGuiaEmDia(a: Pick<AssinaturaGuiaDb, 'status' | 'renova_em' | 'teste_ate'> | null | undefined, agora = Date.now()): boolean {
  if (!a) return false
  const hoje = diaBrasiliaGuia(agora)
  const dias = (iso: string) => diaBrasiliaGuia(new Date(iso).getTime()) - hoje
  if (a.status === 'active') {
    if (a.renova_em) return dias(a.renova_em) >= -1
    if (a.teste_ate) return dias(a.teste_ate) >= -1
    return true
  }
  if (a.status === 'canceled' || a.status === 'expired') return !!a.renova_em && dias(a.renova_em) >= -1
  return false
}

// ───────── Anúncios da loja pelo painel (13/12/2026) ─────────
// O painel vê, cria, edita, remove e modera os anúncios de qualquer loja
// (guia.catalog_items) com a chave de serviço. Moderação (guia_37): "analise" ou
// "banido" tira o anúncio do guia na hora (is_published = false) e trava a loja;
// cada ação fica registrada em guia.moderacoes.

export const COLUNAS_ANUNCIO_GUIA = [
  'id', 'organization_id', 'kind', 'title', 'description', 'price', 'price_type', 'category',
  'flavor', 'size', 'duration_minutes', 'brand', 'model', 'version', 'body_type', 'year_manufacture',
  'year_model', 'mileage', 'fuel', 'transmission', 'color', 'doors', 'plate_end', 'is_published',
  'is_available', 'is_featured', 'featured_until', 'cover_key', 'photo_count', 'video_count',
  'pausado_pelo_limite_em', 'created_at', 'updated_at', 'moderacao_status', 'moderacao_motivo',
  'moderacao_mensagem', 'moderado_em', 'moderado_por', 'moderacao_publicado_antes',
].join(', ')

/** Motivos de moderação (os mesmos códigos que a tela da loja, no guia, traduz) */
export const MOTIVOS_MODERACAO_GUIA = ['produto_proibido', 'enganoso', 'improprio', 'outro'] as const
export type MotivoModeracaoGuia = (typeof MOTIVOS_MODERACAO_GUIA)[number]

export interface FotoAnuncioGuia { id: string; key: string; url: string | null; position: number }

/** Anúncio do banco → tela (capa com o endereço público e as fotos, quando vierem) */
export function anuncioParaTela(row: Record<string, any>, fotos: FotoAnuncioGuia[] = []) {
  const { cover_key, ...resto } = row
  return { ...resto, capa_url: urlPublicaGuia(cover_key), fotos }
}

/** Fotos de uma lista de anúncios, agrupadas por anúncio e em ordem (a primeira é a capa) */
export async function fotosDosAnunciosGuia(ids: string[]): Promise<{ porAnuncio: Map<string, FotoAnuncioGuia[]>; error: unknown }> {
  const porAnuncio = new Map<string, FotoAnuncioGuia[]>()
  for (const lote of emLotesGuia(ids)) {
    const { data, error } = await guiaDb()
      .from('catalog_item_media')
      .select('id, item_id, storage_key, position, created_at')
      .in('item_id', lote)
      .eq('kind', 'photo')
      .order('position')
      .order('created_at')
      .limit(5000)
    if (error) return { porAnuncio, error }
    for (const m of (data ?? []) as Array<{ id: string; item_id: string; storage_key: string; position: number }>) {
      const lista = porAnuncio.get(m.item_id) ?? []
      lista.push({ id: m.id, key: m.storage_key, url: urlPublicaGuia(m.storage_key), position: m.position })
      porAnuncio.set(m.item_id, lista)
    }
  }
  return { porAnuncio, error: null }
}

/**
 * Erro do banco ao gravar um anúncio. As travas do guia (P0001, 42501) já vêm com a
 * frase para a tela; violação de regra da tabela vira uma frase genérica.
 */
export function falhaAnuncioGuia(error: unknown, contexto: string, mensagem: string) {
  const e = error as ErroBanco
  if (e?.code === 'P0001' || e?.code === '42501') {
    console.error(`[api:admin/guia/${contexto}]`, error)
    const msg = String(e.message ?? '').trim()
    if (msg && !/permission denied/i.test(msg)) return { success: false as const, error: msg }
  }
  if (e?.code === '23514') {
    console.error(`[api:admin/guia/${contexto}]`, error)
    return { success: false as const, error: 'Algum campo está fora do formato aceito. Confira os valores e tente de novo.' }
  }
  return falhaGuia(error, contexto, mensagem)
}
