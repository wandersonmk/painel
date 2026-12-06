<script setup lang="ts">
/**
 * Erro ao carregar uma aba do Guia comercial. Quando falta um passo no banco
 * (schema "guia" não exposto ou parte B não colada), o aviso é amarelo e diz o passo.
 */
defineProps<{ mensagem: string; configuracao?: boolean }>()
defineEmits<{ tentar: [] }>()
</script>

<template>
  <div
    class="rounded-md border px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-3"
    :class="configuracao
      ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-200'
      : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 text-red-700 dark:text-red-400'"
  >
    <div class="flex items-start gap-2.5 min-w-0 flex-1">
      <i class="fa-solid mt-0.5" :class="configuracao ? 'fa-database' : 'fa-circle-exclamation'" aria-hidden="true" />
      <div class="min-w-0">
        <p v-if="configuracao" class="font-medium">Falta um passo no banco</p>
        <p :class="configuracao ? 'text-xs mt-0.5' : ''">{{ mensagem }}</p>
      </div>
    </div>
    <button type="button" class="text-xs font-normal underline shrink-0 self-start sm:self-center" @click="$emit('tentar')">Tentar de novo</button>
  </div>
</template>
