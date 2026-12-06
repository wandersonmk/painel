<script setup lang="ts">
/**
 * De onde vieram as visitas (?origem= do guia: busca, categoria, destaque,
 * banner, favoritos...), com a parte de cada uma e os contatos que vieram dela.
 */
const props = defineProps<{
  origens: OrigemMetricas[]
  /** Quantas mostrar antes do "ver todas" (sem limite = todas) */
  limite?: number
}>()

const todas = ref(false)
const visiveis = computed(() => (props.limite && !todas.value ? props.origens.slice(0, props.limite) : props.origens))
const escondidas = computed(() => props.origens.length - visiveis.value.length)

const total = computed(() => props.origens.reduce((s, o) => s + o.visitas, 0))
const maior = computed(() => Math.max(1, ...props.origens.map(o => o.visitas)))
</script>

<template>
  <div>
    <p v-if="!origens.length" class="py-8 text-center text-xs text-slate-500 dark:text-slate-400">Nenhuma visita neste período.</p>
    <ul v-else class="space-y-2.5">
      <li v-for="o in visiveis" :key="o.origem" class="min-w-0" :title="origemInfo(o.origem).dica">
        <div class="flex items-center gap-2 text-sm min-w-0">
          <i class="fa-solid w-4 text-center text-[11px] text-slate-400 shrink-0" :class="origemInfo(o.origem).icone" aria-hidden="true" />
          <span class="text-slate-700 dark:text-slate-200 truncate">{{ origemInfo(o.origem).rotulo }}</span>
          <span class="ml-auto shrink-0 tabular-nums text-slate-900 dark:text-white">{{ fmtNum(o.visitas) }}</span>
          <span class="w-12 shrink-0 text-right text-xs tabular-nums text-slate-500 dark:text-slate-400">{{ fmtPct(total ? o.visitas / total : 0) }}</span>
        </div>
        <div class="mt-1 ml-6 flex items-center gap-2">
          <div class="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-white/5 overflow-hidden">
            <div class="h-full rounded-full bg-purple-500/80" :style="{ width: `${Math.max(2, (o.visitas / maior) * 100)}%` }" />
          </div>
          <span class="w-24 shrink-0 text-right text-[11px] tabular-nums" :class="o.contatos ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'">
            {{ o.contatos === 1 ? '1 contato' : `${fmtNum(o.contatos)} contatos` }}
          </span>
        </div>
      </li>
    </ul>
    <button
      v-if="escondidas > 0 || (todas && limite && origens.length > limite)"
      type="button"
      class="mt-3 text-xs text-purple-600 dark:text-purple-300 hover:underline"
      @click="todas = !todas"
    >
      {{ todas ? 'Mostrar menos' : `Ver mais ${escondidas} ${escondidas === 1 ? 'origem' : 'origens'}` }}
    </button>
  </div>
</template>
