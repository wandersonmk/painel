<script setup lang="ts">
/**
 * Renovar a assinatura do Agzap Guia de uma loja (Pix, dinheiro ou cortesia).
 * Mesma tela e mesma conta da renovação da Agzap (AdminRenovarAssinaturaModal.vue),
 * sem os planos da Agzap e com a forma de pagamento. Grava só em guia.assinaturas
 * (rota /api/admin/guia/assinatura/renovar); a assinatura do app Agzap não muda.
 */
type Ancora = 'vencimento' | 'hoje' | 'data'
type Forma = 'pix' | 'dinheiro' | 'cortesia'

const props = defineProps<{
  show: boolean
  loja: LojaGuia | null
}>()
const emit = defineEmits<{
  close: []
  renovada: [assinatura: Pick<AssinaturaGuia, 'status' | 'plano' | 'periodo' | 'renova_em' | 'teste_ate'>]
}>()

const toast = useToast()

const testes = [
  { key: 'trial1d', label: '1 dia', dias: 1 },
  { key: 'trial2d', label: '2 dias', dias: 2 },
  { key: 'trial3d', label: '3 dias', dias: 3 },
  { key: 'trial5d', label: '5 dias', dias: 5 },
  { key: 'trial', label: '7 dias', dias: 7 },
]
const periodos = [
  { key: '1month', nome: 'Mensal', periodo: '1 mês' },
  { key: '12months', nome: 'Anual', periodo: '12 meses' },
]
const MESES: Record<string, number> = { '1month': 1, '6months': 6, '12months': 12 }
const formas: { key: Forma; label: string; icone: string }[] = [
  { key: 'pix', label: 'Pix', icone: 'fa-brands fa-pix' },
  { key: 'dinheiro', label: 'Dinheiro', icone: 'fa-solid fa-money-bill-wave' },
  { key: 'cortesia', label: 'Cortesia', icone: 'fa-solid fa-gift' },
]

const selected = ref<string>('1month')
const forma = ref<Forma>('pix')
const valorTexto = ref('')
const motivo = ref('')

const nomeLoja = computed(() => props.loja?.empresa_nome || props.loja?.loja_nome || 'Loja')
const assinatura = computed(() => props.loja?.assinatura ?? null)

// ── Datas no relógio de São Paulo ──────────────────────────────────────────
// A mesma conta está em server/api/admin/guia/assinatura/renovar.post.ts (quem
// grava de verdade); aqui é só a prévia.
const TZ = 'America/Sao_Paulo'
const fmtPartesSP = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const fmtData = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
function paredeSP(t: number): number {
  const p: Record<string, number> = {}
  for (const x of fmtPartesSP.formatToParts(new Date(t))) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!) + (((t % 1000) + 1000) % 1000)
}
function deParedeSP(parede: number): number {
  let t = parede + 3 * 3_600_000
  t += parede - paredeSP(t)
  return t
}
function somarPeriodoSP(base: Date, meses: number, dias: number): Date {
  const w = new Date(paredeSP(base.getTime()))
  const ano = w.getUTCFullYear()
  const mesAlvo = w.getUTCMonth() + meses
  const ultimoDia = new Date(Date.UTC(ano, mesAlvo + 1, 0)).getUTCDate()
  const novo = Date.UTC(ano, mesAlvo, Math.min(w.getUTCDate(), ultimoDia),
    w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds(), w.getUTCMilliseconds()) + dias * 86_400_000
  return new Date(deParedeSP(novo))
}
const diaSP = (d: Date) => Math.floor(paredeSP(d.getTime()) / 86_400_000)
const fmt = (d: Date | null) => (d ? fmtData.format(d) : '—')

