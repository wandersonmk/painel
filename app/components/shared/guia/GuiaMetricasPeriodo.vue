<script setup lang="ts">
/**
 * Escolha do período das métricas: 7, 30 ou 90 dias (até hoje) ou de/até.
 * As datas são dias de Brasília; "até" não passa de hoje e o período tem até 366 dias.
 */
const props = defineProps<{ modelValue: PeriodoMetricas; carregando?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [p: PeriodoMetricas]; atualizar: [] }>()

const ui = guiaUi
const hoje = hojeMetricas()

const OPCOES: Array<{ valor: PresetPeriodoMetricas; rotulo: string; curto: string }> = [
  { valor: 7, rotulo: '7 dias', curto: '7d' },
  { valor: 30, rotulo: '30 dias', curto: '30d' },
  { valor: 90, rotulo: '90 dias', curto: '90d' },
  { valor: 'personalizado', rotulo: 'Personalizado', curto: 'Datas' },
]

const de = ref(props.modelValue.de)
const ate = ref(props.modelValue.ate)
watch(() => props.modelValue, (p) => {
  de.value = p.de
  ate.value = p.ate
})

const erroDatas = computed(() => {
  if (props.modelValue.preset !== 'personalizado') return ''
  if (!de.value || !ate.value) return 'Escolha as duas datas.'
  if (de.value > ate.value) return 'A data inicial é depois da final.'
  if (ate.value > hoje) return 'A data final não pode passar de hoje.'
  if (diasNoPeriodo(de.value, ate.value) > 366) return 'Escolha até 366 dias.'
  return ''
})

function escolher(valor: PresetPeriodoMetricas) {
  if (valor === 'personalizado') {
    emit('update:modelValue', { ...props.modelValue, preset: 'personalizado' })
    return
  }
  emit('update:modelValue', periodoPreset(valor))
}

function aplicarDatas() {
  if (erroDatas.value) return
  if (de.value === props.modelValue.de && ate.value === props.modelValue.ate) return
  emit('update:modelValue', { preset: 'personalizado', de: de.value, ate: ate.value })
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/60 rounded-lg" role="radiogroup" aria-label="Período">
        <button
          v-for="o in OPCOES"
          :key="String(o.valor)"
          type="button"
          role="radio"
          :aria-checked="modelValue.preset === o.valor"
          class="px-2.5 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-normal transition-colors whitespace-nowrap"
          :class="modelValue.preset === o.valor
            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
          @click="escolher(o.valor)"
        >
          <span class="hidden sm:inline">{{ o.rotulo }}</span><span class="sm:hidden">{{ o.curto }}</span>
        </button>
      </div>

      <template v-if="modelValue.preset === 'personalizado'">
        <div class="flex items-center gap-1.5">
          <input v-model="de" type="date" :max="hoje" :class="[ui.input, 'h-9 w-[9.5rem] px-2']" aria-label="De" @change="aplicarDatas">
          <span class="text-xs text-slate-500 dark:text-slate-400">a</span>
          <input v-model="ate" type="date" :max="hoje" :class="[ui.input, 'h-9 w-[9.5rem] px-2']" aria-label="Até" @change="aplicarDatas">
        </div>
      </template>

      <button type="button" :class="[ui.botao, 'h-9 w-9 px-0 ml-auto']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="emit('atualizar')">
        <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
      </button>
    </div>
    <p class="text-xs text-slate-500 dark:text-slate-400">
      <template v-if="erroDatas"><span class="text-amber-700 dark:text-amber-400">{{ erroDatas }}</span></template>
      <template v-else>
        {{ rotuloPeriodo(modelValue.de, modelValue.ate) }}
        <span class="text-slate-400 dark:text-slate-500">· comparado com os {{ diasNoPeriodo(modelValue.de, modelValue.ate) === 1 ? 'dia anterior' : `${diasNoPeriodo(modelValue.de, modelValue.ate)} dias anteriores` }}</span>
      </template>
    </p>
  </div>
</template>
