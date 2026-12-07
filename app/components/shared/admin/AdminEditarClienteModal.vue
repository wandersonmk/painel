<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue'
import type { AdminCliente } from '~/composables/useAdminClientes'

interface PrecoPlanoDoCliente {
  codigo: string
  mensal: number | null
  anual: number | null
}

const props = defineProps<{ show: boolean; cliente: AdminCliente | null }>()
const emit = defineEmits<{
  close: []
  confirm: [dados: {
    nome: string
    email: string
    whatsapp: string | null
    subscription_price: number | null
    preco_anual: number | null
    nao_pagante: boolean
    precos_planos?: PrecoPlanoDoCliente[]
  }]
}>()

const nome = ref('')
const naoPagante = ref(false)
const email = ref('')
const whatsapp = ref('')
const priceCents = ref(0)
const priceAnualCents = ref(0)

const centavosParaTexto = (c: number) =>
  (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const priceDisplay = computed(() => centavosParaTexto(priceCents.value))
const priceAnualDisplay = computed(() => centavosParaTexto(priceAnualCents.value))

function digitarValor(e: Event, alvo: typeof priceCents) {
  const input = e.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 10)
  alvo.value = digits ? parseInt(digits, 10) : 0
  input.value = centavosParaTexto(alvo.value)
}
const onPriceInput = (e: Event) => digitarValor(e, priceCents)
const onPriceAnualInput = (e: Event) => digitarValor(e, priceAnualCents)

// Valores dos planos só deste cliente (07/12/2026). A tela de assinatura do app é a mesma para
// todos; aqui muda só o valor. Vazio = valor da aba Planos. No plano em que a conta está, o valor
// é o gravado na conta (os campos acima), que é o que o app cobra hoje.
interface PlanoDoModal {
  codigo: string
  nome: string
  tabelaMensal: number
  tabelaAnual: number
  proprioMensal: number | null
  proprioAnual: number | null
}
const planos = ref<PlanoDoModal[]>([])
const planoCodigo = ref<string | null>(null)
const telaDePlanos = ref(true)
const planosCarregando = ref(false)
const planosErro = ref('')
// Em centavos; 0 = vazio (valor da aba Planos)
const valores = reactive<Record<string, { mensal: number; anual: number }>>({})
const valoresIniciais: Record<string, { mensal: number; anual: number }> = {}
let iniciaisDaConta = { mensal: 0, anual: 0 }

const planoAtual = computed(() => planos.value.find(p => p.codigo === planoCodigo.value) ?? null)
const reaisDaTabela = (v: number) => `R$ ${centavosParaTexto(Math.round(v * 100))}`
const textoDaCelula = (c: number) => (c > 0 ? centavosParaTexto(c) : '')

function digitarCelula(e: Event, codigo: string, campo: 'mensal' | 'anual') {
  const input = e.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 10)
  const alvo = valores[codigo]
  if (!alvo) return
  alvo[campo] = digits ? parseInt(digits, 10) : 0
  input.value = textoDaCelula(alvo[campo])
}
function digitarDaConta(e: Event, alvo: typeof priceCents) {
  const input = e.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 10)
  alvo.value = digits ? parseInt(digits, 10) : 0
  input.value = textoDaCelula(alvo.value)
}
const onContaMensal = (e: Event) => digitarDaConta(e, priceCents)
const onContaAnual = (e: Event) => digitarDaConta(e, priceAnualCents)

async function carregarPrecos() {
  if (!props.cliente?.id) return
  planosCarregando.value = true
  planosErro.value = ''
  planos.value = []
  try {
    const resp = await $fetch<{ planoCodigo: string | null; telaDePlanos: boolean; planos: PlanoDoModal[] }>('/api/admin/precos-cliente', {
      query: { clienteId: props.cliente.id },
      headers: await useAdminAuthHeaders(),
    })
    planoCodigo.value = resp.planoCodigo
    telaDePlanos.value = resp.telaDePlanos
    for (const k of Object.keys(valores)) delete valores[k]
    for (const k of Object.keys(valoresIniciais)) delete valoresIniciais[k]
    for (const p of resp.planos) {
      const v = {
        mensal: p.proprioMensal ? Math.round(p.proprioMensal * 100) : 0,
        anual: p.proprioAnual ? Math.round(p.proprioAnual * 100) : 0,
      }
      valores[p.codigo] = { ...v }
      valoresIniciais[p.codigo] = { ...v }
    }
    planos.value = resp.planos
  } catch {
    planosErro.value = 'Não consegui carregar os valores dos planos. Os valores da conta continuam editáveis.'
  } finally {
    planosCarregando.value = false
  }
}

