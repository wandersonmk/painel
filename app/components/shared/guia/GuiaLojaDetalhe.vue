<script setup lang="ts">
/**
 * Detalhe de uma loja do guia (aba Lojas, 13/12/2026): painel lateral com tudo da
 * loja para o controle total pedido pelo dono.
 *   - Empresa, loja no guia e assinatura (interruptor do guia, destaque, renovar e
 *     o menu ⋯ ficam aqui; as janelas deles continuam na aba Lojas);
 *   - movimento dos últimos 30 dias (mesma conta da aba Métricas);
 *   - anúncios: ver, adicionar, editar, remover, colocar em análise, banir e liberar;
 *   - banimentos da loja e o aviso de suspensão;
 *   - PDF da loja.
 * Setas ‹ › passam para a loja anterior ou a próxima da lista filtrada.
 */
const props = defineProps<{
  show: boolean
  loja: LojaGuia | null
  /** Posição na lista filtrada (para as setas) */
  posicao: { atual: number; total: number }
}>()
const emit = defineEmits<{
  close: []
  anterior: []
  proxima: []
  renovar: [l: LojaGuia]
  guia: [l: LojaGuia, ligar: boolean]
  destacar: [l: LojaGuia]
  tirarDestaque: [l: LojaGuia]
  menu: [l: LojaGuia]
  contagem: [org: string, c: Pick<LojaGuia, 'anuncios' | 'anuncios_publicados' | 'anuncios_analise' | 'anuncios_banidos' | 'banimentos'>]
}>()

const ui = guiaUi
const toast = useToast()
const router = useRouter()

// ───────── Carga ─────────
const detalhe = ref<DetalheLojaGuia | null>(null)
const metricas = ref<MetricasLoja | null>(null)
const carregando = ref(false)
const erro = ref('')
let pedido = 0

async function carregar() {
  const org = props.loja?.organization_id
  if (!org) return
  const meu = ++pedido
  carregando.value = true
  erro.value = ''
  // Movimento dos últimos 30 dias: não segura a tela
  guiaApi<MetricasLoja>('/api/admin/guia/metricas/loja', { query: { org } })
    .then((m) => { if (meu === pedido) metricas.value = m })
    .catch(() => { if (meu === pedido) metricas.value = null })
  try {
    const d = await guiaApi<DetalheLojaGuia>('/api/admin/guia/lojas/detalhe', { query: { org } })
    if (meu === pedido) detalhe.value = d
  } catch (e) {
    if (meu === pedido) erro.value = mensagemGuia(e, 'Não foi possível carregar a loja.')
  } finally {
    if (meu === pedido) carregando.value = false
  }
}

// Esc fecha o painel, a não ser que uma janela esteja aberta por cima
const painel = ref<HTMLElement | null>(null)
function aoTeclar(e: KeyboardEvent) {
  if (!props.show || e.key !== 'Escape') return
  if (document.querySelector('[aria-modal="true"]:not([data-guia-gaveta])')) return
  emit('close')
}
onMounted(() => window.addEventListener('keydown', aoTeclar))
onBeforeUnmount(() => window.removeEventListener('keydown', aoTeclar))

// ───────── Cabeçalho ─────────
const l = computed(() => props.loja)
const nome = computed(() => l.value?.loja_nome || l.value?.empresa_nome || 'Loja sem nome')
const empresaNome = computed(() => detalhe.value?.empresa?.nome ?? l.value?.empresa_nome ?? '')
const rotuloCidade = (x: Pick<LojaGuia, 'cidade' | 'estado'>) => [x.cidade, x.estado].filter(Boolean).join('/') || 'Sem cidade'
function iniciais(texto: string) {
  const ps = texto.split(/\s+/).filter(p => p.length > 2)
  return (ps.length ? ps : texto.split(/\s+/)).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || '?'
}
const assinatura = computed(() => situacaoAssinaturaGuia(l.value?.assinatura ?? null))
const linkGuia = computed(() => (l.value?.slug ? `${enderecoGuia() || 'https://guia.agzap.com.br'}/loja/${l.value.slug}` : null))

function motivoFora(x: LojaGuia): string {
  if (!x.tem_loja) return 'Loja ainda não criada'
  if (!x.guia_habilitado) return 'Guia desligado (loja suspensa)'
  if (x.empresa_ativa === false) return 'Empresa desativada na Agzap'
  if (!x.segmento_id) return 'Tipo de negócio não escolhido'
  if (!x.assinatura_em_dia) return x.assinatura ? 'Assinatura vencida' : 'Sem assinatura'
  return 'Fora do guia'
}

const banimentos = computed(() => detalhe.value?.banimentos ?? l.value?.banimentos ?? 0)
const suspender = computed(() => banimentos.value >= BANIMENTOS_PARA_SUSPENDER)

