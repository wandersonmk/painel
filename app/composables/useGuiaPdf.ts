/**
 * PDFs do Guia comercial no painel (13/12/2026, pedido do dono): o relatório geral
 * das lojas (com o filtro da tela) e a ficha de uma loja. Gerados no navegador com
 * jsPDF + jspdf-autotable (carregados só na hora de exportar). Visual da prévia
 * aprovada: cabeçalho "agzap guia" com a linha roxa, números em caixas, tabela com
 * linhas vermelhas para o que precisa de atenção e rodapé com a página.
 */

type Rgb = [number, number, number]
const COR = {
  roxo: [109, 40, 217] as Rgb,
  texto: [27, 24, 39] as Rgb,
  cinza: [79, 73, 104] as Rgb,
  cinzaClaro: [100, 94, 125] as Rgb,
  borda: [230, 226, 242] as Rgb,
  cabecalho: [243, 241, 249] as Rgb,
  linhaCabecalho: [212, 207, 229] as Rgb,
  vermelho: [185, 28, 28] as Rgb,
  fundoVermelho: [254, 246, 246] as Rgb,
  bordaVermelha: [254, 202, 202] as Rgb,
  verde: [4, 120, 87] as Rgb,
  amarelo: [180, 83, 9] as Rgb,
}
export type CorTextoPdf = 'normal' | 'vermelho' | 'verde' | 'amarelo' | 'cinza'
const corDe = (c: CorTextoPdf | undefined): Rgb => (c === 'vermelho' ? COR.vermelho : c === 'verde' ? COR.verde : c === 'amarelo' ? COR.amarelo : c === 'cinza' ? COR.cinza : COR.texto)

// As fontes padrão do PDF só têm o alfabeto latino (WinAnsi): o resto sai do texto
const EXTRAS_WINANSI = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ')
export function textoPdf(v: unknown): string {
  return String(v ?? '')
    .normalize('NFC')
    .replace(/[‐-‒]/g, '-')
    .split('')
    .filter(ch => ch.charCodeAt(0) <= 0xFF || EXTRAS_WINANSI.has(ch))
    .join('')
    .replace(/[\u0000-\u0008\u000B-\u001F]/g, '')
    .trim()
}

const fmtGerado = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const geradoEmPdf = () => fmtGerado.format(new Date()).replace(', ', ' às ')

const MARGEM = 14
const LARGURA = 210
const ALTURA = 297
const UTIL = LARGURA - MARGEM * 2

async function carregar() {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  doc.setLineHeightFactor(1.2)
  return { doc, autoTable }
}
type Doc = Awaited<ReturnType<typeof carregar>>['doc']
type AutoTable = Awaited<ReturnType<typeof carregar>>['autoTable']

/** Cabeçalho da página: "agzap guia" à esquerda, o tipo do documento à direita, linha roxa */
function cabecalho(doc: Doc, direita: string) {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(...COR.roxo)
  doc.text('agzap guia', MARGEM, MARGEM + 4)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...COR.cinza)
  doc.text(textoPdf(direita), LARGURA - MARGEM, MARGEM + 4, { align: 'right' })
  doc.setDrawColor(...COR.roxo)
  doc.setLineWidth(0.6)
  doc.line(MARGEM, MARGEM + 7, LARGURA - MARGEM, MARGEM + 7)
  return MARGEM + 14
}

/** Rodapé em todas as páginas (depois de tudo pronto, para saber o total) */
function rodapes(doc: Doc, esquerda: string) {
  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setDrawColor(...COR.borda)
    doc.setLineWidth(0.3)
    doc.line(MARGEM, ALTURA - 12, LARGURA - MARGEM, ALTURA - 12)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...COR.cinza)
    doc.text(textoPdf(esquerda), MARGEM, ALTURA - 8)
    doc.text(`Página ${i} de ${total}`, LARGURA - MARGEM, ALTURA - 8, { align: 'right' })
  }
}

export interface NumeroPdf { rotulo: string; valor: string | number; alerta?: boolean }

/** Caixas de números lado a lado. Devolve o y depois delas. */
function caixasDeNumeros(doc: Doc, y: number, numeros: NumeroPdf[]): number {
  if (!numeros.length) return y
  const gap = 2.5
  const w = (UTIL - gap * (numeros.length - 1)) / numeros.length
  const h = 14
  numeros.forEach((n, i) => {
    const x = MARGEM + i * (w + gap)
    doc.setLineWidth(0.3)
    doc.setDrawColor(...(n.alerta ? COR.bordaVermelha : COR.borda))
    if (n.alerta) {
      doc.setFillColor(...COR.fundoVermelho)
      doc.roundedRect(x, y, w, h, 1.5, 1.5, 'FD')
    } else {
      doc.roundedRect(x, y, w, h, 1.5, 1.5, 'S')
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...(n.alerta ? COR.vermelho : COR.cinza))
    doc.text(doc.splitTextToSize(textoPdf(n.rotulo), w - 5)[0] ?? '', x + 2.5, y + 4.6)
    doc.setFontSize(13)
    doc.setTextColor(...(n.alerta ? COR.vermelho : COR.texto))
    doc.text(textoPdf(n.valor), x + 2.5, y + 11)
  })
  return y + h + 6
}

