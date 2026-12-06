<script setup lang="ts">
/**
 * Destacar um anúncio ou uma loja no guia, ou estender o prazo.
 * Emite `salvo` com o novo estado do destaque.
 */
const props = defineProps<{
  show: boolean
  alvo: AlvoGuia | null
}>()
const emit = defineEmits<{ close: []; salvo: [estado: EstadoDestaqueGuia] }>()

const toast = useToast()
const ui = guiaUi
const escolha = ref<EscolhaDestaque>({ preset: 30, data: null })
const salvando = ref(false)

const modo = computed<'novo' | 'estender'>(() => (props.alvo && destaqueVigenteGuia(props.alvo) ? 'estender' : 'novo'))
const ate = computed(() => fimDoDestaque(escolha.value, modo.value === 'estender' ? props.alvo : null))

watch(() => props.show, (aberto) => {
  if (aberto) escolha.value = { preset: 30, data: null }
})

async function salvar() {
  if (!props.alvo || ate.value === undefined || salvando.value) return
  salvando.value = true
  try {
    const estado = await guiaApi<EstadoDestaqueGuia>('/api/admin/guia/destaque', {
      method: 'POST',
      body: { tipo: props.alvo.tipo, id: props.alvo.id, acao: 'ligar', ate: ate.value },
    })
    toast.success(modo.value === 'novo' ? `Em destaque no guia: ${props.alvo.titulo}` : `Prazo do destaque atualizado: ${props.alvo.titulo}`)
    emit('salvo', estado)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o destaque.'))
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <GuiaModal
    :show="show && !!alvo"
    :title="modo === 'novo' ? 'Destacar no guia' : 'Estender o destaque'"
    :subtitle="modo === 'novo' ? 'Aparece antes dos outros nas listas do guia.' : 'Escolha quanto tempo a mais.'"
    :travado="salvando"
    @close="$emit('close')"
  >
    <div v-if="alvo" class="space-y-4">
      <div class="rounded-md border border-slate-200 dark:border-slate-800 p-3">
        <GuiaAlvoLinha :alvo="alvo" mostrar-estado mostrar-no-ar />
      </div>
      <div
        v-if="!alvo.no_ar"
        class="rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2"
      >
        <i class="fa-solid fa-eye-slash mt-0.5" aria-hidden="true" />
        <span>{{ alvo.tipo === 'anuncio' ? 'Este anúncio não está no guia agora.' : 'Esta loja não está no guia agora.' }} O destaque fica guardado, mas só aparece quando voltar ao site.</span>
      </div>
      <GuiaPrazoDestaque v-model="escolha" :atual="alvo" :modo="modo" />
    </div>
    <template #footer>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="$emit('close')">Cancelar</button>
      <button type="button" :class="ui.botaoPrimario" :disabled="salvando || ate === undefined" @click="salvar">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-star'" aria-hidden="true" />
        {{ modo === 'novo' ? 'Destacar' : 'Estender prazo' }}
      </button>
    </template>
  </GuiaModal>
</template>
