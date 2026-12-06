<script setup lang="ts">
/**
 * Métricas › Visão geral: o guia todo no período (números com a comparação, gráfico
 * por dia, origens das visitas, contatos por canal, lojas com mais e com poucos
 * acessos e os dias e horários de mais movimento).
 */
const props = defineProps<{
  dados: MetricasGeral | null
  carregando: boolean
  lojas: LojaRankingMetricas[]
  /** Limite de "poucos acessos" no período (visitas abaixo dele) */
  limitePoucos: number
}>()
const emit = defineEmits<{ abrir: [org: string]; poucos: [] }>()

const ui = guiaUi
const t = computed(() => props.dados?.totais ?? null)
const a = computed(() => props.dados?.anterior ?? null)

const numeros = computed(() => {
  const tt = t.value
  const aa = a.value
  return [
    {
      rotulo: 'Visitas', icone: 'fa-solid fa-eye text-purple-500', valor: tt?.visitas ?? null, anterior: aa?.visitas,
      detalhe: tt ? `${fmtNum(tt.visitas_loja)} lojas · ${fmtNum(tt.visitas_anuncio)} anúncios` : '',
      dica: 'Páginas de loja e de anúncio abertas no guia (a mesma pessoa conta de novo depois de 30 min)',
    },
    {
      rotulo: 'Visitantes', icone: 'fa-solid fa-user-group text-blue-500', valor: tt?.visitantes ?? null, anterior: aa?.visitantes,
      detalhe: 'somados por loja',
      dica: 'Pessoas diferentes em cada loja. O código do visitante é diferente em cada loja (privacidade), então a mesma pessoa em 2 lojas conta 2 vezes.',
    },
    {
      rotulo: 'Anúncios vistos', icone: 'fa-solid fa-tags text-amber-500', valor: tt?.visitas_anuncio ?? null, anterior: aa?.visitas_anuncio,
      dica: 'Páginas de anúncio abertas',
    },
    {
      rotulo: 'Contatos', icone: 'fa-brands fa-whatsapp text-emerald-500', valor: tt?.contatos ?? null, anterior: aa?.contatos,
      detalhe: tt ? `${fmtNum(tt.whatsapp)} WhatsApp · ${fmtNum(tt.agenda)} agenda` : '',
      dica: 'Cliques em WhatsApp, telefone e agenda',
    },
    {
      rotulo: 'Taxa de contato', icone: 'fa-solid fa-percent text-emerald-500', valor: tt ? taxaContato(tt) : null, anterior: aa ? taxaContato(aa) : undefined,
      texto: tt ? fmtPct(taxaContato(tt)) : '—', pontos: true,
      dica: 'Dos visitantes, quantos chamaram no WhatsApp, telefone ou agenda',
    },
    {
      rotulo: 'Lojas com visita', icone: 'fa-solid fa-store text-slate-500', valor: tt?.lojas_com_visita ?? null, anterior: aa?.lojas_com_visita,
      detalhe: props.dados ? `de ${fmtNum(props.dados.lojas.no_ar)} no ar` : '',
      dica: 'Lojas que tiveram pelo menos uma visita no período',
    },
  ]
})

const canais = computed(() => (t.value ? canaisDosTotais(t.value) : []))

const noAr = computed(() => props.lojas.filter(l => l.no_ar))
const top = computed(() => [...props.lojas].sort((x, y) => (y.visitas - x.visitas) || (y.contatos - x.contatos)).filter(l => l.visitas > 0).slice(0, 8))
const poucas = computed(() => noAr.value.filter(l => l.visitas < props.limitePoucos).sort((x, y) => x.visitas - y.visitas))
</script>