// ── Data escolhida (mesma conta do servidor) ───────────────────────────────
const MAX_MESES_DATA_ESCOLHIDA = 13
const DIA_MS = 86_400_000
function diaDeIso(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  const ano = Number(m[1]), mes = Number(m[2]), dia = Number(m[3])
  const x = new Date(Date.UTC(ano, mes - 1, dia))
  if (x.getUTCFullYear() !== ano || x.getUTCMonth() !== mes - 1 || x.getUTCDate() !== dia) return null
  return x.getTime() / DIA_MS
}
const isoDeDia = (n: number) => new Date(n * DIA_MS).toISOString().slice(0, 10)
const diaDoMes = (n: number) => new Date(n * DIA_MS).getUTCDate()
function diaNoMes(ano: number, mes0: number, dia: number): number {
  const ultimo = new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate()
  return Date.UTC(ano, mes0, Math.min(dia, ultimo)) / DIA_MS
}
function somarMesesDia(n: number, meses: number): number {
  const w = new Date(n * DIA_MS)
  return diaNoMes(w.getUTCFullYear(), w.getUTCMonth() + meses, w.getUTCDate())
}
// Dia do mês `dia` mais perto do fim do período normal; empate fica com a mais cedo.
function dataComDia(referencia: number, dia: number): number {
  const w = new Date(referencia * DIA_MS)
  let melhor = referencia
  let menorDistancia = Infinity
  for (const k of [-1, 0, 1]) {
    const c = diaNoMes(w.getUTCFullYear(), w.getUTCMonth() + k, dia)
    const d = Math.abs(c - referencia)
    if (d < menorDistancia) { melhor = c; menorDistancia = d }
  }
  return melhor
}
function periodoDataEscolhida(hoje: number, vencimento: number | null, meses: number) {
  const inicio = vencimento !== null && vencimento >= hoje ? vencimento : hoje
  return {
    inicio,
    referencia: somarMesesDia(inicio, meses),
    limite: somarMesesDia(inicio, MAX_MESES_DATA_ESCOLHIDA),
  }
}
const fmtDia = (n: number | null) => (n === null ? '—' : isoDeDia(n).split('-').reverse().join('/'))
const qtdDias = (n: number) => (n === 1 ? '1 dia' : `${n} dias`)

const agora = ref(new Date())
const ancora = ref<Ancora>('hoje')

const vencimentoAtual = computed<Date | null>(() => {
  const s = vencimentoAssinaturaGuia(assinatura.value)
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
})
const diasAteVencimento = computed(() => (vencimentoAtual.value ? diaSP(vencimentoAtual.value) - diaSP(agora.value) : null))
const situacaoVencimento = computed(() => {
  const d = diasAteVencimento.value
  if (d === null) return 'Sem vencimento'
  if (d < -1) return `Venceu há ${-d} dias`
  if (d === -1) return 'Venceu ontem'
  if (d === 0) return 'Vence hoje'
  if (d === 1) return 'Vence amanhã'
  return `Vence em ${d} dias`
})

const ehTeste = computed(() => selected.value.startsWith('trial'))
const passo = computed(() => {
  const t = testes.find(x => x.key === selected.value)
  if (t) return { meses: 0, dias: t.dias }
  return { meses: MESES[selected.value] ?? 1, dias: 0 }
})
const novoPorVencimento = computed(() => (vencimentoAtual.value ? somarPeriodoSP(vencimentoAtual.value, passo.value.meses, passo.value.dias) : null))
const novoPorHoje = computed(() => somarPeriodoSP(agora.value, passo.value.meses, passo.value.dias))
const vencimentoBloqueado = computed<string | null>(() => {
  if (!vencimentoAtual.value) return 'Sem vencimento cadastrado: conta a partir de hoje.'
  if (!novoPorVencimento.value || diaSP(novoPorVencimento.value) <= diaSP(agora.value)) {
    return 'O vencimento atual ficou para trás: contando dele, a nova data já teria passado.'
  }
  return null
})

// ── Escolher data ──────────────────────────────────────────────────────────
// Cobrança pela Stripe: o webhook regrava o vencimento com a data da cobrança.
const cobrancaStripe = computed(() => !!assinatura.value?.stripe_subscription_id?.startsWith('sub_'))
const dataBloqueada = computed<string | null>(() => {
  if (cobrancaStripe.value) return 'Cobrança pela Stripe: o vencimento segue o dia da cobrança na Stripe, por isso a data não se escolhe aqui.'
  if (ehTeste.value) return 'Escolher data vale só para os planos.'
  return null
})
const hojeDia = computed(() => diaSP(agora.value))
const vencimentoDia = computed(() => (vencimentoAtual.value ? diaSP(vencimentoAtual.value) : null))
const periodoData = computed(() => (ehTeste.value ? null : periodoDataEscolhida(hojeDia.value, vencimentoDia.value, passo.value.meses)))
const modoData = computed(() => ancora.value === 'data' && !dataBloqueada.value)

const diaTexto = ref('')
const dataEscolhida = ref('')
const diaDigitado = computed(() => {
  const n = Number(diaTexto.value)
  return diaTexto.value !== '' && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null
})
const escolhidoDia = computed(() => diaDeIso(dataEscolhida.value))

