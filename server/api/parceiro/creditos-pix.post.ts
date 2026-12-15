import { requireParceiroPrepago } from '~~/server/utils/requireParceiro'
import { aplicarRateLimit, isTipoCredito } from '~~/server/utils/parceiroLicencas'
import { repassarAoApp } from '~~/server/utils/repasseApp'

/**
 * Compra de créditos com Pix (15/12/2026): cria o pedido e devolve o QR. Da tela só valem as
 * quantidades. O preço é calculado no banco, e o total da tela serve apenas para recusar se a
 * tabela tiver mudado. Os créditos entram sozinhos quando a Woovi confirma o pagamento.
 */
export default defineEventHandler(async (event) => {
  const { parceiro } = await requireParceiroPrepago(event)
  aplicarRateLimit(`creditos-pix:${parceiro.id}`, 8, 60_000)

  const body = await readBody<{ itens?: { tipo_credito?: string; quantidade?: number }[]; totalCentavos?: number }>(event)
  const itens = (Array.isArray(body?.itens) ? body.itens : [])
    .filter(i => isTipoCredito(i?.tipo_credito) && Number.isInteger(i?.quantidade) && Number(i?.quantidade) > 0)
    .map(i => ({ tipo_credito: i.tipo_credito, quantidade: i.quantidade }))
  if (!itens.length || itens.length !== body?.itens?.length) {
    throw createError({ statusCode: 400, statusMessage: 'Escolha ao menos um crédito.' })
  }

  return await repassarAoApp(event, '/api/parceiro/creditos-pix', {
    method: 'POST',
    body: { itens, totalCentavos: Number(body?.totalCentavos) },
    falha: 'Não consegui gerar o Pix agora. Tente de novo em instantes.',
  })
})