<template>
  <div class="space-y-4">
    <!-- Números -->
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

    <!-- Gráfico -->
    <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
      <div class="flex flex-wrap items-start justify-between gap-2 mb-1">
        <div class="min-w-0">
          <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">{{ dados?.por_hora ? 'Visitas e contatos por hora' : 'Visitas e contatos por dia' }}</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Todas as lojas do guia</p>
        </div>
        <p v-if="dados?.desde" class="text-[11px] text-slate-400 dark:text-slate-500">Métricas registradas desde {{ fmtDataGuia(dados.desde) }}</p>
      </div>
      <div v-if="carregando && !dados" class="h-[280px] rounded-md bg-slate-50 dark:bg-white/[0.03] animate-pulse" />
      <GuiaMetricasGrafico v-else-if="dados" :serie="dados.serie" :por-hora="dados.por_hora" />
    </section>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <!-- Origens -->
      <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
        <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">De onde vêm as visitas</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Por onde o visitante chegou à loja ou ao anúncio</p>
        <div v-if="carregando && !dados" class="space-y-3"><div v-for="i in 5" :key="i" class="h-6 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
        <GuiaMetricasOrigens v-else :origens="dados?.origens ?? []" :limite="6" />
      </section>

      <!-- Canais -->
      <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
        <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Contatos e cliques por canal</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">WhatsApp, telefone e agenda contam como contato</p>
        <div v-if="carregando && !dados" class="space-y-3"><div v-for="i in 5" :key="i" class="h-6 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
        <GuiaMetricasCanais v-else :canais="canais" />
        <p v-if="t" class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <i class="fa-solid fa-calendar-plus text-purple-500 text-[11px]" aria-hidden="true" />
          {{ t.pedidos_agenda === 1 ? '1 pedido de horário feito pelo guia' : `${fmtNum(t.pedidos_agenda)} pedidos de horário feitos pelo guia` }}
        </p>
      </section>

      <!-- Lojas -->
      <section :class="[ui.card, 'p-4 sm:p-5 min-w-0 flex flex-col']">
        <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Lojas mais visitadas</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Clique para ver os detalhes da loja</p>
        <div v-if="carregando && !lojas.length" class="space-y-3"><div v-for="i in 5" :key="i" class="h-6 rounded bg-slate-50 dark:bg-white/[0.03] animate-pulse" /></div>
        <p v-else-if="!top.length" class="py-6 text-center text-xs text-slate-500 dark:text-slate-400">Nenhuma loja com visita no período.</p>
        <ol v-else class="space-y-1 -mx-2">
          <li v-for="(l, i) in top" :key="l.organization_id">
            <button type="button" class="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-slate-50 dark:hover:bg-white/5 transition-colors" @click="emit('abrir', l.organization_id)">
              <span class="w-4 text-xs text-slate-400 tabular-nums shrink-0">{{ i + 1 }}</span>
              <span class="text-sm text-slate-700 dark:text-slate-200 truncate flex-1 min-w-0">{{ l.nome }}</span>
              <span class="text-xs tabular-nums text-slate-900 dark:text-white shrink-0">{{ fmtNum(l.visitas) }}</span>
              <span class="w-16 text-right text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">{{ fmtNum(l.contatos) }} cont.</span>
            </button>
          </li>
        </ol>
        <div v-if="poucas.length" class="mt-auto pt-3">
          <button
            type="button"
            class="w-full mt-2 flex items-start gap-2.5 px-3 py-2.5 rounded-md text-left bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 hover:bg-amber-100/70 dark:hover:bg-amber-500/15 transition-colors"
            @click="emit('poucos')"
          >
            <i class="fa-solid fa-triangle-exclamation text-amber-500 text-sm mt-0.5" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block text-sm text-amber-800 dark:text-amber-200">{{ poucas.length === 1 ? '1 loja no ar com poucos acessos' : `${poucas.length} lojas no ar com poucos acessos` }}</span>
              <span class="block text-xs text-amber-700/80 dark:text-amber-300/80 truncate">{{ poucas.slice(0, 3).map(l => l.nome).join(', ') }}{{ poucas.length > 3 ? '…' : '' }}</span>
            </span>
            <i class="fa-solid fa-chevron-right text-[10px] text-amber-500 mt-1.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>

    <!-- Dias e horários -->
    <section :class="[ui.card, 'p-4 sm:p-5 min-w-0']">
      <h3 class="text-[15px] font-medium text-slate-900 dark:text-white">Dias e horários com mais movimento</h3>
      <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">Visitas e contatos no guia todo, no horário de Brasília</p>
      <div v-if="carregando && !dados" class="h-[200px] rounded-md bg-slate-50 dark:bg-white/[0.03] animate-pulse" />
      <GuiaMetricasMovimento v-else-if="dados" :movimento="dados.movimento" />
    </section>
  </div>
</template>
