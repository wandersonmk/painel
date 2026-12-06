import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/config
 * body: { name, tagline, whatsapp, meta_pixel_id?, gtm_id?, ga4_id? }
 *
 * Nome do guia, frase do topo e WhatsApp do "Anuncie sua empresa" (vazio
 * esconde o botão). Regras iguais às restrições de guia.marketplace_settings:
 * nome de 1 a 80, frase até 200, WhatsApp só números (10 a 13) ou nulo.
 * Rastreamento (pixels), só quando a chave vem no corpo (sem ela, fica como está);
 * vazio desliga: Meta Pixel só números (6 a 20), GTM no formato GTM-XXXXXXX e
 * GA4 no formato G-XXXXXXXXXX. O guia só carrega os pixels depois do aceite dos cookies.
 * O domínio não é alterado aqui (depende da configuração do app do guia).
 */
const META_RE = /^[0-9]{6,20}$/
const GTM_RE = /^GTM-[A-Z0-9]{4,12}$/
const GA4_RE = /^G-[A-Z0-9]{4,16}$/

const COLUNAS = 'name, tagline, domain, domain_status, whatsapp, meta_pixel_id, gtm_id, ga4_id, updated_at'

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)

  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const tagline = typeof body?.tagline === 'string' ? body.tagline.trim() : ''
  let whatsapp = String(body?.whatsapp ?? '').replace(/\D/g, '')

  if (!name) return { success: false, error: 'Informe o nome do guia.' }
  if (name.length > 80) return { success: false, error: 'O nome do guia tem no máximo 80 caracteres.' }
  if (tagline.length > 200) return { success: false, error: 'A frase tem no máximo 200 caracteres.' }
  if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 13)) {
    return { success: false, error: 'WhatsApp inválido: informe o DDD e o número.' }
  }

  const mudancas: Record<string, string | null> = { name, tagline, whatsapp: whatsapp || null }

  // Rastreamento (pixels)
  const tem = (k: string) => !!body && Object.prototype.hasOwnProperty.call(body, k)
  if (tem('meta_pixel_id')) {
    const v = String(body.meta_pixel_id ?? '').replace(/\s/g, '')
    if (v && !META_RE.test(v)) return { success: false, error: 'Meta Pixel inválido: use só os números do ID do pixel.' }
    mudancas.meta_pixel_id = v || null
  }
  if (tem('gtm_id')) {
    const v = String(body.gtm_id ?? '').trim().toUpperCase()
    if (v && !GTM_RE.test(v)) return { success: false, error: 'ID do Google Tag Manager inválido: use o formato GTM-XXXXXXX.' }
    mudancas.gtm_id = v || null
  }
  if (tem('ga4_id')) {
    const v = String(body.ga4_id ?? '').trim().toUpperCase()
    if (v && !GA4_RE.test(v)) return { success: false, error: 'ID do Google Analytics 4 inválido: use o formato G-XXXXXXXXXX.' }
    mudancas.ga4_id = v || null
  }

  const { data, error } = await guiaDb()
    .from('marketplace_settings')
    .update({ ...mudancas, updated_at: new Date().toISOString() })
    .eq('id', true)
    .select(COLUNAS)
    .maybeSingle()
  if (error) return falhaGuia(error, 'config:salvar', 'Não foi possível salvar a configuração do guia.')
  if (!data) return { success: false, error: 'A configuração do guia não foi encontrada no banco.' }
  return { success: true, data: { config: data } }
})
