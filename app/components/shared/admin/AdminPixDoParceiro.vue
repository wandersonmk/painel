<script setup lang="ts">
/**
 * Pix recentes do parceiro, no topo da janela "Lançar créditos" (15/12/2026). Evita o crédito em
 * dobro: mostra o Pix que já entrou sozinho e deixa liberar por aqui o que foi pago e não entrou,
 * em vez de lançar à mão um crédito que o sistema ainda pode liberar.
 */
import { computed, ref, watch } from 'vue'
import { LABEL_CREDITO } from '~/composables/useParceiroLicencas'
import type { TipoCredito } from '~/composables/useParceiroLicencas'

interface PedidoPix {
  id: string
  status: 'aguardando' | 'liberado' | 'problema' | 'expirado'
  problema: 'liberacao_falhou' | 'valor_diferente' | 'pix_nao_gerado' | null
  itens: { tipo_credito: TipoCredito; quantidade: number }[]
  quantidade: number
  total: number
  valor_pago: number | null
  pago_em: string | null
  criado_em: string
  expira_em: string | null
}

const props = defineProps<{ parceiroId: string; parceiroNome: string }>()
const emit = defineEmits<{
  /** Os créditos entraram por aqui: saldos e histórico recarregam. */
  liberado: []
}>()

const toast = useToast()
const pedidos = ref<PedidoPix[]>([])
const emAndamento = ref<string | null>(null)
const confirmar = ref<PedidoPix | null>(null)

async function buscar(id: string) {
  const r = await $fetch<{ success: boolean; data?: { pedidos: PedidoPix[] } }>('/api/admin/pedidos-credito', {
    query: { parceiroId: id },
    headers: await useAdminAuthHeaders(),
  })
  return r.data?.pedidos ?? []
}

const venceu = (p: PedidoPix) => p.status === 'aguardando' && !!p.expira_em && new Date(p.expira_em).getTime() <= Date.now()

/**
 * O QR venceu, mas o pedido ainda está aberto no banco: pergunta à Woovi antes de tirar da tela.
 * Sem pagamento, vira vencido e some. Se foi pago e o aviso se perdeu, o crédito entra agora, em
 * vez de a Agzap lançar à mão e a conferência diária creditar de novo.
 */
async function conferirVencidos(id: string, lista: PedidoPix[]) {
  const vencidos = lista.filter(venceu)
  if (!vencidos.length) return lista
  const headers = await useAdminAuthHeaders()
  const pagos = await Promise.all(vencidos.map(p =>
    $fetch('/api/admin/pedidos-credito', { method: 'POST', body: { id: p.id, acao: 'liberar' }, headers }).then(() => true, () => false)))
  if (pagos.some(Boolean)) emit('liberado')
  return await buscar(id)
}

async function carregar() {
  const id = props.parceiroId
  pedidos.value = []
  try {
    const lista = await conferirVencidos(id, await buscar(id))
    if (id === props.parceiroId) pedidos.value = lista
  }
  catch {
    toast.error('Não consegui conferir os Pix deste parceiro. Veja o histórico antes de lançar.')
  }
}
watch(() => props.parceiroId, carregar, { immediate: true })

