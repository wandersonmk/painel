<script setup lang="ts">
/**
 * Métricas › Ranking das lojas no período: visitas, visitantes, anúncios vistos,
 * contatos e taxa de contato, com busca, ordem e filtro. As lojas no ar com poucos
 * acessos ficam marcadas (menos de ¼ da média das lojas no ar, e no mínimo 3 visitas).
 * Clique numa loja abre o detalhe.
 */
const props = defineProps<{
  lojas: LojaRankingMetricas[]
  carregando: boolean
  limitePoucos: number
  mediaVisitas: number
}>()
const emit = defineEmits<{ abrir: [org: string] }>()

const ui = guiaUi

type Ordem = 'visitas' | 'visitantes' | 'visitas_anuncio' | 'contatos' | 'taxa' | 'variacao' | 'nome'
type Filtro = 'todas' | 'no_ar' | 'poucos' | 'fora'

const busca = ref('')
const ordem = ref<Ordem>('visitas')
const filtro = defineModel<Filtro>('filtro', { default: 'todas' })

const ORDENS: Array<{ valor: Ordem; rotulo: string }> = [
  { valor: 'visitas', rotulo: 'Mais visitas' },
  { valor: 'visitantes', rotulo: 'Mais visitantes' },
  { valor: 'visitas_anuncio', rotulo: 'Mais anúncios vistos' },
  { valor: 'contatos', rotulo: 'Mais contatos' },
  { valor: 'taxa', rotulo: 'Maior taxa de contato' },
  { valor: 'variacao', rotulo: 'Maior queda de visitas' },
  { valor: 'nome', rotulo: 'Nome (A a Z)' },
]

const poucos = (l: LojaRankingMetricas) => l.no_ar && l.visitas < props.limitePoucos
const taxa = (l: LojaRankingMetricas) => (l.visitantes ? l.visitantes_contato / l.visitantes : -1)
/** Queda relativa (positivo = caiu); sem base anterior fica no fim */
const queda = (l: LojaRankingMetricas) => (l.visitas_anterior ? (l.visitas_anterior - l.visitas) / l.visitas_anterior : -Infinity)

/** Posição de cada loja no ranking de visitas (independe da ordem escolhida) */
const posicao = computed(() => {
  const m = new Map<string, number>()
  ;[...props.lojas]
    .sort((a, b) => (b.visitas - a.visitas) || (b.contatos - a.contatos) || a.nome.localeCompare(b.nome, 'pt-BR'))
    .forEach((l, i) => m.set(l.organization_id, i + 1))
  return m
})

const contagem = computed(() => ({
  todas: props.lojas.length,
  no_ar: props.lojas.filter(l => l.no_ar).length,
  poucos: props.lojas.filter(poucos).length,
  fora: props.lojas.filter(l => !l.no_ar).length,
}))

const FILTROS: Array<{ valor: Filtro; rotulo: string }> = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'no_ar', rotulo: 'No ar' },
  { valor: 'poucos', rotulo: 'Poucos acessos' },
  { valor: 'fora', rotulo: 'Fora do ar' },
]

const filtradas = computed(() => {
  const q = normalizarGuia(busca.value)
  const lista = props.lojas.filter((l) => {
    if (filtro.value === 'no_ar' && !l.no_ar) return false
    if (filtro.value === 'poucos' && !poucos(l)) return false
    if (filtro.value === 'fora' && l.no_ar) return false
    if (q && !normalizarGuia(`${l.nome} ${l.empresa_nome ?? ''} ${l.cidade} ${l.segmento ?? ''} ${l.slug ?? ''}`).includes(q)) return false
    return true
  })
  const nome = (a: LojaRankingMetricas, b: LojaRankingMetricas) => a.nome.localeCompare(b.nome, 'pt-BR')
  const por: Record<Ordem, (a: LojaRankingMetricas, b: LojaRankingMetricas) => number> = {
    visitas: (a, b) => (b.visitas - a.visitas) || (b.contatos - a.contatos) || nome(a, b),
    visitantes: (a, b) => (b.visitantes - a.visitantes) || nome(a, b),
    visitas_anuncio: (a, b) => (b.visitas_anuncio - a.visitas_anuncio) || nome(a, b),
    contatos: (a, b) => (b.contatos - a.contatos) || (b.visitas - a.visitas) || nome(a, b),
    taxa: (a, b) => (taxa(b) - taxa(a)) || (b.contatos - a.contatos) || nome(a, b),
    variacao: (a, b) => (queda(b) - queda(a)) || nome(a, b),
    nome,
  }
  return lista.sort(por[ordem.value])
})

