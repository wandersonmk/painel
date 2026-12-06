<script setup lang="ts">
/**
 * Gráfico das métricas por dia (ou por hora, num dia só): visitas (área) e
 * visitantes (linha) num eixo só; os contatos, bem menores, ganham um gráfico
 * próprio logo abaixo, com o mesmo eixo de datas (nunca dois eixos Y no mesmo).
 * ApexCharts, como o Dashboard do painel.
 */
const props = withDefaults(defineProps<{
  serie: PontoSerieMetricas[]
  porHora?: boolean
  altura?: number
}>(), { porHora: false, altura: 280 })

const { isDark } = useTheme()
const HORA_MS = 3_600_000

/** Instante do ponto em UTC (o eixo mostra com datetimeUTC: os dias já estão em Brasília) */
const xDe = (p: PontoSerieMetricas) => Date.parse(`${p.dia}T00:00:00Z`) + (p.hora ?? 0) * HORA_MS
function rotuloX(ms: number, longo = false): string {
  const d = new Date(ms)
  const dia = d.toISOString().slice(0, 10)
  if (props.porHora) return `${String(d.getUTCHours()).padStart(2, '0')}h`
  const curto = fmtDiaMetricas(dia)
  if (!longo) return curto
  return `${DIAS_SEMANA_CURTOS[d.getUTCDay() === 0 ? 7 : d.getUTCDay()]}, ${curto}`
}

const temDados = computed(() => props.serie.some(p => p.visitas || p.contatos || p.visitantes))

const series = computed(() => [
  { name: 'Visitas', type: 'area', data: props.serie.map(p => ({ x: xDe(p), y: p.visitas })) },
  { name: 'Visitantes', type: 'line', data: props.serie.map(p => ({ x: xDe(p), y: p.visitantes })) },
])
const seriesContatos = computed(() => [
  { name: 'Contatos', data: props.serie.map(p => ({ x: xDe(p), y: p.contatos })) },
])
const totalContatos = computed(() => props.serie.reduce((s, p) => s + p.contatos, 0))
/** O gráfico dos contatos fica com cerca de 1/3 da altura pedida */
const alturaContatos = computed(() => Math.max(90, Math.round(props.altura * 0.34)))
const alturaPrincipal = computed(() => props.altura - alturaContatos.value + 40)

const inteiro = (v: number) => (Number.isFinite(v) ? String(Math.round(v)) : '')
function eixoX() {
  return {
    type: 'datetime',
    labels: {
      datetimeUTC: true,
      hideOverlappingLabels: true,
      style: { fontSize: '10px' },
      formatter: (_: string, ms: number) => rotuloX(ms),
    },
    axisBorder: { show: false },
    axisTicks: { show: false },
    tooltip: { enabled: false },
  }
}

const opcoes = computed(() => {
  const base = opcoesBaseGraficoMetricas(isDark.value)
  return {
    ...base,
    chart: { ...base.chart, type: 'line', stacked: false },
    colors: [CORES_METRICAS.visitas, CORES_METRICAS.visitantes],
    stroke: { width: [2, 2], curve: 'smooth', dashArray: [0, 4] },
    fill: {
      type: ['gradient', 'solid'],
      opacity: [0.35, 1],
      gradient: { shadeIntensity: 0, opacityFrom: 0.35, opacityTo: 0.03, stops: [0, 95] },
    },
    legend: { show: false },
    markers: { size: props.serie.length <= 14 ? 3 : 0, strokeWidth: 0, hover: { size: 4 } },
    xaxis: eixoX(),
    yaxis: { min: 0, forceNiceScale: true, labels: { style: { fontSize: '10px' }, formatter: inteiro } },
    tooltip: {
      ...base.tooltip,
      shared: true,
      intersect: false,
      x: { formatter: (ms: number) => rotuloX(ms, true) },
      y: { formatter: (v: number) => fmtNum(v) },
    },
  }
})

const opcoesContatos = computed(() => {
  const base = opcoesBaseGraficoMetricas(isDark.value)
  return {
    ...base,
    chart: { ...base.chart, type: 'bar', stacked: false },
    colors: [CORES_METRICAS.contatos],
    legend: { show: false },
    plotOptions: { bar: { columnWidth: props.serie.length > 45 ? '70%' : '45%', borderRadius: 2 } },
    xaxis: eixoX(),
    yaxis: { min: 0, forceNiceScale: true, tickAmount: 2, labels: { style: { fontSize: '10px' }, formatter: inteiro } },
    tooltip: {
      ...base.tooltip,
      shared: true,
      intersect: false,
      x: { formatter: (ms: number) => rotuloX(ms, true) },
      y: { formatter: (v: number) => fmtNum(v) },
    },
  }
})
</script>

<template>
  <ClientOnly>
    <div v-if="temDados">
      <ul class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 mb-1">
        <li class="inline-flex items-center gap-1.5"><span class="h-2.5 w-4 rounded-sm" :style="{ background: CORES_METRICAS.visitas, opacity: 0.85 }" />Visitas</li>
        <li class="inline-flex items-center gap-1.5"><span class="w-4 border-t-2 border-dashed" :style="{ borderColor: CORES_METRICAS.visitantes }" />Visitantes</li>
      </ul>
      <div class="-mx-2">
        <apexchart type="line" :options="opcoes" :series="series" :height="alturaPrincipal" width="100%" />
      </div>
      <p class="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 -mt-1">
        <span class="h-2.5 w-1.5 rounded-sm" :style="{ background: CORES_METRICAS.contatos }" />{{ porHora ? 'Contatos por hora' : 'Contatos por dia' }}
        <span class="text-slate-400 dark:text-slate-500 tabular-nums">· {{ fmtNum(totalContatos) }} no período</span>
      </p>
      <div class="-mx-2">
        <apexchart type="bar" :options="opcoesContatos" :series="seriesContatos" :height="alturaContatos" width="100%" />
      </div>
    </div>
    <div v-else class="flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 gap-2" :style="{ height: `${altura}px` }">
      <i class="fa-solid fa-chart-line text-2xl text-slate-300 dark:text-slate-700" aria-hidden="true" />
      Nenhuma visita neste período.
    </div>
    <template #fallback>
      <div class="flex items-center justify-center text-slate-400 text-xs animate-pulse" :style="{ height: `${altura}px` }">Carregando gráfico…</div>
    </template>
  </ClientOnly>
</template>
