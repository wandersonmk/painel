<script setup lang="ts">
/**
 * Métricas › Loja: tudo o que chegou numa loja no período, para responder ao
 * lojista que diz que "não está tendo resultado". Em seções:
 *   - Resumo: números com a comparação, gráfico, o que olhar na loja e a loja
 *     comparada com o guia;
 *   - Anúncios: mais vistos e com mais contatos, com os cliques por canal;
 *   - Origens e canais: de onde vieram as visitas e por onde chamaram;
 *   - Dias e horários: quando a loja tem mais movimento.
 * Situação (no ar, assinatura), link da loja no guia e exportar CSV no cabeçalho.
 */
const props = defineProps<{
  org: string | null
  periodo: PeriodoMetricas
  lojas: LojaRankingMetricas[]
  carregandoLojas: boolean
  limitePoucos: number
  mediaVisitas: number
  /** Taxa de contato do guia todo no período (para comparar) */
  taxaGuia: number | null
}>()
const emit = defineEmits<{ trocar: [org: string] }>()

const ui = guiaUi
const toast = useToast()

// ───────── Carga ─────────
type Secao = 'resumo' | 'anuncios' | 'origens' | 'movimento'
const secao = ref<Secao>('resumo')
const dados = ref<MetricasLoja | null>(null)
const carregando = ref(false)
const erro = ref('')
const erroConfig = ref(false)
let pedido = 0

async function carregar() {
  if (!props.org) {
    dados.value = null
    return
  }
  const meu = ++pedido
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    const r = await guiaApi<MetricasLoja>('/api/admin/guia/metricas/loja', { query: { org: props.org, de: props.periodo.de, ate: props.periodo.ate } })
    if (meu === pedido) dados.value = r
  } catch (e) {
    if (meu !== pedido) return
    erro.value = mensagemGuia(e, 'Não foi possível carregar as métricas da loja.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    if (meu === pedido) carregando.value = false
  }
}
watch(() => [props.org, props.periodo.de, props.periodo.ate], (novo, velho) => {
  // Outra loja: limpa a tela para não mostrar números da anterior
  if (velho && novo[0] !== velho[0]) {
    dados.value = null
    secao.value = 'resumo'
  }
  carregar()
}, { immediate: true })
defineExpose({ carregar })

const loja = computed(() => dados.value?.loja ?? null)
const t = computed(() => dados.value?.totais ?? null)
const a = computed(() => dados.value?.anterior ?? null)
const daRanking = computed(() => props.lojas.find(l => l.organization_id === props.org) ?? null)
/** Nome enquanto carrega (vem do ranking) */
const nome = computed(() => loja.value?.nome ?? daRanking.value?.nome ?? '')

// ───────── Escolher outra loja ─────────
const escolhendo = ref(false)
const busca = ref('')
const opcoes = computed(() => {
  const q = normalizarGuia(busca.value)
  return [...props.lojas]
    .filter(l => !q || normalizarGuia(`${l.nome} ${l.empresa_nome ?? ''} ${l.cidade} ${l.segmento ?? ''}`).includes(q))
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'))
})
function escolher(org: string) {
  escolhendo.value = false
  busca.value = ''
  emit('trocar', org)
}

// ───────── Seções ─────────
const SECOES = computed<Array<{ valor: Secao; rotulo: string; curto: string; icone: string; n?: number }>>(() => [
  { valor: 'resumo', rotulo: 'Resumo', curto: 'Resumo', icone: 'fa-chart-line' },
  { valor: 'anuncios', rotulo: 'Anúncios', curto: 'Anúncios', icone: 'fa-tags', n: dados.value?.anuncios.length },
  { valor: 'origens', rotulo: 'Origens e canais', curto: 'Origens', icone: 'fa-signs-post' },
  { valor: 'movimento', rotulo: 'Dias e horários', curto: 'Horários', icone: 'fa-clock' },
])

// ───────── Situação ─────────
function motivoFora(l: LojaDetalheMetricas): string {
  if (!l.guia_habilitado) return 'Guia desligado para a empresa'
  if (!l.empresa_ativa) return 'Empresa desativada na Agzap'
  if (!l.tem_tipo) return 'Tipo de negócio não escolhido'
  if (!l.assinatura_em_dia) return l.assinatura ? 'Assinatura vencida' : 'Sem assinatura'
  return 'Fora do guia'
}

const assinatura = computed(() => {
  const l = loja.value
  if (!l) return null
  const s = l.assinatura
  return situacaoAssinaturaGuia(s ? { ...s, stripe_subscription_id: s.cartao ? 'sub_' : null } : null)
})

const linkGuia = computed(() => linkLojaGuiaPublico(loja.value?.slug ?? daRanking.value?.slug))