/**
 * Célula de duas partes (título em negrito e linhas de apoio, cada uma com a sua cor).
 * O texto é quebrado aqui, na largura da coluna, e desenhado à mão em didDrawCell.
 */
export interface CelulaPdf { titulo: string; tituloCor?: CorTextoPdf; tituloNegrito?: boolean; linhas?: Array<{ texto: string; cor?: CorTextoPdf }> }

interface ColunaPdf { cabecalho: string; largura: number; alinhar?: 'left' | 'right' }

const FONTE_TABELA = 8.5
const PAD = { top: 1.8, right: 2, bottom: 1.8, left: 2 }

function tabela(doc: Doc, autoTable: AutoTable, y: number, colunas: ColunaPdf[], linhas: Array<{ celulas: CelulaPdf[]; destaque?: boolean }>, cabecalhoDaPagina: (doc: Doc) => void): number {
  // Quebra cada parte na largura da coluna, já com a fonte certa
  type Partes = Array<{ texto: string; negrito: boolean; cor: Rgb }>
  const partesDe = (c: CelulaPdf, largura: number): Partes => {
    const util = largura - PAD.left - PAD.right
    const out: Partes = []
    doc.setFontSize(FONTE_TABELA)
    const negrito = c.tituloNegrito !== false
    doc.setFont('helvetica', negrito ? 'bold' : 'normal')
    for (const t of doc.splitTextToSize(textoPdf(c.titulo) || '—', util) as string[]) out.push({ texto: t, negrito, cor: corDe(c.tituloCor) })
    doc.setFont('helvetica', 'normal')
    for (const l of c.linhas ?? []) {
      const s = textoPdf(l.texto)
      if (!s) continue
      for (const t of doc.splitTextToSize(s, util) as string[]) out.push({ texto: t, negrito: false, cor: corDe(l.cor ?? 'cinza') })
    }
    return out
  }
  const corpo = linhas.map(l => l.celulas.map((c, i) => partesDe(c, colunas[i]!.largura)))

  autoTable(doc, {
    startY: y,
    margin: { left: MARGEM, right: MARGEM, top: MARGEM + 14, bottom: 18 },
    head: [colunas.map(c => textoPdf(c.cabecalho))],
    body: corpo.map(l => l.map(p => p.map(x => x.texto).join('\n'))),
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: FONTE_TABELA, cellPadding: PAD, textColor: COR.texto, overflow: 'linebreak', valign: 'top', lineColor: COR.borda },
    headStyles: { fontStyle: 'normal', textColor: COR.cinza, fillColor: COR.cabecalho, fontSize: 8 },
    columnStyles: Object.fromEntries(colunas.map((c, i) => [i, { cellWidth: c.largura, halign: c.alinhar ?? 'left' }])),
    didParseCell: (d) => {
      if (d.section === 'body') {
        d.cell.styles.lineWidth = { bottom: 0.25, top: 0, left: 0, right: 0 }
        if (linhas[d.row.index]?.destaque) d.cell.styles.fillColor = COR.fundoVermelho
      } else {
        d.cell.styles.lineWidth = { bottom: 0.3, top: 0, left: 0, right: 0 }
        d.cell.styles.lineColor = COR.linhaCabecalho
      }
    },
    willDrawCell: (d) => {
      // O texto do corpo é desenhado à mão (didDrawCell), com negrito e cores por linha
      if (d.section === 'body') d.cell.text = []
    },
    didDrawCell: (d) => {
      if (d.section !== 'body') return
      const partes = corpo[d.row.index]?.[d.column.index]
      if (!partes?.length) return
      const alto = (FONTE_TABELA * doc.getLineHeightFactor()) / (doc.internal as unknown as { scaleFactor: number }).scaleFactor
      const direita = colunas[d.column.index]?.alinhar === 'right'
      let yy = d.cell.y + PAD.top
      doc.setFontSize(FONTE_TABELA)
      for (const p of partes) {
        doc.setFont('helvetica', p.negrito ? 'bold' : 'normal')
        doc.setTextColor(...p.cor)
        const x = direita ? d.cell.x + d.cell.width - PAD.right : d.cell.x + PAD.left
        doc.text(p.texto, x, yy, { baseline: 'top', align: direita ? 'right' : 'left' })
        yy += alto
      }
    },
    didDrawPage: (d) => {
      // Páginas seguintes da tabela: repete o cabeçalho do documento
      if (d.pageNumber > 1) cabecalhoDaPagina(doc)
    },
  })
  return ((doc as any).lastAutoTable?.finalY ?? y) + 6
}