function sugerirData(dia: number) {
  const p = periodoData.value
  if (p) dataEscolhida.value = isoDeDia(dataComDia(p.referencia, dia))
}
function iniciarData() {
  const dia = diaDoMes(vencimentoDia.value ?? hojeDia.value)
  diaTexto.value = String(dia)
  sugerirData(dia)
}
function onDia(e: Event) {
  diaTexto.value = (e.target as HTMLInputElement).value
  if (diaDigitado.value !== null) sugerirData(diaDigitado.value)
}
function onData(e: Event) {
  dataEscolhida.value = (e.target as HTMLInputElement).value
  if (escolhidoDia.value !== null) diaTexto.value = String(diaDoMes(escolhidoDia.value))
}
watch(() => periodoData.value?.referencia, (r) => {
  if (r == null) return
  const dia = diaDigitado.value ?? (escolhidoDia.value !== null ? diaDoMes(escolhidoDia.value) : null)
  if (dia !== null) sugerirData(dia)
  else iniciarData()
})
watch(ehTeste, (t) => { if (t && ancora.value === 'data') ancora.value = ancoraPadrao() })

const avisoDia = computed<{ texto: string; erro: boolean } | null>(() => {
  if (!modoData.value) return null
  if (diaDigitado.value === null) return { texto: 'O dia vai de 1 a 31.', erro: true }
  const n = escolhidoDia.value
  if (n !== null && diaDoMes(n) < diaDigitado.value && diaDoMes(n + 1) === 1) {
    return { texto: `Esse mês não tem dia ${diaDigitado.value}: ficou no último dia (${fmtDia(n)}).`, erro: false }
  }
  return null
})
const erroData = computed<string | null>(() => {
  const p = periodoData.value
  if (!modoData.value || !p) return null
  const n = escolhidoDia.value
  if (n === null) return 'Escolha a data do novo vencimento.'
  if (n <= hojeDia.value) return 'O novo vencimento precisa ser depois de hoje.'
  if (n > p.limite) return `Passa de ${MAX_MESES_DATA_ESCOLHIDA} meses: escolha até ${fmtDia(p.limite)}.`
  return null
})
const resumoData = computed(() => {
  const p = periodoData.value
  const n = escolhidoDia.value
  if (!modoData.value || !p || n === null || erroData.value) return null
  const dias = n - p.inicio
  const diferenca = n - p.referencia
  const aPartirDe = p.inicio === hojeDia.value ? 'a partir de hoje' : `a partir do vencimento atual (${fmtDia(p.inicio)})`
  if (dias <= 0) {
    return {
      dias, aPartirDe, alerta: true,
      comparacao: dias === 0
        ? 'É a data do vencimento atual: a loja não ganha nenhum dia.'
        : `É antes do vencimento atual (${fmtDia(p.inicio)}): a loja fica com ${qtdDias(-dias)} a menos do que já tem.`,
    }
  }
  return {
    dias, aPartirDe, alerta: diferenca > 0,
    comparacao: diferenca === 0
      ? 'igual ao período normal'
      : `${qtdDias(Math.abs(diferenca))} a ${diferenca < 0 ? 'menos' : 'mais'} que o período normal (${fmtDia(p.referencia)})`,
  }
})

const novoVencimento = computed<Date | null>(() => {
  if (modoData.value) {
    const n = escolhidoDia.value
    return n !== null && !erroData.value ? new Date(deParedeSP(n * DIA_MS + (23 * 3600 + 59 * 60 + 59) * 1000)) : null
  }
  return ancora.value === 'vencimento' ? novoPorVencimento.value : novoPorHoje.value
})

function ancoraPadrao(): 'vencimento' | 'hoje' {
  const d = diasAteVencimento.value
  return d !== null && d >= 0 && !vencimentoBloqueado.value ? 'vencimento' : 'hoje'
}

const enviando = ref(false)
watch(() => [props.show, props.loja?.organization_id], ([s]) => {
  enviando.value = false
  if (!s) return
  agora.value = new Date()
  ancora.value = ancoraPadrao()
  // Sem isto, a escolha da renovação anterior vinha marcada na loja seguinte.
  selected.value = '1month'
  forma.value = 'pix'
  valorTexto.value = ''
  motivo.value = ''
  iniciarData()
}, { immediate: true })
watch(vencimentoBloqueado, (b) => { if (b && ancora.value === 'vencimento') ancora.value = 'hoje' })

