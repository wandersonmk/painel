/**
 * Aba "Planos" do Guia comercial (guia_11, 06/12/2026): tipos e rótulos.
 * Rotas: /api/admin/guia/planos (GET), /planos/salvar, /planos/limite-agzap, /planos/limite-empresa.
 */

export interface PlanoGuiaAdmin {
  codigo: string
  nome: string
  descricao: string
  /** 1month = mensal; 12months = anual */
  periodo: string
  /** Preço do Pix Automático, em reais */
  valor: number
  /** Preço do Pix avulso ("pagar só este mês"), em reais; null = o plano não oferece avulso */
  valor_avulso: number | null
  limite_anuncios: number
  /** Mostrar para os lojistas (aceita assinatura nova) */
  ativo: boolean
  ordem: number
  updated_at: string
}

export interface LimiteEmpresaGuia {
  organization_id: string
  empresa_nome: string | null
  loja_nome: string | null
  limite_anuncios: number
  motivo: string | null
  updated_at: string
  no_ar: number
}

export type EstadoAssinaturaLinha = 'em_dia' | 'vence_logo' | 'vencida' | 'teste' | 'agzap'
export type OrigemLimiteGuia = 'empresa' | 'agzap' | 'plano' | 'teste'

export interface AssinaturaLinhaGuia {
  organization_id: string
  empresa_nome: string | null
  loja_nome: string | null
  tem_app_agzap: boolean
  /** pix_automatico | pix_avulso | admin | agzap | teste | null */
  metodo: string | null
  plano: string | null
  vencimento: string | null
  estado: EstadoAssinaturaLinha
  /** aguardando | ativo | recusado | cancelado | falhou | null */
  debito_status: string | null
  valor_autorizado: number | null
  limite: number
  origem_limite: OrigemLimiteGuia
  no_ar: number
  pausados: number
}

export interface DadosPlanosGuia {
  planos: PlanoGuiaAdmin[]
  config: { limite_agzap_padrao: number; updated_at: string | null }
  limites: LimiteEmpresaGuia[]
  assinaturas: AssinaturaLinhaGuia[]
}

export const METODO_ASSINATURA_GUIA: Record<string, string> = {
  pix_automatico: 'Pix Automático',
  pix_avulso: 'Pix avulso',
  admin: 'Pelo painel',
  agzap: 'App Agzap',
  teste: 'Teste grátis',
}

export const ESTADO_ASSINATURA_GUIA: Record<EstadoAssinaturaLinha, { rotulo: string; selo: 'seloVerde' | 'seloAmarelo' | 'seloVermelho' | 'seloNeutro' | 'seloRoxo' }> = {
  em_dia: { rotulo: 'Em dia', selo: 'seloVerde' },
  vence_logo: { rotulo: 'Vence logo', selo: 'seloAmarelo' },
  vencida: { rotulo: 'Vencida', selo: 'seloVermelho' },
  teste: { rotulo: 'Teste grátis', selo: 'seloNeutro' },
  agzap: { rotulo: 'Acompanha a Agzap', selo: 'seloRoxo' },
}

export const DEBITO_GUIA: Record<string, { rotulo: string; selo: 'seloVerde' | 'seloAmarelo' | 'seloVermelho' | 'seloNeutro' }> = {
  ativo: { rotulo: 'Débito ativo', selo: 'seloVerde' },
  aguardando: { rotulo: 'Esperando autorização', selo: 'seloAmarelo' },
  falhou: { rotulo: 'Cobrança falhou', selo: 'seloVermelho' },
  recusado: { rotulo: 'Débito recusado', selo: 'seloNeutro' },
  cancelado: { rotulo: 'Débito cancelado', selo: 'seloNeutro' },
}

export const ORIGEM_LIMITE_GUIA: Record<OrigemLimiteGuia, string> = {
  empresa: 'específico',
  agzap: 'Agzap',
  plano: 'plano',
  teste: 'teste',
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export function moedaGuia(reais: number | null | undefined): string {
  return moeda.format(Number(reais ?? 0))
}
