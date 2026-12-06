import { urlPublicaGuia } from '~~/server/utils/guia'

/**
 * Locais públicos do guia (guia.public_places): tipos aceitos e o formato que a
 * tela recebe (com o endereço das fotos). A primeira foto é a capa (cover_key).
 */
export const TIPOS_LOCAL = ['parque', 'praca', 'evento', 'turismo', 'cultura', 'esporte', 'natureza', 'religioso', 'feira', 'lazer', 'servico', 'outro'] as const
export const MAX_FOTOS_LOCAL = 20

export function localParaTela(p: any) {
  const fotos: string[] = Array.isArray(p?.photo_keys) ? p.photo_keys : []
  return {
    ...p,
    photo_keys: fotos,
    capa_url: urlPublicaGuia(p?.cover_key),
    fotos: fotos.map(key => ({ key, url: urlPublicaGuia(key) })),
  }
}