// Estado do token OpenAI da empresa
const tokenState = ref<'sem-token' | 'proprio' | 'global' | 'desconhecido'>('desconhecido')
const tokenLoading = ref(false)
const tokenEditing = ref(false)
const novoToken = ref('')
const tokenSalvando = ref(false)

let toast: Awaited<ReturnType<typeof useToastSafe>> | null = null

async function checkToken() {
  if (!props.cliente?.id) return
  tokenLoading.value = true
  try {
    const resp = await $fetch<{ success: boolean; hasToken: boolean; isGlobal: boolean }>('/api/admin/token-empresa', {
      method: 'POST',
      body: { clienteId: props.cliente.id, action: 'check' },
      headers: await useAdminAuthHeaders(),
    })
    if (!resp.hasToken) tokenState.value = 'sem-token'
    else if (resp.isGlobal) tokenState.value = 'global'
    else tokenState.value = 'proprio'
  } catch {
    tokenState.value = 'desconhecido'
  } finally {
    tokenLoading.value = false
  }
}

async function tokenAction(action: 'save' | 'remove' | 'apply-global') {
  if (!props.cliente?.id) return
  if (action === 'save' && !novoToken.value.trim()) {
    toast?.warning('Cole um token válido')
    return
  }
  tokenSalvando.value = true
  try {
    const resp = await $fetch<{ success: boolean; error?: string }>('/api/admin/token-empresa', {
      method: 'POST',
      body: action === 'save'
        ? { clienteId: props.cliente.id, action, token: novoToken.value.trim() }
        : { clienteId: props.cliente.id, action },
      headers: await useAdminAuthHeaders(),
    })
    if (resp.success) {
      if (action === 'save') toast?.success('Token salvo')
      if (action === 'remove') toast?.success('Token removido')
      if (action === 'apply-global') toast?.success('Token global aplicado')
      novoToken.value = ''
      tokenEditing.value = false
      await checkToken()
    } else toast?.error(resp.error || 'Falha na operação')
  } catch (err: any) {
    toast?.error(err?.statusMessage || err?.message || 'Erro ao atualizar token')
  } finally {
    tokenSalvando.value = false
  }
}

watch(() => props.show, async (open) => {
  if (open && props.cliente) {
    nome.value = props.cliente.nome
    email.value = props.cliente.email
    whatsapp.value = props.cliente.whatsapp || ''
    const price = props.cliente.subscription_price ?? 297
    priceCents.value = Math.round(price * 100)
    const priceAnual = Number(props.cliente.subscription_price_anual) || 2499
    priceAnualCents.value = Math.round(priceAnual * 100)
    naoPagante.value = !!props.cliente.nao_pagante
    iniciaisDaConta = { mensal: priceCents.value, anual: priceAnualCents.value }
    planoCodigo.value = props.cliente.plano_codigo ?? null
    telaDePlanos.value = true
    void carregarPrecos()
    toast = await useToastSafe()
    tokenEditing.value = false
    novoToken.value = ''
    await checkToken()
  }
})

function handleSubmit() {
  const atual = planoAtual.value
  // Plano da conta com o campo vazio: grava o valor da aba Planos (não deixa a conta sem valor)
  const mensalDaConta = priceCents.value > 0 ? priceCents.value / 100 : (atual ? atual.tabelaMensal : null)
  const anualDaConta = priceAnualCents.value > 0 ? priceAnualCents.value / 100 : (atual ? atual.tabelaAnual : null)

  // Só as linhas mudadas. No plano da conta, o valor também fica guardado para este cliente:
  // se ele trocar de plano e voltar, volta com o mesmo valor (vazio quando igual ao da aba Planos).
  const precosPlanos: PrecoPlanoDoCliente[] = []
  for (const p of planos.value) {
    if (p.codigo === atual?.codigo) {
      if (priceCents.value === iniciaisDaConta.mensal && priceAnualCents.value === iniciaisDaConta.anual) continue
      precosPlanos.push({
        codigo: p.codigo,
        mensal: mensalDaConta && mensalDaConta !== p.tabelaMensal ? mensalDaConta : null,
        anual: anualDaConta && anualDaConta !== p.tabelaAnual ? anualDaConta : null,
      })
      continue
    }
    const v = valores[p.codigo]
    const ini = valoresIniciais[p.codigo]
    if (!v || !ini || (v.mensal === ini.mensal && v.anual === ini.anual)) continue
    precosPlanos.push({
      codigo: p.codigo,
      mensal: v.mensal > 0 ? v.mensal / 100 : null,
      anual: v.anual > 0 ? v.anual / 100 : null,
    })
  }

  emit('confirm', {
    nome: nome.value.trim(),
    email: email.value.trim(),
    whatsapp: whatsapp.value.trim() || null,
    subscription_price: mensalDaConta,
    preco_anual: anualDaConta,
    nao_pagante: naoPagante.value,
    ...(precosPlanos.length ? { precos_planos: precosPlanos } : {}),
  })
}
</script>

