<script setup lang="ts">
/**
 * Dias da semana e horários com mais movimento, com os horários de pico. Horas em
 * Brasília. Visitas e contatos têm tamanhos muito diferentes: em vez de dois eixos Y,
 * um botão escolhe qual dos dois os gráficos mostram.
 */
const props = defineProps<{ movimento: MovimentoMetricas }>()

type Medida = 'visitas' | 'contatos'
const medida = ref<Medida>('visitas')
const MEDIDAS: { value: Medida, label: string }[] = [
  { value: 'visitas', label: 'Visitas' },
  { value: 'contatos', label: 'Contatos' },
]
const nomeMedida = computed(() => (medida.value === 'visitas' ? 'Visitas' : 'Contatos'))

const { isDark } = useTheme()

const total = computed(() => props.movimento.dias_semana.reduce((s, d) => s + d.visitas + d.contatos, 0))

const inteiro = (v: number) => (Number.isFinite(v) ? String(Math.round(v)) : '')

function opcoes(categorias: string[]) {
  const base = opcoesBaseGraficoMetricas(isDark.value)
  return {
    ...base,
    chart: { ...base.chart, type: 'bar', stacked: false },
    colors: [medida.value === 'visitas' ? CORES_METRICAS.visitas : CORES_METRICAS.contatos],
    plotOptions: { bar: { columnWidth: categorias.length > 10 ? '75%' : '55%', borderRadius: 2 } },
    xaxis: {
      categories: categorias,
      labels: { style: { fontSize: '10px' }, rotate: 0, hideOverlappingLabels: true },
      axisBorder: { show: false },
      axisTicks: { show: false },
      tickAmount: categorias.length > 10 ? 8 : undefined,
    },
    legend: { show: false },
    yaxis: { min: 0, forceNiceScale: true, labels: { style: { fontSize: '10px' }, formatter: inteiro } },
    tooltip: { ...base.tooltip, shared: true, intersect: false, y: { formatter: (v: number) => fmtNum(v) } },
  }
}

const dias = computed(() => ({
  opcoes: opcoes(props.movimento.dias_semana.map(d => DIAS_SEMANA_CURTOS[d.dia_semana] ?? '')),
  series: [{ name: nomeMedida.value, data: props.movimento.dias_semana.map(d => d[medida.value]) }],
}))

const horas = computed(() => ({
  opcoes: opcoes(props.movimento.horas.map(h => `${h.hora}h`)),
  series: [{ name: nomeMedida.value, data: props.movimento.horas.map(h => h[medida.value]) }],
}))

const melhorDia = computed(() => [...props.movimento.dias_semana].sort((a, b) => (b.visitas + b.contatos) - (a.visitas + a.contatos))[0])
const melhorHora = computed(() => [...props.movimento.horas].sort((a, b) => (b.visitas + b.contatos) - (a.visitas + a.contatos))[0])
</script>

<template>
  <div>
    <p v-if="!total" class="py-8 text-center text-xs text-slate-500 dark:text-slate-400">Nenhum movimento neste período.</p>
    <template v-else>
      <div class="flex flex-wrap gap-2 mb-3">
        <span v-if="melhorDia" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300">
          <i class="fa-solid fa-calendar-day text-[10px]" aria-hidden="true" />Dia mais movimentado: {{ DIAS_SEMANA_METRICAS[melhorDia.dia_semana] }}
        </span>
        <span v-if="melhorHora" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300">
          <i class="fa-solid fa-clock text-[10px]" aria-hidden="true" />Horário mais movimentado: {{ melhorHora.hora }}h às {{ melhorHora.hora + 1 }}h
        </span>
      </div>
      <div class="inline-flex items-center gap-0.5 p-0.5 mb-2 rounded-lg bg-slate-100 dark:bg-white/5" role="group" aria-label="O que os gráficos mostram">
        <button
          v-for="m in MEDIDAS"
          :key="m.value"
          type="button"
          class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition"
          :class="medida === m.value ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
          :aria-pressed="medida === m.value"
          @click="medida = m.value"
        >
          <span class="size-2.5 rounded-sm" :style="{ background: m.value === 'visitas' ? CORES_METRICAS.visitas : CORES_METRICAS.contatos }" />{{ m.label }}
        </button>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div class="lg:col-span-2 min-w-0">
          <p class="text-xs text-slate-500 dark:text-slate-400 mb-1">Dias da semana</p>
          <ClientOnly>
            <apexchart type="bar" :options="dias.opcoes" :series="dias.series" height="200" width="100%" />
          </ClientOnly>
        </div>
        <div class="lg:col-span-3 min-w-0">
          <p class="text-xs text-slate-500 dark:text-slate-400 mb-1">Horários (Brasília)</p>
          <ClientOnly>
            <apexchart type="bar" :options="horas.opcoes" :series="horas.series" height="200" width="100%" />
          </ClientOnly>
        </div>
      </div>
      <div v-if="movimento.picos.length" class="mt-3">
        <p class="text-xs text-slate-500 dark:text-slate-400 mb-1.5">Horários de pico</p>
        <ol class="flex flex-wrap gap-2">
          <li v-for="(p, i) in movimento.picos" :key="`${p.dia_semana}-${p.hora}`" class="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200">
            <span class="size-5 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-[10px] text-slate-500 dark:text-slate-400">{{ i + 1 }}</span>
            {{ DIAS_SEMANA_METRICAS[p.dia_semana] }}, {{ p.hora }}h
            <span class="text-slate-500 dark:text-slate-400 tabular-nums">· {{ fmtNum(p.visitas) }} visitas<template v-if="p.contatos">, {{ fmtNum(p.contatos) }} contatos</template></span>
          </li>
        </ol>
      </div>
    </template>
  </div>
</template>