const posicao = computed(() => {
  if (!props.org || !props.lojas.length) return null
  const ordem = [...props.lojas].sort((x, y) => (y.visitas - x.visitas) || (y.contatos - x.contatos) || x.nome.localeCompare(y.nome, 'pt-BR'))
  const i = ordem.findIndex(l => l.organization_id === props.org)
  return i < 0 ? null : { lugar: i + 1, de: ordem.length }
})

// ───────── Números ─────────
const numeros = computed(() => {
  const tt = t.value
  const aa = a.value
  return [
    {
      rotulo: 'Visitas', icone: 'fa-solid fa-eye text-purple-500', valor: tt?.visitas ?? null, anterior: aa?.visitas,
      detalhe: tt ? `${fmtNum(tt.visitas_loja)} na loja · ${fmtNum(tt.visitas_anuncio)} em anúncios` : '',
      dica: 'Páginas da loja e dos anúncios abertas (a mesma pessoa conta de novo depois de 30 min)',
    },
    { rotulo: 'Visitantes', icone: 'fa-solid fa-user-group text-blue-500', valor: tt?.visitantes ?? null, anterior: aa?.visitantes, dica: 'Pessoas diferentes que abriram a loja ou um anúncio' },
    { rotulo: 'Anúncios vistos', icone: 'fa-solid fa-tags text-amber-500', valor: tt?.visitas_anuncio ?? null, anterior: aa?.visitas_anuncio, dica: 'Páginas de anúncio abertas' },
    {
      rotulo: 'Contatos', icone: 'fa-brands fa-whatsapp text-emerald-500', valor: tt?.contatos ?? null, anterior: aa?.contatos,
      detalhe: tt ? [`${fmtNum(tt.whatsapp)} WhatsApp`, tt.agenda ? `${fmtNum(tt.agenda)} agenda` : '', tt.telefone ? `${fmtNum(tt.telefone)} tel.` : ''].filter(Boolean).join(' · ') : '',
      dica: 'Cliques em WhatsApp, telefone e agenda',
    },
    {
      rotulo: 'Taxa de contato', icone: 'fa-solid fa-percent text-emerald-500', valor: tt ? taxaContato(tt) : null, anterior: aa ? taxaContato(aa) : undefined,
      texto: tt ? fmtPct(taxaContato(tt)) : '—', pontos: true, dica: 'Dos visitantes, quantos chamaram no WhatsApp, telefone ou agenda',
    },
    {
      rotulo: 'Outros cliques', icone: 'fa-solid fa-hand-pointer text-slate-500', valor: tt?.outros_cliques ?? null, anterior: aa?.outros_cliques,
      detalhe: 'rota, Instagram, compart.',
      dica: tt ? `Como chegar: ${fmtNum(tt.rota)} · Instagram: ${fmtNum(tt.instagram)} · Compartilhar: ${fmtNum(tt.compartilhar)}` : 'Como chegar, Instagram, compartilhar e banner',
    },
  ]
})

