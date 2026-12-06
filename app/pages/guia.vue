<script setup lang="ts">
import { ref, watch } from 'vue'

definePageMeta({
  middleware: ['auth', 'super-admin'],
  layout: 'dashboard',
})

/**
 * Guia comercial (superAdmin): o admin do guia dentro do painel, em abas com a
 * aba na URL (?aba=). Cada aba carrega na primeira visita e tem o próprio
 * botão de atualizar.
 *   - Lojas: lojas do guia, liberar/desligar o guia da empresa, destaque da loja;
 *   - Destaques: anúncios e lojas em destaque (os vencidos são desligados ao abrir);
 *   - Categorias: segmentos do guia, com foto, ordem e ativação;
 *   - Banners: banners do topo do guia (computador e celular);
 *   - Locais públicos: parques, praças, eventos e pontos turísticos;
 *   - Configurações: nome, frase e WhatsApp do guia.
 * Dados no schema guia do banco da Agzap; imagens no R2 (guia/site/...).
 */
type Aba = 'lojas' | 'metricas' | 'destaques' | 'categorias' | 'banners' | 'locais' | 'planos' | 'config'
const ABAS: Array<{ valor: Aba; rotulo: string; icone: string }> = [
  { valor: 'lojas', rotulo: 'Lojas', icone: 'fa-store text-purple-500' },
  { valor: 'metricas', rotulo: 'Métricas', icone: 'fa-chart-line text-sky-500' },
  { valor: 'destaques', rotulo: 'Destaques', icone: 'fa-star text-amber-500' },
  { valor: 'categorias', rotulo: 'Categorias', icone: 'fa-layer-group text-blue-500' },
  { valor: 'banners', rotulo: 'Banners', icone: 'fa-images text-pink-500' },
  { valor: 'locais', rotulo: 'Eventos e locais', icone: 'fa-map-location-dot text-emerald-500' },
  { valor: 'planos', rotulo: 'Planos', icone: 'fa-tags text-violet-500' },
  { valor: 'config', rotulo: 'Configurações', icone: 'fa-sliders text-slate-500' },
]
const VALORES = ABAS.map(a => a.valor)

const route = useRoute()
const router = useRouter()
const abaDaUrl = String(route.query.aba ?? '') as Aba
const abaAtiva = ref<Aba>(VALORES.includes(abaDaUrl) ? abaDaUrl : 'lojas')
watch(abaAtiva, (aba) => {
  router.replace({ query: { ...route.query, aba: aba === 'lojas' ? undefined : aba } })
})
// Voltar/avançar do navegador troca a aba
watch(() => route.query.aba, (q) => {
  const aba = String(q ?? '') as Aba
  const alvo = VALORES.includes(aba) ? aba : 'lojas'
  if (alvo !== abaAtiva.value) abaAtiva.value = alvo
})

// Cada aba só monta na primeira visita
const visitadas = ref<Set<Aba>>(new Set([abaAtiva.value]))
watch(abaAtiva, (aba) => { visitadas.value.add(aba) })

</script>

<template>
  <div class="p-4 sm:p-6">
    <div class="w-full space-y-4">
      <!-- Abas -->
      <div class="overflow-x-auto -mx-1 px-1">
        <div class="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/60 rounded-lg w-max min-w-full xl:min-w-0" role="tablist" aria-label="Seções do guia comercial">
          <button
            v-for="a in ABAS"
            :key="a.valor"
            type="button"
            role="tab"
            :aria-selected="abaAtiva === a.valor"
            class="flex-1 xl:flex-initial px-3 sm:px-4 py-2 rounded-md text-sm font-normal transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            :class="abaAtiva === a.valor
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
            @click="abaAtiva = a.valor"
          >
            <i :class="['fa-solid hidden sm:inline', a.icone]" aria-hidden="true" />
            <span>{{ a.rotulo }}</span>
          </button>
        </div>
      </div>

      <div v-if="visitadas.has('lojas')" v-show="abaAtiva === 'lojas'">
        <GuiaLojasAba />
      </div>
      <div v-if="visitadas.has('metricas')" v-show="abaAtiva === 'metricas'">
        <GuiaMetricasAba />
      </div>
      <div v-if="visitadas.has('destaques')" v-show="abaAtiva === 'destaques'">
        <GuiaDestaquesAba />
      </div>
      <div v-if="visitadas.has('categorias')" v-show="abaAtiva === 'categorias'">
        <GuiaCategoriasAba />
      </div>
      <div v-if="visitadas.has('banners')" v-show="abaAtiva === 'banners'">
        <GuiaBannersAba />
      </div>
      <div v-if="visitadas.has('locais')" v-show="abaAtiva === 'locais'">
        <GuiaLocaisAba />
      </div>
      <div v-if="visitadas.has('planos')" v-show="abaAtiva === 'planos'">
        <GuiaPlanosAba />
      </div>
      <div v-if="visitadas.has('config')" v-show="abaAtiva === 'config'">
        <GuiaConfigAba />
      </div>
    </div>
  </div>
</template>
