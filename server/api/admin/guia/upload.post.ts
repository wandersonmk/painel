import { DeleteObjectCommand } from '@aws-sdk/client-s3'
import { requireSuperAdmin } from '~~/server/utils/requireSuperAdmin'
import {
  guiaDb,
  falhaGuia,
  configR2Guia,
  detectarImagemGuia,
  enviarArquivoGuia,
  nomeArquivoGuia,
  urlPublicaGuia,
  UUID_GUIA_RE,
} from '~~/server/utils/guia'
import { MAX_FOTOS_LOCAL, localParaTela } from '~~/server/utils/guiaLocais'
import { failPublic } from '~~/server/utils/apiError'

/**
 * POST /api/admin/guia/upload (multipart: finalidade, localId?, arquivo)
 *
 * Envia uma imagem do guia para o R2 (bucket da Agzap). A pasta sai daqui,
 * nunca do navegador:
 * - banner    → guia/site/banners/<uuid>-<nome>.<ext>   (computador e celular)
 * - categoria → guia/site/categorias/<uuid>-<nome>.<ext>
 * - evento    → guia/site/eventos/<uuid>-<nome>.<ext>     (banner de evento oficial)
 * - local     → guia/site/locais/<id do local>/<uuid>-<nome>.<ext>
 *
 * Aceita JPEG, PNG e WEBP até 4 MB (o corpo na Vercel vai até 4,5 MB; a tela
 * reduz a imagem antes). O tipo é conferido pelos primeiros bytes.
 *
 * Banner e categoria: só sobe e devolve a chave; quem grava no banco é a tela
 * (salvar o banner ou a categoria). Local: a foto entra direto na lista do local
 * (photo_keys; a primeira é a capa) e, se o banco recusar, o arquivo é apagado.
 * Trocar uma imagem não apaga a anterior do armazenamento.
 */
const LIMITE_BYTES = 4 * 1024 * 1024
const PASTAS = {
  banner: 'guia/site/banners',
  categoria: 'guia/site/categorias',
  evento: 'guia/site/eventos',
} as const

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)

  let partes: Awaited<ReturnType<typeof readMultipartFormData>>
  try {
    partes = await readMultipartFormData(event)
  } catch {
    partes = undefined
  }
  if (!partes?.length) return { success: false, error: 'Envie a imagem.' }

  const campo = (nome: string) => partes!.find(p => p.name === nome && !p.filename)?.data?.toString('utf8').trim() ?? ''
  const finalidade = campo('finalidade')
  if (finalidade !== 'banner' && finalidade !== 'categoria' && finalidade !== 'evento' && finalidade !== 'local') {
    throw createError({ statusCode: 400, statusMessage: 'finalidade inválida' })
  }

  const arquivo = partes.find(p => p.name === 'arquivo' && p.filename)
  if (!arquivo?.data?.length) return { success: false, error: 'Envie a imagem.' }
  if (arquivo.data.length > LIMITE_BYTES) return { success: false, error: 'A imagem passa de 4 MB. Envie uma imagem menor.' }
  const tipo = detectarImagemGuia(arquivo.data)
  if (!tipo) return { success: false, error: 'Formato não aceito. Envie JPG, PNG ou WEBP.' }

  if (!configR2Guia()) {
    console.error('[api:admin/guia/upload] variaveis R2_* faltando no ambiente')
    return { success: false, error: 'O armazenamento de arquivos não está configurado. Avise o suporte técnico.' }
  }

  const nome = nomeArquivoGuia(arquivo.filename || 'imagem', tipo.ext)

  // ───────── Banner, categoria e banner de evento: só sobe ─────────
  if (finalidade !== 'local') {
    const key = `${PASTAS[finalidade]}/${nome}`
    try {
      await enviarArquivoGuia(key, arquivo.data, tipo.contentType)
    } catch (e) {
      return failPublic(e, 'admin/guia/upload:r2', 'Não foi possível enviar a imagem. Tente de novo.')
    }
    return { success: true, data: { key, url: urlPublicaGuia(key) } }
  }

  // ───────── Foto de local público: sobe e entra na lista do local ─────────
  const localId = campo('localId')
  if (!UUID_GUIA_RE.test(localId)) throw createError({ statusCode: 400, statusMessage: 'localId inválido' })

  const db = guiaDb()
  const { data: local, error: erroLocal } = await db.from('public_places').select('id, photo_keys').eq('id', localId).maybeSingle()
  if (erroLocal) return falhaGuia(erroLocal, 'upload:local', 'Não foi possível conferir o local.')
  if (!local) return { success: false, error: 'Local não encontrado. Salve o local antes de enviar as fotos.' }
  const atuais: string[] = Array.isArray((local as any).photo_keys) ? (local as any).photo_keys : []
  if (atuais.length >= MAX_FOTOS_LOCAL) return { success: false, error: `O local já tem ${MAX_FOTOS_LOCAL} fotos. Tire uma para enviar outra.` }

  const key = `guia/site/locais/${localId}/${nome}`
  try {
    await enviarArquivoGuia(key, arquivo.data, tipo.contentType)
  } catch (e) {
    return failPublic(e, 'admin/guia/upload:r2-local', 'Não foi possível enviar a foto. Tente de novo.')
  }

  const fotos = [...atuais, key]
  const { data: salvo, error: erroSalvar } = await db
    .from('public_places')
    .update({ photo_keys: fotos, cover_key: fotos[0], updated_at: new Date().toISOString() })
    .eq('id', localId)
    .select('*')
    .maybeSingle()
  if (erroSalvar || !salvo) {
    // A foto não entrou no local: não deixa arquivo solto no bucket
    const r2 = configR2Guia()
    if (r2) await r2.client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: key })).catch(() => {})
    if (erroSalvar) return falhaGuia(erroSalvar, 'upload:local-salvar', 'Não foi possível guardar a foto no local.')
    return { success: false, error: 'Local não encontrado.' }
  }

  return { success: true, data: { key, url: urlPublicaGuia(key), local: localParaTela(salvo) } }
})
