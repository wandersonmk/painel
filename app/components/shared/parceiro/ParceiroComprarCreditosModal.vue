<script setup lang="ts">
/**
 * Comprar créditos com Pix (15/12/2026): escolher > QR Code > pagamento aprovado.
 * A tela só manda quantidades. O preço, o valor cobrado e a liberação são do banco, então nada do
 * que aparece aqui muda o que o parceiro recebe. Fechar com o QR aberto não perde nada: ao voltar,
 * a janela oferece o mesmo Pix enquanto ele valer.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CREDITOS, LABEL_CREDITO, PLANOS_PARCEIRO, TIPOS_CREDITO, linkSuporteAgzap, saldosVazios,
} from '~/composables/useParceiroLicencas'
import type { PrecoLicenca, TipoCredito } from '~/composables/useParceiroLicencas'

interface PedidoPix {
  id: string
  status: 'aguardando' | 'liberado' | 'problema' | 'expirado'
  itens: { tipo_credito: TipoCredito; quantidade: number; preco_unitario: number; total: number; saldo: number | null }[]
  quantidade: number
  total: number
  brCode: string | null
  qrImagem: string | null
  expiraEm: string | null
}

const props = defineProps<{
  show: boolean
  parceiroNome?: string
  /** Opcional: a tela que já carregou os preços passa e evita nova requisição. */
  precos?: PrecoLicenca[]
}>()

const emit = defineEmits<{
  close: []
  /** Os créditos entraram: a tela recarrega saldo e extrato. */
  comprado: []
}>()

const supabase = useSupabaseClient()
const route = useRoute()
const { precos: precosCarregados, loadCreditos } = useParceiroLicencas()
const precos = computed(() => props.precos?.length ? props.precos : precosCarregados.value)

type Etapa = 'escolher' | 'qr' | 'pago' | 'problema'
const etapa = ref<Etapa>('escolher')
const pedido = ref<PedidoPix | null>(null)
/** QR que ficou aberto de outra vez */
const pendente = ref<PedidoPix | null>(null)
const erro = ref('')
const gerando = ref(false)
const conferindo = ref(false)
const copiado = ref(false)

const quantidades = ref<Record<TipoCredito, number>>(saldosVazios())
// São 10 créditos: 5 por período, em abas. O total soma os dois.
const periodo = ref<1 | 12>(1)

// A carga acontece aqui, e não ao abrir a janela: dentro do watch o useSupabaseClient() do
// composable roda fora do contexto do Nuxt e o preço aparecia zerado.
onMounted(() => {
  if (!props.precos?.length) loadCreditos()
})

const fmtBRL = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
const centavos = (v: number) => Math.round(v * 100)

// ───────── Escolha e preço (a mesma conta do banco) ─────────
function definirQtd(tipo: TipoCredito, valor: number) {
  quantidades.value[tipo] = Math.min(999, Math.max(0, Math.trunc(Number(valor) || 0)))
}
function ajustar(tipo: TipoCredito, delta: number) {
  definirQtd(tipo, quantidades.value[tipo] + delta)
}

const faixasDe = (tipo: TipoCredito) => precos.value
  .filter(p => p.tipo_credito === tipo)
  .sort((a, b) => a.quantidade_min - b.quantidade_min)

/** Preço da faixa de maior quantidade_min que cabe na quantidade pedida. */
function precoDe(tipo: TipoCredito, qtd: number) {
  const faixas = faixasDe(tipo)
  const faixa = faixas.filter(f => f.quantidade_min <= qtd).pop() ?? faixas[0]
  return faixa ? Number(faixa.preco_unitario) : 0
}

/** "Leve mais 2 e o preço cai": só quando a próxima faixa existe e compensa. */
function proximaFaixa(tipo: TipoCredito, qtd: number, unitario: number) {
  if (qtd < 1) return null
  const proxima = faixasDe(tipo).find(p => p.quantidade_min > qtd)
  if (!proxima || Number(proxima.preco_unitario) >= unitario) return null
  return { faltam: proxima.quantidade_min - qtd, preco: Number(proxima.preco_unitario) }
}

