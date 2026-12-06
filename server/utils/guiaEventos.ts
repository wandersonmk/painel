import { urlPublicaGuia } from '~~/server/utils/guia'

/**
 * Eventos do guia (guia.public_events, guia_15): os das lojas (o lojista cadastra no
 * portal) e os oficiais (organization_id nulo, cadastrados aqui). O painel cria, edita e
 * exclui só os oficiais; nos das lojas, só oculta ou mostra de novo (moderação).
 * Saem do guia sozinhos quando terminam (ends_at), mas continuam guardados.
 */
export const COLUNAS_EVENTO_ADMIN = '*, store:marketplace_stores(organization_id, name, slug, city)'

/** Banner oficial: guia/site/eventos/<arquivo> (mesma regra do banco) */
export const CHAVE_EVENTO_RE = /^guia\/site\/eventos\/[A-Za-z0-9_./-]+$/

export function eventoParaTela(e: any) {
  const store = Array.isArray(e?.store) ? (e.store[0] ?? null) : (e?.store ?? null)
  return { ...e, store, banner_url: urlPublicaGuia(e?.banner_key) }
}
