<script setup lang="ts">
/**
 * Aba "Destaques" do Guia comercial: anúncios e lojas em destaque, de qual
 * empresa é cada um, desde quando e até quando. Estender, tirar e "Novo destaque"
 * (busca o anúncio pelo título ou pela empresa).
 * Não há rotina automática: ao abrir a aba (e ao atualizar), os destaques com
 * prazo vencido são desligados antes de listar.
 */
const toast = useToast()
const ui = guiaUi

const itens = ref<AlvoGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

const chave = (a: Pick<AlvoGuia, 'tipo' | 'id'>) => `${a.tipo}:${a.id}`

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  // 1) Desliga os vencidos
  try {
    const off = await guiaApi<{ anuncios: number; lojas: number }>('/api/admin/guia/destaques/expirar', { method: 'POST' })
    const total = off.anuncios + off.lojas
    if (total) {
      const partes = [
        off.anuncios ? `${off.anuncios} ${off.anuncios === 1 ? 'anúncio' : 'anúncios'}` : '',
        off.lojas ? `${off.lojas} ${off.lojas === 1 ? 'loja' : 'lojas'}` : '',
      ].filter(Boolean).join(' e ')
      toast.info(`${total === 1 ? 'Destaque vencido desligado' : 'Destaques vencidos desligados'}: ${partes}`)
    }
  } catch (e) {
    if (e instanceof ErroGuia && e.configuracao) {
      erro.value = e.message
      erroConfig.value = true
      carregando.value = false
      return
    }
    toast.warning(mensagemGuia(e, 'Não foi possível desligar os destaques vencidos.'))
  }
  // 2) Lista
  try {
    itens.value = (await guiaApi<{ itens: AlvoGuia[] }>('/api/admin/guia/destaques')).itens
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar os destaques.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ───────── Filtros ─────────
type Filtro = 'todos' | 'product' | 'service' | 'vehicle' | 'loja'
const filtro = ref<Filtro>('todos')
const busca = ref('')

const tipoDe = (a: AlvoGuia): Filtro => (a.tipo === 'loja' ? 'loja' : (a.tipo_catalogo as Filtro) || 'product')

const contagem = computed(() => {
  const c: Record<Filtro, number> = { todos: 0, product: 0, service: 0, vehicle: 0, loja: 0 }
  for (const a of itens.value) {
    c.todos++
    c[tipoDe(a)]++
  }
  return c
})

const FILTROS: Array<{ valor: Filtro; rotulo: string }> = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'product', rotulo: 'Produtos' },
  { valor: 'service', rotulo: 'Serviços' },
  { valor: 'vehicle', rotulo: 'Veículos' },
  { valor: 'loja', rotulo: 'Lojas' },
]

/** Prazo mais curto primeiro (para renovar a tempo); sem prazo no fim */
const fim = (a: AlvoGuia) => (a.featured_until ? new Date(a.featured_until).getTime() : Number.POSITIVE_INFINITY)
const filtrados = computed(() => {
  const q = normalizarGuia(busca.value)
  return [...itens.value]
    .sort((a, b) => (fim(a) - fim(b)) || String(b.featured_at ?? '').localeCompare(String(a.featured_at ?? '')))
    .filter(a => (filtro.value === 'todos' || tipoDe(a) === filtro.value)
      && (!q || normalizarGuia(`${a.titulo} ${a.loja_nome ?? ''} ${a.empresa_nome ?? ''} ${a.cidade}`).includes(q)))
})

const numeros = computed(() => {
  const vigentes = itens.value.filter(a => destaqueVigenteGuia(a))
  return {
    anuncios: vigentes.filter(a => a.tipo === 'anuncio').length,
    lojas: vigentes.filter(a => a.tipo === 'loja').length,
    logo: vigentes.filter((a) => {
      const s = situacaoDestaque(a)
      return s.dias !== null && s.dias <= 7
    }).length,
  }
})