// Valor recebido (opcional; não vale para cortesia nem teste grátis)
const valorNumero = computed<number | null>(() => {
  const t = valorTexto.value.trim().replace(/\./g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
})
const erroValor = computed(() => {
  if (ehTeste.value || forma.value === 'cortesia') return null
  const v = valorNumero.value
  if (v === null) return null
  return Number.isNaN(v) || v < 0 ? 'Valor inválido.' : null
})

const podeRenovar = computed(() => !!props.loja && !enviando.value && !erroData.value && !erroValor.value)

async function renovar() {
  const loja = props.loja
  if (!loja || !podeRenovar.value) return
  const n = modoData.value ? escolhidoDia.value : null
  // Com data escolhida, o servidor ignora a âncora; vai a padrão por garantia.
  const a: 'vencimento' | 'hoje' = n !== null ? ancoraPadrao()
    : ancora.value === 'vencimento' && !vencimentoBloqueado.value ? 'vencimento' : 'hoje'
  // Trava de clique duplo: até a resposta, sem segundo envio (antes, somava 2 períodos).
  enviando.value = true
  try {
    const r = await guiaApi<Pick<AssinaturaGuia, 'status' | 'plano' | 'periodo' | 'renova_em' | 'teste_ate'>>('/api/admin/guia/assinatura/renovar', {
      method: 'POST',
      body: {
        organizationId: loja.organization_id,
        period: selected.value,
        ancora: a,
        vencimento_em: n !== null ? isoDeDia(n) : null,
        formaPagamento: ehTeste.value ? null : forma.value,
        valor: ehTeste.value || forma.value === 'cortesia' ? null : valorNumero.value,
        motivo: motivo.value.trim() || null,
      },
    })
    const ate = r.renova_em || r.teste_ate
    toast.success(`Guia renovado: ${nomeLoja.value}${ate ? ` até ${fmt(new Date(ate))}` : ''}`)
    emit('renovada', r)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível renovar a assinatura do guia.'))
    enviando.value = false
  }
}

const classeOpcao = (ativa: boolean) => (ativa
  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
  : 'text-slate-600 dark:text-slate-400 enabled:hover:text-slate-900 dark:enabled:hover:text-white')
const classeEscolha = (ativa: boolean) => (ativa
  ? 'border-purple-500 bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300'
  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60')
const classeCampo = 'h-9 w-full rounded-lg border bg-white px-2.5 text-sm tabular-nums text-slate-900 transition-colors focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-500 dark:bg-slate-900 dark:text-white dark:[color-scheme:dark]'
const classeTitulo = 'mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400'
</script>

<template>
  <GuiaModal :show="show" title="Renovar o guia" :subtitle="`Assinatura do Agzap Guia de ${nomeLoja}`" max-width="max-w-4xl" :travado="enviando" @close="emit('close')">
    <form id="guia-renovar-form" class="space-y-5" @submit.prevent="renovar">
      <div class="grid gap-5 md:grid-cols-2 md:gap-6">
        <!-- Coluna 1: o que renovar -->
        <div class="min-w-0 space-y-5">
          <div>
            <p id="guia-renovar-testes" :class="classeTitulo">Teste grátis</p>
            <div class="grid grid-cols-5 gap-2" role="radiogroup" aria-labelledby="guia-renovar-testes">
              <button
                v-for="t in testes"
                :key="t.key"
                type="button"
                role="radio"
                :aria-checked="selected === t.key"
                class="h-9 rounded-lg border text-sm font-normal whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60"
                :class="classeEscolha(selected === t.key)"
                @click="selected = t.key"
              >
                {{ t.label }}
              </button>
            </div>
          </div>

          <div>
            <p id="guia-renovar-periodos" :class="classeTitulo">Período</p>
            <div class="grid grid-cols-2 gap-2.5" role="radiogroup" aria-labelledby="guia-renovar-periodos">
              <button
                v-for="p in periodos"
                :key="p.key"
                type="button"
                role="radio"
                :aria-checked="selected === p.key"
                class="flex min-w-0 flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60 sm:px-3.5"
                :class="selected === p.key
                  ? 'border-purple-500 bg-purple-50 ring-1 ring-purple-500 dark:bg-purple-500/15'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'"
                @click="selected = p.key"
              >
                <span class="text-sm font-medium text-slate-900 dark:text-white">{{ p.nome }}</span>
                <span class="text-xs text-slate-500 dark:text-slate-400">{{ p.periodo }}</span>
              </button>
            </div>
          </div>

          <!-- Pagamento (só nos planos) -->
          <div v-if="!ehTeste">
            <p id="guia-renovar-forma" :class="classeTitulo">Forma de pagamento</p>
            <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="guia-renovar-forma">
              <button
                v-for="f in formas"
                :key="f.key"
                type="button"
                role="radio"
                :aria-checked="forma === f.key"
                class="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border text-sm font-normal transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60"
                :class="classeEscolha(forma === f.key)"
                @click="forma = f.key"
              >
                <i :class="f.icone" class="text-xs" aria-hidden="true" />{{ f.label }}
              </button>
            </div>
            <div v-if="forma !== 'cortesia'" class="mt-3">
              <label for="guia-renovar-valor" class="mb-1 block text-xs text-slate-500 dark:text-slate-400">Valor recebido (opcional)</label>
              <div class="relative w-40">
                <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">R$</span>
                <input
                  id="guia-renovar-valor"
                  v-model="valorTexto"
                  type="text"
                  inputmode="decimal"
                  placeholder="0,00"
                  :class="[classeCampo, 'pl-8', erroValor ? 'border-rose-400 dark:border-rose-500/60' : 'border-slate-200 dark:border-slate-700']"
                >
              </div>
              <p v-if="erroValor" role="alert" class="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{{ erroValor }}</p>
            </div>
            <p v-else class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Cortesia: a loja ganha o período sem pagar.</p>
          </div>

          <div>
            <label for="guia-renovar-motivo" :class="classeTitulo" class="block">Observação (opcional)</label>
            <input
              id="guia-renovar-motivo"
              v-model="motivo"
              type="text"
              maxlength="200"
              placeholder="Ex.: Pix recebido no WhatsApp"
              :class="[classeCampo, 'border-slate-200 dark:border-slate-700']"
            >
          </div>
        </div>

        <!-- Coluna 2: quando vence -->
        <div class="min-w-0">
          <p id="guia-renovar-ancora" :class="classeTitulo">Contar a partir de</p>
          <div class="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/70" role="radiogroup" aria-labelledby="guia-renovar-ancora">
            <button
              type="button"
              role="radio"
              :aria-checked="ancora === 'vencimento'"
              :disabled="!!vencimentoBloqueado"
              class="flex min-w-0 flex-col items-center rounded-lg px-1.5 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60 disabled:cursor-not-allowed disabled:opacity-50"
              :class="classeOpcao(ancora === 'vencimento')"
              @click="ancora = 'vencimento'"
            >
              <span class="max-w-full truncate font-medium">Vencimento atual</span>
              <span class="text-xs tabular-nums text-slate-500 dark:text-slate-400">{{ vencimentoAtual ? fmt(vencimentoAtual) : 'sem data' }}</span>
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="ancora === 'hoje'"
              class="flex min-w-0 flex-col items-center rounded-lg px-1.5 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60"
              :class="classeOpcao(ancora === 'hoje')"
              @click="ancora = 'hoje'"
            >
              <span class="font-medium">Hoje</span>
              <span class="text-xs tabular-nums text-slate-500 dark:text-slate-400">{{ fmt(agora) }}</span>
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="ancora === 'data'"
              :disabled="!!dataBloqueada"
              :title="dataBloqueada || undefined"
              class="flex min-w-0 flex-col items-center rounded-lg px-1.5 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60 disabled:cursor-not-allowed disabled:opacity-50"
              :class="classeOpcao(ancora === 'data')"
              @click="ancora = 'data'"
            >
              <span class="max-w-full truncate font-medium">Escolher data</span>
              <span class="text-xs tabular-nums text-slate-500 dark:text-slate-400">{{ dataBloqueada ? (cobrancaStripe ? 'Stripe' : 'só planos') : escolhidoDia !== null ? `dia ${diaDoMes(escolhidoDia)}` : '—' }}</span>
            </button>
          </div>
          <p v-if="vencimentoBloqueado && ancora !== 'data'" class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{{ vencimentoBloqueado }}</p>
          <p v-if="dataBloqueada" class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{{ dataBloqueada }}</p>

          <div v-if="modoData" class="mt-3">
            <div class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
              <div>
                <label for="guia-renovar-dia" class="mb-1 block text-xs text-slate-500 dark:text-slate-400">Dia do mês</label>
                <input
                  id="guia-renovar-dia"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max="31"
                  step="1"
                  :value="diaTexto"
                  :class="[classeCampo, avisoDia?.erro ? 'border-rose-400 dark:border-rose-500/60' : 'border-slate-200 dark:border-slate-700']"
                  @input="onDia"
                >
              </div>
              <div>
                <label for="guia-renovar-data" class="mb-1 block text-xs text-slate-500 dark:text-slate-400">Data do novo vencimento</label>
                <input
                  id="guia-renovar-data"
                  type="date"
                  :min="isoDeDia(hojeDia + 1)"
                  :max="periodoData ? isoDeDia(periodoData.limite) : undefined"
                  :value="dataEscolhida"
                  :class="[classeCampo, erroData ? 'border-rose-400 dark:border-rose-500/60' : 'border-slate-200 dark:border-slate-700']"
                  @input="onData"
                >
              </div>
            </div>
            <p v-if="erroData" role="alert" class="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{{ erroData }}</p>
            <p v-else-if="avisoDia" class="mt-1.5 text-xs" :class="avisoDia.erro ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'">{{ avisoDia.texto }}</p>
          </div>

          <!-- Prévia -->
          <div class="mt-3 rounded-xl border border-purple-200 bg-purple-50/60 px-4 py-2.5 dark:border-purple-500/30 dark:bg-purple-500/10">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-xs" :class="diasAteVencimento !== null && diasAteVencimento < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'">{{ situacaoVencimento }}</p>
                <p class="text-sm tabular-nums text-slate-700 dark:text-slate-300">{{ fmt(vencimentoAtual) }}</p>
              </div>
              <i class="fa-solid fa-arrow-right shrink-0 text-sm text-purple-500 dark:text-purple-400" aria-hidden="true" />
              <div class="min-w-0 text-right">
                <p class="text-xs text-slate-500 dark:text-slate-400">Novo vencimento</p>
                <p class="text-base font-medium tabular-nums text-purple-700 dark:text-purple-300" aria-live="polite">{{ fmt(novoVencimento) }}</p>
              </div>
            </div>
            <p v-if="resumoData" class="mt-2 border-t border-purple-200/70 pt-2 text-xs text-slate-600 dark:border-purple-500/20 dark:text-slate-300" aria-live="polite">
              <template v-if="resumoData.dias > 0">
                <span class="font-medium tabular-nums text-slate-900 dark:text-white">{{ qtdDias(resumoData.dias) }}</span>
                {{ resumoData.aPartirDe }} ·
                <span :class="resumoData.alerta ? 'text-amber-700 dark:text-amber-300' : ''">{{ resumoData.comparacao }}</span>
              </template>
              <span v-else class="text-amber-700 dark:text-amber-300">{{ resumoData.comparacao }}</span>
            </p>
          </div>
          <p v-if="ancora === 'vencimento' && diasAteVencimento !== null && diasAteVencimento < 0" class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Os dias desde o vencimento contam dentro do novo período.
          </p>

          <div class="mt-5 rounded-xl border border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-500 dark:border-slate-700/70 dark:text-slate-400">
            <p class="mb-1 text-sm font-medium text-slate-900 dark:text-white">{{ ehTeste ? 'Teste grátis' : 'Como funciona' }}</p>
            <p>A loja fica no guia até o vencimento e mais 1 dia de folga. Do 2º dia em diante ela sai do guia até ser renovada.</p>
            <p class="mt-1">Muda só a assinatura do guia: a assinatura do app da Agzap continua como está.</p>
            <p v-if="cobrancaStripe" class="mt-1 text-amber-700 dark:text-amber-300">Esta loja paga pela Stripe: na próxima cobrança, o vencimento volta para a data da Stripe.</p>
          </div>
        </div>
      </div>
    </form>

    <template #footer>
      <button type="button" class="flex-1 sm:flex-none sm:w-40 h-10 px-4 rounded-lg text-sm font-normal border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50" :disabled="enviando" @click="emit('close')">
        Cancelar
      </button>
      <button
        type="submit"
        form="guia-renovar-form"
        :disabled="!podeRenovar"
        class="flex-1 sm:flex-none sm:w-40 h-10 px-4 rounded-lg text-sm font-normal bg-purple-600 hover:bg-purple-700 text-white disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-purple-600"
      >
        <i v-if="enviando" class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true" />
        {{ enviando ? 'Renovando…' : 'Renovar' }}
      </button>
    </template>
  </GuiaModal>
</template>