const temFiltro = computed(() => !!busca.value || filtro.value !== 'todas')
function limpar() {
  busca.value = ''
  filtro.value = 'todas'
}

/** Clique no cabeçalho da coluna */
function ordenarPor(o: Ordem) {
  ordem.value = o
}

/** Motivo de estar fora do ar (mesma ordem da aba Lojas) */
function motivoFora(l: LojaRankingMetricas): string {
  if (!l.guia_habilitado) return 'Guia desligado'
  if (!l.empresa_ativa) return 'Empresa desativada'
  if (!l.tem_tipo) return 'Sem tipo de negócio'
  if (!l.assinatura_em_dia) return l.tem_assinatura ? 'Assinatura vencida' : 'Sem assinatura'
  return 'Fora do ar'
}

const inicial = (l: LojaRankingMetricas) => l.nome.trim().charAt(0).toUpperCase() || '?'
const local = (l: LojaRankingMetricas) => [l.cidade, l.segmento].filter(Boolean).join(' · ')

function quando(iso: string | null): string {
  if (!iso) return 'Nunca'
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (dias <= 0) return 'Hoje'
  if (dias === 1) return 'Ontem'
  if (dias < 30) return `Há ${dias} dias`
  return fmtDataGuia(iso)
}

const colunas: Array<{ ordem: Ordem; rotulo: string; largura: string; dica?: string }> = [
  { ordem: 'visitas', rotulo: 'Visitas', largura: 'w-24' },
  { ordem: 'visitantes', rotulo: 'Visitantes', largura: 'w-24' },
  { ordem: 'visitas_anuncio', rotulo: 'Anúncios vistos', largura: 'w-28' },
  { ordem: 'contatos', rotulo: 'Contatos', largura: 'w-28', dica: 'WhatsApp, telefone e agenda' },
  { ordem: 'taxa', rotulo: 'Taxa', largura: 'w-20', dica: 'Dos visitantes, quantos chamaram' },
]
</script>

