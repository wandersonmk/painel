<script setup lang="ts">
/**
 * Cliques por canal (WhatsApp, telefone, agenda, Instagram, como chegar,
 * compartilhar, banner). Com `divisao`, mostra quanto veio da página da loja e
 * quanto veio dos anúncios.
 */
const props = defineProps<{ canais: CanalMetricas[]; divisao?: boolean }>()

const maior = computed(() => Math.max(1, ...props.canais.map(c => c.total)))
/** Banner só aparece quando teve clique (o guia ainda não registra esse clique por loja) */
const visiveis = computed(() => props.canais.filter(c => c.canal !== 'banner_click' || c.total > 0))
</script>

<template>
  <ul class="space-y-2.5">
    <li v-for="c in visiveis" :key="c.canal" class="min-w-0">
      <div class="flex items-center gap-2 text-sm min-w-0">
        <i class="w-4 text-center text-[12px] shrink-0" :class="[CANAIS_METRICAS[c.canal]?.icone, CANAIS_METRICAS[c.canal]?.cor]" aria-hidden="true" />
        <span class="text-slate-700 dark:text-slate-200 truncate">{{ CANAIS_METRICAS[c.canal]?.rotulo ?? c.canal }}</span>
        <span v-if="CANAIS_METRICAS[c.canal]?.contato" class="hidden sm:inline text-[10px] px-1.5 py-px rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">contato</span>
        <span class="ml-auto shrink-0 tabular-nums" :class="c.total ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-slate-500'">{{ fmtNum(c.total) }}</span>
      </div>
      <div class="mt-1 ml-6 h-1.5 rounded-full bg-slate-100 dark:bg-white/5 overflow-hidden">
        <div v-if="c.total" class="h-full rounded-full" :class="CANAIS_METRICAS[c.canal]?.contato ? 'bg-emerald-500/80' : 'bg-slate-400/70 dark:bg-slate-500/70'" :style="{ width: `${Math.max(2, (c.total / maior) * 100)}%` }" />
      </div>
      <p v-if="divisao && c.total" class="mt-0.5 ml-6 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        {{ fmtNum(c.na_loja) }} na página da loja · {{ fmtNum(c.nos_anuncios) }} nos anúncios
      </p>
    </li>
  </ul>
</template>
