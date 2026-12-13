<script setup lang="ts">
/**
 * "Novo destaque": busca um anúncio (pelo título ou pela empresa) ou uma loja,
 * escolhe o prazo e liga. Emite `salvo` com a linha já com o destaque.
 */
const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ close: []; salvo: [alvo: AlvoGuia] }>()

const toast = useToast()
const ui = guiaUi
const tipo = ref<'anuncio' | 'loja'>('anuncio')
const passo = ref<'escolher' | 'prazo'>('escolher')
const escolhido = ref<AlvoGuia | null>(null)
const escolha = ref<EscolhaDestaque>({ preset: 30, data: null })
const salvando = ref(false)

const modo = computed<'novo' | 'estender'>(() => (escolhido.value && destaqueVigenteGuia(escolhido.value) ? 'estender' : 'novo'))
const ate = computed(() => (escolhido.value ? fimDoDestaque(escolha.value, modo.value === 'estender' ? escolhido.value : null) : undefined))

watch(() => props.show, (aberto) => {
  if (!aberto) return
  passo.value = 'escolher'
  escolhido.value = null
  escolha.value = { preset: 30, data: null }
})

function escolher(a: AlvoGuia) {
  escolhido.value = a
  escolha.value = { preset: 30, data: null }
  passo.value = 'prazo'
}

async function salvar() {
  const a = escolhido.value
  if (!a || ate.value === undefined || salvando.value) return
  salvando.value = true
  try {
    const estado = await guiaApi<EstadoDestaqueGuia>('/api/admin/guia/destaque', {
      method: 'POST',
      body: { tipo: a.tipo, id: a.id, acao: 'ligar', ate: ate.value },
    })
    toast.success(modo.value === 'novo' ? `Em destaque no guia: ${a.titulo}` : `Prazo do destaque atualizado: ${a.titulo}`)
    emit('salvo', { ...a, ...estado })
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o destaque.'))
  } finally {
    salvando.value = false
  }
}

const tipos = [
  { valor: 'anuncio' as const, rotulo: 'Anúncios', icone: 'fa-tag' },
  { valor: 'loja' as const, rotulo: 'Lojas', icone: 'fa-store' },
]
</script>

<template>
  <GuiaModal
    :show="show"
    title="Novo destaque"
    :subtitle="passo === 'escolher' ? 'Escolha o anúncio ou a loja que vai aparecer primeiro no guia.' : 'Escolha o prazo e confirme.'"
    max-width="max-w-2xl"
    :travado="salvando"
    @close="$emit('close')"
  >
    <!-- v-show: a busca continua ao voltar -->
    <div v-show="passo === 'escolher'" class="space-y-3">
      <div class="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/60 rounded-lg" role="tablist">
        <button
          v-for="t in tipos"
          :key="t.valor"
          type="button"
          role="tab"
          :aria-selected="tipo === t.valor"
          class="flex-1 px-3 py-1.5 rounded-md text-sm font-normal transition-colors flex items-center justify-center gap-2"
          :class="tipo === t.valor ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
          @click="tipo = t.valor"
        >
          <i class="fa-solid text-xs" :class="t.icone" aria-hidden="true" />{{ t.rotulo }}
        </button>
      </div>
      <GuiaBuscaAlvo v-if="show" :tipo="tipo" mostrar-estado rolagem="max-h-80" @escolher="escolher" />
    </div>

    <div v-if="passo === 'prazo' && escolhido" class="space-y-4">
      <div class="rounded-md border border-slate-200 dark:border-slate-800 p-3">
        <GuiaAlvoLinha :alvo="escolhido" mostrar-estado>
          <template #fim>
            <button type="button" class="text-xs font-normal text-purple-600 dark:text-purple-400 hover:underline shrink-0" :disabled="salvando" @click="passo = 'escolher'">Trocar</button>
          </template>
        </GuiaAlvoLinha>
      </div>
      <GuiaPrazoDestaque v-model="escolha" :atual="escolhido" :modo="modo" />
    </div>

    <template #footer>
      <button v-if="passo === 'prazo'" type="button" :class="[ui.botao, 'mr-auto']" :disabled="salvando" @click="passo = 'escolher'">
        <i class="fa-solid fa-arrow-left text-xs" aria-hidden="true" />Voltar
      </button>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="$emit('close')">Cancelar</button>
      <button v-if="passo === 'prazo'" type="button" :class="ui.botaoPrimario" :disabled="salvando || ate === undefined" @click="salvar">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-star'" aria-hidden="true" />
        {{ modo === 'novo' ? 'Destacar' : 'Estender prazo' }}
      </button>
    </template>
  </GuiaModal>
</template>