// ───────── Movimento (30 dias) ─────────
const fmtNum = (n: number) => n.toLocaleString('pt-BR')
const fmtPct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`
const movimento = computed(() => {
  const t = metricas.value?.totais
  if (!t) return null
  const a = metricas.value?.anterior
  const variacao = a && a.visitas ? (t.visitas - a.visitas) / a.visitas : null
  return {
    visitas: t.visitas,
    variacao,
    visitantes: t.visitantes,
    anuncios: t.visitas_anuncio,
    contatos: t.contatos,
    whatsapp: t.whatsapp,
    telefone: t.telefone,
    agenda: t.agenda,
    taxa: t.visitantes ? t.visitantes_contato / t.visitantes : null,
  }
})
const visitasDoAnuncio = computed(() => new Map((metricas.value?.anuncios ?? []).map(a => [a.id, a.visualizacoes])))

function verMetricas() {
  if (!l.value) return
  const org = l.value.organization_id
  emit('close')
  router.push({ query: { aba: 'metricas', loja: org } })
}

// ───────── Anúncios ─────────
type Filtro = 'todos' | SituacaoAnuncioGuia
const filtro = ref<Filtro>('todos')
const busca = ref('')
const anuncios = computed(() => detalhe.value?.anuncios ?? [])
const contagem = computed(() => {
  const c = { todos: anuncios.value.length, publicado: 0, pausado: 0, analise: 0, banido: 0 }
  for (const a of anuncios.value) c[situacaoAnuncioGuia(a)]++
  return c
})
const FILTROS: Array<{ valor: Filtro; rotulo: string; perigo?: boolean; aviso?: boolean }> = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'publicado', rotulo: 'Publicados' },
  { valor: 'pausado', rotulo: 'Pausados' },
  { valor: 'analise', rotulo: 'Em análise', aviso: true },
  { valor: 'banido', rotulo: 'Banidos', perigo: true },
]
const filtrados = computed(() => {
  const q = normalizarGuia(busca.value)
  return anuncios.value.filter((a) => {
    if (filtro.value !== 'todos' && situacaoAnuncioGuia(a) !== filtro.value) return false
    if (q && !normalizarGuia(`${nomeAnuncioGuia(a)} ${a.category} ${a.description}`).includes(q)) return false
    return true
  })
})

const segmento = computed(() => detalhe.value?.loja?.segmento ?? null)
const podeAdicionar = computed(() => !!detalhe.value?.loja && !!segmento.value)

/** Atualiza os números da linha da loja na lista */
function avisarContagem() {
  if (!l.value) return
  emit('contagem', l.value.organization_id, {
    anuncios: contagem.value.todos,
    anuncios_publicados: contagem.value.publicado,
    anuncios_analise: contagem.value.analise,
    anuncios_banidos: contagem.value.banido,
    banimentos: banimentos.value,
  })
}

function trocarAnuncio(a: AnuncioAdminGuia) {
  if (!detalhe.value) return
  const lista = detalhe.value.anuncios
  const i = lista.findIndex(x => x.id === a.id)
  detalhe.value = { ...detalhe.value, anuncios: i < 0 ? [a, ...lista] : lista.map(x => (x.id === a.id ? a : x)) }
  avisarContagem()
}

// Adicionar / editar
const editando = ref<{ anuncio: AnuncioAdminGuia | null } | null>(null)
function aoSalvarAnuncio(a: AnuncioAdminGuia) {
  trocarAnuncio(a)
}

// Remover
const removendo = ref<AnuncioAdminGuia | null>(null)
const salvandoRemover = ref(false)
async function remover() {
  const a = removendo.value
  if (!a || !l.value || salvandoRemover.value) return
  salvandoRemover.value = true
  try {
    await guiaApi('/api/admin/guia/anuncios/remover', { method: 'POST', body: { org: l.value.organization_id, id: a.id } })
    if (detalhe.value) detalhe.value = { ...detalhe.value, anuncios: detalhe.value.anuncios.filter(x => x.id !== a.id) }
    avisarContagem()
    toast.success(`Anúncio removido: ${nomeAnuncioGuia(a)}`)
    removendo.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível remover o anúncio.'))
  } finally {
    salvandoRemover.value = false
  }
}

// Moderar (banir / em análise)
const moderando = ref<{ anuncio: AnuncioAdminGuia; acao: 'banido' | 'analise' } | null>(null)
function aoModerar(r: { anuncio: AnuncioAdminGuia; banimentos: number }) {
  if (detalhe.value) detalhe.value = { ...detalhe.value, banimentos: r.banimentos }
  trocarAnuncio(r.anuncio)
  moderando.value = null
  recarregarHistorico()
}

// Liberar (tira a análise ou o banimento)
const liberando = ref<AnuncioAdminGuia | null>(null)
const salvandoLiberar = ref(false)
const itensLiberar = computed(() => {
  const a = liberando.value
  if (!a) return []
  return [
    a.moderacao_publicado_antes
      ? 'O anúncio volta ao guia na hora, como estava antes.'
      : 'O anúncio volta como estava antes: pausado (fora do guia), até a loja publicar.',
    'A loja volta a poder editar, publicar e excluir o anúncio.',
    a.moderacao_status === 'banido'
      ? 'Fica no histórico da loja. O banimento continua contando para o aviso de suspensão.'
      : 'Fica no histórico da loja.',
  ]
})
async function liberar() {
  const a = liberando.value
  if (!a || !l.value || salvandoLiberar.value) return
  salvandoLiberar.value = true
  try {
    const r = await guiaApi<{ anuncio: AnuncioAdminGuia; banimentos: number; aviso: string | null }>('/api/admin/guia/anuncios/moderar', {
      method: 'POST',
      body: { org: l.value.organization_id, id: a.id, acao: 'liberar' },
    })
    toast.success(a.moderacao_status === 'banido' ? `Banimento retirado: ${nomeAnuncioGuia(a)}` : `Anúncio liberado: ${nomeAnuncioGuia(a)}`)
    if (r.aviso) toast.warning(r.aviso)
    aoModerar(r)
    liberando.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível liberar o anúncio.'))
  } finally {
    salvandoLiberar.value = false
  }
}

// Histórico de moderação
const verHistorico = ref(false)
async function recarregarHistorico() {
  const org = l.value?.organization_id
  if (!org) return
  try {
    const d = await guiaApi<DetalheLojaGuia>('/api/admin/guia/lojas/detalhe', { query: { org } })
    if (detalhe.value && l.value?.organization_id === org) detalhe.value = { ...detalhe.value, moderacoes: d.moderacoes, banimentos: d.banimentos }
    avisarContagem()
  } catch { /* o histórico atualiza na próxima abertura */ }
}
const ACAO_HISTORICO: Record<ModeracaoGuia['acao'], { rotulo: string; cls: string }> = {
  banido: { rotulo: 'Banido', cls: 'text-red-600 dark:text-red-400' },
  analise: { rotulo: 'Em análise', cls: 'text-amber-700 dark:text-amber-400' },
  liberado: { rotulo: 'Liberado', cls: 'text-emerald-700 dark:text-emerald-400' },
  desbanido: { rotulo: 'Banimento retirado', cls: 'text-emerald-700 dark:text-emerald-400' },
}

// ───────── Situação do anúncio (coluna) ─────────
const SELO_SITUACAO: Record<SituacaoAnuncioGuia, { rotulo: string; cls: string }> = {
  publicado: { rotulo: 'Publicado', cls: ui.seloVerde },
  pausado: { rotulo: 'Pausado', cls: ui.seloNeutro },
  analise: { rotulo: 'Em análise', cls: ui.seloAmarelo },
  banido: { rotulo: 'Banido', cls: ui.seloVermelho },
}
function detalheSituacao(a: AnuncioAdminGuia): string {
  const s = situacaoAnuncioGuia(a)
  if (s === 'publicado') return `Desde ${fmtDataGuia(a.created_at)}`
  if (s === 'pausado') return a.pausado_pelo_limite_em ? 'Pausado pelo limite do plano' : 'A loja tirou do guia'
  return `Pela equipe em ${fmtDataHoraGuia(a.moderado_em)}`
}

// ───────── PDF da loja ─────────
const gerandoPdf = ref(false)
async function exportarPdf() {
  const x = l.value
  const d = detalhe.value
  if (!x || !d || gerandoPdf.value) return
  gerandoPdf.value = true
  try {
    const s = assinatura.value
    const e = d.empresa
    const lj = d.loja
    const resumo = [
      x.no_ar ? 'No ar' : `Fora do guia: ${motivoFora(x)}`,
      s.foraDoAr ? 'Assinatura vencida' : 'Assinatura em dia',
      contagem.value.banido ? `${contagem.value.banido} ${contagem.value.banido === 1 ? 'anúncio banido' : 'anúncios banidos'}` : '',
      contagem.value.analise ? `${contagem.value.analise} em análise` : '',
      `gerado em ${geradoEmPdf()}`,
    ].filter(Boolean).join(' · ')
    const m = movimento.value
    await pdfLojaGuia({
      nome: nome.value,
      iniciais: iniciais(nome.value),
      resumo,
      blocos: [
        {
          titulo: 'Empresa',
          itens: [
            { rotulo: 'Nome', valor: e?.nome || '—' },
            { rotulo: 'E-mail', valor: e?.email || '—' },
            { rotulo: 'WhatsApp', valor: fmtTelefoneGuia(e?.whatsapp) || '—' },
            { rotulo: 'Cadastro', valor: e?.criada_em ? `${e.origem_cadastro === 'guia' ? 'Pelo guia' : 'Na Agzap'}, ${fmtDataGuia(e.criada_em)}` : '—' },
            { rotulo: 'App Agzap', valor: x.app_agzap ? 'Liberado' : 'Não liberado' },
          ],
        },
        {
          titulo: 'Loja no guia',
          itens: [
            { rotulo: 'Endereço', valor: x.slug ? `guia.agzap.com.br/loja/${x.slug}` : '—' },
            { rotulo: 'Categoria', valor: x.segmento || '—' },
            { rotulo: 'Cidade', valor: rotuloCidade(x) },
            { rotulo: 'Instagram', valor: lj?.instagram ? `@${lj.instagram.replace(/^@/, '')}` : '—' },
            { rotulo: 'Destaque', valor: destaqueVigenteGuia(x) ? (x.featured_until ? `Até ${fmtDataGuia(x.featured_until)}` : 'Sem prazo') : 'Sem destaque' },
          ],
        },
        {
          titulo: 'Assinatura do guia',
          itens: [
            { rotulo: 'Situação', valor: s.foraDoAr ? 'Vencida' : 'Em dia', cor: s.foraDoAr ? 'vermelho' : 'verde' },
            { rotulo: 'Plano', valor: s.emTeste ? 'Teste grátis' : (x.assinatura?.plano || '—') },
            { rotulo: 'Vence', valor: s.vencimento ? `${fmtDataGuia(s.vencimento)}${s.dias !== null && s.dias >= 0 ? ` (${s.dias === 0 ? 'hoje' : s.dias === 1 ? 'amanhã' : `${s.dias} dias`})` : ''}` : '—' },
            { rotulo: 'Pagamento', valor: s.emTeste ? 'Teste grátis' : s.stripe ? 'Cartão' : x.assinatura ? 'Pix ou dinheiro' : '—' },
          ],
        },
      ],
      numeros: m
        ? [
            { rotulo: 'Visitas', valor: fmtNum(m.visitas) },
            { rotulo: 'Visitantes', valor: fmtNum(m.visitantes) },
            { rotulo: 'Anúncios vistos', valor: fmtNum(m.anuncios) },
            { rotulo: 'Contatos', valor: fmtNum(m.contatos) },
            { rotulo: 'Taxa de contato', valor: m.taxa === null ? '—' : fmtPct(m.taxa) },
          ]
        : [],
      anunciosTitulo: `Anúncios (${contagem.value.todos} cadastrados · ${contagem.value.publicado} no guia)`,
      anuncios: anuncios.value.map((a) => {
        const sit = situacaoAnuncioGuia(a)
        const visitas = visitasDoAnuncio.value.get(a.id)
        return {
          nome: nomeAnuncioGuia(a),
          detalhe: [a.category, visitas ? `${fmtNum(visitas)} visitas` : ''].filter(Boolean).join(' · '),
          tipo: TIPO_CATALOGO[a.kind]?.rotulo ?? 'Anúncio',
          preco: precoAnuncioGuia(a),
          situacao: sit === 'publicado' ? `Publicado desde ${fmtDataGuia(a.created_at)}`
            : sit === 'pausado' ? (a.pausado_pelo_limite_em ? 'Pausado pelo limite' : 'Pausado pela loja')
            : sit === 'banido' ? `Banido em ${fmtDataGuia(a.moderado_em)}` : `Em análise desde ${fmtDataGuia(a.moderado_em)}`,
          situacaoCor: sit === 'publicado' ? 'verde' : sit === 'banido' ? 'vermelho' : sit === 'analise' ? 'amarelo' : 'normal',
          situacaoDetalhe: sit === 'banido' || sit === 'analise' ? rotuloMotivoModeracao(a.moderacao_motivo) : '',
          atencao: sit === 'banido',
        }
      }),
      moderacoes: (d.moderacoes ?? []).map(h => ({
        quando: fmtDataHoraGuia(h.created_at),
        acao: ACAO_HISTORICO[h.acao]?.rotulo ?? h.acao,
        anuncio: h.item_titulo || '—',
        motivo: h.motivo ? rotuloMotivoModeracao(h.motivo) : '—',
      })),
    })
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível gerar o PDF.'))
  } finally {
    gerandoPdf.value = false
  }
}

// Abriu ou trocou de loja (setas): carrega do zero (fica no fim: usa os estados acima)
watch(() => [props.show, props.loja?.organization_id], (novo, velho) => {
  if (!props.show || !props.loja) return
  if (!velho || novo[1] !== velho[1] || !velho[0]) {
    detalhe.value = null
    metricas.value = null
    filtro.value = 'todos'
    busca.value = ''
    verHistorico.value = false
    carregar()
    nextTick(() => painel.value?.scrollTo({ top: 0 }))
  }
}, { immediate: true })

const botaoPequeno = 'inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-[13px] font-normal text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors disabled:opacity-50'
</script>

<template>
  <Teleport to="body">
    <Transition name="guia-gaveta">
      <div v-if="show && l" class="fixed inset-0 z-40 flex justify-end bg-black/60" data-guia-gaveta role="dialog" aria-modal="true" :aria-label="`Detalhe da loja ${nome}`" @mousedown.self="emit('close')">
        <aside ref="painel" class="guia-gaveta-painel relative w-full max-w-[1040px] h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl">
          <!-- Cabeçalho -->
          <header class="sticky top-0 z-10 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-4 flex flex-wrap items-start gap-4">
            <div class="size-12 rounded-lg overflow-hidden bg-purple-100 dark:bg-purple-500/15 flex items-center justify-center shrink-0">
              <img v-if="l.logo_url" :src="l.logo_url" alt="" class="size-full object-contain p-0.5">
              <span v-else class="text-sm font-medium text-purple-700 dark:text-purple-300">{{ iniciais(nome) }}</span>
            </div>
            <div class="flex-1 min-w-[240px]">
              <h2 class="text-xl font-semibold leading-snug text-slate-900 dark:text-white break-words">{{ nome }}</h2>
              <p class="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400 break-words">
                {{ [empresaNome && empresaNome !== nome ? `Empresa: ${empresaNome}` : '', l.segmento, rotuloCidade(l)].filter(Boolean).join(' · ') }}
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span v-if="l.no_ar" :class="[ui.selo, ui.seloVerde]"><i class="fa-solid fa-eye text-[9px]" aria-hidden="true" />No ar</span>
                <span v-else :class="[ui.selo, ui.seloVermelho]"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />{{ motivoFora(l) }}</span>
                <span v-if="l.tem_loja || l.assinatura" :class="[ui.selo, assinatura.foraDoAr ? ui.seloVermelho : ui.seloNeutro]">
                  {{ assinatura.foraDoAr ? 'Assinatura vencida' : 'Assinatura em dia' }}<template v-if="assinatura.vencimento"> · {{ assinatura.foraDoAr ? 'venceu' : 'vence' }} {{ fmtDataGuia(assinatura.vencimento, 'diaMes') }}</template>
                </span>
                <span v-if="l.origem_cadastro === 'guia'" :class="[ui.selo, ui.seloRoxo]">Veio pelo guia</span>
                <span v-if="l.app_agzap" :class="[ui.selo, ui.seloVerde]"><i class="fa-solid fa-mobile-screen-button text-[9px]" aria-hidden="true" />App Agzap</span>
                <span v-if="contagem.banido" :class="[ui.selo, ui.seloVermelho]"><i class="fa-solid fa-ban text-[9px]" aria-hidden="true" />{{ contagem.banido }} {{ contagem.banido === 1 ? 'anúncio banido' : 'anúncios banidos' }}</span>
                <span v-if="contagem.analise" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-magnifying-glass text-[9px]" aria-hidden="true" />{{ contagem.analise }} em análise</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div v-if="posicao.total > 1" class="flex items-center h-10 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                <button type="button" class="w-9 h-full flex items-center justify-center text-slate-500 hover:text-purple-600 disabled:opacity-40" aria-label="Loja anterior" :disabled="posicao.atual <= 1" @click="emit('anterior')">
                  <i class="fa-solid fa-chevron-left text-xs" aria-hidden="true" />
                </button>
                <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums px-0.5">{{ posicao.atual }} de {{ posicao.total }}</span>
                <button type="button" class="w-9 h-full flex items-center justify-center text-slate-500 hover:text-purple-600 disabled:opacity-40" aria-label="Próxima loja" :disabled="posicao.atual >= posicao.total" @click="emit('proxima')">
                  <i class="fa-solid fa-chevron-right text-xs" aria-hidden="true" />
                </button>
              </div>
              <a v-if="linkGuia" :href="linkGuia" target="_blank" rel="noopener" :class="ui.botao">
                <i class="fa-solid fa-arrow-up-right-from-square text-xs text-slate-500" aria-hidden="true" />Ver no guia
              </a>
              <button type="button" :class="ui.botao" :disabled="!detalhe || gerandoPdf" @click="exportarPdf">
                <i class="fa-solid text-xs" :class="gerandoPdf ? 'fa-circle-notch animate-spin' : 'fa-file-pdf text-red-600'" aria-hidden="true" />Exportar PDF da loja
              </button>
              <button type="button" :class="[ui.botao, 'w-10 px-0']" title="Mais opções" aria-label="Mais opções da empresa" @click="emit('menu', l)">
                <i class="fa-solid fa-ellipsis-vertical text-sm" aria-hidden="true" />
              </button>
              <button type="button" class="size-10 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Fechar" @click="emit('close')">
                <i class="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div class="px-4 sm:px-6 py-5 space-y-4">
            <GuiaErroCarga v-if="erro" :mensagem="erro" @tentar="carregar" />

            <!-- Aviso de suspensão -->
            <div v-if="suspender" class="rounded-md border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <i class="fa-solid fa-triangle-exclamation text-red-600 dark:text-red-400 hidden sm:block" aria-hidden="true" />
              <p class="flex-1 text-sm text-red-800 dark:text-red-200">
                <template v-if="l.guia_habilitado">Esta loja já teve {{ banimentos }} anúncios banidos. Avalie suspender a conta no guia: a loja e os anúncios saem do guia e a empresa deixa de editar a loja.</template>
                <template v-else>Esta loja já teve {{ banimentos }} anúncios banidos e está suspensa (guia desligado).</template>
              </p>
              <button v-if="l.guia_habilitado" type="button" :class="ui.botaoPerigo" @click="emit('guia', l, false)">
                <i class="fa-solid fa-user-lock text-xs" aria-hidden="true" />Suspender a loja
              </button>
            </div>

            <!-- Empresa, loja e assinatura -->
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
              <section :class="[ui.card, 'p-4']">
                <h3 class="text-[15px] font-medium text-slate-900 dark:text-white mb-3">Empresa</h3>
                <dl class="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                  <dt class="text-slate-500 dark:text-slate-400">Nome</dt>
                  <dd class="text-slate-900 dark:text-white break-words">{{ empresaNome || '—' }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">E-mail</dt>
                  <dd class="text-slate-900 dark:text-white break-all">
                    <span v-if="!detalhe" class="inline-block h-3.5 w-32 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
                    <template v-else>{{ detalhe.empresa?.email || '—' }}</template>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">WhatsApp</dt>
                  <dd class="text-slate-900 dark:text-white">
                    <span v-if="!detalhe" class="inline-block h-3.5 w-24 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
                    <template v-else>{{ fmtTelefoneGuia(detalhe.empresa?.whatsapp) || '—' }}</template>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">Cadastro</dt>
                  <dd class="text-slate-900 dark:text-white">
                    <template v-if="detalhe?.empresa?.criada_em">{{ detalhe.empresa.origem_cadastro === 'guia' ? 'Pelo guia' : 'Na Agzap' }}, em {{ fmtDataGuia(detalhe.empresa.criada_em) }}</template>
                    <template v-else>—</template>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">App Agzap</dt>
                  <dd class="text-slate-900 dark:text-white">
                    <template v-if="l.app_agzap">Liberado</template>
                    <template v-else>Não liberado · <button type="button" class="text-purple-600 dark:text-purple-300 hover:underline" @click="emit('menu', l)">Liberar</button></template>
                  </dd>
                </dl>
              </section>

              <section :class="[ui.card, 'p-4']">
                <h3 class="text-[15px] font-medium text-slate-900 dark:text-white mb-3">Loja no guia</h3>
                <dl class="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                  <dt class="text-slate-500 dark:text-slate-400">Endereço</dt>
                  <dd class="break-all">
                    <a v-if="linkGuia" :href="linkGuia" target="_blank" rel="noopener" class="text-purple-600 dark:text-purple-300 hover:underline">/loja/{{ l.slug }}</a>
                    <span v-else class="text-slate-400">{{ l.tem_loja ? '—' : 'Loja ainda não criada' }}</span>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">Categoria</dt>
                  <dd class="text-slate-900 dark:text-white">{{ l.segmento || (l.tem_loja ? 'Não escolhida' : '—') }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">Cidade</dt>
                  <dd class="text-slate-900 dark:text-white">{{ rotuloCidade(l) }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">Instagram</dt>
                  <dd class="text-slate-900 dark:text-white break-all">{{ detalhe?.loja?.instagram ? `@${detalhe.loja.instagram.replace(/^@/, '')}` : '—' }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">Guia</dt>
                  <dd class="flex items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      :aria-checked="l.guia_habilitado"
                      class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
                      :class="l.guia_habilitado ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
                      :title="l.guia_habilitado ? 'Desligar o guia desta empresa' : 'Ligar o guia desta empresa'"
                      @click="emit('guia', l, !l.guia_habilitado)"
                    >
                      <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="l.guia_habilitado ? 'translate-x-[18px]' : 'translate-x-0.5'" />
                    </button>
                    <span class="text-slate-700 dark:text-slate-200">{{ l.guia_habilitado ? 'Liberado' : 'Desligado' }}</span>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">Destaque</dt>
                  <dd class="text-slate-900 dark:text-white">
                    <template v-if="!l.tem_loja">—</template>
                    <template v-else-if="destaqueVigenteGuia(l)">
                      {{ l.featured_until ? `Até ${fmtDataGuia(l.featured_until, 'diaMes')}` : 'Sem prazo' }} ·
                      <button type="button" class="text-purple-600 dark:text-purple-300 hover:underline" @click="emit('destacar', l)">Estender</button> ·
                      <button type="button" class="text-slate-500 hover:underline" @click="emit('tirarDestaque', l)">Tirar</button>
                    </template>
                    <template v-else>
                      {{ l.is_featured ? 'Destaque vencido' : 'Sem destaque' }} ·
                      <button type="button" class="text-purple-600 dark:text-purple-300 hover:underline" @click="emit('destacar', l)">Destacar</button>
                    </template>
                  </dd>
                </dl>
              </section>

              <section :class="[ui.card, 'p-4']">
                <h3 class="text-[15px] font-medium text-slate-900 dark:text-white mb-3">Assinatura do guia</h3>
                <dl class="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                  <dt class="text-slate-500 dark:text-slate-400">Situação</dt>
                  <dd :class="assinatura.foraDoAr ? 'text-red-600 dark:text-red-400' : assinatura.cls">
                    {{ assinatura.foraDoAr ? 'Vencida' : 'Em dia' }}<template v-if="assinatura.dias !== null"> · {{ assinatura.rotulo.toLowerCase() }}</template>
                  </dd>
                  <dt class="text-slate-500 dark:text-slate-400">Plano</dt>
                  <dd class="text-slate-900 dark:text-white">{{ assinatura.emTeste ? 'Teste grátis' : (l.assinatura?.plano || '—') }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">Vencimento</dt>
                  <dd class="text-slate-900 dark:text-white">{{ fmtDataGuia(assinatura.vencimento) }}</dd>
                  <dt class="text-slate-500 dark:text-slate-400">Pagamento</dt>
                  <dd class="text-slate-900 dark:text-white">{{ assinatura.emTeste ? 'Teste grátis' : assinatura.stripe ? 'Cartão (Stripe)' : l.assinatura ? 'Pix ou dinheiro' : '—' }}</dd>
                </dl>
                <button type="button" class="mt-3.5 w-full h-10 rounded-md border border-purple-200 dark:border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 text-sm hover:bg-purple-100 dark:hover:bg-purple-500/15 transition-colors" @click="emit('renovar', l)">
                  <i class="fa-solid fa-rotate-right text-xs mr-1.5" aria-hidden="true" />Renovar assinatura
                </button>
              </section>
            </div>

            <!-- Movimento -->
            <section :class="ui.card">
              <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Movimento nos últimos 30 dias</h3>
                <button v-if="l.tem_loja" type="button" class="text-[13px] text-purple-600 dark:text-purple-300 hover:underline" @click="verMetricas">Ver métricas completas</button>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-x divide-y lg:divide-y-0 divide-slate-100 dark:divide-slate-800">
                <template v-if="movimento">
                  <div class="px-4 py-3">
                    <p class="text-xs text-slate-500 dark:text-slate-400">Visitas</p>
                    <p class="text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ fmtNum(movimento.visitas) }}</p>
                    <p v-if="movimento.variacao !== null" class="text-xs" :class="movimento.variacao >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'">
                      {{ movimento.variacao >= 0 ? '+' : '' }}{{ fmtPct(movimento.variacao) }} que os 30 dias antes
                    </p>
                  </div>
                  <div class="px-4 py-3">
                    <p class="text-xs text-slate-500 dark:text-slate-400">Visitantes</p>
                    <p class="text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ fmtNum(movimento.visitantes) }}</p>
                  </div>
                  <div class="px-4 py-3">
                    <p class="text-xs text-slate-500 dark:text-slate-400">Anúncios vistos</p>
                    <p class="text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ fmtNum(movimento.anuncios) }}</p>
                  </div>
                  <div class="px-4 py-3">
                    <p class="text-xs text-slate-500 dark:text-slate-400">Contatos</p>
                    <p class="text-xl font-medium tabular-nums" :class="movimento.contatos ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'">{{ fmtNum(movimento.contatos) }}</p>
                    <p v-if="movimento.contatos" class="text-xs text-slate-500 dark:text-slate-400">
                      {{ [movimento.whatsapp ? `WhatsApp ${movimento.whatsapp}` : '', movimento.telefone ? `telefone ${movimento.telefone}` : '', movimento.agenda ? `agenda ${movimento.agenda}` : ''].filter(Boolean).join(' · ') }}
                    </p>
                  </div>
                  <div class="px-4 py-3">
                    <p class="text-xs text-slate-500 dark:text-slate-400">Taxa de contato</p>
                    <p class="text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ movimento.taxa === null ? '—' : fmtPct(movimento.taxa) }}</p>
                  </div>
                </template>
                <div v-else class="col-span-full px-4 py-4 text-sm text-slate-500 dark:text-slate-400">
                  <template v-if="!l.tem_loja">A loja ainda não foi criada.</template>
                  <template v-else-if="carregando || !detalhe"><span class="inline-block h-4 w-48 rounded bg-slate-100 dark:bg-white/5 animate-pulse" /></template>
                  <template v-else>Sem números de movimento para esta loja.</template>
                </div>
              </div>
            </section>

            <!-- Anúncios -->
            <section :class="[ui.card, 'overflow-hidden']">
              <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Anúncios da loja</h3>
                  <p class="text-xs text-slate-500 dark:text-slate-400">
                    {{ contagem.todos }} {{ contagem.todos === 1 ? 'cadastrado' : 'cadastrados' }} · {{ contagem.publicado }} no guia<template v-if="detalhe?.loja"> · limite de cadastro: {{ contagem.todos - contagem.banido }} de {{ detalhe.loja.max_items }}<template v-if="contagem.banido"> (banidos não contam)</template></template>
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <div class="relative w-full sm:w-56">
                    <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
                    <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar anúncio" aria-label="Buscar anúncio">
                  </div>
                  <button
                    type="button"
                    :class="ui.botaoPrimario"
                    :disabled="!podeAdicionar"
                    :title="podeAdicionar ? undefined : 'A loja ainda não escolheu o tipo de negócio'"
                    @click="editando = { anuncio: null }"
                  >
                    <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Adicionar anúncio
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5 px-4 pb-3">
                <button
                  v-for="f in FILTROS"
                  :key="f.valor"
                  type="button"
                  class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs border transition-colors"
                  :class="filtro === f.valor
                    ? 'bg-purple-600 border-purple-600 text-white'
                    : f.perigo ? 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400'
                    : f.aviso ? 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-400'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'"
                  @click="filtro = f.valor"
                >
                  {{ f.rotulo }}
                  <span class="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] inline-flex items-center justify-center tabular-nums" :class="filtro === f.valor ? 'bg-white/20' : 'bg-slate-100 dark:bg-white/10'">{{ contagem[f.valor] }}</span>
                </button>
              </div>

              <div class="border-t border-slate-100 dark:border-slate-800">
                <!-- Carregando -->
                <div v-if="!detalhe && !erro" class="p-4 space-y-3">
                  <div v-for="i in 3" :key="i" class="flex items-center gap-3">
                    <div class="size-12 rounded-lg bg-slate-100 dark:bg-white/5 animate-pulse shrink-0" />
                    <div class="flex-1 space-y-1.5">
                      <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
                      <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
                    </div>
                  </div>
                </div>

                <div v-else-if="!filtrados.length" class="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  <template v-if="!anuncios.length">A loja ainda não tem anúncios.</template>
                  <template v-else>Nenhum anúncio com esse filtro.</template>
                </div>

                <div v-else class="overflow-x-auto">
                  <table class="w-full min-w-[820px] text-sm">
                    <thead>
                      <tr class="bg-slate-50/60 dark:bg-white/[0.02] border-b border-slate-100 dark:border-slate-800">
                        <th scope="col" :class="[ui.colHead, 'text-left font-medium px-4 py-2 w-[34%]']">Anúncio</th>
                        <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[9%]']">Tipo</th>
                        <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[13%]']">Preço</th>
                        <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[21%]']">Situação</th>
                        <th scope="col" :class="[ui.colHead, 'text-right font-medium px-4 py-2 w-[23%]']">Ações</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr
                        v-for="a in filtrados"
                        :key="a.id"
                        :class="a.moderacao_status === 'banido' ? 'bg-red-50/60 dark:bg-red-500/[0.06]' : a.moderacao_status === 'analise' ? 'bg-amber-50/60 dark:bg-amber-500/[0.05]' : ''"
                      >
                        <td class="px-4 py-2.5 align-middle">
                          <div class="flex items-center gap-3">
                            <div class="relative size-12 rounded-lg overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                              <img v-if="a.capa_url" :src="a.capa_url" alt="" class="size-full object-cover" :class="{ 'opacity-50 grayscale': a.moderacao_status }" loading="lazy">
                              <i v-else class="fa-solid text-slate-400" :class="TIPO_CATALOGO[a.kind]?.icone ?? 'fa-tag'" aria-hidden="true" />
                              <i v-if="a.moderacao_status === 'banido'" class="absolute fa-solid fa-ban text-red-600 text-lg" aria-hidden="true" />
                            </div>
                            <div class="min-w-0">
                              <p class="leading-snug text-slate-900 dark:text-white break-words">{{ nomeAnuncioGuia(a) }}</p>
                              <p class="text-xs text-slate-500 dark:text-slate-400">
                                {{ [a.category, `${a.photo_count} ${a.photo_count === 1 ? 'foto' : 'fotos'}`, visitasDoAnuncio.get(a.id) ? `${fmtNum(visitasDoAnuncio.get(a.id)!)} visitas` : '', !a.is_available ? 'indisponível' : ''].filter(Boolean).join(' · ') }}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td class="px-3 py-2.5 align-middle text-slate-600 dark:text-slate-300">{{ TIPO_CATALOGO[a.kind]?.rotulo ?? 'Anúncio' }}</td>
                        <td class="px-3 py-2.5 align-middle tabular-nums" :class="a.moderacao_status ? 'text-slate-500' : 'text-slate-900 dark:text-white'">{{ precoAnuncioGuia(a) }}</td>
                        <td class="px-3 py-2.5 align-middle">
                          <span :class="[ui.selo, SELO_SITUACAO[situacaoAnuncioGuia(a)].cls]">{{ SELO_SITUACAO[situacaoAnuncioGuia(a)].rotulo }}</span>
                          <p v-if="a.moderacao_status" class="mt-1 text-xs" :class="a.moderacao_status === 'banido' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'">{{ rotuloMotivoModeracao(a.moderacao_motivo) }}</p>
                          <p v-if="a.moderacao_mensagem" class="text-xs text-slate-600 dark:text-slate-300 break-words line-clamp-2" :title="a.moderacao_mensagem">“{{ a.moderacao_mensagem }}”</p>
                          <p class="text-xs text-slate-500 dark:text-slate-400">{{ detalheSituacao(a) }}</p>
                        </td>
                        <td class="px-4 py-2.5 align-middle">
                          <div class="flex flex-wrap justify-end gap-0.5">
                            <button v-if="a.moderacao_status !== 'banido'" type="button" :class="botaoPequeno" @click="editando = { anuncio: a }">Editar</button>
                            <button type="button" :class="botaoPequeno" @click="removendo = a">Remover</button>
                            <button v-if="!a.moderacao_status" type="button" :class="[botaoPequeno, 'text-amber-700 dark:text-amber-400']" @click="moderando = { anuncio: a, acao: 'analise' }">Em análise</button>
                            <button v-if="a.moderacao_status === 'analise'" type="button" :class="[botaoPequeno, 'text-emerald-700 dark:text-emerald-400']" @click="liberando = a">Liberar</button>
                            <button
                              v-if="a.moderacao_status !== 'banido'"
                              type="button"
                              class="inline-flex items-center h-8 px-2.5 rounded-md text-[13px] border border-red-200 dark:border-red-500/30 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                              @click="moderando = { anuncio: a, acao: 'banido' }"
                            >Banir</button>
                            <button
                              v-else
                              type="button"
                              class="inline-flex items-center h-8 px-2.5 rounded-md text-[13px] border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                              @click="liberando = a"
                            >Retirar banimento</button>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <!-- Histórico de moderação -->
            <section v-if="detalhe?.moderacoes?.length" :class="ui.card">
              <button type="button" class="w-full flex items-center justify-between gap-3 px-4 py-3 text-left" :aria-expanded="verHistorico" @click="verHistorico = !verHistorico">
                <span class="text-[15px] font-medium text-slate-900 dark:text-white">Histórico de moderação <span class="text-sm font-normal text-slate-500">({{ detalhe.moderacoes.length }})</span></span>
                <i class="fa-solid fa-chevron-down text-xs text-slate-400 transition-transform" :class="{ 'rotate-180': verHistorico }" aria-hidden="true" />
              </button>
              <ul v-if="verHistorico" class="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                <li v-for="h in detalhe.moderacoes" :key="h.id" class="px-4 py-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                  <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums w-36 shrink-0">{{ fmtDataHoraGuia(h.created_at) }}</span>
                  <span class="w-36 shrink-0" :class="ACAO_HISTORICO[h.acao]?.cls">{{ ACAO_HISTORICO[h.acao]?.rotulo ?? h.acao }}</span>
                  <span class="flex-1 min-w-[200px] text-slate-700 dark:text-slate-200 break-words">
                    {{ h.item_titulo || 'Anúncio removido' }}<template v-if="h.motivo"> · <span class="text-slate-500">{{ rotuloMotivoModeracao(h.motivo) }}</span></template>
                    <span v-if="h.mensagem" class="block text-xs text-slate-500 dark:text-slate-400">“{{ h.mensagem }}”</span>
                  </span>
                </li>
              </ul>
            </section>

            <p class="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
              <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
              <span>Anúncio em análise ou banido sai do guia na hora e a loja não consegue editar, publicar nem excluir. A loja vê o motivo e a mensagem no painel dela. Remover apaga o anúncio (os arquivos das fotos continuam guardados).</span>
            </p>
          </div>
        </aside>
      </div>
    </Transition>

    <!-- Adicionar / editar anúncio -->
    <GuiaAnuncioModal
      :show="!!editando"
      :org="l?.organization_id ?? ''"
      :loja-nome="nome"
      :kind="segmento?.catalog_kind ?? null"
      :item-label="segmento?.item_label ?? null"
      :anuncio="editando?.anuncio ?? null"
      :max-fotos="detalhe?.loja?.max_photos_per_item ?? 20"
      @close="editando = null"
      @salvo="aoSalvarAnuncio"
    />

    <!-- Banir / em análise -->
    <GuiaModerarModal
      :show="!!moderando"
      :acao="moderando?.acao ?? 'banido'"
      :org="l?.organization_id ?? ''"
      :loja-nome="nome"
      :anuncio="moderando?.anuncio ?? null"
      :banimentos="banimentos"
      @close="moderando = null"
      @feito="aoModerar"
    />

    <!-- Remover -->
    <GuiaConfirmar
      :show="!!removendo"
      :title="`Remover o anúncio “${removendo ? nomeAnuncioGuia(removendo) : ''}”?`"
      :itens="['O anúncio sai do guia na hora e some do painel da loja.', 'As fotos saem do anúncio (os arquivos continuam guardados).', 'Não dá para desfazer.']"
      confirm-label="Remover anúncio"
      variante="perigo"
      :carregando="salvandoRemover"
      @close="removendo = null"
      @confirm="remover"
    />

    <!-- Liberar / retirar banimento -->
    <GuiaConfirmar
      :show="!!liberando"
      :title="liberando?.moderacao_status === 'banido' ? `Retirar o banimento de “${nomeAnuncioGuia(liberando!)}”?` : `Liberar “${liberando ? nomeAnuncioGuia(liberando) : ''}”?`"
      :itens="itensLiberar"
      :confirm-label="liberando?.moderacao_status === 'banido' ? 'Retirar banimento' : 'Liberar anúncio'"
      :carregando="salvandoLiberar"
      @close="liberando = null"
      @confirm="liberar"
    />
  </Teleport>
</template>

<style scoped>
.guia-gaveta-enter-active,
.guia-gaveta-leave-active {
  transition: opacity 0.2s ease;
}
.guia-gaveta-enter-active .guia-gaveta-painel,
.guia-gaveta-leave-active .guia-gaveta-painel {
  transition: transform 0.22s ease;
}
.guia-gaveta-enter-from,
.guia-gaveta-leave-to {
  opacity: 0;
}
.guia-gaveta-enter-from .guia-gaveta-painel,
.guia-gaveta-leave-to .guia-gaveta-painel {
  transform: translateX(32px);
}
</style>
