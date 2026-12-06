import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, CHAVE_BANNER_RE } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/banners
 * body: { banners: [{ key, mobile_key?, title?, subtitle?, link? }] }
 *
 * Grava a lista inteira de banners do topo do guia (guia.marketplace_settings.banners),
 * na ordem recebida. Até 8. Imagens (enviadas antes por /api/admin/guia/upload):
 * - key: computador (1920 x 640), obrigatória, em guia/site/banners/;
 * - mobile_key: celular (1080 x 810), opcional, na mesma pasta.
 * Destino (link): vazio, /marketplace/anuncio/<id>, /marketplace/loja/<endereço>,
 * outra página do guia começando com / ou um endereço https://.
 * Trocar ou tirar um banner não apaga a imagem do armazenamento.
 */
const MAX_BANNERS = 8

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<{ banners?: unknown }>(event)
  if (!Array.isArray(body?.banners)) throw createError({ statusCode: 400, statusMessage: 'banners deve ser uma lista' })
  if (body.banners.length > MAX_BANNERS) return { success: false, error: `O guia aceita até ${MAX_BANNERS} banners.` }

  const banners: Array<Record<string, string>> = []
  for (const [i, bruto] of body.banners.entries()) {
    const b = (bruto ?? {}) as Record<string, unknown>
    const n = i + 1
    const key = String(b.key ?? '')
    if (!CHAVE_BANNER_RE.test(key)) return { success: false, error: `Banner ${n}: imagem do computador inválida.` }
    const mobileKey = b.mobile_key ? String(b.mobile_key) : ''
    if (mobileKey && !CHAVE_BANNER_RE.test(mobileKey)) return { success: false, error: `Banner ${n}: imagem do celular inválida.` }
    const title = typeof b.title === 'string' ? b.title.trim() : ''
    const subtitle = typeof b.subtitle === 'string' ? b.subtitle.trim() : ''
    const link = typeof b.link === 'string' ? b.link.trim() : ''
    if (title.length > 80) return { success: false, error: `Banner ${n}: título com mais de 80 caracteres.` }
    if (subtitle.length > 160) return { success: false, error: `Banner ${n}: subtítulo com mais de 160 caracteres.` }
    if (link && (link.length > 500 || !/^(\/|https?:\/\/)/i.test(link) || /\s/.test(link))) {
      return { success: false, error: `Banner ${n}: o link precisa começar com / (página do guia) ou https://.` }
    }
    // Mesmo formato do app do guia: só grava o que foi preenchido
    const salvo: Record<string, string> = { key }
    if (mobileKey) salvo.mobile_key = mobileKey
    if (title) salvo.title = title
    if (subtitle) salvo.subtitle = subtitle
    if (link) salvo.link = link
    banners.push(salvo)
  }

  const { data, error } = await guiaDb()
    .from('marketplace_settings')
    .update({ banners, updated_at: new Date().toISOString() })
    .eq('id', true)
    .select('id')
    .maybeSingle()
  if (error) return falhaGuia(error, 'banners', 'Não foi possível salvar os banners.')
  if (!data) return { success: false, error: 'A configuração do guia não foi encontrada no banco.' }
  return { success: true }
})
