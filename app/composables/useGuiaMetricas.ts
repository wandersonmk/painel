/**
 * Aba "Métricas" do Guia comercial (06/12/2026): tipos do que as rotas
 * /api/admin/guia/metricas/* devolvem, nomes das origens e dos canais, período,
 * comparação com o período anterior, opções dos gráficos e o CSV da loja.
 * As contas são feitas no banco (guia.admin_metricas_*); aqui só se mostra.
 *
 * Regras dos números (iguais às das funções do banco):
 *   - visitas = página da loja + página de anúncio;
 *   - contatos = WhatsApp + telefone + agenda; Instagram, "como chegar",
 *     compartilhar e banner são "outros cliques";
 *   - taxa de contato = visitantes que chamaram / visitantes;
 *   - o código do visitante é embaralhado por loja: no guia todo, "visitantes"
 *     é a soma dos visitantes de cada loja.
 */

// ───────── Tipos ─────────

export interface TotaisMetricas {
  visitas: number
  visitas_loja: number
  visitas_anuncio: number
  visitantes: number
  visitantes_contato: number
  contatos: number
  whatsapp: number
  telefone: number
  agenda: number
  instagram: number
  rota: number
  compartilhar: number
  banner: number
  outros_cliques: number
  lojas_com_visita: number
  pedidos_agenda: number
}

export interface PontoSerieMetricas {
  /** AAAA-MM-DD (Brasília) */
  dia: string
  /** 0 a 23 quando o período é um dia só */
  hora: number | null
  visitas: number
  visitantes: number
  contatos: number
  cliques: number
}

export interface OrigemMetricas { origem: string; visitas: number; visitantes: number; contatos: number }

export interface MovimentoMetricas {
  /** 1 = segunda ... 7 = domingo */
  dias_semana: Array<{ dia_semana: number; visitas: number; contatos: number }>
  horas: Array<{ hora: number; visitas: number; contatos: number }>
  picos: Array<{ dia_semana: number; hora: number; visitas: number; contatos: number }>
}

interface PeriodoResposta {
  de: string
  ate: string
  dias: number
  anterior_de: string
  anterior_ate: string
  por_hora: boolean
}

export interface MetricasGeral extends PeriodoResposta {
  totais: TotaisMetricas
  anterior: TotaisMetricas
  serie: PontoSerieMetricas[]
  origens: OrigemMetricas[]
  movimento: MovimentoMetricas
  lojas: { total: number; no_ar: number }
  /** Primeiro evento já registrado no guia */
  desde: string | null
}

export interface LojaRankingMetricas {
  organization_id: string
  nome: string
  empresa_nome: string | null
  slug: string | null
  logo_url: string | null
  cidade: string
  estado: string
  segmento: string | null
  no_ar: boolean
  guia_habilitado: boolean
  empresa_ativa: boolean
  tem_tipo: boolean
  tem_assinatura: boolean
  assinatura_em_dia: boolean
  anuncios: number
  anuncios_publicados: number
  visitas: number
  visitas_loja: number
  visitas_anuncio: number
  visitantes: number
  visitantes_contato: number
  contatos: number
  whatsapp: number
  telefone: number
  agenda: number
  outros_cliques: number
  pedidos_agenda: number
  visitas_anterior: number
  contatos_anterior: number
  ultima_visita: string | null
  criada_em: string | null
}

export interface AnuncioMetricas {
  id: string
  titulo: string
  tipo: string
  capa_url: string | null
  publicado: boolean
  disponivel: boolean
  destaque: boolean
  preco: number | null
  tipo_preco: string | null
  fotos: number
  visualizacoes: number
  visitantes: number
  whatsapp: number
  telefone: number
  agenda: number
  instagram: number
  rota: number
  compartilhar: number
  contatos: number
  pedidos_agenda: number
  visualizacoes_anterior: number
  criado_em: string
}

export interface CanalMetricas { canal: string; total: number; na_loja: number; nos_anuncios: number }

export interface LojaDetalheMetricas {
  organization_id: string
  nome: string
  empresa_nome: string | null
  slug: string | null
  logo_url: string | null
  cidade: string
  estado: string
  segmento: string | null
  catalogo: string | null
  no_ar: boolean
  guia_habilitado: boolean
  empresa_ativa: boolean
  tem_tipo: boolean
  assinatura: {
    status: 'trial' | 'active' | 'canceled' | 'expired'
    plano: string
    periodo: string | null
    renova_em: string | null
    teste_ate: string | null
    cancela_no_fim: boolean
    cartao: boolean
  } | null
  assinatura_em_dia: boolean
  tem_whatsapp: boolean
  tem_instagram: boolean
  tem_logo: boolean
  tem_descricao: boolean
  tem_endereco: boolean
  agenda_ligada: boolean
  destaque_vigente: boolean
  destaque_ate: string | null
  max_anuncios: number | null
  anuncios: number
  anuncios_publicados: number
  publicados_sem_foto: number
  anuncios_em_destaque: number
  criada_em: string | null
  primeiro_evento: string | null
  ultima_visita: string | null
  ultimo_contato: string | null
}