// ───────── O que olhar nesta loja (só com dados reais) ─────────
type Nivel = 'ruim' | 'atencao' | 'info' | 'bom'
const diagnostico = computed<Array<{ nivel: Nivel; texto: string }>>(() => {
  const l = loja.value
  const tt = t.value
  const aa = a.value
  if (!l || !tt || !aa) return []
  const out: Array<{ nivel: Nivel; texto: string }> = []
  if (!l.no_ar) out.push({ nivel: 'ruim', texto: `A loja está fora do guia: ${motivoFora(l).toLowerCase()}. Enquanto isso, ninguém a encontra.` })
  else if (assinatura.value && assinatura.value.dias !== null && assinatura.value.dias >= 0 && assinatura.value.dias <= 3) {
    out.push({ nivel: 'atencao', texto: `A assinatura do guia vence ${assinatura.value.dias === 0 ? 'hoje' : assinatura.value.dias === 1 ? 'amanhã' : `em ${assinatura.value.dias} dias`}.` })
  }
  if (!l.tem_whatsapp) out.push({ nivel: 'ruim', texto: 'A loja está sem WhatsApp: o visitante não tem como chamar.' })
  if (l.anuncios_publicados === 0) out.push({ nivel: 'ruim', texto: 'Nenhum anúncio publicado: a loja só aparece pelo nome, sem produtos ou serviços nas buscas.' })
  else if (l.anuncios_publicados < 3) out.push({ nivel: 'atencao', texto: `Só ${l.anuncios_publicados} ${l.anuncios_publicados === 1 ? 'anúncio publicado' : 'anúncios publicados'}. Mais anúncios dão mais chances de aparecer nas buscas e categorias.` })
  if (l.publicados_sem_foto > 0) out.push({ nivel: 'atencao', texto: `${l.publicados_sem_foto} ${l.publicados_sem_foto === 1 ? 'anúncio publicado está' : 'anúncios publicados estão'} sem foto.` })
  if (!l.tem_logo) out.push({ nivel: 'atencao', texto: 'A loja está sem logo.' })
  if (!l.tem_descricao) out.push({ nivel: 'info', texto: 'A loja está sem descrição (ou com uma muito curta).' })
  if (!l.tem_endereco) out.push({ nivel: 'info', texto: 'A loja está sem endereço no guia.' })
  if (l.catalogo === 'service' && !l.agenda_ligada) out.push({ nivel: 'info', texto: 'A agenda está desligada: o visitante não consegue pedir horário pelo guia.' })

  if (l.no_ar && tt.visitas === 0) out.push({ nivel: 'atencao', texto: 'Nenhuma visita no período.' })
  else if (l.no_ar && tt.visitas < props.limitePoucos) out.push({ nivel: 'atencao', texto: `Poucos acessos: ${tt.visitas === 1 ? '1 visita' : `${fmtNum(tt.visitas)} visitas`}, para uma média de ${fmtNum(props.mediaVisitas)} nas lojas no ar.` })
  if (tt.visitas >= 10 && tt.contatos === 0) out.push({ nivel: 'atencao', texto: `Teve ${fmtNum(tt.visitas)} visitas e nenhum contato: vale revisar preços, fotos e descrição dos anúncios.` })
  if (aa.visitas >= 10 && tt.visitas < aa.visitas * 0.7) out.push({ nivel: 'atencao', texto: `As visitas caíram ${variacao(tt.visitas, aa.visitas).texto.replace('−', '')} em relação ao período anterior (${fmtNum(aa.visitas)} → ${fmtNum(tt.visitas)}).` })
  if (aa.visitas >= 10 && tt.visitas > aa.visitas * 1.3) out.push({ nivel: 'bom', texto: `As visitas subiram ${variacao(tt.visitas, aa.visitas).texto.replace('+', '')} em relação ao período anterior.` })
  const taxa = taxaContato(tt)
  if (taxa !== null && props.taxaGuia !== null && tt.visitantes >= 10) {
    if (taxa >= props.taxaGuia * 1.2 && taxa > 0) out.push({ nivel: 'bom', texto: `Taxa de contato de ${fmtPct(taxa)}, acima da média do guia (${fmtPct(props.taxaGuia)}).` })
    else if (taxa < props.taxaGuia * 0.6) out.push({ nivel: 'atencao', texto: `Taxa de contato de ${fmtPct(taxa)}, abaixo da média do guia (${fmtPct(props.taxaGuia)}).` })
  }
  if (tt.contatos > 0) out.push({ nivel: 'bom', texto: `${fmtNum(tt.contatos)} ${tt.contatos === 1 ? 'pessoa chamou' : 'contatos feitos'} pelo guia no período (${fmtNum(tt.whatsapp)} no WhatsApp${tt.agenda ? `, ${fmtNum(tt.agenda)} na agenda` : ''}).` })
  if (l.destaque_vigente) out.push({ nivel: 'bom', texto: `Loja em destaque${l.destaque_ate ? ` até ${fmtDataGuia(l.destaque_ate)}` : ' (sem prazo)'}.` })
  if (l.anuncios_em_destaque > 0) out.push({ nivel: 'bom', texto: `${l.anuncios_em_destaque} ${l.anuncios_em_destaque === 1 ? 'anúncio em destaque' : 'anúncios em destaque'}.` })
  if (l.primeiro_evento && l.primeiro_evento.slice(0, 10) > (dados.value?.de ?? '')) {
    out.push({ nivel: 'info', texto: `As métricas desta loja começam em ${fmtDataGuia(l.primeiro_evento)}: antes disso não há registro.` })
  }
  const peso: Record<Nivel, number> = { ruim: 0, atencao: 1, info: 2, bom: 3 }
  return out.map((d, i) => ({ ...d, i })).sort((x, y) => (peso[x.nivel] - peso[y.nivel]) || (x.i - y.i))
})

const ESTILO_NIVEL: Record<Nivel, { icone: string; cls: string }> = {
  ruim: { icone: 'fa-circle-xmark', cls: 'text-red-500' },
  atencao: { icone: 'fa-triangle-exclamation', cls: 'text-amber-500' },
  info: { icone: 'fa-circle-info', cls: 'text-slate-400' },
  bom: { icone: 'fa-circle-check', cls: 'text-emerald-500' },
}

