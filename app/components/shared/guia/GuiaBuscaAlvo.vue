<script setup lang="ts">
/**
 * Busca entre os anúncios publicados (de lojas no ar) ou as lojas no ar do guia,
 * com a loja e a empresa de cada um. Usada no "Novo destaque" e no destino dos banners.
 */
const props = defineProps<{
  tipo: 'anuncio' | 'loja'
  mostrarEstado?: boolean
  /** Classe da área rolável (ex.: max-h-72) */
  rolagem?: string
}>()
const emit = defineEmits<{ escolher: [alvo: AlvoGuia] }>()

const ui = guiaUi
const busca = ref('')
const itens = ref<AlvoGuia[]>([])
const carregando = ref(true)
const erro = ref('')
let pedido = 0
let timer: ReturnType<typeof setTimeout> | undefined

async function carregar() {
  const meu = ++pedido
  carregando.value = true
  erro.value = ''
  try {
    const r = await guiaApi<{ itens: AlvoGuia[] }>('/api/admin/guia/alvos', { query: { tipo: props.tipo, q: busca.value.trim() } })
    if (meu === pedido) itens.value = r.itens
  } catch (e) {
    if (meu === pedido) erro.value = mensagemGuia(e, 'Não foi possível buscar.')
  } finally {
    if (meu === pedido) carregando.value = false
  }
}

watch(busca, () => {
  clearTimeout(timer)
  timer = setTimeout(carregar, 300)
})
watch(() => props.tipo, () => {
  itens.value = []
  carregar()
})
onMounted(carregar)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="space-y-2 min-w-0">
    <div class="relative">
      <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
      <input
        v-model="busca"
        type="search"
        :class="[ui.input, 'pl-8']"
        :placeholder="tipo === 'anuncio' ? 'Buscar pelo título do anúncio ou pela empresa' : 'Buscar loja, empresa ou cidade'"
        @keydown.enter.prevent
      >
    </div>

    <p v-if="erro" class="text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
      <i class="fa-solid fa-circle-exclamation" aria-hidden="true" />{{ erro }}
      <button type="button" class="underline" @click="carregar">Tentar de novo</button>
    </p>

    <div class="overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800" :class="rolagem">
      <div v-if="carregando && !itens.length" class="p-3 space-y-3">
        <div v-for="i in 3" :key="i" class="flex items-center gap-3">
          <div class="h-12 w-16 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/2 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>
      <ul v-else-if="itens.length" class="divide-y divide-slate-100 dark:divide-slate-800" :class="{ 'opacity-60': carregando }">
        <li v-for="a in itens" :key="a.id">
          <button
            type="button"
            class="w-full px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03] focus-visible:bg-slate-50 focus-visible:outline-none transition-colors"
            @click="emit('escolher', a)"
          >
            <GuiaAlvoLinha :alvo="a" :mostrar-estado="mostrarEstado">
              <template #fim>
                <i class="fa-solid fa-chevron-right text-xs text-slate-400" aria-hidden="true" />
              </template>
            </GuiaAlvoLinha>
          </button>
        </li>
      </ul>
      <div v-else-if="!erro" class="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        <template v-if="busca.trim()">Nada encontrado. Tente outro nome.</template>
        <template v-else-if="tipo === 'anuncio'">Nenhum anúncio publicado. Só aparecem anúncios publicados de lojas no guia.</template>
        <template v-else>Nenhuma loja no guia. Só aparecem lojas de empresas com o guia liberado e com o tipo de negócio escolhido.</template>
      </div>
    </div>
    <p v-if="!busca.trim() && itens.length" class="text-xs text-slate-500 dark:text-slate-400">
      {{ tipo === 'anuncio' ? 'Mostrando os anúncios mais recentes.' : 'Lojas em ordem alfabética.' }}
    </p>
  </div>
</template>
