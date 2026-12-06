<script setup lang="ts">
/**
 * Confirmação das telas do Guia comercial (no lugar do confirm() do navegador):
 * diz o que muda, o que continua igual, e mostra "carregando" no botão.
 */
defineProps<{
  show: boolean
  title: string
  /** O que acontece (uma linha por item) */
  itens?: string[]
  confirmLabel: string
  variante?: 'perigo' | 'aviso' | 'normal'
  carregando?: boolean
}>()
defineEmits<{ close: []; confirm: [] }>()
const ui = guiaUi
</script>

<template>
  <GuiaModal :show="show" :title="title" max-width="max-w-md" :travado="carregando" @close="$emit('close')">
    <slot />
    <ul v-if="itens?.length" class="space-y-2 text-sm text-slate-600 dark:text-slate-300" :class="{ 'mt-3': $slots.default }">
      <li v-for="t in itens" :key="t" class="flex items-start gap-2">
        <i class="fa-solid fa-circle text-[5px] mt-2 text-slate-400 shrink-0" aria-hidden="true" />
        <span>{{ t }}</span>
      </li>
    </ul>
    <template #footer>
      <button type="button" :class="ui.botao" :disabled="carregando" @click="$emit('close')">Cancelar</button>
      <button
        type="button"
        :class="variante === 'perigo' ? ui.botaoPerigo : variante === 'aviso' ? ui.botaoAviso : ui.botaoPrimario"
        :disabled="carregando"
        @click="$emit('confirm')"
      >
        <i v-if="carregando" class="fa-solid fa-circle-notch animate-spin text-xs" aria-hidden="true" />
        {{ confirmLabel }}
      </button>
    </template>
  </GuiaModal>
</template>
