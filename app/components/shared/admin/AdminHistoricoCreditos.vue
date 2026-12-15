<script setup lang="ts">
/**
 * Histórico de créditos de um parceiro (15/12/2026), na linha aberta de Parceiros: o que entrou por
 * Pix, o que a Agzap lançou no painel e o que foi usado em cliente. Uma compra por Pix com vários
 * créditos é um pagamento só, então vira uma linha só.
 */
import { computed, ref } from 'vue'
import { LABEL_CREDITO } from '~/composables/useParceiroLicencas'
import type { TipoCredito } from '~/composables/useParceiroLicencas'

interface Movimentacao {
  id: string
  tipo_credito: TipoCredito
  quantidade: number
  operacao: string
  origem: 'pix' | 'agzap' | 'uso'
  pedido_id: string | null
  lancado_por: string | null
  empresa_nome: string | null
  referencia: string | null
  valor_pago: number | null
  descricao: string | null
  created_at: string
}

const props = defineProps<{ movimentacoes: Movimentacao[] }>()

interface Linha {
  id: string
  origem: Movimentacao['origem']
  data: string
  itens: { tipo: TipoCredito; quantidade: number }[]
  quantidade: number
  valor: number
  titulo: string
  /** Cortesia, estorno ou retirada. Compra paga já mostra o valor. */
  selo: { texto: string; cls: string } | null
  detalhes: string[]
}

const AMBAR = 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
const VERMELHO = 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400'
const CINZA = 'bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-slate-300'

function seloDe(m: Movimentacao): Linha['selo'] {
  if (m.origem !== 'agzap') return null
  const pago = Number(m.valor_pago ?? 0) > 0
  if (m.quantidade < 0) return pago ? { texto: 'Estorno', cls: VERMELHO } : { texto: 'Retirada sem reembolso', cls: AMBAR }
  if (m.operacao === 'correcao') return { texto: 'Correção', cls: CINZA }
  if (m.operacao === 'migracao') return { texto: 'Migração', cls: CINZA }
  return pago ? null : { texto: 'Cortesia', cls: AMBAR }
}

const linhas = computed<Linha[]>(() => {
  const saida: Linha[] = []
  const porPedido = new Map<string, Linha>()
  for (const m of props.movimentacoes) {
    const item = { tipo: m.tipo_credito, quantidade: Number(m.quantidade) }
    const aberta = m.pedido_id ? porPedido.get(m.pedido_id) : undefined
    if (aberta) {
      aberta.itens.push(item)
      aberta.quantidade += item.quantidade
      aberta.valor += Number(m.valor_pago ?? 0)
      continue
    }
    const linha: Linha = {
      id: m.pedido_id ?? m.id,
      origem: m.origem,
      data: m.created_at,
      itens: [item],
      quantidade: item.quantidade,
      valor: Number(m.valor_pago ?? 0),
      titulo: m.origem === 'pix' ? 'Comprou por Pix' : m.origem === 'uso' ? (m.empresa_nome ?? 'Usado em cliente') : 'Lançado pela Agzap',
      selo: seloDe(m),
      detalhes: m.origem === 'pix'
        ? [m.lancado_por ? `Liberado por ${m.lancado_por}` : 'Entrou sozinho']
        : m.origem === 'uso'
          ? ['Usado para renovar o cliente']
          : [m.lancado_por ? `Por ${m.lancado_por}` : '', m.referencia ?? '', m.descricao ?? ''].filter(Boolean),
    }
    if (m.pedido_id) porPedido.set(m.pedido_id, linha)
    saida.push(linha)
  }
  const ordem = Object.keys(LABEL_CREDITO)
  for (const l of saida) l.itens.sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo))
  return saida
})

const FILTROS = [
  { id: 'entradas', rotulo: 'Entradas', cabe: (l: Linha) => l.quantidade > 0 },
  { id: 'pix', rotulo: 'Por Pix', cabe: (l: Linha) => l.origem === 'pix' },
  { id: 'agzap', rotulo: 'Pela Agzap', cabe: (l: Linha) => l.origem === 'agzap' },
  { id: 'uso', rotulo: 'Usados', cabe: (l: Linha) => l.origem === 'uso' },
  { id: 'tudo', rotulo: 'Tudo', cabe: () => true },
] as const
const filtro = ref<(typeof FILTROS)[number]['id']>('entradas')
const contagem = computed(() => Object.fromEntries(FILTROS.map(f => [f.id, linhas.value.filter(f.cabe).length])) as Record<string, number>)
const visiveis = computed(() => linhas.value.filter(FILTROS.find(f => f.id === filtro.value)!.cabe))