// ───────── Ações ─────────
function aplicar(alvo: AlvoGuia, estado: EstadoDestaqueGuia) {
  if (!estado.is_featured) {
    itens.value = itens.value.filter(a => chave(a) !== chave(alvo))
    return
  }
  itens.value = itens.value.map(a => (chave(a) === chave(alvo) ? { ...a, ...estado } : a))
}

const estendendo = ref<AlvoGuia | null>(null)
function aoEstender(estado: EstadoDestaqueGuia) {
  if (estendendo.value) aplicar(estendendo.value, estado)
  estendendo.value = null
}

const tirando = ref<AlvoGuia | null>(null)
const salvandoTirar = ref(false)
async function tirar() {
  const a = tirando.value
  if (!a || salvandoTirar.value) return
  salvandoTirar.value = true
  try {
    const estado = await guiaApi<EstadoDestaqueGuia>('/api/admin/guia/destaque', { method: 'POST', body: { tipo: a.tipo, id: a.id, acao: 'tirar' } })
    aplicar(a, estado)
    toast.success(`Destaque removido: ${a.titulo}`)
    tirando.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível tirar o destaque.'))
  } finally {
    salvandoTirar.value = false
  }
}

const novoAberto = ref(false)
function aoNovo(alvo: AlvoGuia) {
  const k = chave(alvo)
  itens.value = itens.value.some(a => chave(a) === k) ? itens.value.map(a => (chave(a) === k ? alvo : a)) : [alvo, ...itens.value]
  if (filtro.value !== 'todos' && filtro.value !== tipoDe(alvo)) filtro.value = 'todos'
  novoAberto.value = false
}
</script>