async function agir(p: PedidoPix, acao: 'liberar' | 'liberar_manual') {
  if (emAndamento.value) return
  emAndamento.value = p.id
  confirmar.value = null
  try {
    const r = await $fetch<{ success: boolean; error?: string; repetida?: boolean }>('/api/admin/pedidos-credito', {
      method: 'POST',
      body: { id: p.id, acao },
      headers: await useAdminAuthHeaders(),
    })
    if (!r.success) throw new Error(r.error)
    toast.success(r.repetida ? 'Este Pix já tinha entrado' : 'Créditos liberados')
    emit('liberado')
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
const quando = (s: string) => {
  const d = new Date(s)
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
const lista = (p: PedidoPix) => p.itens.map(i => `${i.quantidade} ${LABEL_CREDITO[i.tipo_credito] ?? i.tipo_credito}`).join(', ')
const creditos = (n: number) => `${n} crédito${n === 1 ? '' : 's'}`

// Pago e não creditado vem antes. Pix vencido sem pagamento não aparece.
const abertos = computed(() => pedidos.value
  .filter(p => p.status === 'aguardando' || p.status === 'problema')
  .sort((a, b) => Number(b.status === 'problema') - Number(a.status === 'problema'))
  .slice(0, 3))
const entraram = computed(() => pedidos.value.filter(p => p.status === 'liberado').slice(0, 3))

function texto(p: PedidoPix) {
  if (p.problema === 'valor_diferente') return `Pagou ${p.valor_pago === null ? 'outro valor' : fmtBRL(p.valor_pago)} em um pedido de ${fmtBRL(p.total)}. Este não entra sozinho: lance abaixo o que combinar.`
  if (p.status === 'problema') return 'Foi pago, mas os créditos não entraram.'
  if (venceu(p)) return `Venceu em ${quando(p.expira_em!)} e não consegui conferir na Woovi. Confira o Pix antes de lançar à mão.`
  return `Gerado em ${quando(p.criado_em)}, ainda sem pagamento confirmado. Se o parceiro já pagou, confira por aqui.`
}
</script>

<template>
  <div v-if="abertos.length || entraram.length" class="space-y-2">
    <div
      v-for="p in abertos"
      :key="p.id"
      class="rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-3 space-y-2"
    >
      <div class="flex items-baseline justify-between gap-3">
        <p class="text-sm font-medium text-slate-900 dark:text-white"><i class="fa-brands fa-pix text-xs mr-1.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />Pix de {{ fmtBRL(p.total) }}</p>
        <p class="text-xs text-slate-600 dark:text-slate-300 text-right">{{ lista(p) }}</p>
      </div>
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <p class="text-xs leading-relaxed text-slate-700 dark:text-slate-300">{{ texto(p) }}</p>
        <div v-if="p.problema !== 'valor_diferente'" class="flex gap-2 shrink-0">
          <button
            type="button"
            :disabled="emAndamento !== null"
            class="flex-1 sm:flex-none h-9 px-3 rounded-lg text-[13px] whitespace-nowrap border border-slate-300 dark:border-white/15 bg-white dark:bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-60 transition-colors"
            @click="confirmar = p"
          >Liberar à mão</button>
          <button
            type="button"
            :disabled="emAndamento !== null"
            class="flex-1 sm:flex-none h-9 px-3 rounded-lg text-[13px] font-medium whitespace-nowrap bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-60 transition-colors"
            @click="agir(p, 'liberar')"
          >{{ emAndamento === p.id ? 'Conferindo...' : 'Conferir o Pix' }}</button>
        </div>
      </div>
    </div>

    <p
      v-for="p in entraram"
      :key="p.id"
      class="flex items-start gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-800 dark:text-emerald-300"
    >
      <i class="fa-solid fa-circle-check mt-0.5" aria-hidden="true" />
      <span>O Pix de {{ fmtBRL(p.total) }} pago em {{ quando(p.pago_em ?? p.criado_em) }} já entrou ({{ lista(p) }}). Não lance de novo.</span>
    </p>

    <AdminConfirmacaoModal
      :show="!!confirmar"
      title="Liberar à mão"
      :message="confirmar ? `Use só se você viu o comprovante: os créditos entram sem conferir o Pix na Woovi, e este pedido não credita de novo depois. Liberar ${creditos(confirmar.quantidade)} (${fmtBRL(confirmar.total)}) para` : ''"
      :cliente-nome="parceiroNome"
      confirm-label="Liberar à mão"
      @close="confirmar = null"
      @confirm="confirmar && agir(confirmar, 'liberar_manual')"
    />
  </div>
</template>