<template>
  <div class="space-y-3">
    <!-- Busca, filtros e ordem -->
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar loja, empresa ou cidade">
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="f in FILTROS"
          :key="f.valor"
          type="button"
          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-normal border transition-colors"
          :class="filtro === f.valor
            ? (f.valor === 'poucos' ? 'bg-amber-500 border-amber-500 text-white' : 'bg-purple-600 border-purple-600 text-white')
            : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-purple-300 dark:hover:border-purple-500/40'"
          :aria-pressed="filtro === f.valor"
          @click="filtro = f.valor"
        >
          <i v-if="f.valor === 'poucos'" class="fa-solid fa-triangle-exclamation text-[10px]" :class="filtro === f.valor ? 'text-white' : 'text-amber-500'" aria-hidden="true" />
          {{ f.rotulo }}
          <span
            class="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] tabular-nums"
            :class="filtro === f.valor ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-400'"
          >{{ contagem[f.valor] }}</span>
        </button>
      </div>
      <select v-model="ordem" :class="[ui.input, 'w-full sm:w-56 sm:ml-auto']" aria-label="Ordenar por">
        <option v-for="o in ORDENS" :key="o.valor" :value="o.valor">{{ o.rotulo }}</option>
      </select>
    </div>

    <div :class="ui.card">
      <!-- Carregando -->
      <div v-if="carregando && !lojas.length" class="p-4 space-y-3">
        <div v-for="i in 5" :key="i" class="flex items-center gap-3">
          <div class="size-10 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse shrink-0" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <div v-else-if="!filtradas.length" class="px-5 py-12 text-center">
        <i class="fa-solid fa-ranking-star text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
        <p v-if="temFiltro" class="text-sm text-slate-500 dark:text-slate-400">
          Nenhuma loja com esses filtros. <button type="button" class="underline" @click="limpar">Limpar filtros</button>
        </p>
        <p v-else class="text-sm text-slate-500 dark:text-slate-400">Nenhuma loja no guia ainda.</p>
      </div>

      <template v-else>
        <!-- Cabeçalho (telas largas) -->
        <div class="hidden lg:flex items-center gap-3 px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-white/[0.02]">
          <span :class="[ui.colHead, 'w-8 shrink-0 text-center']">#</span>
          <button type="button" :class="[ui.colHead, 'flex-1 min-w-0 text-left hover:text-slate-700 dark:hover:text-slate-200']" @click="ordenarPor('nome')">
            Loja <i v-if="ordem === 'nome'" class="fa-solid fa-arrow-down-a-z ml-1" aria-hidden="true" />
          </button>
          <button
            v-for="c in colunas"
            :key="c.ordem"
            type="button"
            :class="[ui.colHead, c.largura, 'shrink-0 text-right hover:text-slate-700 dark:hover:text-slate-200', ordem === c.ordem ? 'text-purple-600 dark:text-purple-300' : '']"
            :title="c.dica"
            @click="ordenarPor(c.ordem)"
          >
            {{ c.rotulo }}<i v-if="ordem === c.ordem" class="fa-solid fa-arrow-down ml-1 text-[9px]" aria-hidden="true" />
          </button>
          <span :class="[ui.colHead, 'hidden xl:block w-28 shrink-0 text-right']">Última visita</span>
          <span class="w-4 shrink-0" />
        </div>

        <ul class="divide-y divide-slate-100 dark:divide-slate-800">
          <li v-for="l in filtradas" :key="l.organization_id">
            <div
              role="button"
              tabindex="0"
              :aria-label="`Ver as métricas de ${l.nome}`"
              class="w-full flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3 px-3 sm:px-4 py-3 text-left cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500"
              :class="poucos(l) ? 'bg-amber-50/50 dark:bg-amber-500/[0.04]' : ''"
              @click="emit('abrir', l.organization_id)"
              @keydown.enter.prevent="emit('abrir', l.organization_id)"
              @keydown.space.prevent="emit('abrir', l.organization_id)"
            >
              <!-- Loja -->
              <div class="flex items-center gap-3 min-w-0 flex-1 w-full">
                <span class="hidden lg:block w-8 shrink-0 text-center text-xs tabular-nums text-slate-400">{{ posicao.get(l.organization_id) }}</span>
                <div class="size-10 rounded-md overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                  <img v-if="l.logo_url" :src="l.logo_url" :alt="''" class="size-full object-contain p-0.5" loading="lazy">
                  <span v-else class="text-sm text-slate-500 dark:text-slate-400">{{ inicial(l) }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <!-- Nome inteiro (quebra a linha em vez de cortar; 13/12/2026, pedido do dono) -->
                  <p class="text-sm font-medium leading-snug text-slate-900 dark:text-white break-words">
                    <span class="lg:hidden text-xs font-normal text-slate-400 tabular-nums mr-1">{{ posicao.get(l.organization_id) }}º</span>{{ l.nome }}
                  </p>
                  <p v-if="l.empresa_nome && normalizarGuia(l.empresa_nome) !== normalizarGuia(l.nome)" class="text-xs text-slate-600 dark:text-slate-300 break-words">Empresa: {{ l.empresa_nome }}</p>
                  <p class="text-xs text-slate-500 dark:text-slate-400 break-words">{{ local(l) || 'Sem cidade' }}</p>
                  <div class="flex flex-wrap items-center gap-1 mt-1">
                    <span v-if="!l.no_ar" :class="[ui.selo, ui.seloNeutro]"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />{{ motivoFora(l) }}</span>
                    <span v-if="poucos(l)" :class="[ui.selo, l.visitas ? ui.seloAmarelo : ui.seloVermelho]">
                      <i class="fa-solid fa-triangle-exclamation text-[9px]" aria-hidden="true" />{{ l.visitas ? 'Poucos acessos' : 'Sem visitas' }}
                    </span>
                    <span v-if="l.anuncios_publicados === 0" :class="[ui.selo, ui.seloNeutro]">Sem anúncio publicado</span>
                  </div>
                </div>
                <i class="lg:hidden fa-solid fa-chevron-right text-[10px] text-slate-400 shrink-0" aria-hidden="true" />
              </div>

              <!-- Números (no celular, em grade) -->
              <div class="grid grid-cols-4 gap-2 w-full lg:contents">
                <div class="lg:w-24 shrink-0 lg:text-right">
                  <p class="lg:hidden text-[10px] text-slate-500 dark:text-slate-400">Visitas</p>
                  <p class="text-sm tabular-nums text-slate-900 dark:text-white">{{ fmtNum(l.visitas) }}</p>
                  <p class="text-[10px] tabular-nums" :class="variacao(l.visitas, l.visitas_anterior).cls">{{ variacao(l.visitas, l.visitas_anterior).texto || '—' }}</p>
                </div>
                <div class="lg:w-24 shrink-0 lg:text-right">
                  <p class="lg:hidden text-[10px] text-slate-500 dark:text-slate-400">Visitantes</p>
                  <p class="text-sm tabular-nums text-slate-700 dark:text-slate-200">{{ fmtNum(l.visitantes) }}</p>
                </div>
                <div class="lg:w-28 shrink-0 lg:text-right">
                  <p class="lg:hidden text-[10px] text-slate-500 dark:text-slate-400">Anúncios</p>
                  <p class="text-sm tabular-nums text-slate-700 dark:text-slate-200">{{ fmtNum(l.visitas_anuncio) }}</p>
                  <p class="hidden lg:block text-[10px] text-slate-400">{{ l.anuncios_publicados }} publicados</p>
                </div>
                <div class="lg:w-28 shrink-0 lg:text-right">
                  <p class="lg:hidden text-[10px] text-slate-500 dark:text-slate-400">Contatos</p>
                  <p class="text-sm tabular-nums" :class="l.contatos ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'">{{ fmtNum(l.contatos) }}</p>
                  <p v-if="l.contatos" class="hidden lg:block text-[10px] text-slate-400 tabular-nums">
                    <i class="fa-brands fa-whatsapp" aria-hidden="true" /> {{ l.whatsapp }}<template v-if="l.agenda"> · <i class="fa-solid fa-calendar-check" aria-hidden="true" /> {{ l.agenda }}</template><template v-if="l.telefone"> · <i class="fa-solid fa-phone" aria-hidden="true" /> {{ l.telefone }}</template>
                  </p>
                </div>
                <div class="hidden lg:block lg:w-20 shrink-0 lg:text-right">
                  <p class="text-sm tabular-nums text-slate-700 dark:text-slate-200">{{ l.visitantes ? fmtPct(l.visitantes_contato / l.visitantes) : '—' }}</p>
                </div>
                <p class="lg:hidden col-span-4 -mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Taxa de contato {{ l.visitantes ? fmtPct(l.visitantes_contato / l.visitantes) : '—' }} · última visita: {{ quando(l.ultima_visita).toLowerCase() }}
                </p>
              </div>
              <span class="hidden xl:block w-28 shrink-0 text-right text-xs text-slate-500 dark:text-slate-400">{{ quando(l.ultima_visita) }}</span>
              <i class="hidden lg:block fa-solid fa-chevron-right text-[10px] text-slate-400 w-4 shrink-0 text-center" aria-hidden="true" />
            </div>
          </li>
        </ul>
      </template>
    </div>

    <p class="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
      <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
      <span>
        "Poucos acessos": loja no ar com menos de {{ fmtNum(limitePoucos) }} visitas no período (¼ da média das lojas no ar, que foi {{ fmtNum(mediaVisitas) }}; mínimo de 3).
        A variação compara com o mesmo número de dias logo antes. Contatos = WhatsApp, telefone e agenda.
      </span>
    </p>
  </div>
</template>