<template>
  <div class="space-y-4">
    <!-- Números -->
    <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
      <div :class="[ui.card, 'px-4 py-3']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-tags text-[11px] text-amber-500" aria-hidden="true" />Anúncios em destaque</p>
        <p class="mt-1 text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ carregando ? '—' : numeros.anuncios }}</p>
      </div>
      <div :class="[ui.card, 'px-4 py-3']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-store text-[11px] text-amber-500" aria-hidden="true" />Lojas em destaque</p>
        <p class="mt-1 text-xl font-medium tabular-nums text-slate-900 dark:text-white">{{ carregando ? '—' : numeros.lojas }}</p>
      </div>
      <div :class="[ui.card, 'px-4 py-3 col-span-2 sm:col-span-1']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-hourglass-half text-[11px]" :class="numeros.logo ? 'text-red-500' : 'text-slate-400'" aria-hidden="true" />Terminam em até 7 dias</p>
        <p class="mt-1 text-xl font-medium tabular-nums" :class="numeros.logo ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'">{{ carregando ? '—' : numeros.logo }}</p>
      </div>
    </div>

    <!-- Busca, filtros e ações -->
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar anúncio, loja ou empresa">
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="f in FILTROS"
          :key="f.valor"
          type="button"
          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-normal border transition-colors"
          :class="filtro === f.valor
            ? 'bg-purple-600 border-purple-600 text-white'
            : 'bg-white dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-purple-300 dark:hover:border-purple-500/40'"
          :aria-pressed="filtro === f.valor"
          @click="filtro = f.valor"
        >
          {{ f.rotulo }}
          <span
            class="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] tabular-nums"
            :class="filtro === f.valor ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-400'"
          >{{ contagem[f.valor] }}</span>
        </button>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
        <button type="button" :class="ui.botaoPrimario" :disabled="erroConfig" @click="novoAberto = true">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Novo destaque
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="ui.card">
      <div v-if="carregando && !itens.length" class="p-4 space-y-3">
        <div v-for="i in 3" :key="i" class="flex items-center gap-3">
          <div class="h-12 w-16 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <div v-else-if="!itens.length" class="px-5 py-12 text-center">
        <i class="fa-solid fa-star text-amber-300 dark:text-amber-500/40 text-3xl mb-3 block" aria-hidden="true" />
        <p class="text-sm text-slate-700 dark:text-slate-200">Nada em destaque agora</p>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
          O que está em destaque aparece primeiro nas listas do guia. Escolha um anúncio ou uma loja e o prazo: de 7 a 90 dias, sem prazo ou até uma data.
        </p>
        <button type="button" :class="[ui.botaoPrimario, 'mt-4']" @click="novoAberto = true">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Novo destaque
        </button>
      </div>

      <div v-else-if="!filtrados.length" class="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
        Nenhum destaque com esse filtro.
        <button type="button" class="underline" @click="filtro = 'todos'; busca = ''">Limpar filtros</button>
      </div>

      <template v-else>
        <div class="hidden lg:flex items-center gap-3 px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-white/[0.02]">
          <span :class="[ui.colHead, 'flex-1 min-w-0 pl-[4.75rem]']">Em destaque</span>
          <span :class="[ui.colHead, 'w-28 shrink-0']">Desde</span>
          <span :class="[ui.colHead, 'w-40 shrink-0']">Até</span>
          <span :class="[ui.colHead, 'w-56 shrink-0 text-right']">Ações</span>
        </div>
        <ul class="divide-y divide-slate-100 dark:divide-slate-800">
          <li v-for="a in filtrados" :key="chave(a)" class="flex flex-col lg:flex-row lg:items-center gap-3 px-3 sm:px-4 py-3">
            <div class="min-w-0 flex-1">
              <GuiaAlvoLinha :alvo="a" mostrar-no-ar />
            </div>
            <div class="flex lg:contents gap-4 text-sm">
              <div class="lg:w-28 shrink-0">
                <p class="lg:hidden text-[11px] text-slate-500 dark:text-slate-400">Desde</p>
                <p class="tabular-nums text-slate-700 dark:text-slate-200">{{ fmtDataGuia(a.featured_at) }}</p>
              </div>
              <div class="lg:w-40 shrink-0">
                <p class="lg:hidden text-[11px] text-slate-500 dark:text-slate-400">Até</p>
                <p class="tabular-nums text-slate-700 dark:text-slate-200">{{ a.featured_until ? fmtDataGuia(a.featured_until) : 'Até tirar' }}</p>
                <span :class="[ui.selo, situacaoDestaque(a).cls, 'mt-0.5']">{{ situacaoDestaque(a).rotulo }}</span>
              </div>
            </div>
            <div class="lg:w-56 shrink-0 flex items-center lg:justify-end gap-1.5">
              <button
                type="button"
                class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-normal border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                @click="estendendo = a"
              >
                <i class="fa-solid fa-calendar-plus text-[10px] text-amber-500" aria-hidden="true" />Estender prazo
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-normal text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
                @click="tirando = a"
              >
                <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true" />Tirar destaque
              </button>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <p v-if="itens.length" class="text-xs text-slate-500 dark:text-slate-400">
      Os prazos vencidos são desligados sempre que esta aba é aberta ou atualizada.
    </p>

    <GuiaNovoDestaqueModal :show="novoAberto" @close="novoAberto = false" @salvo="aoNovo" />
    <GuiaDestaqueModal :show="!!estendendo" :alvo="estendendo" @close="estendendo = null" @salvo="aoEstender" />
    <GuiaConfirmar
      :show="!!tirando"
      :title="`Tirar o destaque de ${tirando?.titulo ?? ''}?`"
      :itens="[
        tirando?.tipo === 'loja' ? 'A loja volta para a ordem normal no guia.' : 'O anúncio volta para a ordem normal no guia.',
        'Dá para destacar de novo quando quiser.',
      ]"
      confirm-label="Tirar destaque"
      variante="aviso"
      :carregando="salvandoTirar"
      @close="tirando = null"
      @confirm="tirar"
    />
  </div>
</template>