/** O que entrou, separado por caminho, e o que foi usado. Estorno e retirada ficam só na lista. */
const RESUMO = [
  { origem: 'pix', rotulo: 'Entrou por Pix', card: 'from-emerald-100/80 to-white border-emerald-200 dark:from-emerald-500/[0.16] dark:to-slate-900 dark:border-emerald-500/25', chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  { origem: 'agzap', rotulo: 'Lançado pela Agzap', card: 'from-purple-100 to-white border-purple-200 dark:from-purple-500/[0.18] dark:to-slate-900 dark:border-purple-500/25', chip: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  { origem: 'uso', rotulo: 'Usado em clientes', card: 'from-slate-100 to-white border-slate-200 dark:from-white/[0.05] dark:to-slate-900 dark:border-slate-800', chip: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
] as const
const resumo = computed(() => RESUMO.map((r) => {
  const l = linhas.value.filter(x => x.origem === r.origem && (r.origem === 'uso' || x.quantidade > 0))
  return { ...r, quantidade: Math.abs(l.reduce((s, x) => s + x.quantidade, 0)), valor: l.reduce((s, x) => s + x.valor, 0) }
}))

const ICONES: Record<Linha['origem'], { icone: string; cls: string }> = {
  pix: { icone: 'fa-brands fa-pix', cls: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  agzap: { icone: 'fa-solid fa-user-pen', cls: 'bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  uso: { icone: 'fa-solid fa-rotate', cls: 'bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400' },
}

const fmtBRL = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
const quando = (s: string) => {
  const d = new Date(s)
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
const plural = (n: number) => `${n} crédito${Math.abs(n) === 1 ? '' : 's'}`
const sinal = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`
</script>

<template>
  <section class="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0" aria-label="Histórico de créditos">
    <div class="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <h3 class="text-sm font-medium text-slate-900 dark:text-white">Histórico de créditos</h3>
      <div class="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5" role="group" aria-label="Filtrar o histórico">
        <button
          v-for="f in FILTROS"
          :key="f.id"
          type="button"
          :aria-pressed="filtro === f.id"
          class="h-8 px-3 rounded-full border text-xs whitespace-nowrap transition-colors"
          :class="filtro === f.id
            ? 'border-purple-400 dark:border-purple-500/50 bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300'
            : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-white/20'"
          @click="filtro = f.id"
        >{{ f.rotulo }} <span class="tabular-nums opacity-70">{{ contagem[f.id] }}</span></button>
      </div>
    </div>

    <ul v-if="linhas.length" class="grid sm:grid-cols-3 gap-3 p-4 border-b border-slate-100 dark:border-slate-800" aria-label="Resumo">
      <li v-for="r in resumo" :key="r.origem" class="min-w-0 flex items-center gap-3 rounded-xl border bg-gradient-to-br px-3.5 py-3" :class="r.card">
        <span class="size-8 rounded-lg flex items-center justify-center shrink-0 text-xs" :class="r.chip">
          <i :class="ICONES[r.origem].icone" aria-hidden="true" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-xs text-slate-500 dark:text-slate-400">{{ r.rotulo }}</p>
          <p class="text-sm font-medium tabular-nums" :class="r.quantidade ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'">{{ r.quantidade ? plural(r.quantidade) : 'Nenhum' }}</p>
        </div>
        <p v-if="r.valor" class="shrink-0 text-sm tabular-nums text-slate-700 dark:text-slate-200">{{ fmtBRL(r.valor) }}</p>
      </li>
    </ul>

    <p v-if="!visiveis.length" class="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
      {{ linhas.length ? 'Nada neste filtro.' : 'Nenhum crédito lançado ainda.' }}
    </p>
    <ul v-else class="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
      <li v-for="l in visiveis" :key="l.id" class="flex gap-3 px-4 py-3">
        <span class="size-8 rounded-lg flex items-center justify-center shrink-0 text-xs" :class="ICONES[l.origem].cls">
          <i :class="ICONES[l.origem].icone" aria-hidden="true" />
        </span>
        <div class="flex-1 min-w-0 grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div class="min-w-0">
            <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-900 dark:text-white">
              {{ l.titulo }}
              <span v-if="l.selo" class="px-1.5 py-0.5 rounded text-[11px] leading-none whitespace-nowrap" :class="l.selo.cls">{{ l.selo.texto }}</span>
            </p>
            <p class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ quando(l.data) }}</p>
          </div>
          <div class="min-w-0">
            <p class="flex flex-wrap gap-x-3 gap-y-0.5 text-sm tabular-nums">
              <span v-for="i in l.itens" :key="i.tipo" class="whitespace-nowrap text-slate-700 dark:text-slate-200">
                <span class="font-medium" :class="i.quantidade > 0 ? 'text-emerald-700 dark:text-emerald-400' : l.origem === 'uso' ? 'text-slate-500 dark:text-slate-400' : 'text-red-600 dark:text-red-400'">{{ sinal(i.quantidade) }}</span>
                {{ LABEL_CREDITO[i.tipo] ?? i.tipo }}
              </span>
            </p>
            <p v-if="l.detalhes.length" class="text-xs text-slate-500 dark:text-slate-400 break-words">{{ l.detalhes.join(' · ') }}</p>
          </div>
        </div>
        <p class="shrink-0 sm:min-w-24 text-sm tabular-nums text-right" :class="l.valor ? (l.quantidade < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white') : 'text-slate-400 dark:text-slate-500'">
          {{ l.valor ? `${l.quantidade < 0 ? '− ' : ''}${fmtBRL(l.valor)}` : '—' }}
        </p>
      </li>
    </ul>
  </section>
</template>
