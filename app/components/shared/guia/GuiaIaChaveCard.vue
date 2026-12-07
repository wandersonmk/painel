<script setup lang="ts">
/**
 * Card "Inteligência artificial (Claude)" da aba Configurações do Guia comercial
 * (07/12/2026, pedido do dono). A chave da API do Claude que só o app do guia usa
 * para gerar e melhorar textos das lojas. Grava, testa e remove pela rota
 * /api/admin/guia/ia-chave; a tela nunca recebe a chave, só os 4 últimos caracteres.
 * Salva sozinho (botão próprio), fora do disquete flutuante da aba.
 */
const toast = useToast()
const ui = guiaUi

interface EstadoChave {
  tem_chave: boolean
  final: string | null
  atualizada_em: string | null
  modelo: string
  teste?: { ok: boolean; erro?: string }
}

const estado = ref<EstadoChave | null>(null)
const carregando = ref(true)
const erro = ref('')
const nova = ref('')
const mostrar = ref(false)
const editando = ref(false)
const salvando = ref(false)
const testando = ref(false)
const removendo = ref(false)
const confirmarRemover = ref(false)
/** Resultado do último teste (gravar também testa) */
const teste = ref<{ ok: boolean; erro?: string } | null>(null)

async function chamar(action: 'get' | 'save' | 'remove' | 'testar', chave?: string) {
  return await guiaApi<EstadoChave>('/api/admin/guia/ia-chave', { method: 'POST', body: chave ? { action, chave } : { action } })
}

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    estado.value = await chamar('get')
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar a chave do guia.')
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)

const chaveDigitada = computed(() => nova.value.trim())
const formatoOk = computed(() => /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(chaveDigitada.value))

async function salvar() {
  if (!formatoOk.value || salvando.value) return
  salvando.value = true
  try {
    const r = await chamar('save', chaveDigitada.value)
    estado.value = r
    teste.value = r.teste ?? null
    nova.value = ''
    mostrar.value = false
    editando.value = false
    if (r.teste?.ok) toast.success('Chave do Claude gravada e testada: o guia já pode usar.')
    else toast.warning(`Chave gravada, mas o teste falhou: ${r.teste?.erro ?? 'sem resposta'}`)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível gravar a chave.'))
  } finally {
    salvando.value = false
  }
}

async function testar() {
  if (testando.value) return
  testando.value = true
  try {
    const r = await chamar('testar')
    teste.value = r.teste ?? null
    if (r.teste?.ok) toast.success('A chave do Claude está funcionando.')
    else toast.error(r.teste?.erro ?? 'O teste falhou.')
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível testar a chave.'))
  } finally {
    testando.value = false
  }
}

async function remover() {
  if (removendo.value) return
  removendo.value = true
  try {
    estado.value = await chamar('remove')
    teste.value = null
    confirmarRemover.value = false
    toast.success('Chave do Claude removida do guia.')
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível remover a chave.'))
  } finally {
    removendo.value = false
  }
}

function cancelarEdicao() {
  editando.value = false
  nova.value = ''
  mostrar.value = false
}
</script>