export interface MetricasLoja extends PeriodoResposta {
  loja: LojaDetalheMetricas
  totais: TotaisMetricas
  anterior: TotaisMetricas
  serie: PontoSerieMetricas[]
  origens: OrigemMetricas[]
  movimento: MovimentoMetricas
  canais: CanalMetricas[]
  anuncios: AnuncioMetricas[]
  pedidos: { total: number; pendentes: number; confirmados: number; concluidos: number; cancelados: number }
}

// ───────── Período ─────────

export type PresetPeriodoMetricas = 7 | 30 | 90 | 'personalizado'
export interface PeriodoMetricas { preset: PresetPeriodoMetricas; de: string; ate: string }

const BR_OFFSET_MS = 3 * 3_600_000
const DIA_MS = 86_400_000

/** Hoje em Brasília, AAAA-MM-DD (o guia conta os dias em Brasília) */
export function hojeMetricas(): string {
  return new Date(Date.now() - BR_OFFSET_MS).toISOString().slice(0, 10)
}

/** Soma dias a uma data AAAA-MM-DD */
export function somarDiasMetricas(data: string, dias: number): string {
  return new Date(Date.parse(`${data}T00:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10)
}

export function diasNoPeriodo(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS) + 1
}

export function periodoPreset(dias: 7 | 30 | 90): PeriodoMetricas {
  const ate = hojeMetricas()
  return { preset: dias, de: somarDiasMetricas(ate, -(dias - 1)), ate }
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "05/12" ou "05 dez" de uma data AAAA-MM-DD */
export function fmtDiaMetricas(data: string, estilo: 'barra' | 'mes' = 'mes'): string {
  const [, m, d] = data.split('-')
  if (!m || !d) return data
  return estilo === 'barra' ? `${d}/${m}` : `${d} ${MESES[Number(m) - 1]}`
}

/** "05/12/2026" de uma data AAAA-MM-DD */
export function fmtDataCurtaMetricas(data: string): string {
  const [a, m, d] = data.split('-')
  return a && m && d ? `${d}/${m}/${a}` : data
}

/** "30 nov a 06 dez" */
export function rotuloPeriodo(de: string, ate: string): string {
  if (de === ate) return fmtDiaMetricas(de)
  const mesmoAno = de.slice(0, 4) === ate.slice(0, 4)
  const fim = mesmoAno ? fmtDiaMetricas(ate) : `${fmtDiaMetricas(ate)} ${ate.slice(0, 4)}`
  return `${fmtDiaMetricas(de)} a ${fim}`
}

// ───────── Números ─────────

const fmtInteiro = new Intl.NumberFormat('pt-BR')
const fmtDecimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export function fmtNum(n: number | null | undefined): string {
  return fmtInteiro.format(Math.round(Number(n) || 0))
}

/** 0,125 -> "12,5%" */
export function fmtPct(frac: number | null | undefined): string {
  if (frac === null || frac === undefined || !Number.isFinite(frac)) return '—'
  return `${fmtDecimal.format(frac * 100)}%`
}

/** Visitantes que chamaram / visitantes (null sem visitantes) */
export function taxaContato(t: Pick<TotaisMetricas, 'visitantes' | 'visitantes_contato'>): number | null {
  return t.visitantes ? Math.min(1, t.visitantes_contato / t.visitantes) : null
}

export interface VariacaoMetricas {
  /** "+12%", "−30%", "igual", "novo" ou "" (sem base) */
  texto: string
  /** classes do texto */
  cls: string
  icone: string
}

/** Comparação com o período anterior (subir é bom) */
export function variacao(atual: number, anterior: number): VariacaoMetricas {
  const neutro = 'text-slate-500 dark:text-slate-400'
  if (!anterior && !atual) return { texto: '', cls: neutro, icone: '' }
  if (!anterior) return { texto: 'novo', cls: 'text-emerald-600 dark:text-emerald-400', icone: 'fa-arrow-trend-up' }
  const pct = (atual - anterior) / anterior
  if (Math.abs(pct) < 0.005) return { texto: 'igual', cls: neutro, icone: 'fa-equals' }
  const texto = `${pct > 0 ? '+' : '−'}${fmtDecimal.format(Math.abs(pct) * 100)}%`
  return pct > 0
    ? { texto, cls: 'text-emerald-600 dark:text-emerald-400', icone: 'fa-arrow-trend-up' }
    : { texto, cls: 'text-red-600 dark:text-red-400', icone: 'fa-arrow-trend-down' }
}

// ───────── Origens e canais ─────────

const ORIGENS: Record<string, { rotulo: string; icone: string; dica: string }> = {
  busca: { rotulo: 'Busca', icone: 'fa-magnifying-glass', dica: 'Resultado de uma busca no guia' },
  categoria: { rotulo: 'Categoria', icone: 'fa-layer-group', dica: 'Lista de uma categoria do guia' },
  destaque: { rotulo: 'Destaques', icone: 'fa-star', dica: 'Faixa de destaques da página inicial' },
  banner: { rotulo: 'Banner', icone: 'fa-images', dica: 'Banner do topo do guia' },
  favoritos: { rotulo: 'Favoritos', icone: 'fa-heart', dica: 'Lista de favoritos do visitante' },
  guia: { rotulo: 'Navegando no guia', icone: 'fa-compass', dica: 'Veio de outra página do guia (lista de lojas, início...)' },
  loja: { rotulo: 'Página da loja', icone: 'fa-store', dica: 'Anúncio aberto a partir da página da própria loja' },
  link: { rotulo: 'Link de fora', icone: 'fa-link', dica: 'Link em outro site, rede social ou conversa' },
  direto: { rotulo: 'Direto', icone: 'fa-arrow-pointer', dica: 'Endereço digitado, atalho ou sem origem' },
  dominio: { rotulo: 'Domínio próprio', icone: 'fa-globe', dica: 'Endereço próprio da loja' },
  teste: { rotulo: 'Teste', icone: 'fa-flask', dica: 'Dados de teste' },
}

export function origemInfo(origem: string): { rotulo: string; icone: string; dica: string } {
  const o = ORIGENS[origem]
  if (o) return o
  const rotulo = origem ? origem.charAt(0).toUpperCase() + origem.slice(1) : 'Direto'
  return { rotulo, icone: 'fa-circle-question', dica: `Origem "${origem}"` }
}

export interface CanalInfo { rotulo: string; icone: string; cor: string; contato: boolean }

/** Canais de clique (kind dos eventos) */
export const CANAIS_METRICAS: Record<string, CanalInfo> = {
  whatsapp_click: { rotulo: 'WhatsApp', icone: 'fa-brands fa-whatsapp', cor: 'text-emerald-500', contato: true },
  phone_click: { rotulo: 'Telefone', icone: 'fa-solid fa-phone', cor: 'text-blue-500', contato: true },
  booking_click: { rotulo: 'Agenda', icone: 'fa-solid fa-calendar-check', cor: 'text-purple-500', contato: true },
  instagram_click: { rotulo: 'Instagram', icone: 'fa-brands fa-instagram', cor: 'text-pink-500', contato: false },
  directions_click: { rotulo: 'Como chegar', icone: 'fa-solid fa-route', cor: 'text-amber-500', contato: false },
  share_click: { rotulo: 'Compartilhar', icone: 'fa-solid fa-share-nodes', cor: 'text-sky-500', contato: false },
  banner_click: { rotulo: 'Banner', icone: 'fa-solid fa-images', cor: 'text-rose-500', contato: false },
}

/** Canais com os totais (para as listas "Contatos por canal") */
export function canaisDosTotais(t: TotaisMetricas): CanalMetricas[] {
  const valores: Record<string, number> = {
    whatsapp_click: t.whatsapp,
    phone_click: t.telefone,
    booking_click: t.agenda,
    instagram_click: t.instagram,
    directions_click: t.rota,
    share_click: t.compartilhar,
    banner_click: t.banner,
  }
  return Object.keys(CANAIS_METRICAS).map(canal => ({ canal, total: valores[canal] ?? 0, na_loja: 0, nos_anuncios: 0 }))
}

export const DIAS_SEMANA_METRICAS = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo']
export const DIAS_SEMANA_CURTOS = ['', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

// ───────── Gráficos (ApexCharts, mesmo visual do Dashboard) ─────────

export const CORES_METRICAS = {
  visitas: '#8b5cf6',
  visitantes: '#3b82f6',
  contatos: '#10b981',
}

export function opcoesBaseGraficoMetricas(escuro: boolean) {
  return {
    chart: {
      background: 'transparent',
      foreColor: escuro ? '#94a3b8' : '#64748b',
      toolbar: { show: false },
      zoom: { enabled: false },
      fontFamily: 'inherit',
      animations: { enabled: true, speed: 300 },
    },
    theme: { mode: (escuro ? 'dark' : 'light') as 'dark' | 'light' },
    grid: {
      borderColor: escuro ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
      strokeDashArray: 4,
      padding: { left: 6, right: 6 },
    },
    tooltip: { theme: escuro ? 'dark' : 'light' },
    dataLabels: { enabled: false },
    legend: {
      position: 'top' as const,
      horizontalAlign: 'left' as const,
      fontSize: '12px',
      fontWeight: 400,
      labels: { colors: escuro ? '#cbd5e1' : '#475569' },
      markers: { size: 5 },
      itemMargin: { horizontal: 8, vertical: 2 },
    },
  }
}

// ───────── CSV (números já somados; nada de evento cru) ─────────

function celula(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const linha = (cols: unknown[]) => cols.map(celula).join(';')

/** CSV da loja (separador ";" e BOM, para abrir certo no Excel em português) */
export function csvDaLoja(m: MetricasLoja): string {
  const t = m.totais
  const a = m.anterior
  const out: string[] = []
  out.push(linha(['Loja', m.loja.nome]))
  out.push(linha(['Empresa', m.loja.empresa_nome ?? '']))
  out.push(linha(['Período', `${fmtDataCurtaMetricas(m.de)} a ${fmtDataCurtaMetricas(m.ate)}`]))
  out.push(linha(['Período anterior', `${fmtDataCurtaMetricas(m.anterior_de)} a ${fmtDataCurtaMetricas(m.anterior_ate)}`]))
  out.push('')
  out.push(linha(['Resumo', 'Período', 'Período anterior']))
  const pares: Array<[string, number, number]> = [
    ['Visitas', t.visitas, a.visitas],
    ['Visitas na página da loja', t.visitas_loja, a.visitas_loja],
    ['Visualizações de anúncios', t.visitas_anuncio, a.visitas_anuncio],
    ['Visitantes', t.visitantes, a.visitantes],
    ['Contatos (WhatsApp, telefone e agenda)', t.contatos, a.contatos],
    ['WhatsApp', t.whatsapp, a.whatsapp],
    ['Telefone', t.telefone, a.telefone],
    ['Agenda', t.agenda, a.agenda],
    ['Instagram', t.instagram, a.instagram],
    ['Como chegar', t.rota, a.rota],
    ['Compartilhar', t.compartilhar, a.compartilhar],
    ['Pedidos de horário', t.pedidos_agenda, a.pedidos_agenda],
  ]
  for (const [rotulo, v1, v2] of pares) out.push(linha([rotulo, v1, v2]))
  out.push(linha(['Taxa de contato', fmtPct(taxaContato(t)), fmtPct(taxaContato(a))]))
  out.push('')
  out.push(linha([m.por_hora ? 'Hora' : 'Dia', 'Visitas', 'Visitantes', 'Contatos', 'Cliques']))
  for (const p of m.serie) {
    out.push(linha([m.por_hora ? `${fmtDataCurtaMetricas(p.dia)} ${String(p.hora ?? 0).padStart(2, '0')}h` : fmtDataCurtaMetricas(p.dia), p.visitas, p.visitantes, p.contatos, p.cliques]))
  }
  out.push('')
  out.push(linha(['Anúncio', 'Publicado', 'Visualizações', 'Visitantes', 'WhatsApp', 'Telefone', 'Agenda', 'Como chegar', 'Compartilhar', 'Contatos', 'Pedidos de horário']))
  for (const x of m.anuncios) {
    out.push(linha([x.titulo, x.publicado ? 'sim' : 'não', x.visualizacoes, x.visitantes, x.whatsapp, x.telefone, x.agenda, x.rota, x.compartilhar, x.contatos, x.pedidos_agenda]))
  }
  out.push('')
  out.push(linha(['Origem', 'Visitas', 'Visitantes', 'Contatos']))
  for (const o of m.origens) out.push(linha([origemInfo(o.origem).rotulo, o.visitas, o.visitantes, o.contatos]))
  return `﻿${out.join('\r\n')}\r\n`
}

/** Baixa um texto como arquivo */
export function baixarArquivoMetricas(nome: string, conteudo: string, tipo = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Endereço da loja no guia público */
export function linkLojaGuiaPublico(slug: string | null | undefined): string | null {
  if (!slug) return null
  return `https://guia.agzap.com.br/marketplace/loja/${encodeURIComponent(slug)}`
}