/** Nome de arquivo sem acento e sem espaço */
function nomeArquivo(base: string): string {
  const limpo = base.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  return `${limpo || 'guia'}-${hoje}.pdf`
}

// ───────── Relatório geral das lojas ─────────

export interface LinhaPdfLojas {
  loja: string
  empresa: string
  cidade: string
  anuncios: string
  anunciosAlerta?: string
  assinatura: string
  assinaturaCor?: CorTextoPdf
  assinaturaForma?: string
  noGuia: string
  noGuiaCor?: CorTextoPdf
  /** Linha em vermelho claro (vencida, banimentos...) */
  atencao?: boolean
}

export async function pdfLojasGuia(p: { filtro: string; numeros: NumeroPdf[]; linhas: LinhaPdfLojas[] }) {
  const { doc, autoTable } = await carregar()
  let y = cabecalho(doc, 'Relatório das lojas')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.setTextColor(...COR.texto)
  doc.text('Lojas do guia comercial', MARGEM, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...COR.cinza)
  const n = p.linhas.length
  doc.text(textoPdf(`Gerado em ${geradoEmPdf()} · ${p.filtro} (${n} ${n === 1 ? 'loja' : 'lojas'})`), MARGEM, y)
  y += 6

  y = caixasDeNumeros(doc, y, p.numeros)

  if (!n) {
    doc.setFontSize(10)
    doc.setTextColor(...COR.cinza)
    doc.text('Nenhuma loja com esse filtro.', MARGEM, y + 4)
  } else {
    tabela(doc, autoTable, y, [
      { cabecalho: 'Loja e empresa', largura: 64 },
      { cabecalho: 'Cidade', largura: 27 },
      { cabecalho: 'Anúncios', largura: 22, alinhar: 'right' },
      { cabecalho: 'Assinatura', largura: 38 },
      { cabecalho: 'No guia', largura: UTIL - 64 - 27 - 22 - 38 },
    ], p.linhas.map(l => ({
      destaque: l.atencao,
      celulas: [
        { titulo: l.loja, linhas: l.empresa && l.empresa !== l.loja ? [{ texto: l.empresa }] : [] },
        { titulo: l.cidade || '—', tituloNegrito: false },
        { titulo: l.anuncios, tituloNegrito: false, linhas: l.anunciosAlerta ? [{ texto: l.anunciosAlerta, cor: 'vermelho' }] : [] },
        { titulo: l.assinatura, tituloNegrito: false, tituloCor: l.assinaturaCor, linhas: l.assinaturaForma ? [{ texto: l.assinaturaForma }] : [] },
        { titulo: l.noGuia, tituloNegrito: false, tituloCor: l.noGuiaCor },
      ],
    })), d => cabecalho(d, 'Relatório das lojas'))
  }

  rodapes(doc, 'Agzap Guia · painel.agzap.com.br/guia')
  doc.save(nomeArquivo(`lojas-do-guia-${p.filtro === 'Todas as lojas' ? '' : p.filtro}`))
}

// ───────── Ficha de uma loja ─────────

export interface BlocoPdf { titulo: string; itens: Array<{ rotulo: string; valor: string; cor?: CorTextoPdf }> }
export interface AnuncioPdf { nome: string; detalhe: string; tipo: string; preco: string; situacao: string; situacaoCor?: CorTextoPdf; situacaoDetalhe?: string; atencao?: boolean }
export interface ModeracaoPdf { quando: string; acao: string; anuncio: string; motivo: string }