<template>
  <section :class="ui.card">
    <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
          <i class="fa-solid fa-wand-magic-sparkles text-xs text-purple-500" aria-hidden="true" />Inteligência artificial (Claude)
        </h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Chave da API do Claude usada só pelo app do guia, para as lojas gerarem e melhorarem textos (descrição a partir do título, legenda, título).
          O app Agzap continua com o token da OpenAI.
        </p>
      </div>
      <span v-if="estado" :class="[ui.selo, estado.tem_chave ? ui.seloVerde : ui.seloNeutro, 'shrink-0']">
        <i class="fa-solid text-[8px]" :class="estado.tem_chave ? 'fa-circle' : 'fa-power-off'" aria-hidden="true" />
        {{ estado.tem_chave ? 'Ligada' : 'Sem chave' }}
      </span>
    </div>

    <div class="p-5 space-y-4">
      <div v-if="carregando" class="h-10 w-full rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
      <p v-else-if="erro" class="text-sm text-red-600 dark:text-red-400">
        {{ erro }} <button type="button" class="underline" @click="carregar">Tentar de novo</button>
      </p>

      <template v-else-if="estado">
        <!-- Chave gravada -->
        <div v-if="estado.tem_chave && !editando" class="flex flex-wrap items-center gap-3">
          <div class="min-w-0">
            <p class="text-sm font-mono text-slate-800 dark:text-slate-100">sk-ant-••••••••{{ estado.final }}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Modelo {{ estado.modelo }}<template v-if="estado.atualizada_em"> · gravada em {{ fmtDataGuia(estado.atualizada_em, 'longa') }}</template>
            </p>
          </div>
          <div class="flex flex-wrap gap-2 sm:ml-auto">
            <button type="button" :class="ui.botao" :disabled="testando" @click="testar">
              <span v-if="testando" class="inline-block size-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              <i v-else class="fa-solid fa-plug-circle-check text-xs" aria-hidden="true" />Testar
            </button>
            <button type="button" :class="ui.botao" @click="editando = true">
              <i class="fa-solid fa-key text-xs" aria-hidden="true" />Trocar
            </button>
            <button type="button" :class="[ui.botao, 'text-red-600 dark:text-red-400']" @click="confirmarRemover = true">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true" />Remover
            </button>
          </div>
        </div>

        <!-- Nova chave -->
        <form v-else class="space-y-2" @submit.prevent="salvar">
          <label :class="ui.rotulo" for="gc-claude">{{ estado.tem_chave ? 'Nova chave da API do Claude' : 'Chave da API do Claude' }}</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <div class="relative flex-1 min-w-0">
              <input
                id="gc-claude"
                v-model="nova"
                :type="mostrar ? 'text' : 'password'"
                :class="[ui.input, 'font-mono pr-10']"
                placeholder="sk-ant-..."
                autocomplete="off"
                spellcheck="false"
                maxlength="320"
              >
              <button
                type="button"
                class="absolute right-1 top-1/2 -translate-y-1/2 size-8 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                :aria-label="mostrar ? 'Esconder a chave' : 'Mostrar a chave'"
                @click="mostrar = !mostrar"
              >
                <i class="fa-solid text-xs" :class="mostrar ? 'fa-eye-slash' : 'fa-eye'" aria-hidden="true" />
              </button>
            </div>
            <div class="flex gap-2">
              <button v-if="estado.tem_chave" type="button" :class="ui.botao" :disabled="salvando" @click="cancelarEdicao">Cancelar</button>
              <button type="submit" :class="ui.botaoPrimario" :disabled="!formatoOk || salvando">
                <span v-if="salvando" class="inline-block size-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <i v-else class="fa-solid fa-floppy-disk text-xs" aria-hidden="true" />{{ salvando ? 'Testando…' : 'Gravar e testar' }}
              </button>
            </div>
          </div>
          <p v-if="chaveDigitada && !formatoOk" class="text-xs text-red-600 dark:text-red-400">A chave da API do Claude começa com "sk-ant-" e não tem espaços.</p>
          <p v-else class="text-xs text-slate-500 dark:text-slate-400">
            Crie a chave em platform.claude.com › API Keys. Antes de gravar, o painel pergunta à Anthropic se ela vale; chave recusada não é gravada.
          </p>
        </form>

        <!-- Resultado do último teste -->
        <p
          v-if="teste"
          class="flex items-start gap-2 rounded-md px-3 py-2 text-xs border"
          :class="teste.ok
            ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
            : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300'"
        >
          <i class="fa-solid mt-0.5" :class="teste.ok ? 'fa-circle-check' : 'fa-triangle-exclamation'" aria-hidden="true" />
          <span>{{ teste.ok ? 'Chave testada: a Anthropic aceitou e o modelo está liberado.' : teste.erro }}</span>
        </p>
      </template>
    </div>

    <GuiaConfirmar
      :show="confirmarRemover"
      title="Remover a chave do Claude do guia?"
      :itens="['Os botões de inteligência artificial do guia param de funcionar até você gravar outra chave.', 'Nada muda no app Agzap.']"
      confirm-label="Remover a chave"
      variante="perigo"
      :carregando="removendo"
      @close="confirmarRemover = false"
      @confirm="remover"
    />
  </section>
</template>