<template>
  <BaseModal :show="show" title="Editar cliente" max-width="max-w-3xl" @close="$emit('close')">
    <form @submit.prevent="handleSubmit" class="space-y-4">
      <div class="grid gap-4 sm:grid-cols-3">
        <div>
          <label class="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Nome da Empresa</label>
          <input v-model="nome" required class="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white" />
        </div>
        <div>
          <label class="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Email</label>
          <input v-model="email" type="email" required class="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white" />
        </div>
        <div>
          <label class="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">WhatsApp</label>
          <input v-model="whatsapp" type="tel" placeholder="(11) 99999-9999" class="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white" />
        </div>
      </div>

      <!-- Valores só deste cliente: a tela de assinatura do app não muda, só os valores -->
      <div class="rounded-lg border border-slate-200 dark:border-slate-800">
        <div class="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800">
          <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">Valores deste cliente</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            Mudam só para este cliente; a aba Planos continua valendo para os demais. Vazio = valor da aba Planos.
          </p>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs text-slate-500 dark:text-slate-400">
                <th class="px-3 py-2 font-medium">Plano</th>
                <th class="px-3 py-2 font-medium w-44">Mensal (R$)</th>
                <th class="px-3 py-2 font-medium w-44">Anual (R$)</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800/70">
              <!-- Sem plano escolhido: o valor gravado na conta (tela antiga, renovação e faturamento) -->
              <tr v-if="!planoAtual">
                <td class="px-3 py-2">
                  <span class="text-slate-800 dark:text-slate-200">Valor atual da conta</span>
                  <span class="block text-[11px] text-slate-400">
                    <template v-if="cliente?.parceiro_nome">Cobrado por {{ cliente.parceiro_nome }}</template>
                    <template v-else-if="!telaDePlanos">Conta de antes dos planos: é o valor que o app mostra e cobra</template>
                    <template v-else>Sem plano escolhido</template>
                  </span>
                </td>
                <td class="px-3 py-2">
                  <div class="relative">
                    <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                    <input :value="priceDisplay" @input="onPriceInput" type="text" inputmode="numeric" placeholder="0,00" aria-label="Valor mensal da conta"
                      class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums" />
                  </div>
                </td>
                <td class="px-3 py-2">
                  <div class="relative">
                    <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                    <input :value="priceAnualDisplay" @input="onPriceAnualInput" type="text" inputmode="numeric" placeholder="0,00" aria-label="Valor anual da conta"
                      class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums" />
                  </div>
                </td>
              </tr>

              <template v-if="telaDePlanos">
                <tr v-for="p in planos" :key="p.codigo">
                  <td class="px-3 py-2">
                    <span class="text-slate-800 dark:text-slate-200">{{ p.nome }}</span>
                    <span v-if="p.codigo === planoAtual?.codigo" class="ml-1.5 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">Plano atual</span>
                    <span class="block text-[11px] text-slate-400">Aba Planos: {{ reaisDaTabela(p.tabelaMensal) }} · {{ reaisDaTabela(p.tabelaAnual) }}</span>
                  </td>
                  <!-- Plano da conta: o valor gravado na conta, que é o que o app cobra hoje -->
                  <template v-if="p.codigo === planoAtual?.codigo">
                    <td class="px-3 py-2">
                      <div class="relative">
                        <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                        <input :value="textoDaCelula(priceCents)" @input="onContaMensal" type="text" inputmode="numeric" :placeholder="centavosParaTexto(Math.round(p.tabelaMensal * 100))" :aria-label="`${p.nome} mensal`"
                          class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-purple-300 dark:border-purple-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums" />
                      </div>
                    </td>
                    <td class="px-3 py-2">
                      <div class="relative">
                        <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                        <input :value="textoDaCelula(priceAnualCents)" @input="onContaAnual" type="text" inputmode="numeric" :placeholder="centavosParaTexto(Math.round(p.tabelaAnual * 100))" :aria-label="`${p.nome} anual`"
                          class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-purple-300 dark:border-purple-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums" />
                      </div>
                    </td>
                  </template>
                  <template v-else-if="valores[p.codigo]">
                    <td class="px-3 py-2">
                      <div class="relative">
                        <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                        <input :value="textoDaCelula(valores[p.codigo]!.mensal)" @input="digitarCelula($event, p.codigo, 'mensal')" type="text" inputmode="numeric" :placeholder="centavosParaTexto(Math.round(p.tabelaMensal * 100))" :aria-label="`${p.nome} mensal`"
                          class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums placeholder:text-slate-300 dark:placeholder:text-slate-600" />
                      </div>
                    </td>
                    <td class="px-3 py-2">
                      <div class="relative">
                        <span class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">R$</span>
                        <input :value="textoDaCelula(valores[p.codigo]!.anual)" @input="digitarCelula($event, p.codigo, 'anual')" type="text" inputmode="numeric" :placeholder="centavosParaTexto(Math.round(p.tabelaAnual * 100))" :aria-label="`${p.nome} anual`"
                          class="w-full pl-8 pr-2 py-1.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white tabular-nums placeholder:text-slate-300 dark:placeholder:text-slate-600" />
                      </div>
                    </td>
                  </template>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <div v-if="planosCarregando" class="px-3 py-3"><AppLoading /></div>
        <p v-else-if="planosErro" class="px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400">{{ planosErro }}</p>
        <p v-else-if="!telaDePlanos" class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
          Esta conta é de antes dos planos e vê a tela antiga de assinatura, com o valor atual da conta.
        </p>
        <p v-else class="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800">
          É o valor que o cliente vê na tela de planos e paga no cartão ou no Pix Automático.
          <template v-if="planoAtual">No plano atual, vale para a próxima cobrança no Pix; no cartão, a assinatura já criada segue com o valor dela.</template>
        </p>
      </div>

      <!-- Não pagante: cortesia ou conta interna fica fora do faturamento do Dashboard -->
      <label class="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <input v-model="naoPagante" type="checkbox" class="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-purple-600 focus:ring-purple-500 shrink-0" />
        <span class="text-sm">
          <span class="font-semibold text-slate-700 dark:text-slate-300">Não pagante</span>
          <span class="block text-xs text-slate-500 dark:text-slate-400">Permuta, cortesia ou conta interna. Fica fora do faturamento do Dashboard; o acesso ao app não muda.</span>
        </span>
      </label>

      <!-- Bloco: Token OpenAI da empresa -->
      <div class="border-t border-slate-200 dark:border-slate-800 pt-4">
        <div class="flex items-center justify-between mb-2">
          <label class="text-sm font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <i class="fa-solid fa-key text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Token OpenAI
          </label>
          <span
            v-if="!tokenLoading"
            class="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full"
            :class="{
              'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400': tokenState === 'sem-token',
              'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400': tokenState === 'proprio',
              'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400': tokenState === 'global',
              'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400': tokenState === 'desconhecido',
            }"
          >
            {{ {
              'sem-token': 'Sem token',
              'proprio': 'Próprio',
              'global': 'Global',
              'desconhecido': '—',
            }[tokenState] }}
          </span>
        </div>

        <div v-if="tokenLoading" class="py-2"><AppLoading /></div>

        <div v-else-if="!tokenEditing && (tokenState === 'proprio' || tokenState === 'global')" class="space-y-2">
          <code class="block px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-mono text-slate-700 dark:text-slate-300">
            sk-•••...
          </code>
          <div class="flex gap-2">
            <button type="button" @click="tokenEditing = true; novoToken = ''" class="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">
              Alterar
            </button>
            <button type="button" @click="tokenAction('remove')" :disabled="tokenSalvando" class="px-3 py-1.5 text-xs rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/60 text-red-700 dark:text-red-400 font-semibold disabled:opacity-50">
              Remover
            </button>
          </div>
        </div>

        <div v-else class="space-y-2">
          <input
            v-model="novoToken"
            type="text"
            placeholder="sk-..."
            autocomplete="off"
            class="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm font-mono text-slate-900 dark:text-white"
          />
          <div class="flex gap-2 flex-wrap">
            <button v-if="tokenEditing" type="button" @click="tokenEditing = false; novoToken = ''" class="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold">
              Cancelar
            </button>
            <button type="button" @click="tokenAction('save')" :disabled="tokenSalvando || !novoToken.trim()" class="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50">
              {{ tokenSalvando ? 'Salvando...' : 'Salvar' }}
            </button>
            <button type="button" @click="tokenAction('apply-global')" :disabled="tokenSalvando" class="px-3 py-1.5 text-xs rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50">
              Aplicar Global
            </button>
          </div>
        </div>
      </div>

      <div class="flex gap-2 pt-2">
        <button type="button" @click="$emit('close')" class="flex-1 px-4 py-2.5 rounded-lg font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
          Cancelar
        </button>
        <button type="submit" class="flex-1 px-4 py-2.5 rounded-lg font-semibold bg-purple-600 hover:bg-purple-700 text-white">
          Salvar
        </button>
      </div>
    </form>
  </BaseModal>
</template>
