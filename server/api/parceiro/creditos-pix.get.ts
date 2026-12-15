import { requireParceiroPrepago } from '~~/server/utils/requireParceiro'
import { repassarAoApp } from '~~/server/utils/repasseApp'

/** Situação de um pedido de créditos (?id=) ou, sem id, o QR aberto mais recente do parceiro. */
export default defineEventHandler(async (event) => {
  await requireParceiroPrepago(event)
  const id = String(getQuery(event).id ?? '').trim()
  return await repassarAoApp(event, '/api/parceiro/creditos-pix', {
    query: id ? { id } : {},
    falha: 'Não consegui conferir o pagamento agora.',
  })
})
