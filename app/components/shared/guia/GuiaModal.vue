<script setup lang="ts">
/**
 * Janela das telas do Guia comercial: mesmo visual do BaseModal do painel, com
 * Esc e clique fora para fechar (travados enquanto salva) e rodapé fixo.
 */
const props = defineProps<{
  show: boolean
  title: string
  subtitle?: string
  /** Classe max-w-* (padrão max-w-2xl; 13/12/2026: janelas mais largas, pedido do dono) */
  maxWidth?: string
  /** Enquanto salva: Esc e clique fora não fecham */
  travado?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

function fechar() {
  if (!props.travado) emit('close')
}

function aoTeclar(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.show) fechar()
}
onMounted(() => window.addEventListener('keydown', aoTeclar))
onBeforeUnmount(() => window.removeEventListener('keydown', aoTeclar))
</script>

<template>
  <Teleport to="body">
    <Transition name="guia-modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        @mousedown.self="fechar"
      >
        <div
          class="guia-modal-card w-full max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
          :class="maxWidth || 'max-w-2xl'"
        >
          <div class="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div class="min-w-0">
              <h2 class="text-lg font-semibold leading-snug text-slate-900 dark:text-white break-words">{{ title }}</h2>
              <p v-if="subtitle" class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{{ subtitle }}</p>
            </div>
            <button
              type="button"
              class="p-2 -mr-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 disabled:opacity-40"
              aria-label="Fechar"
              :disabled="travado"
              @click="fechar"
            >
              <i class="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </div>
          <div class="p-6 overflow-y-auto">
            <slot />
          </div>
          <div v-if="$slots.footer" class="px-6 py-3 border-t border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-end gap-2 bg-slate-50/60 dark:bg-white/[0.02]">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.guia-modal-enter-active,
.guia-modal-leave-active {
  transition: opacity 0.18s ease;
}
.guia-modal-enter-active .guia-modal-card,
.guia-modal-leave-active .guia-modal-card {
  transition: transform 0.18s ease;
}
.guia-modal-enter-from,
.guia-modal-leave-to {
  opacity: 0;
}
.guia-modal-enter-from .guia-modal-card,
.guia-modal-leave-to .guia-modal-card {
  transform: scale(0.97);
}
</style>
