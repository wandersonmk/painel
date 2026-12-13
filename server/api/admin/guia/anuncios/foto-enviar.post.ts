import { DeleteObjectCommand } from '@aws-sdk/client-s3'
import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import {
  guiaDb,
  falhaGuia,
  falhaAnuncioGuia,
  configR2Guia,
  detectarImagemGuia,
  enviarArquivoGuia,
  nomeArquivoGuia,
  slugArquivo,
  fotosDosAnunciosGuia,
  urlPublicaGuia,
  UUID_GUIA_RE,
} from '~~/server/utils/guia'
import { failPublic } from '~~/server/utils/apiError'

/**
 * POST /api/admin/guia/anuncios/foto-enviar (multipart: org, itemId, arquivo)
 *
 * Foto nova num anúncio da loja, pelo painel. Vai para a mesma pasta que o guia usa
 * (guia/empresas/<empresa>/anuncios/<nome>-<8 primeiros do id>/fotos/<arquivo>, que o
 * banco confere) e entra no fim da lista; a primeira foto é a capa. O banco confere o
 * limite de fotos por anúncio da loja. Se o banco recusar, o arquivo é apagado.
 * JPEG, PNG ou WEBP até 4 MB (a tela reduz antes).
 */
const LIMITE_BYTES = 4 * 1024 * 1024

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)

  let partes: Awaited<ReturnType<typeof readMultipartFormData>>
  try {
    partes = await readMultipartFormData(event)
  } catch {
    partes = undefined
  }
  if (!partes?.length) return { success: false, error: 'Envie a foto.' }
  const campo = (nome: string) => partes!.find(p => p.name === nome && !p.filename)?.data?.toString('utf8').trim() ?? ''
  const org = campo('org')
  const itemId = campo('itemId')
  if (!UUID_GUIA_RE.test(org) || !UUID_GUIA_RE.test(itemId)) throw createError({ statusCode: 400, statusMessage: 'Anúncio inválido.' })

  const arquivo = partes.find(p => p.name === 'arquivo' && p.filename)
  if (!arquivo?.data?.length) return { success: false, error: 'Envie a foto.' }
  if (arquivo.data.length > LIMITE_BYTES) return { success: false, error: 'A foto passa de 4 MB. Envie uma imagem menor.' }
  const tipo = detectarImagemGuia(arquivo.data)
  if (!tipo) return { success: false, error: 'Formato não aceito. Envie JPG, PNG ou WEBP.' }
  if (!configR2Guia()) {
    console.error('[api:admin/guia/anuncios:foto-enviar] variaveis R2_* faltando no ambiente')
    return { success: false, error: 'O armazenamento de arquivos não está configurado. Avise o suporte técnico.' }
  }

  const db = guiaDb()
  const { data: item, error: erroItem } = await db.from('catalog_items').select('id, organization_id, title').eq('id', itemId).maybeSingle()
  if (erroItem) return falhaGuia(erroItem, 'anuncios:foto-ler', 'Não foi possível ler o anúncio.')
  if (!item || item.organization_id !== org) return { success: false, error: 'Anúncio não encontrado nesta loja.' }

  const { data: ultimas, error: erroOrdem } = await db
    .from('catalog_item_media')
    .select('position')
    .eq('item_id', itemId)
    .eq('kind', 'photo')
    .order('position', { ascending: false })
    .limit(1)
  if (erroOrdem) return falhaGuia(erroOrdem, 'anuncios:foto-ordem', 'Não foi possível ler as fotos do anúncio.')
  const posicao = ultimas?.length ? Number(ultimas[0]!.position) + 1 : 0

  const pasta = `${slugArquivo(String(item.title ?? ''), 50) || 'anuncio'}-${itemId.slice(0, 8)}`
  const key = `guia/empresas/${org}/anuncios/${pasta}/fotos/${nomeArquivoGuia(arquivo.filename || 'foto', tipo.ext)}`
  try {
    await enviarArquivoGuia(key, arquivo.data, tipo.contentType)
  } catch (e) {
    return failPublic(e, 'admin/guia/anuncios:foto-r2', 'Não foi possível enviar a foto. Tente de novo.')
  }

  const { error: erroSalvar } = await db.from('catalog_item_media').insert({
    item_id: itemId,
    organization_id: org,
    kind: 'photo',
    storage_key: key,
    content_type: tipo.contentType,
    size_bytes: arquivo.data.length,
    position: posicao,
  })
  if (erroSalvar) {
    // A foto não entrou no anúncio: não deixa arquivo solto no bucket
    const r2 = configR2Guia()
    if (r2) await r2.client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: key })).catch(() => {})
    return falhaAnuncioGuia(erroSalvar, 'anuncios:foto-salvar', 'Não foi possível guardar a foto no anúncio.')
  }

  const { porAnuncio } = await fotosDosAnunciosGuia([itemId])
  const fotos = porAnuncio.get(itemId) ?? []
  return { success: true, data: { fotos, capa_url: fotos[0]?.url ?? urlPublicaGuia(key) } }
})