const icones = (tipo: TipoCredito) => {
  const { meses, nivel } = CREDITOS[tipo]
  if (nivel === 0) return { icone: 'fa-motorcycle', cor: 'bg-orange-100 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400' }
  if (meses === 12) return { icone: 'fa-calendar-days', cor: 'bg-indigo-100 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' }
  return { icone: 'fa-calendar-day', cor: 'bg-purple-100 dark:bg-purple-500/15 text-purple-600 dark:text-purple-400' }
}

const linhas = computed(() => TIPOS_CREDITO.map((id) => {
  const { plano, meses } = CREDITOS[id]
  const qtd = Number(quantidades.value[id]) || 0
  const unitario = precoDe(id, qtd)
  return {
    id,
    meses,
    titulo: LABEL_CREDITO[id],
    sub: PLANOS_PARCEIRO.find(p => p.codigo === plano)?.alcance ?? '',
    ...icones(id),
    qtd,
    unitario,
    // Em centavos para a soma bater com a do banco
    totalCentavos: centavos(unitario) * qtd,
    proxima: proximaFaixa(id, qtd, unitario),
  }
}))
const linhasDoPeriodo = computed(() => linhas.value.filter(l => l.meses === periodo.value))
const qtdDoPeriodo = (meses: 1 | 12) => linhas.value.filter(l => l.meses === meses).reduce((s, l) => s + l.qtd, 0)
const totalCentavos = computed(() => linhas.value.reduce((s, l) => s + l.totalCentavos, 0))
const totalCreditos = computed(() => linhas.value.reduce((s, l) => s + l.qtd, 0))
const temPrecos = computed(() => precos.value.length > 0)
const podePagar = computed(() => temPrecos.value && totalCreditos.value > 0 && totalCentavos.value > 0 && !gerando.value)
const plural = (n: number) => `${n} crédito${n === 1 ? '' : 's'}`

// ───────── Servidor ─────────
async function chamar<T>(opcoes: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; query?: Record<string, string> } = {}): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Sua sessão expirou. Entre de novo no painel.')
  return await $fetch('/api/parceiro/creditos-pix', {
    ...opcoes,
    headers: { Authorization: `Bearer ${session.access_token}` },
  }) as T
}
const textoDoErro = (e: any, padrao: string) => String(e?.data?.statusMessage || e?.data?.message || e?.message || padrao)

async function pagar() {
  if (!podePagar.value) return
  gerando.value = true
  erro.value = ''
  try {
    const r = await chamar<{ pedido: PedidoPix }>({
      method: 'POST',
      body: {
        itens: linhas.value.filter(l => l.qtd > 0).map(l => ({ tipo_credito: l.id, quantidade: l.qtd })),
        totalCentavos: totalCentavos.value,
      },
    })
    aplicar(r.pedido)
  }
  catch (e) {
    erro.value = textoDoErro(e, 'Não consegui gerar o Pix agora. Tente de novo em instantes.')
  }
  finally {
    gerando.value = false
  }
}

/** Leva a janela para a etapa do pedido */
function aplicar(p: PedidoPix) {
  // Na mesma ordem da escolha (o banco devolve por código)
  pedido.value = { ...p, itens: [...p.itens].sort((a, b) => TIPOS_CREDITO.indexOf(a.tipo_credito) - TIPOS_CREDITO.indexOf(b.tipo_credito)) }
  if (p.status === 'liberado') {
    pararEspera()
    if (etapa.value !== 'pago') {
      etapa.value = 'pago'
      emit('comprado')
    }
  }
  else if (p.status === 'problema') {
    pararEspera()
    etapa.value = 'problema'
  }
  else if (p.status === 'expirado') {
    pararEspera()
    pedido.value = null
    erro.value = 'Este Pix venceu. Se você não pagou, confira o pedido e gere outro.'
    etapa.value = 'escolher'
  }
  else {
    etapa.value = 'qr'
    comecarEspera()
  }
}

// ───────── Espera do pagamento ─────────
let espera: ReturnType<typeof setInterval> | null = null
let esperaDesde = 0
const ESPERA_MAX_MS = 30 * 60 * 1000

function pararEspera() {
  if (espera) { clearInterval(espera); espera = null }
}
function comecarEspera() {
  if (espera) return
  esperaDesde = Date.now()
  espera = setInterval(() => {
    if (Date.now() - esperaDesde > ESPERA_MAX_MS) return pararEspera()
    if (document.visibilityState === 'visible') conferir()
  }, 5000)
}

