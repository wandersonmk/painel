<script setup lang="ts">
/**
 * Prazo do destaque: 7, 15, 30, 60 ou 90 dias, sem prazo ou até uma data.
 * Estendendo um destaque que ainda vale com prazo, os dias somam ao fim atual.
 */
const props = defineProps<{
  atual?: Partial<EstadoDestaqueGuia> | null
  modo: 'novo' | 'estender'
}>()
const escolha = defineModel<EscolhaDestaque>({ required: true })

const fimAtual = computed(() => (props.modo === 'estender' && destaqueVigenteGuia(props.atual) ? props.atual?.featured_until ?? null : null))

const opcoes = computed<Array<{ rotulo: string; valor: PresetDestaque }>>(() => [
  ...PRAZOS_DESTAQUE.map(d => ({ rotulo: fimAtual.value ? `+${d} dias` : `${d} dias`, valor: d as PresetDestaque })),
  { rotulo: 'Sem prazo', valor: 'sem' },
  { rotulo: 'Escolher data', valor: 'data' },
])

function escolher(valor: PresetDestaque) {
  escolha.value = { preset: valor, data: valor === 'data' ? escolha.value.data : null }
}

const amanha = computed(() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return dataIsoLocal(d)
})

const ate = computed(() => fimDoDestaque(escolha.value, props.modo === 'estender' ? props.atual : null))
const resumo = computed(() => {
  if (ate.value === null) return { icone: 'fa-infinity', texto: 'Sem prazo: fica em destaque até alguém tirar.' }
  if (ate.value === undefined) return { icone: 'fa-calendar', texto: 'Escolha o último dia do destaque.' }
  const dias = diasAte(ate.value)
  const falta = dias === 0 ? 'termina hoje' : dias === 1 ? 'termina amanhã' : `${dias} dias a partir de hoje`
  return { icone: 'fa-calendar-check', texto: `Fica em destaque até ${fmtDataGuia(ate.value, 'longa')} (${falta}).` }
})
const ui = guiaUi
</script>

<template>
  <div class="space-y-3">
    <div>
      <p class="text-sm font-medium text-slate-900 dark:text-white">{{ modo === 'estender' ? 'Quanto tempo a mais?' : 'Por quanto tempo?' }}</p>
      <p v-if="fimAtual" class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
        Hoje o destaque vai até {{ fmtDataGuia(fimAtual) }}. Os dias somam a partir dessa data.
      </p>
      <p v-else-if="modo === 'estender'" class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
        Hoje o destaque não tem prazo. Escolha um prazo para ele terminar sozinho.
      </p>
    </div>

    <div class="grid grid-cols-3 sm:grid-cols-4 gap-2">
      <button
        v-for="o in opcoes"
        :key="String(o.valor)"
        type="button"
        class="h-9 rounded-md text-sm font-normal border transition-colors"
        :class="[
          escolha.preset === o.valor
            ? 'bg-purple-600 border-purple-600 text-white'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-purple-300 dark:hover:border-purple-500/40',
          o.valor === 'data' ? 'col-span-2 sm:col-span-1' : '',
        ]"
        :aria-pressed="escolha.preset === o.valor"
        @click="escolher(o.valor)"
      >
        {{ o.rotulo }}
      </button>
    </div>

    <div v-if="escolha.preset === 'data'">
      <label :class="ui.rotulo" for="guia-destaque-data">Último dia do destaque</label>
      <input
        id="guia-destaque-data"
        type="date"
        :min="amanha"
        :value="escolha.data ?? ''"
        :class="[ui.input, 'sm:w-56']"
        @input="escolha = { preset: 'data', data: ($event.target as HTMLInputElement).value || null }"
      >
    </div>

    <div class="flex items-start gap-2 rounded-md bg-slate-50 dark:bg-white/[0.04] px-3 py-2 text-sm text-slate-700 dark:text-slate-200">
      <i class="fa-solid mt-0.5 text-amber-500" :class="resumo.icone" aria-hidden="true" />
      <span>{{ resumo.texto }}</span>
    </div>
  </div>
</template>