// ───────── Anúncios ─────────
type OrdemAnuncios = 'visualizacoes' | 'contatos' | 'taxa'
const ordemAnuncios = ref<OrdemAnuncios>('visualizacoes')
const taxaAnuncio = (x: AnuncioMetricas) => (x.visualizacoes ? x.contatos / x.visualizacoes : -1)
const anuncios = computed(() => {
  const lista = [...(dados.value?.anuncios ?? [])]
  const por: Record<OrdemAnuncios, (x: AnuncioMetricas, y: AnuncioMetricas) => number> = {
    visualizacoes: (x, y) => (y.visualizacoes - x.visualizacoes) || (y.contatos - x.contatos),
    contatos: (x, y) => (y.contatos - x.contatos) || (y.visualizacoes - x.visualizacoes),
    taxa: (x, y) => (taxaAnuncio(y) - taxaAnuncio(x)) || (y.contatos - x.contatos),
  }
  return lista.sort(por[ordemAnuncios.value])
})
const resumoAnuncios = computed(() => {
  const lista = dados.value?.anuncios ?? []
  return {
    total: lista.length,
    publicados: lista.filter(x => x.publicado).length,
    semVisita: lista.filter(x => x.publicado && x.visualizacoes === 0).length,
  }
})
/** Colunas de canal com algum clique (WhatsApp sempre) */
const colunasCanal = computed(() => {
  const lista = dados.value?.anuncios ?? []
  const todas: Array<{ chave: 'whatsapp' | 'telefone' | 'agenda' | 'rota' | 'compartilhar'; canal: string; curto: string }> = [
    { chave: 'whatsapp', canal: 'whatsapp_click', curto: 'WhatsApp' },
    { chave: 'telefone', canal: 'phone_click', curto: 'Telefone' },
    { chave: 'agenda', canal: 'booking_click', curto: 'Agenda' },
    { chave: 'rota', canal: 'directions_click', curto: 'Rota' },
    { chave: 'compartilhar', canal: 'share_click', curto: 'Compart.' },
  ]
  return todas.filter(c => c.chave === 'whatsapp' || lista.some(x => x[c.chave] > 0) || (c.chave === 'agenda' && loja.value?.agenda_ligada))
})
const maiorVisualizacao = computed(() => Math.max(1, ...(dados.value?.anuncios ?? []).map(x => x.visualizacoes)))

// ───────── CSV ─────────
function exportar() {
  const m = dados.value
  if (!m) return
  const nomeArquivo = `metricas-${slugCsv(m.loja.slug || m.loja.nome)}-${m.de}-a-${m.ate}.csv`
  baixarArquivoMetricas(nomeArquivo, csvDaLoja(m))
  toast.success('CSV da loja baixado')
}
function slugCsv(v: string): string {
  return normalizarGuia(v).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'loja'
}

const inicial = computed(() => (nome.value.trim().charAt(0) || '?').toUpperCase())
</script>