async function conferir() {
  const atual = pedido.value
  if (!atual || conferindo.value) return
  conferindo.value = true
  try {
    const r = await chamar<{ pedido: PedidoPix | null }>({ query: { id: atual.id } })
    // A janela pode ter fechado ou trocado de pedido enquanto a resposta vinha
    if (r.pedido && props.show && pedido.value?.id === atual.id) aplicar(r.pedido)
  }
  catch {
    // Confere de novo na próxima volta
  }
  finally {
    conferindo.value = false
  }
}

// ───────── Validade do Pix ─────────
/** Anda de segundo em segundo só com a janela aberta: mostra quanto falta e tira da tela o que venceu. */
const agora = ref(Date.now())
let relogio: ReturnType<typeof setInterval> | null = null
function pararRelogio() {
  if (relogio) { clearInterval(relogio); relogio = null }
}
function ligarRelogio() {
  pararRelogio()
  agora.value = Date.now()
  relogio = setInterval(() => {
    agora.value = Date.now()
    if (pendente.value && venceu(pendente.value)) pendente.value = null
    if (etapa.value === 'qr' && pedido.value && venceu(pedido.value)) encerrarVencido()
  }, 1000)
}
const venceu = (p: PedidoPix) => !!p.expiraEm && new Date(p.expiraEm).getTime() <= agora.value

/** Venceu com o QR na tela: confere uma última vez, porque o pagamento pode ter caído agora. */
async function encerrarVencido() {
  const atual = pedido.value
  if (!atual || conferindo.value) return
  await conferir()
  if (props.show && etapa.value === 'qr' && pedido.value?.id === atual.id) aplicar({ ...atual, status: 'expirado' })
}

function falta(p: PedidoPix | null) {
  if (!p?.expiraEm) return ''
  const s = Math.max(0, Math.floor((new Date(p.expiraEm).getTime() - agora.value) / 1000))
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`
}
/** Última hora: o prazo fica vermelho */
const acabando = computed(() => !!pendente.value?.expiraEm && new Date(pendente.value.expiraEm).getTime() - agora.value < 3_600_000)
const itensDoPendente = computed(() => [...(pendente.value?.itens ?? [])]
  .sort((a, b) => TIPOS_CREDITO.indexOf(a.tipo_credito) - TIPOS_CREDITO.indexOf(b.tipo_credito))
  .map(i => `${i.quantidade} × ${LABEL_CREDITO[i.tipo_credito]}`)
  .join(', '))

async function copiar() {
  if (!pedido.value?.brCode) return
  try {
    await navigator.clipboard.writeText(pedido.value.brCode)
    copiado.value = true
    setTimeout(() => { copiado.value = false }, 2500)
  }
  catch {
    copiado.value = false
  }
}

function voltar() {
  pararEspera()
  pendente.value = pedido.value
  pedido.value = null
  erro.value = ''
  etapa.value = 'escolher'
}

async function buscarPendente() {
  try {
    const r = await chamar<{ pedido: PedidoPix | null }>()
    if (!props.show || etapa.value !== 'escolher') return
    // Pagou com a janela fechada: a conferência acabou de liberar
    if (r.pedido?.status === 'liberado') return aplicar(r.pedido)
    pendente.value = r.pedido?.status === 'aguardando' ? r.pedido : null
  }
  catch {
    // Sem o aviso do Pix aberto a compra funciona igual
  }
}

function recomecar() {
  pararEspera()
  etapa.value = 'escolher'
  pedido.value = null
  pendente.value = null
  erro.value = ''
  quantidades.value = saldosVazios()
  periodo.value = 1
}

function verCreditos() {
  emit('close')
  if (route.path !== '/parceiro/creditos') navigateTo('/parceiro/creditos')
}

watch(() => props.show, (aberto) => {
  pararEspera()
  pararRelogio()
  if (!aberto) return
  recomecar()
  ligarRelogio()
  buscarPendente()
})
onBeforeUnmount(() => {
  pararEspera()
  pararRelogio()
})

// ───────── Textos ─────────
const titulo = computed(() => (etapa.value === 'escolher' ? 'Comprar créditos' : 'Pagar com Pix'))
const largura = computed(() => (etapa.value === 'pago' || etapa.value === 'problema' ? 'max-w-lg' : 'max-w-2xl'))
const validade = computed(() => {
  if (!pedido.value?.expiraEm) return ''
  const d = new Date(pedido.value.expiraEm)
  const tz = { timeZone: 'America/Sao_Paulo' } as const
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...tz })} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', ...tz })}`
})
const linkAjuda = computed(() => {
  const p = pedido.value
  return linkSuporteAgzap([
    `Olá! Sou o parceiro *${props.parceiroNome || ''}* e estou com um problema para comprar créditos com Pix.`,
    ...(p ? [`Pedido de ${fmtBRL(p.total)}, código ${p.id.slice(0, 8)}.`] : []),
  ].join('\n'))
})
const PASSOS = ['Abra o aplicativo do seu banco', 'Escolha Pix e leia o QR Code', 'Confirme o valor e pague']
</script>

