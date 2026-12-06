<script setup lang="ts">
/**
 * Um número das métricas do guia (visitas, contatos...) com a comparação com o
 * período anterior ("+12% vs. 7 dias antes").
 */
const props = defineProps<{
  rotulo: string
  /** classes do ícone FontAwesome (ex.: 'fa-solid fa-eye text-purple-500') */
  icone: string
  valor: number | null
  /** Valor do período anterior; undefined = sem comparação */
  anterior?: number | null
  /** Texto pronto no lugar do número (ex.: taxa "12,5%") */
  texto?: string
  /** Linha pequena embaixo (ex.: "12 na página da loja") */
  detalhe?: string
  dica?: string
  carregando?: boolean
  /** Comparação em pontos percentuais (taxas) em vez de % */
  pontos?: boolean
}>()

const ui = guiaUi

const comparacao = computed(() => {
  if (props.anterior === undefined || props.anterior === null || props.valor === null) return null
  if (props.pontos) {
    const dif = (props.valor - props.anterior) * 100
    if (Math.abs(dif) < 0.05) return { texto: 'igual', cls: 'text-slate-500 dark:text-slate-400', icone: 'fa-equals' }
    const texto = `${dif > 0 ? '+' : '−'}${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(Math.abs(dif))} p.p.`
    return dif > 0
      ? { texto, cls: 'text-emerald-600 dark:text-emerald-400', icone: 'fa-arrow-trend-up' }
      : { texto, cls: 'text-red-600 dark:text-red-400', icone: 'fa-arrow-trend-down' }
  }
  const v = variacao(props.valor, props.anterior)
  return v.texto ? v : null
})
</script>

<template>
  <div :class="[ui.card, 'px-4 py-3 min-w-0']" :title="dica">
    <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
      <i class="text-[11px] shrink-0" :class="icone" aria-hidden="true" />
      <span class="truncate">{{ rotulo }}</span>
    </p>
    <p class="mt-1 text-xl font-medium tabular-nums text-slate-900 dark:text-white">
      <span v-if="carregando" class="inline-block h-6 w-12 rounded bg-slate-100 dark:bg-white/5 animate-pulse align-middle" />
      <template v-else>{{ texto ?? fmtNum(valor) }}</template>
    </p>
    <div class="mt-0.5 min-h-[16px] text-[11px] flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span v-if="!carregando && comparacao" class="inline-flex items-center gap-1 tabular-nums" :class="comparacao.cls">
        <i v-if="comparacao.icone" class="fa-solid text-[9px]" :class="comparacao.icone" aria-hidden="true" />{{ comparacao.texto }}
      </span>
      <span v-if="!carregando && detalhe" class="text-slate-500 dark:text-slate-400 truncate">{{ detalhe }}</span>
    </div>
  </div>
</template>