<template>
  <div class="space-y-4">
    <!-- Sem loja escolhida: escolher -->
    <section v-if="!org" :class="[ui.card, 'p-4 sm:p-5']">
      <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Escolha uma loja</h3>
      <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Veja tudo o que chegou na loja no período: visitas, anúncios mais vistos, contatos, origens e horários.</p>
      <div class="relative">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar loja, empresa ou cidade">
      </div>
      <div v-if="carregandoLojas && !lojas.length" class="mt-3 space-y-2"><div v-for="i in 4" :key="i" class="h-9 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
      <ul v-else class="mt-2 max-h-[26rem] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 -mx-1">
        <li v-for="l in opcoes" :key="l.organization_id">
          <button type="button" class="w-full flex items-center gap-3 px-2 py-2 rounded-md text-left hover:bg-slate-50 dark:hover:bg-white/5" @click="escolher(l.organization_id)">
            <span class="size-8 rounded-md overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
              <img v-if="l.logo_url" :src="l.logo_url" alt="" class="size-full object-contain p-0.5" loading="lazy">
              <span v-else class="text-xs text-slate-500">{{ l.nome.charAt(0).toUpperCase() }}</span>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm leading-snug text-slate-800 dark:text-slate-100 break-words">{{ l.nome }}</span>
              <span class="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{{ [l.cidade, l.segmento].filter(Boolean).join(' · ') }}</span>
            </span>
            <span class="text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">{{ fmtNum(l.visitas) }} visitas</span>
          </button>
        </li>
        <li v-if="!opcoes.length" class="px-2 py-6 text-center text-xs text-slate-500 dark:text-slate-400">Nenhuma loja encontrada.</li>
      </ul>
    </section>

    <template v-else>
      <!-- Cabeçalho da loja -->
      <section :class="[ui.card, 'p-4 sm:p-5']">
        <div class="flex flex-col md:flex-row md:items-start gap-3">
          <div class="flex items-start gap-3 min-w-0 flex-1">
            <div class="size-12 rounded-md overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
              <img v-if="loja?.logo_url || daRanking?.logo_url" :src="loja?.logo_url || daRanking?.logo_url || undefined" alt="" class="size-full object-contain p-0.5">
              <span v-else class="text-base text-slate-500 dark:text-slate-400">{{ inicial }}</span>
            </div>
            <div class="min-w-0">
              <h2 class="text-lg font-medium leading-snug text-slate-900 dark:text-white break-words">
                <span v-if="!nome" class="inline-block h-5 w-48 rounded bg-slate-100 dark:bg-white/5 animate-pulse align-middle" />
                {{ nome }}
              </h2>
              <p class="text-xs text-slate-500 dark:text-slate-400 break-words">
                <template v-if="loja">
                  {{ [loja.empresa_nome && loja.empresa_nome !== loja.nome ? `Empresa: ${loja.empresa_nome}` : '', [loja.cidade, loja.estado].filter(Boolean).join('/'), loja.segmento].filter(Boolean).join(' · ') }}
                </template>
                <template v-else-if="daRanking">{{ [daRanking.cidade, daRanking.segmento].filter(Boolean).join(' · ') }}</template>
              </p>
              <div v-if="loja" class="flex flex-wrap items-center gap-1.5 mt-2">
                <span v-if="loja.no_ar" :class="[ui.selo, ui.seloVerde]"><i class="fa-solid fa-eye text-[9px]" aria-hidden="true" />No ar</span>
                <span v-else :class="[ui.selo, ui.seloVermelho]"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />{{ motivoFora(loja) }}</span>
                <span
                  v-if="assinatura"
                  :class="[ui.selo, !loja.assinatura ? ui.seloNeutro : assinatura.foraDoAr ? ui.seloVermelho : assinatura.dias !== null && assinatura.dias <= 3 ? ui.seloAmarelo : ui.seloNeutro]"
                  :title="assinatura.vencimento ? `Vencimento: ${fmtDataGuia(assinatura.vencimento)}` : undefined"
                >
                  <i class="fa-solid fa-receipt text-[9px]" aria-hidden="true" />
                  <template v-if="!loja.assinatura">Sem assinatura</template>
                  <template v-else-if="assinatura.foraDoAr">Assinatura vencida</template>
                  <template v-else>Assinatura em dia<template v-if="assinatura.vencimento"> · {{ assinatura.dias === 0 ? 'vence hoje' : assinatura.dias === 1 ? 'vence amanhã' : `vence ${fmtDataGuia(assinatura.vencimento, 'diaMes')}` }}</template></template>
                </span>
                <span v-if="assinatura?.emTeste" :class="[ui.selo, ui.seloRoxo]">Teste grátis</span>
                <span v-if="loja.destaque_vigente" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-star text-[9px]" aria-hidden="true" />Em destaque</span>
                <span v-if="posicao" :class="[ui.selo, ui.seloNeutro]" title="Posição no ranking de visitas do período">
                  <i class="fa-solid fa-ranking-star text-[9px]" aria-hidden="true" />{{ posicao.lugar }}º de {{ posicao.de }} em visitas
                </span>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-3 md:flex md:flex-wrap md:justify-end gap-2 shrink-0">
            <a
              v-if="linkGuia"
              :href="linkGuia"
              target="_blank"
              rel="noopener"
              :class="[ui.botao, 'h-9 px-3 text-xs sm:text-sm']"
              title="Abrir a página da loja no guia"
            >
              <i class="fa-solid fa-arrow-up-right-from-square text-xs" aria-hidden="true" /><span class="whitespace-nowrap"><span class="sm:hidden">No guia</span><span class="hidden sm:inline">Abrir no guia</span></span>
            </a>
            <button type="button" :class="[ui.botao, 'h-9 px-3 text-xs sm:text-sm']" :disabled="!dados" title="Baixar os números do período em CSV" @click="exportar">
              <i class="fa-solid fa-file-csv text-xs" aria-hidden="true" /><span>CSV</span>
            </button>
            <button type="button" :class="[ui.botao, 'h-9 px-3 text-xs sm:text-sm']" :aria-expanded="escolhendo" @click="escolhendo = !escolhendo">
              <i class="fa-solid fa-right-left text-xs" aria-hidden="true" /><span>Trocar</span>
            </button>
          </div>
        </div>

        <!-- Trocar de loja -->
        <div v-if="escolhendo" class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div class="relative">
            <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
            <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar loja, empresa ou cidade" @keydown.esc="escolhendo = false">
          </div>
          <ul class="mt-2 max-h-64 overflow-y-auto -mx-1">
            <li v-for="l in opcoes" :key="l.organization_id">
              <button
                type="button"
                class="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-sm hover:bg-slate-50 dark:hover:bg-white/5"
                :class="l.organization_id === org ? 'text-purple-700 dark:text-purple-300' : 'text-slate-700 dark:text-slate-200'"
                @click="escolher(l.organization_id)"
              >
                <span class="flex-1 min-w-0 leading-snug break-words">{{ l.nome }}</span>
                <span class="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[40%]">{{ l.cidade }}</span>
                <span class="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 w-20 text-right">{{ fmtNum(l.visitas) }} visitas</span>
              </button>
            </li>
            <li v-if="!opcoes.length" class="px-2 py-4 text-center text-xs text-slate-500 dark:text-slate-400">Nenhuma loja encontrada.</li>
          </ul>
        </div>
      </section>

      <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

      <template v-else>
        <!-- Seções da loja -->
        <div class="overflow-x-auto -mx-1 px-1">
          <div class="flex items-center gap-4 sm:gap-6 border-b border-slate-200 dark:border-slate-800 w-max min-w-full" role="tablist" aria-label="Seções da loja">
            <button
              v-for="s in SECOES"
              :key="s.valor"
              type="button"
              role="tab"
              :aria-selected="secao === s.valor"
              class="-mb-px py-2 text-sm font-normal border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap"
              :class="secao === s.valor
                ? 'border-purple-600 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
              @click="secao = s.valor"
            >
              <i class="fa-solid text-xs hidden sm:inline" :class="[s.icone, secao === s.valor ? 'text-purple-500' : '']" aria-hidden="true" />
              <span class="hidden sm:inline">{{ s.rotulo }}</span><span class="sm:hidden">{{ s.curto }}</span>
              <span v-if="s.n !== undefined" class="text-[10px] tabular-nums px-1.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-400">{{ s.n }}</span>
            </button>
          </div>
        </div>

        <!-- Resumo -->
        <div v-show="secao === 'resumo'" class="space-y-4">
          <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            <GuiaMetricasNumero
              v-for="n in numeros"
              :key="n.rotulo"
              :rotulo="n.rotulo"
              :icone="n.icone"
              :valor="n.valor"
              :anterior="n.anterior"
              :texto="n.texto"
              :detalhe="n.detalhe"
              :dica="n.dica"
              :pontos="n.pontos"
              :carregando="carregando && !dados"
            />
          </div>

          <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
            <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">{{ dados?.por_hora ? 'Visitas e contatos por hora' : 'Visitas e contatos por dia' }}</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mb-2">No período escolhido</p>
            <div v-if="carregando && !dados" class="h-[260px] rounded-md bg-slate-50 dark:bg-white/[0.03] animate-pulse" />
            <GuiaMetricasGrafico v-else-if="dados" :serie="dados.serie" :por-hora="dados.por_hora" :altura="260" />
          </section>

          <div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <section :class="[ui.card, 'p-4 sm:p-5 min-w-0 lg:col-span-3']">
              <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">O que olhar nesta loja</h3>
              <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Situação, cadastro e resultado no período</p>
              <div v-if="carregando && !dados" class="space-y-2"><div v-for="i in 4" :key="i" class="h-5 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
              <ul v-else-if="diagnostico.length" class="space-y-2">
                <li v-for="(d, i) in diagnostico" :key="i" class="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                  <i class="fa-solid mt-0.5 text-[13px] w-4 text-center shrink-0" :class="[ESTILO_NIVEL[d.nivel].icone, ESTILO_NIVEL[d.nivel].cls]" aria-hidden="true" />
                  <span>{{ d.texto }}</span>
                </li>
              </ul>
              <p v-else class="text-sm text-slate-500 dark:text-slate-400">Nada a apontar.</p>
            </section>

            <section :class="[ui.card, 'p-4 sm:p-5 min-w-0 lg:col-span-2']">
              <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Comparada com o guia</h3>
              <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">No mesmo período</p>
              <dl v-if="loja && t" class="space-y-2 text-sm">
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Posição em visitas</dt>
                  <dd class="tabular-nums text-slate-900 dark:text-white">{{ posicao ? `${posicao.lugar}º de ${posicao.de}` : '—' }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Visitas da loja</dt>
                  <dd class="tabular-nums text-slate-900 dark:text-white">{{ fmtNum(t.visitas) }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Média das lojas no ar</dt>
                  <dd class="tabular-nums text-slate-700 dark:text-slate-200">{{ fmtNum(mediaVisitas) }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Taxa de contato (loja / guia)</dt>
                  <dd class="tabular-nums text-slate-700 dark:text-slate-200">{{ fmtPct(taxaContato(t)) }} / {{ fmtPct(taxaGuia) }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <dt class="text-slate-500 dark:text-slate-400">Última visita</dt>
                  <dd class="text-slate-700 dark:text-slate-200">{{ loja.ultima_visita ? fmtDataGuia(loja.ultima_visita) : 'Nunca' }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Último contato</dt>
                  <dd class="text-slate-700 dark:text-slate-200">{{ loja.ultimo_contato ? fmtDataGuia(loja.ultimo_contato) : 'Nunca' }}</dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Anúncios publicados</dt>
                  <dd class="tabular-nums text-slate-700 dark:text-slate-200">{{ loja.anuncios_publicados }} de {{ loja.anuncios }}<template v-if="loja.max_anuncios !== null"> (máx. {{ loja.max_anuncios }})</template></dd>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <dt class="text-slate-500 dark:text-slate-400">Pedidos de horário</dt>
                  <dd class="tabular-nums text-slate-700 dark:text-slate-200">{{ fmtNum(t.pedidos_agenda) }}</dd>
                </div>
              </dl>
              <div v-else class="space-y-2"><div v-for="i in 5" :key="i" class="h-5 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
            </section>
          </div>
        </div>

        <!-- Anúncios -->
        <div v-if="secao === 'anuncios'" class="space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-xs text-slate-500 dark:text-slate-400 flex-1 min-w-[12rem]">
              {{ resumoAnuncios.total }} {{ resumoAnuncios.total === 1 ? 'anúncio' : 'anúncios' }} · {{ resumoAnuncios.publicados }} publicados
              <template v-if="resumoAnuncios.semVisita"> · <span class="text-amber-700 dark:text-amber-400">{{ resumoAnuncios.semVisita }} publicados sem nenhuma visualização no período</span></template>
            </p>
            <select v-model="ordemAnuncios" :class="[ui.input, 'w-full sm:w-56']" aria-label="Ordenar anúncios">
              <option value="visualizacoes">Mais vistos</option>
              <option value="contatos">Mais contatos</option>
              <option value="taxa">Maior taxa de contato</option>
            </select>
          </div>

          <div :class="ui.card">
            <div v-if="carregando && !dados" class="p-4 space-y-3"><div v-for="i in 4" :key="i" class="h-10 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
            <div v-else-if="!anuncios.length" class="px-5 py-12 text-center">
              <i class="fa-solid fa-tags text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
              <p class="text-sm text-slate-500 dark:text-slate-400">A loja ainda não tem anúncios.</p>
            </div>
            <template v-else>
              <div class="hidden lg:flex items-center gap-3 px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-white/[0.02]">
                <span :class="[ui.colHead, 'flex-1 min-w-0 pl-[3.75rem]']">Anúncio</span>
                <span :class="[ui.colHead, 'w-32 shrink-0 text-right']">Visualizações</span>
                <span v-for="c in colunasCanal" :key="c.chave" :class="[ui.colHead, 'w-20 shrink-0 text-center']" :title="CANAIS_METRICAS[c.canal]?.rotulo">{{ c.curto }}</span>
                <span :class="[ui.colHead, 'w-20 shrink-0 text-right']" title="WhatsApp, telefone e agenda">Contatos</span>
                <span :class="[ui.colHead, 'w-16 shrink-0 text-right']" title="Contatos / visualizações">Taxa</span>
              </div>
              <ul class="divide-y divide-slate-100 dark:divide-slate-800">
                <li v-for="x in anuncios" :key="x.id" class="flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3 px-3 sm:px-4 py-3">
                  <div class="flex items-center gap-3 min-w-0 flex-1">
                    <div class="h-10 w-12 rounded-md overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                      <img v-if="x.capa_url" :src="x.capa_url" alt="" class="size-full object-cover" loading="lazy">
                      <i v-else class="fa-solid text-slate-400 text-xs" :class="TIPO_CATALOGO[x.tipo]?.icone ?? 'fa-tag'" aria-hidden="true" />
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="text-sm leading-snug text-slate-900 dark:text-white break-words">{{ x.titulo }}</p>
                      <div class="flex flex-wrap items-center gap-1 mt-0.5">
                        <span class="text-[11px] text-slate-500 dark:text-slate-400">{{ TIPO_CATALOGO[x.tipo]?.rotulo ?? 'Anúncio' }}</span>
                        <span v-if="!x.publicado" :class="[ui.selo, ui.seloNeutro]">Não publicado</span>
                        <span v-else-if="!x.disponivel" :class="[ui.selo, ui.seloNeutro]">Indisponível</span>
                        <span v-if="x.destaque" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-star text-[9px]" aria-hidden="true" />Destaque</span>
                        <span v-if="x.publicado && !x.fotos" :class="[ui.selo, ui.seloAmarelo]">Sem foto</span>
                      </div>
                    </div>
                  </div>
                  <div class="lg:w-32 shrink-0 lg:text-right flex lg:block items-center gap-2">
                    <span class="lg:hidden text-[11px] text-slate-500 dark:text-slate-400 w-24">Visualizações</span>
                    <div class="flex-1 lg:flex-none">
                      <p class="text-sm tabular-nums text-slate-900 dark:text-white">
                        {{ fmtNum(x.visualizacoes) }}
                        <span class="text-[10px]" :class="variacao(x.visualizacoes, x.visualizacoes_anterior).cls">{{ variacao(x.visualizacoes, x.visualizacoes_anterior).texto }}</span>
                      </p>
                      <div class="mt-1 h-1 rounded-full bg-slate-100 dark:bg-white/5 overflow-hidden lg:ml-auto lg:w-24">
                        <div class="h-full rounded-full bg-purple-500/80" :style="{ width: `${(x.visualizacoes / maiorVisualizacao) * 100}%` }" />
                      </div>
                    </div>
                  </div>
                  <!-- Canais: no celular, em linha -->
                  <div class="flex flex-wrap lg:contents gap-x-3 gap-y-1 text-xs">
                    <span v-for="c in colunasCanal" :key="c.chave" class="lg:w-20 shrink-0 lg:text-center tabular-nums inline-flex lg:block items-center gap-1" :class="x[c.chave] ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 dark:text-slate-600'" :title="CANAIS_METRICAS[c.canal]?.rotulo">
                      <i class="lg:hidden" :class="[CANAIS_METRICAS[c.canal]?.icone, CANAIS_METRICAS[c.canal]?.cor]" aria-hidden="true" />{{ fmtNum(x[c.chave]) }}
                    </span>
                    <span class="lg:w-20 shrink-0 lg:text-right tabular-nums" :class="x.contatos ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'">
                      <span class="lg:hidden text-slate-500 dark:text-slate-400">Contatos: </span>{{ fmtNum(x.contatos) }}
                    </span>
                    <span class="lg:w-16 shrink-0 lg:text-right tabular-nums text-slate-600 dark:text-slate-300">
                      <span class="lg:hidden text-slate-500 dark:text-slate-400">Taxa: </span>{{ x.visualizacoes ? fmtPct(Math.min(1, x.contatos / x.visualizacoes)) : '—' }}
                    </span>
                  </div>
                </li>
              </ul>
            </template>
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
            <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
            <span>Cliques feitos dentro da página de cada anúncio. Os da página da loja (sem anúncio) estão em "Origens e canais". A taxa do anúncio é contatos ÷ visualizações.</span>
          </p>
        </div>

        <!-- Origens e canais -->
        <div v-if="secao === 'origens'" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
            <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">De onde vêm as visitas</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Por onde o visitante chegou, com os contatos que vieram de cada origem</p>
            <GuiaMetricasOrigens :origens="dados?.origens ?? []" />
          </section>
          <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
            <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Contatos e cliques por canal</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Na página da loja e nos anúncios</p>
            <GuiaMetricasCanais :canais="dados?.canais ?? []" divisao />
            <div v-if="dados" class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
              <p class="text-xs text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1.5"><i class="fa-solid fa-calendar-plus text-purple-500 text-[11px]" aria-hidden="true" />Pedidos de horário feitos pelo guia</p>
              <div class="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
                <div v-for="p in [
                  { rotulo: 'Total', valor: dados.pedidos.total },
                  { rotulo: 'Pendentes', valor: dados.pedidos.pendentes },
                  { rotulo: 'Confirmados', valor: dados.pedidos.confirmados },
                  { rotulo: 'Concluídos', valor: dados.pedidos.concluidos },
                  { rotulo: 'Cancelados', valor: dados.pedidos.cancelados },
                ]" :key="p.rotulo" class="rounded-md bg-slate-50 dark:bg-white/[0.03] px-1 py-2 min-w-0">
                  <p class="text-base tabular-nums text-slate-900 dark:text-white">{{ fmtNum(p.valor) }}</p>
                  <p class="text-[10px] text-slate-500 dark:text-slate-400 truncate">{{ p.rotulo }}</p>
                </div>
              </div>
            </div>
          </section>
        </div>

        <!-- Dias e horários -->
        <section v-if="secao === 'movimento'" :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
          <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Dias e horários com mais movimento</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Visitas e contatos da loja no período, no horário de Brasília</p>
          <GuiaMetricasMovimento v-if="dados" :movimento="dados.movimento" />
          <div v-else class="h-[200px] rounded-md bg-slate-50 dark:bg-white/[0.03] animate-pulse" />
        </section>
      </template>
    </template>
  </div>
</template>