<template>
  <BaseModal :show="show" :title="titulo" :max-width="largura" @close="emit('close')">
    <!-- ═════════ 1. Escolher ═════════ -->
    <div v-if="etapa === 'escolher'" class="space-y-4">
      <!-- Pix gerado e ainda não pago. Some sozinho quando vence. -->
      <section
        v-if="pendente"
        aria-label="Pix esperando pagamento"
        class="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-gradient-to-br from-amber-100 via-orange-50 to-white dark:from-amber-500/25 dark:via-orange-500/10 dark:to-slate-900 p-4 flex flex-col sm:flex-row sm:items-center gap-4"
      >
        <div class="flex items-start gap-3 min-w-0 flex-1">
          <span class="relative size-11 rounded-xl flex items-center justify-center shrink-0 bg-amber-500 text-white text-lg">
            <i class="fa-brands fa-pix" aria-hidden="true" />
            <span class="absolute -top-1 -right-1 flex size-3" aria-hidden="true">
              <span class="absolute inset-0 rounded-full bg-orange-500 opacity-75 animate-ping motion-reduce:hidden" />
              <span class="relative size-3 rounded-full bg-orange-500 border-2 border-white dark:border-slate-900" />
            </span>
          </span>
          <div class="min-w-0">
            <p class="text-[13px] text-amber-800 dark:text-amber-300">Pix esperando pagamento</p>
            <p class="font-display text-xl leading-7 font-medium tabular-nums text-slate-900 dark:text-white">{{ fmtBRL(pendente.total) }}</p>
            <p class="text-[13px] text-slate-600 dark:text-slate-300">{{ itensDoPendente }}</p>
            <p v-if="pendente.expiraEm" class="mt-1 flex items-center gap-1.5 text-[13px] tabular-nums" :class="acabando ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'">
              <i class="fa-solid fa-clock text-[11px]" aria-hidden="true" />Vence em {{ falta(pendente) }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="w-full sm:w-auto min-h-11 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium whitespace-nowrap flex items-center justify-center gap-2 transition-colors"
          @click="aplicar(pendente)"
        >
          <i class="fa-solid fa-qrcode" aria-hidden="true" />Pagar agora
        </button>
      </section>

      <p class="text-center text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
        {{ pendente ? 'Ou monte um pedido novo:' : 'Pague com Pix e os créditos entram na sua carteira assim que o pagamento for confirmado.' }}
      </p>

      <div class="space-y-2">
        <div class="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/[0.04]" role="group" aria-label="Período do crédito">
          <button
            v-for="p in ([{ valor: 1, rotulo: '30 dias' }, { valor: 12, rotulo: '12 meses' }] as const)"
            :key="p.valor"
            type="button"
            :aria-pressed="periodo === p.valor"
            class="py-1.5 rounded-md text-sm font-medium transition-colors"
            :class="periodo === p.valor
              ? 'bg-white dark:bg-white/10 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
            @click="periodo = p.valor"
          >
            {{ p.rotulo }}<span v-if="qtdDoPeriodo(p.valor) > 0" class="ml-1.5 tabular-nums text-purple-600 dark:text-purple-400">{{ qtdDoPeriodo(p.valor) }}</span>
          </button>
        </div>

        <div
          v-for="linha in linhasDoPeriodo"
          :key="linha.id"
          class="rounded-lg border p-3 transition-colors"
          :class="linha.qtd > 0
            ? 'border-purple-300 dark:border-purple-500/40 bg-purple-50/50 dark:bg-purple-500/[0.07]'
            : 'border-slate-200 dark:border-white/10'"
        >
          <div class="flex items-center gap-3">
            <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" :class="linha.cor">
              <i class="fa-solid text-xs" :class="linha.icone" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-slate-900 dark:text-white leading-tight">{{ linha.titulo }}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ linha.sub }}</p>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                :disabled="linha.qtd < 1"
                class="w-8 h-8 rounded border border-slate-200 dark:border-white/10 text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 disabled:opacity-40 transition-colors"
                :aria-label="`Remover um ${linha.titulo}`"
                @click="ajustar(linha.id, -1)"
              >
                <i class="fa-solid fa-minus text-[10px]" aria-hidden="true" />
              </button>
              <input
                :value="linha.qtd"
                type="number"
                min="0"
                max="999"
                inputmode="numeric"
                class="w-12 h-8 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none text-center text-sm font-medium tabular-nums bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 rounded text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                :aria-label="`Quantidade de ${linha.titulo}`"
                @input="definirQtd(linha.id, Number(($event.target as HTMLInputElement).value))"
              />
              <button
                type="button"
                class="w-8 h-8 rounded border border-slate-200 dark:border-white/10 text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 transition-colors"
                :aria-label="`Adicionar um ${linha.titulo}`"
                @click="ajustar(linha.id, 1)"
              >
                <i class="fa-solid fa-plus text-[10px]" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div v-if="linha.qtd > 0 && temPrecos" class="mt-2 pt-2 border-t border-slate-200/70 dark:border-white/5 flex items-baseline justify-between text-xs">
            <span class="text-slate-500 dark:text-slate-400 tabular-nums">{{ linha.qtd }} × {{ fmtBRL(linha.unitario) }}</span>
            <span class="font-medium text-slate-900 dark:text-white tabular-nums">{{ fmtBRL(linha.totalCentavos / 100) }}</span>
          </div>
          <p v-if="linha.proxima" class="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <i class="fa-solid fa-arrow-trend-down text-[9px]" aria-hidden="true" />
            Leve mais {{ linha.proxima.faltam }} e o preço cai para {{ fmtBRL(linha.proxima.preco) }}
          </p>
        </div>

      </div>

      <!-- Total e botão sempre à vista: com vários créditos escolhidos a lista rola por trás -->
      <div class="sticky -bottom-6 -mx-6 px-6 py-3 space-y-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
        <div v-if="totalCreditos > 0 && temPrecos" class="flex items-center justify-between gap-3">
          <p class="text-sm text-slate-700 dark:text-slate-200">
            Total do pedido <span class="text-slate-500 dark:text-slate-400">({{ plural(totalCreditos) }})</span>
          </p>
          <span class="text-lg font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">{{ fmtBRL(totalCentavos / 100) }}</span>
        </div>

        <p v-if="erro" role="alert" class="text-sm text-red-600 dark:text-red-400 flex items-start gap-2">
          <i class="fa-solid fa-triangle-exclamation text-xs mt-1 shrink-0" aria-hidden="true" />{{ erro }}
        </p>
        <p v-else-if="totalCreditos > 0 && !temPrecos" class="text-sm text-amber-700 dark:text-amber-400 flex items-start gap-2">
          <i class="fa-solid fa-triangle-exclamation text-xs mt-1 shrink-0" aria-hidden="true" />
          Não consegui carregar os preços. Atualize a página e tente de novo.
        </p>

        <div class="flex gap-2">
          <button
            type="button"
            class="flex-1 min-h-11 px-4 rounded text-sm font-normal border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            @click="emit('close')"
          >Agora não</button>
          <button
            type="button"
            :disabled="!podePagar"
            :title="totalCreditos > 0 ? '' : 'Escolha ao menos um crédito'"
            class="flex-[2] min-h-11 px-4 rounded text-sm font-medium bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 disabled:hover:bg-emerald-700 disabled:cursor-not-allowed text-white transition-colors flex items-center justify-center gap-2"
            @click="pagar"
          >
            <i v-if="gerando" class="fa-solid fa-circle-notch animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <i v-else class="fa-brands fa-pix" aria-hidden="true" />
            {{ gerando ? 'Gerando o Pix...' : 'Pagar com Pix' }}
          </button>
        </div>
      </div>

      <p class="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[13px] text-slate-500 dark:text-slate-400">
        Está com algum problema?
        <a :href="linkAjuda" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 underline underline-offset-2">
          <i class="fa-brands fa-whatsapp" aria-hidden="true" />Chame a gente no WhatsApp
        </a>
      </p>
    </div>

    <!-- ═════════ 2. QR Code ═════════ -->
    <div v-else-if="etapa === 'qr' && pedido" class="space-y-5">
      <!-- No celular o código para copiar vem antes: ninguém lê o QR da própria tela -->
      <div class="grid gap-5 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-start">
        <div class="order-3 sm:order-1 flex flex-col items-center gap-2">
          <p class="sm:hidden text-[13px] text-slate-500 dark:text-slate-400">Ou leia o QR Code com outro celular</p>
          <img
            v-if="pedido.qrImagem"
            :src="pedido.qrImagem"
            alt="QR Code do Pix"
            class="w-44 sm:w-full aspect-square rounded-lg bg-white p-2 border border-slate-200 dark:border-white/10"
          />
        </div>
        <div class="order-1 sm:order-2 min-w-0 space-y-3">
          <div>
            <p class="text-[13px] text-slate-500 dark:text-slate-400">Total do pedido</p>
            <p class="font-display text-[28px] leading-9 font-medium tabular-nums text-slate-900 dark:text-white">{{ fmtBRL(pedido.total) }}</p>
          </div>
          <ul class="space-y-1.5 text-[13px] text-slate-700 dark:text-slate-300 tabular-nums">
            <li v-for="i in pedido.itens" :key="i.tipo_credito" class="flex justify-between gap-3">
              <span>{{ i.quantidade }} × {{ LABEL_CREDITO[i.tipo_credito] }}</span>
              <span>{{ fmtBRL(i.total) }}</span>
            </li>
          </ul>
          <p class="pt-3 border-t border-slate-200 dark:border-white/10 flex gap-2 text-[13px] text-slate-500 dark:text-slate-400">
            <i class="fa-solid fa-clock text-xs mt-1 shrink-0" aria-hidden="true" />
            <span>Este Pix vale até {{ validade }} (faltam {{ falta(pedido) }}). Se você fechar a janela, o mesmo QR Code aparece quando voltar.</span>
          </p>
        </div>
        <div class="order-2 sm:order-3 sm:col-span-2 min-w-0">
          <label for="pix-copia" class="block mb-1.5 text-[13px] text-slate-500 dark:text-slate-400">Pix copia e cola</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              id="pix-copia"
              :value="pedido.brCode"
              readonly
              class="w-full sm:flex-1 min-w-0 h-11 shrink-0 sm:shrink px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] text-xs font-mono text-slate-700 dark:text-slate-300 truncate"
              @focus="($event.target as HTMLInputElement).select()"
            />
            <button
              type="button"
              class="h-11 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium whitespace-nowrap flex items-center justify-center gap-2 transition-colors"
              @click="copiar"
            >
              <i class="fa-solid" :class="copiado ? 'fa-check' : 'fa-copy'" aria-hidden="true" />
              {{ copiado ? 'Código copiado' : 'Copiar código' }}
            </button>
          </div>
        </div>
      </div>

      <ol class="hidden sm:grid grid-cols-3 gap-3 text-[13px] text-slate-700 dark:text-slate-300">
        <li v-for="(p, i) in PASSOS" :key="p" class="flex gap-2.5">
          <span class="w-5 h-5 shrink-0 rounded-full bg-purple-100 dark:bg-purple-500/15 text-purple-600 dark:text-purple-300 text-xs flex items-center justify-center">{{ i + 1 }}</span>
          <span>{{ p }}</span>
        </li>
      </ol>

      <div class="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-purple-200 dark:border-purple-500/30 bg-purple-50/60 dark:bg-purple-500/10 p-3">
        <p class="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200" role="status">
          <i class="fa-solid fa-circle-notch animate-spin motion-reduce:animate-none text-purple-600 dark:text-purple-400" aria-hidden="true" />
          Esperando o pagamento. Esta tela atualiza sozinha.
        </p>
        <button
          type="button"
          :disabled="conferindo"
          class="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 text-[13px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10 disabled:opacity-60 transition-colors"
          @click="conferir"
        >{{ conferindo ? 'Conferindo...' : 'Já paguei' }}</button>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-slate-500 dark:text-slate-400">
        <button type="button" class="inline-flex items-center gap-2 hover:text-slate-800 dark:hover:text-slate-200 transition-colors" @click="voltar">
          <i class="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />Voltar e mudar o pedido
        </button>
        <p class="flex flex-wrap items-center gap-x-1.5">
          Está com algum problema?
          <a :href="linkAjuda" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 underline underline-offset-2">
            <i class="fa-brands fa-whatsapp" aria-hidden="true" />Chame a gente no WhatsApp
          </a>
        </p>
      </div>
    </div>

    <!-- ═════════ 3. Pagamento aprovado ═════════ -->
    <div v-else-if="etapa === 'pago' && pedido" class="space-y-5">
      <div class="flex flex-col items-center text-center gap-2.5 pt-2" role="status">
        <span class="w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-500/15 flex items-center justify-center">
          <i class="fa-solid fa-check text-2xl text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        </span>
        <p class="font-display text-xl font-medium text-slate-900 dark:text-white">Pagamento aprovado</p>
        <p class="max-w-sm text-sm text-slate-500 dark:text-slate-400">
          Recebemos {{ fmtBRL(pedido.total) }}.
          {{ pedido.quantidade === 1 ? 'O crédito já está na sua carteira e pode ser usado agora.' : `Os ${pedido.quantidade} créditos já estão na sua carteira e podem ser usados agora.` }}
        </p>
      </div>
      <ul class="rounded-lg border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
        <li v-for="i in pedido.itens" :key="i.tipo_credito" class="flex items-center gap-3 px-3.5 py-3">
          <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" :class="icones(i.tipo_credito).cor">
            <i class="fa-solid text-xs" :class="icones(i.tipo_credito).icone" aria-hidden="true" />
          </span>
          <span class="flex-1 min-w-0 text-sm font-medium text-slate-900 dark:text-white">{{ LABEL_CREDITO[i.tipo_credito] }}</span>
          <span v-if="i.saldo !== null" class="flex items-center gap-2 text-[13px] tabular-nums text-slate-500 dark:text-slate-400">
            Saldo {{ i.saldo - i.quantidade }}
            <i class="fa-solid fa-arrow-right text-[10px]" aria-label="passou para" role="img" />
            <span class="text-base font-medium text-emerald-700 dark:text-emerald-400">{{ i.saldo }}</span>
          </span>
          <span v-else class="text-base font-medium tabular-nums text-emerald-700 dark:text-emerald-400">+{{ i.quantidade }}</span>
        </li>
      </ul>
      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 min-h-11 px-4 rounded text-sm font-normal border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          @click="recomecar"
        >Comprar mais</button>
        <button
          type="button"
          class="flex-1 min-h-11 px-4 rounded text-sm font-medium bg-purple-600 hover:bg-purple-700 text-white transition-colors"
          @click="verCreditos"
        >Ver meus créditos</button>
      </div>
    </div>

    <!-- ═════════ Pago, mas a liberação ficou com a Agzap ═════════ -->
    <div v-else-if="etapa === 'problema' && pedido" class="space-y-5 text-center">
      <div class="flex flex-col items-center gap-2.5 pt-2" role="status">
        <span class="w-14 h-14 rounded-full bg-amber-100 dark:bg-amber-500/15 flex items-center justify-center">
          <i class="fa-solid fa-clock text-2xl text-amber-700 dark:text-amber-400" aria-hidden="true" />
        </span>
        <p class="font-display text-xl font-medium text-slate-900 dark:text-white">Recebemos o seu Pix</p>
        <p class="max-w-sm text-sm text-slate-500 dark:text-slate-400">
          Os créditos ainda não entraram sozinhos. A Agzap já foi avisada e vai conferir. Você não precisa pagar de novo.
        </p>
      </div>
      <a
        :href="linkAjuda"
        target="_blank"
        rel="noopener noreferrer"
        class="w-full min-h-11 rounded text-sm font-medium bg-emerald-700 hover:bg-emerald-800 text-white transition-colors flex items-center justify-center gap-2"
      >
        <i class="fa-brands fa-whatsapp" aria-hidden="true" />Chamar a Agzap no WhatsApp
      </a>
    </div>
  </BaseModal>
</template>
