<script setup lang="ts">
/**
 * Aba "Métricas" do Guia comercial: o que está chegando nas lojas do guia, para
 * analisar quando um lojista diz que não está tendo resultado. Em três partes, com
 * um período só (7, 30, 90 dias ou de/até) comparado com o período anterior:
 *   - Visão geral: o guia todo;
 *   - Ranking das lojas: visitas, visitantes, anúncios vistos, contatos e taxa,
 *     com as lojas de poucos acessos marcadas;
 *   - Loja: o detalhe de uma loja (clique no ranking ou busque).
 * As contas são feitas no banco (guia.admin_metricas_*, só a chave de serviço);
 * a tela recebe os números prontos, nunca os eventos.
 */
type Vista = 'geral' | 'ranking' | 'loja'
const vista = ref<Vista>('geral')
const VISTAS: Array<{ valor: Vista; rotulo: string; icone: string }> = [
  { valor: 'geral', rotulo: 'Visão geral', icone: 'fa-chart-pie' },
  { valor: 'ranking', rotulo: 'Ranking das lojas', icone: 'fa-ranking-star' },
  { valor: 'loja', rotulo: 'Loja', icone: 'fa-store' },
]

const periodo = ref<PeriodoMetricas>(periodoPreset(30))

// ───────── Guia todo e ranking (mesmo período) ─────────
const geral = ref<MetricasGeral | null>(null)
const lojas = ref<LojaRankingMetricas[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)
let pedido = 0

async function carregar() {
  const meu = ++pedido
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  const query = { de: periodo.value.de, ate: periodo.value.ate }
  try {
    const [g, r] = await Promise.all([
      guiaApi<MetricasGeral>('/api/admin/guia/metricas/geral', { query }),
      guiaApi<{ lojas: LojaRankingMetricas[] }>('/api/admin/guia/metricas/lojas', { query }),
    ])
    if (meu !== pedido) return
    geral.value = g
    lojas.value = r.lojas
  } catch (e) {
    if (meu !== pedido) return
    erro.value = mensagemGuia(e, 'Não foi possível carregar as métricas.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    if (meu === pedido) carregando.value = false
  }
}
onMounted(carregar)
watch(() => [periodo.value.de, periodo.value.ate], carregar)

// ───────── Poucos acessos: abaixo de ¼ da média das lojas no ar (mínimo 3) ─────────
const mediaVisitas = computed(() => {
  const noAr = lojas.value.filter(l => l.no_ar)
  return noAr.length ? noAr.reduce((s, l) => s + l.visitas, 0) / noAr.length : 0
})
const limitePoucos = computed(() => Math.max(3, Math.round(mediaVisitas.value * 0.25)))
const taxaGuia = computed(() => (geral.value ? taxaContato(geral.value.totais) : null))

// ───────── Navegação entre as partes ─────────
const lojaAberta = ref<string | null>(null)
const filtroRanking = ref<'todas' | 'no_ar' | 'poucos' | 'fora'>('todas')
const detalhe = ref<{ carregar: () => Promise<void> } | null>(null)

function abrirLoja(org: string) {
  lojaAberta.value = org
  vista.value = 'loja'
  if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
}
function verPoucos() {
  filtroRanking.value = 'poucos'
  vista.value = 'ranking'
}

// Aberta de fora com a loja (detalhe da loja na aba Lojas: ?aba=metricas&loja=<org>)
const route = useRoute()
const router = useRouter()
watch(() => route.query.loja, (q) => {
  const org = String(q ?? '')
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) return
  abrirLoja(org)
  router.replace({ query: { ...route.query, loja: undefined } })
}, { immediate: true })
function atualizar() {
  carregar()
  if (vista.value === 'loja') detalhe.value?.carregar()
}

defineExpose({ carregar: atualizar })
</script>

<template>
  <div class="space-y-4">
    <!-- Partes da aba e período -->
    <div class="flex flex-col xl:flex-row xl:items-start gap-3">
      <div class="overflow-x-auto -mx-1 px-1 xl:flex-1">
        <div class="flex items-center gap-4 sm:gap-6 border-b border-slate-200 dark:border-slate-800 w-max min-w-full" role="tablist" aria-label="Partes das métricas">
          <button
            v-for="v in VISTAS"
            :key="v.valor"
            type="button"
            role="tab"
            :aria-selected="vista === v.valor"
            class="-mb-px py-2 text-sm font-normal border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap"
            :class="vista === v.valor
              ? 'border-purple-600 text-slate-900 dark:text-white'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
            @click="vista = v.valor"
          >
            <i class="fa-solid text-xs" :class="[v.icone, vista === v.valor ? 'text-purple-500' : '']" aria-hidden="true" />
            {{ v.rotulo }}
          </button>
        </div>
      </div>
      <GuiaMetricasPeriodo v-model="periodo" :carregando="carregando" class="xl:min-w-[30rem]" @atualizar="atualizar" />
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-show="vista === 'geral'">
      <GuiaMetricasGeral
        v-if="!erro"
        :dados="geral"
        :carregando="carregando"
        :lojas="lojas"
        :limite-poucos="limitePoucos"
        @abrir="abrirLoja"
        @poucos="verPoucos"
      />
    </div>

    <div v-show="vista === 'ranking'">
      <GuiaMetricasRanking
        v-if="!erro"
        v-model:filtro="filtroRanking"
        :lojas="lojas"
        :carregando="carregando"
        :limite-poucos="limitePoucos"
        :media-visitas="mediaVisitas"
        @abrir="abrirLoja"
      />
    </div>

    <div v-if="vista === 'loja' || lojaAberta" v-show="vista === 'loja'">
      <GuiaMetricasLoja
        ref="detalhe"
        :org="lojaAberta"
        :periodo="periodo"
        :lojas="lojas"
        :carregando-lojas="carregando"
        :limite-poucos="limitePoucos"
        :media-visitas="mediaVisitas"
        :taxa-guia="taxaGuia"
        @trocar="abrirLoja"
      />
    </div>

    <p :class="['text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5', vista === 'ranking' ? 'hidden' : '']">
      <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
      <span>
        Visitas = páginas de loja e de anúncio abertas no guia (robôs e repetições em 30 min não contam). Contatos = cliques em WhatsApp, telefone e agenda.
        Os dias e horários são de Brasília. O visitante é anônimo e o código dele muda de loja para loja, por isso os visitantes do guia todo são somados por loja.
      </span>
    </p>
  </div>
</template>
