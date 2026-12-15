<script setup lang="ts">
/**
 * Compras de créditos pagas com Pix que a Agzap ainda não viu (15/12/2026), no topo de Parceiros.
 * Some sozinho quando não há nenhuma. O normal é só conferir e marcar como visto; em amarelo, o
 * pedido pago que não foi creditado.
 */
import { computed, onMounted, ref } from 'vue'
import { LABEL_CREDITO } from '~/composables/useParceiroLicencas'
import type { TipoCredito } from '~/composables/useParceiroLicencas'

interface CompraPix {
  id: string
  parceiro_id: string
  parceiro_nome: string
  status: 'liberado' | 'problema'
  problema: 'liberacao_falhou' | 'valor_diferente' | null
  itens: { tipo_credito: TipoCredito; quantidade: number }[]
  quantidade: number
  total: number
  valor_pago: number | null
  pago_em: string | null
}

const emit = defineEmits<{
  /** Créditos liberados por aqui: a lista de parceiros recarrega os saldos. */
  liberado: []
  /** Valor diferente: abre "Lançar créditos" deste parceiro. */
  lancar: [parceiroId: string]
}>()

const toast = useToast()
const compras = ref<CompraPix[]>([])
const emAndamento = ref<string | null>(null)
const confirmar = ref<CompraPix | null>(null)
// O mesmo número ao lado de "Parceiros" no menu (AppSidebar)
const novas = useState<number>('parceiros_compras_pix', () => 0)

async function carregar() {
  try {
    const r = await $fetch<{ success: boolean; data?: { pedidos: CompraPix[] } }>('/api/admin/pedidos-credito', { headers: await useAdminAuthHeaders() })
    if (!r.success || !r.data) throw new Error()
    compras.value = r.data.pedidos
    novas.value = r.data.pedidos.length
  }
  catch {
    toast.error('Não foi possível carregar as compras com Pix')
  }
}
onMounted(carregar)
defineExpose({ carregar })

async function agir(compra: CompraPix, acao: 'visto' | 'liberar' | 'liberar_manual') {
  if (emAndamento.value) return
  emAndamento.value = compra.id
  confirmar.value = null
  try {
    const r = await $fetch<{ success: boolean; error?: string }>('/api/admin/pedidos-credito', {
      method: 'POST',
      body: { id: compra.id, acao },
      headers: await useAdminAuthHeaders(),
    })
    if (!r.success) throw new Error(r.error)
    if (acao !== 'visto') {
      toast.success('Créditos liberados')
      emit('liberado')
    }
  }
  catch (e: any) {
    toast.error(e?.data?.statusMessage || e?.message || 'Não foi possível concluir. Tente de novo.')
  }
  finally {
    emAndamento.value = null
    await carregar()
  }
}

const fmtBRL = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
const quando = (s: string | null) => {
  if (!s) return ''
  const d = new Date(s)
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
const lista = (c: CompraPix) => c.itens.map(i => `${i.quantidade} ${LABEL_CREDITO[i.tipo_credito] ?? i.tipo_credito}`).join(', ')
function texto(c: CompraPix) {
  if (c.status === 'liberado') return `Pagamento aprovado e créditos liberados: ${lista(c)}.`
  if (c.problema === 'valor_diferente') {
    return `Pagou ${c.valor_pago === null ? 'um valor não informado' : fmtBRL(c.valor_pago)}, mas o pedido era de ${fmtBRL(c.total)}. Nada foi liberado: ${lista(c)}.`
  }
  return `Pagamento aprovado, mas os créditos ainda não foram liberados: ${lista(c)}.`
}
const creditos = (n: number) => `${n} crédito${n === 1 ? '' : 's'}`
const botaoNeutro = 'h-9 px-3.5 rounded-lg text-[13px] border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-60 transition-colors'
const resumo = computed(() => `${compras.value.length} ${compras.value.length === 1 ? 'nova' : 'novas'}`)
</script>

<template>
  <section
    v-if="compras.length"
    aria-label="Compras de créditos por Pix"
    class="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
  >
    <div class="flex items-baseline justify-between gap-3 px-4 py-3">
      <h2 class="text-sm font-medium text-slate-900 dark:text-white">Compras de créditos por Pix</h2>
      <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ resumo }}</span>
    </div>
    <ul class="max-h-[26rem] overflow-y-auto">
      <li
        v-for="c in compras"
        :key="c.id"
        class="flex gap-3 px-4 py-3.5 border-t border-slate-100 dark:border-white/5"
        :class="c.status === 'problema' ? 'bg-amber-50 dark:bg-amber-500/10' : ''"
      >
        <span
          class="size-9 rounded-lg flex items-center justify-center shrink-0"
          :class="c.status === 'problema'
            ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400'
            : 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'"
        >
          <i :class="c.status === 'problema' ? 'fa-solid fa-triangle-exclamation' : 'fa-brands fa-pix'" aria-hidden="true" />
        </span>
        <div class="flex-1 min-w-0 space-y-1">
          <div class="flex items-baseline justify-between gap-3">
            <p class="text-sm font-medium text-slate-900 dark:text-white truncate">{{ c.parceiro_nome }}</p>
            <p class="text-sm font-medium tabular-nums text-slate-900 dark:text-white shrink-0">{{ fmtBRL(c.total) }}</p>
          </div>
          <p class="text-sm text-slate-700 dark:text-slate-300">{{ texto(c) }}</p>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ quando(c.pago_em) }}</span>
            <div class="flex flex-wrap gap-2">
              <button
                v-if="c.problema === 'liberacao_falhou'"
                type="button"
                :disabled="emAndamento !== null"
                :class="botaoNeutro"
                @click="confirmar = c"
              >Liberar à mão</button>
              <button
                v-else
                type="button"
                :disabled="emAndamento !== null"
                :class="botaoNeutro"
                @click="agir(c, 'visto')"
              >{{ c.problema === 'valor_diferente' ? 'Já resolvi' : 'Marcar como visto' }}</button>
              <button
                v-if="c.status === 'problema'"
                type="button"
                :disabled="emAndamento !== null"
                class="h-9 px-3.5 rounded-lg text-[13px] font-medium bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-60 transition-colors"
                @click="c.problema === 'valor_diferente' ? emit('lancar', c.parceiro_id) : agir(c, 'liberar')"
              >{{ c.problema === 'valor_diferente' ? 'Lançar créditos' : emAndamento === c.id ? 'Liberando...' : `Liberar ${creditos(c.quantidade)}` }}</button>
            </div>
          </div>
        </div>
      </li>
    </ul>

    <AdminConfirmacaoModal
      :show="!!confirmar"
      title="Liberar à mão"
      :message="confirmar ? `Use só se você viu o comprovante: os créditos entram sem conferir o Pix na Woovi, e este pedido não credita de novo depois. Liberar ${creditos(confirmar.quantidade)} (${fmtBRL(confirmar.total)}) para` : ''"
      :cliente-nome="confirmar?.parceiro_nome"
      confirm-label="Liberar à mão"
      @close="confirmar = null"
      @confirm="confirmar && agir(confirmar, 'liberar_manual')"
    />
  </section>
</template>