export async function pdfLojaGuia(p: {
  nome: string
  iniciais: string
  resumo: string
  blocos: BlocoPdf[]
  numeros: NumeroPdf[]
  anunciosTitulo: string
  anuncios: AnuncioPdf[]
  moderacoes: ModeracaoPdf[]
}) {
  const { doc, autoTable } = await carregar()
  let y = cabecalho(doc, 'Ficha da loja')

  // Iniciais, nome e resumo
  doc.setFillColor(241, 235, 253)
  doc.roundedRect(MARGEM, y - 4, 13, 13, 2, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(91, 33, 182)
  doc.text(textoPdf(p.iniciais) || '?', MARGEM + 6.5, y + 2.5, { align: 'center', baseline: 'middle' })
  doc.setFontSize(17)
  doc.setTextColor(...COR.texto)
  const nomeLinhas = doc.splitTextToSize(textoPdf(p.nome), UTIL - 17) as string[]
  doc.text(nomeLinhas, MARGEM + 17, y + 1)
  const altNome = nomeLinhas.length * 6.6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...COR.cinza)
  const resumo = doc.splitTextToSize(textoPdf(p.resumo), UTIL - 17) as string[]
  doc.text(resumo, MARGEM + 17, y + altNome)
  y += Math.max(13, altNome + resumo.length * 4) + 5

  // Blocos lado a lado (Empresa, Loja no guia, Assinatura)
  if (p.blocos.length) {
    const gap = 3
    const w = (UTIL - gap * (p.blocos.length - 1)) / p.blocos.length
    const rot = 18
    const alto = 3.9
    const preparados = p.blocos.map((b) => {
      doc.setFontSize(8)
      const itens = b.itens.map(i => ({ ...i, linhas: doc.splitTextToSize(textoPdf(i.valor) || '—', w - 6 - rot) as string[] }))
      const h = 10 + itens.reduce((s, i) => s + i.linhas.length * alto + 0.8, 0) + 2
      return { ...b, itens, h }
    })
    const h = Math.max(...preparados.map(b => b.h))
    preparados.forEach((b, i) => {
      const x = MARGEM + i * (w + gap)
      doc.setDrawColor(...COR.borda)
      doc.setLineWidth(0.3)
      doc.roundedRect(x, y, w, h, 1.5, 1.5, 'S')
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.setTextColor(...COR.texto)
      doc.text(textoPdf(b.titulo), x + 3, y + 5.5)
      let yy = y + 10
      doc.setFontSize(8)
      for (const item of b.itens) {
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COR.cinza)
        doc.text(textoPdf(item.rotulo), x + 3, yy)
        doc.setTextColor(...corDe(item.cor))
        doc.text(item.linhas, x + 3 + rot, yy)
        yy += item.linhas.length * alto + 0.8
      }
    })
    y += h + 6
  }

  if (p.numeros.length) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(...COR.texto)
    doc.text('Últimos 30 dias', MARGEM, y)
    y = caixasDeNumeros(doc, y + 2.5, p.numeros)
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.setTextColor(...COR.texto)
  doc.text(textoPdf(p.anunciosTitulo), MARGEM, y)
  y += 2.5
  if (!p.anuncios.length) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...COR.cinza)
    doc.text('A loja ainda não tem anúncios.', MARGEM, y + 4)
    y += 10
  } else {
    y = tabela(doc, autoTable, y, [
      { cabecalho: 'Anúncio', largura: 74 },
      { cabecalho: 'Tipo', largura: 20 },
      { cabecalho: 'Preço', largura: 30, alinhar: 'right' },
      { cabecalho: 'Situação', largura: UTIL - 74 - 20 - 30 },
    ], p.anuncios.map(a => ({
      destaque: a.atencao,
      celulas: [
        { titulo: a.nome, linhas: a.detalhe ? [{ texto: a.detalhe }] : [] },
        { titulo: a.tipo, tituloNegrito: false },
        { titulo: a.preco, tituloNegrito: false },
        { titulo: a.situacao, tituloNegrito: false, tituloCor: a.situacaoCor, linhas: a.situacaoDetalhe ? [{ texto: a.situacaoDetalhe }] : [] },
      ],
    })), d => cabecalho(d, 'Ficha da loja'))
  }

  if (p.moderacoes.length) {
    if (y > ALTURA - 40) {
      doc.addPage()
      y = cabecalho(doc, 'Ficha da loja')
    }
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(...COR.texto)
    doc.text('Histórico de moderação', MARGEM, y)
    tabela(doc, autoTable, y + 2.5, [
      { cabecalho: 'Quando', largura: 32 },
      { cabecalho: 'Ação', largura: 30 },
      { cabecalho: 'Anúncio', largura: 70 },
      { cabecalho: 'Motivo', largura: UTIL - 32 - 30 - 70 },
    ], p.moderacoes.map(m => ({
      celulas: [
        { titulo: m.quando, tituloNegrito: false },
        { titulo: m.acao, tituloNegrito: false, tituloCor: m.acao === 'Banido' ? 'vermelho' : m.acao === 'Em análise' ? 'amarelo' : 'verde' },
        { titulo: m.anuncio, tituloNegrito: false },
        { titulo: m.motivo, tituloNegrito: false },
      ],
    })), d => cabecalho(d, 'Ficha da loja'))
  }

  rodapes(doc, 'Agzap Guia · painel.agzap.com.br/guia')
  doc.save(nomeArquivo(`ficha-${p.nome}`))
}
