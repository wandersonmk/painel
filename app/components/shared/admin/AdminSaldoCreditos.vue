<script setup lang="ts">
/**
 * Saldo de créditos de um parceiro em cards, um por plano, com 30 dias e 12 meses lado a lado
 * (15/12/2026). Plano sem saldo fica neutro: a cor mostra de longe onde há crédito.
 */
import { computed } from 'vue'
import { PLANOS_PARCEIRO, creditoDoPlano } from '~/composables/useParceiroLicencas'
import type { PlanoCodigo, SaldosCredito } from '~/composables/useParceiroLicencas'

const props = defineProps<{ saldos: Partial<SaldosCredito> }>()

const ESTILOS: Record<PlanoCodigo, { icone: string; card: string; chip: string }> = {
  start: {
    icone: 'fa-seedling',
    card: 'from-sky-100/80 to-white border-sky-200 dark:from-sky-500/[0.16] dark:to-slate-900 dark:border-sky-500/25',
    chip: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  pro: {
    icone: 'fa-rocket',
    card: 'from-purple-100 to-white border-purple-200 dark:from-purple-500/[0.18] dark:to-slate-900 dark:border-purple-500/25',
    chip: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  },
  enterprise: {
    icone: 'fa-building',
    card: 'from-emerald-100/80 to-white border-emerald-200 dark:from-emerald-500/[0.16] dark:to-slate-900 dark:border-emerald-500/25',
    chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  delivery_ate500: {
    icone: 'fa-motorcycle',
    card: 'from-orange-100/80 to-white border-orange-200 dark:from-orange-500/[0.16] dark:to-slate-900 dark:border-orange-500/25',
    chip: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  },
  delivery_acima500: {
    icone: 'fa-motorcycle',
    card: 'from-amber-100/80 to-white border-amber-200 dark:from-amber-500/[0.14] dark:to-slate-900 dark:border-amber-500/25',
    chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
}
const NEUTRO = {
  card: 'from-slate-50 to-white border-slate-200 dark:from-white/[0.03] dark:to-slate-900 dark:border-slate-800',
  chip: 'bg-slate-200/60 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400',
}

const cards = computed(() => PLANOS_PARCEIRO.map((p) => {
  const periodos = ([1, 12] as const).map(meses => ({
    rotulo: meses === 1 ? '30 dias' : '12 meses',
    saldo: Number(props.saldos[creditoDoPlano(p.codigo, meses)] ?? 0),
  }))
  const estilo = ESTILOS[p.codigo]
  const temSaldo = periodos.some(x => x.saldo > 0)
  return { codigo: p.codigo, nome: p.nome, periodos, icone: estilo.icone, ...(temSaldo ? { card: estilo.card, chip: estilo.chip } : NEUTRO) }
}))
const total = computed(() => cards.value.reduce((s, c) => s + c.periodos.reduce((t, p) => t + p.saldo, 0), 0))
</script>

<template>
  <section aria-label="Saldo de créditos">
    <div class="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 class="text-sm font-medium text-slate-900 dark:text-white">Saldo de créditos</h3>
      <p class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ total === 1 ? '1 crédito disponível' : `${total} créditos disponíveis` }}</p>
    </div>
    <ul class="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
      <li
        v-for="c in cards"
        :key="c.codigo"
        class="min-w-0 rounded-xl border bg-gradient-to-br p-3.5 last:col-span-2 lg:last:col-span-1"
        :class="c.card"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="size-8 rounded-lg flex items-center justify-center shrink-0 text-xs" :class="c.chip">
            <i class="fa-solid" :class="c.icone" aria-hidden="true" />
          </span>
          <p class="text-[13px] leading-tight text-slate-700 dark:text-slate-200">{{ c.nome }}</p>
        </div>
        <dl class="mt-3 grid grid-cols-2 gap-3">
          <div v-for="p in c.periodos" :key="p.rotulo" class="flex flex-col-reverse">
            <dt class="text-xs text-slate-500 dark:text-slate-400">{{ p.rotulo }}</dt>
            <dd
              class="font-display text-2xl leading-8 font-medium"
              :class="p.saldo > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-400 dark:text-slate-600'"
            >{{ p.saldo }}</dd>
          </div>
        </dl>
      </li>
    </ul>
  </section>
</template>
