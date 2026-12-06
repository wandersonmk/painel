<script setup lang="ts">
/**
 * Aba "Eventos e locais" do Guia comercial, em duas partes (?secao=):
 *   - Locais: parques, praças, museus e pontos turísticos (guia.public_places). Criar,
 *     editar, publicar/despublicar e excluir. Rascunho não aparece no guia.
 *   - Eventos: oficiais e das lojas (guia.public_events, GuiaEventosAdmin).
 */
const toast = useToast()
const ui = guiaUi

const route = useRoute()
const router = useRouter()
type Secao = 'locais' | 'eventos'
const secao = ref<Secao>(route.query.secao === 'eventos' ? 'eventos' : 'locais')
const eventosVisitado = ref(secao.value === 'eventos')
watch(secao, (s) => {
  if (s === 'eventos') eventosVisitado.value = true
  router.replace({ query: { ...route.query, secao: s === 'locais' ? undefined : s } })
})
// Voltar/avançar do navegador (ou um link com ?secao=) troca a parte
const caminho = route.path
watch(() => route.query.secao, (q) => {
  if (route.path !== caminho) return // saindo da página: não mexe no endereço novo
  const alvo: Secao = q === 'eventos' ? 'eventos' : 'locais'
  if (alvo !== secao.value) secao.value = alvo
})

const locais = ref<LocalGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    locais.value = (await guiaApi<{ locais: LocalGuia[] }>('/api/admin/guia/locais')).locais
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar os locais.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ───────── Filtros ─────────

type Situacao = 'todos' | 'publicados' | 'rascunhos' | 'encerrados' | 'sem_foto'
const busca = ref('')
const cidade = ref('')
const tipo = ref('')
const situacao = ref<Situacao>('todos')

const chaveCidade = (l: Pick<LocalGuia, 'city' | 'state'>) => `${l.city} / ${l.state}`
const cidades = computed(() => {
  const m = new Map<string, number>()
  for (const l of locais.value) m.set(chaveCidade(l), (m.get(chaveCidade(l)) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([nome, n]) => ({ nome, n }))
})
const tiposUsados = computed(() => ORDEM_TIPOS_LOCAL.filter(k => locais.value.some(l => l.kind === k)))

/** Cidade mais usada: sugestão no local novo */
const cidadePadrao = computed(() => {
  const m = new Map<string, { city: string; state: string; n: number }>()
  for (const l of locais.value) {
    const k = chaveCidade(l)
    const atual = m.get(k)
    if (atual) atual.n++
    else m.set(k, { city: l.city, state: l.state, n: 1 })
  }
  const top = [...m.values()].sort((a, b) => b.n - a.n)[0]
  return top ? { city: top.city, state: top.state } : null
})

const agora = ref(Date.now())
const encerrado = (l: LocalGuia) => situacaoEventoGuia(l, agora.value) === 'encerrado'

const numeros = computed(() => {
  const ls = locais.value
  return {
    total: ls.length,
    publicados: ls.filter(l => l.is_published && !encerrado(l)).length,
    rascunhos: ls.filter(l => !l.is_published).length,
    encerrados: ls.filter(l => encerrado(l)).length,
    semFoto: ls.filter(l => !l.photo_keys.length).length,
  }
})

const filtrados = computed(() => {
  const q = normalizarGuia(busca.value)
  return locais.value.filter((l) => {
    if (cidade.value && chaveCidade(l) !== cidade.value) return false
    if (tipo.value && l.kind !== tipo.value) return false
    if (situacao.value === 'publicados' && !l.is_published) return false
    if (situacao.value === 'rascunhos' && l.is_published) return false
    if (situacao.value === 'encerrados' && !encerrado(l)) return false
    if (situacao.value === 'sem_foto' && l.photo_keys.length) return false
    if (q && !normalizarGuia(`${l.name} ${l.district} ${l.address} ${l.city} ${TIPOS_LOCAL_GUIA[l.kind]?.rotulo ?? ''}`).includes(q)) return false
    return true
  })
})

const filtrando = computed(() => !!(busca.value || cidade.value || tipo.value || situacao.value !== 'todos'))
function limparFiltros() {
  busca.value = ''
  cidade.value = ''
  tipo.value = ''
  situacao.value = 'todos'
}

const SITUACOES: Array<{ valor: Situacao; rotulo: string }> = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'publicados', rotulo: 'Publicados' },
  { valor: 'rascunhos', rotulo: 'Rascunhos' },
  { valor: 'encerrados', rotulo: 'Eventos encerrados' },
  { valor: 'sem_foto', rotulo: 'Sem foto' },
]

const SELO_EVENTO: Record<SituacaoEventoGuia, { rotulo: string; cls: string; icone: string }> = {
  proximo: { rotulo: 'Próximo', cls: ui.seloRoxo, icone: 'fa-calendar-day' },
  acontecendo: { rotulo: 'Acontecendo', cls: ui.seloVerde, icone: 'fa-tower-broadcast' },
  encerrado: { rotulo: 'Encerrado', cls: ui.seloNeutro, icone: 'fa-calendar-xmark' },
}

// ───────── Ações ─────────

function atualizarNaLista(l: LocalGuia) {
  const i = locais.value.findIndex(x => x.id === l.id)
  if (i >= 0) locais.value.splice(i, 1, l)
  else locais.value.push(l)
  locais.value.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'pt-BR'))
  agora.value = Date.now()
}

const publicando = ref<string | null>(null)
async function alternarPublicacao(l: LocalGuia) {
  if (publicando.value) return
  publicando.value = l.id
  const ligar = !l.is_published
  try {
    const r = await guiaApi<{ local: LocalGuia }>('/api/admin/guia/locais/salvar', { method: 'POST', body: { id: l.id, is_published: ligar } })
    atualizarNaLista(r.local)
    if (ligar && encerrado(r.local)) toast.warning('Publicado, mas as datas do evento já passaram: ele não aparece no guia.')
    else toast.success(ligar ? `“${l.name}” publicado no guia` : `“${l.name}” voltou para rascunho`)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível mudar a publicação.'))
  } finally {
    publicando.value = null
  }
}

const excluindo = ref<LocalGuia | null>(null)
const apagando = ref(false)
async function excluir() {
  const l = excluindo.value
  if (!l || apagando.value) return
  apagando.value = true
  try {
    await guiaApi('/api/admin/guia/locais/excluir', { method: 'POST', body: { id: l.id } })
    locais.value = locais.value.filter(x => x.id !== l.id)
    toast.success(`“${l.name}” excluído`)
    excluindo.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível excluir o local.'))
  } finally {
    apagando.value = false
  }
}

const modalAberto = ref(false)
const editando = ref<LocalGuia | null>(null)
function abrirNovo() {
  editando.value = null
  modalAberto.value = true
}
function abrirEdicao(l: LocalGuia) {
  editando.value = l
  modalAberto.value = true
}
</script>

<template>
  <div class="space-y-4">
    <!-- Locais | Eventos -->
    <div class="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/60" role="tablist" aria-label="Locais ou eventos">
      <button
        v-for="s in ([{ valor: 'locais', rotulo: 'Locais', icone: 'fa-map-location-dot' }, { valor: 'eventos', rotulo: 'Eventos', icone: 'fa-calendar-days' }] as const)"
        :key="s.valor"
        type="button"
        role="tab"
        :aria-selected="secao === s.valor"
        class="h-8 px-3.5 rounded-md text-sm font-normal transition-colors flex items-center gap-2"
        :class="secao === s.valor ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
        @click="secao = s.valor"
      >
        <i class="fa-solid text-xs" :class="s.icone" aria-hidden="true" />{{ s.rotulo }}
      </button>
    </div>

    <GuiaEventosAdmin v-if="eventosVisitado" v-show="secao === 'eventos'" :locais="locais" />

    <div v-show="secao === 'locais'" class="space-y-4">
    <!-- Números -->
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
      <div v-for="n in [
        { rotulo: 'Locais', valor: numeros.total, icone: 'fa-map-location-dot' },
        { rotulo: 'No guia', valor: numeros.publicados, icone: 'fa-eye' },
        { rotulo: 'Rascunhos', valor: numeros.rascunhos, icone: 'fa-pen-ruler' },
        { rotulo: 'Sem foto', valor: numeros.semFoto, icone: 'fa-image' },
        { rotulo: 'Eventos encerrados', valor: numeros.encerrados, icone: 'fa-calendar-xmark' },
      ]" :key="n.rotulo" :class="[ui.card, 'px-4 py-3']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid text-[10px]" :class="n.icone" aria-hidden="true" />{{ n.rotulo }}</p>
        <p class="text-xl font-medium text-slate-900 dark:text-white tabular-nums mt-0.5">{{ carregando && !locais.length ? '—' : n.valor }}</p>
      </div>
    </div>

    <!-- Busca e filtros -->
    <div class="flex flex-col lg:flex-row lg:items-center gap-2">
      <div class="relative flex-1 min-w-0">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar por nome, bairro ou endereço" aria-label="Buscar local">
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="cidade" :class="[ui.input, '!w-auto min-w-[9rem]']" aria-label="Cidade">
          <option value="">Todas as cidades</option>
          <option v-for="c in cidades" :key="c.nome" :value="c.nome">{{ c.nome }} ({{ c.n }})</option>
        </select>
        <select v-model="tipo" :class="[ui.input, '!w-auto min-w-[8rem]']" aria-label="Tipo">
          <option value="">Todos os tipos</option>
          <option v-for="k in tiposUsados" :key="k" :value="k">{{ TIPOS_LOCAL_GUIA[k]?.rotulo }}</option>
        </select>
        <select v-model="situacao" :class="[ui.input, '!w-auto min-w-[9rem]']" aria-label="Situação">
          <option v-for="s in SITUACOES" :key="s.valor" :value="s.valor">{{ s.rotulo }}</option>
        </select>
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
        <button type="button" :class="ui.botaoPrimario" :disabled="!!erro || carregando" @click="abrirNovo">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Novo local
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="ui.card">
      <div v-if="carregando && !locais.length" class="divide-y divide-slate-100 dark:divide-slate-800">
        <div v-for="i in 4" :key="i" class="flex items-center gap-3 px-4 py-3">
          <div class="size-12 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <div v-else-if="!filtrados.length" class="px-5 py-12 text-center">
        <i class="fa-solid fa-map-location-dot text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
        <p class="text-sm text-slate-700 dark:text-slate-200">{{ locais.length ? 'Nenhum local com esses filtros' : 'Nenhum local cadastrado' }}</p>
        <button v-if="filtrando" type="button" class="mt-2 text-xs font-normal text-purple-600 dark:text-purple-400 hover:underline" @click="limparFiltros">Limpar filtros</button>
      </div>

      <template v-else>
        <div class="hidden md:grid grid-cols-[minmax(0,1fr)_9rem_8.5rem_5.5rem] gap-3 px-4 py-2 border-b border-slate-100 dark:border-slate-800" :class="ui.colHead">
          <span>Local</span>
          <span>Cidade</span>
          <span>Publicação</span>
          <span class="text-right">Ações</span>
        </div>
        <ul class="divide-y divide-slate-100 dark:divide-slate-800">
          <li
            v-for="l in filtrados"
            :key="l.id"
            class="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_9rem_8.5rem_5.5rem] items-center gap-x-3 gap-y-2 px-3 md:px-4 py-3"
          >
            <!-- Local -->
            <div class="flex items-center gap-3 min-w-0">
              <div class="size-12 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5 flex items-center justify-center">
                <img v-if="l.capa_url" :src="l.capa_url" :alt="l.name" class="size-full object-cover" loading="lazy">
                <i v-else class="fa-solid text-slate-400" :class="TIPOS_LOCAL_GUIA[l.kind]?.icone ?? 'fa-location-dot'" aria-hidden="true" />
              </div>
              <div class="min-w-0">
                <button type="button" class="block max-w-full text-left text-sm font-medium text-slate-900 dark:text-white hover:text-purple-600 dark:hover:text-purple-400 truncate" @click="abrirEdicao(l)">{{ l.name }}</button>
                <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                  <i class="fa-solid text-[10px] mr-1" :class="TIPOS_LOCAL_GUIA[l.kind]?.icone ?? 'fa-location-dot'" aria-hidden="true" />{{ TIPOS_LOCAL_GUIA[l.kind]?.rotulo ?? l.kind }}<template v-if="l.district"> · {{ l.district }}</template>
                  <span class="md:hidden"> · {{ l.city }}/{{ l.state }}</span>
                </p>
                <div class="mt-1 flex flex-wrap gap-1">
                  <span v-if="situacaoEventoGuia(l, agora)" :class="[ui.selo, SELO_EVENTO[situacaoEventoGuia(l, agora)!].cls]" :title="datasDoEventoGuia(l)">
                    <i class="fa-solid text-[9px]" :class="SELO_EVENTO[situacaoEventoGuia(l, agora)!].icone" aria-hidden="true" />{{ SELO_EVENTO[situacaoEventoGuia(l, agora)!].rotulo }} · {{ datasDoEventoGuia(l) }}
                  </span>
                  <span v-if="!l.photo_keys.length" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-image text-[9px]" aria-hidden="true" />Sem foto</span>
                  <span v-else :class="[ui.selo, ui.seloNeutro]"><i class="fa-solid fa-images text-[9px]" aria-hidden="true" />{{ l.photo_keys.length }} foto{{ l.photo_keys.length === 1 ? '' : 's' }}</span>
                  <span v-if="l.origin === 'curadoria'" :class="[ui.selo, ui.seloRoxo]" :title="l.source_name ? `Fonte: ${l.source_name}` : undefined"><i class="fa-solid fa-book-open text-[9px]" aria-hidden="true" />Curadoria</span>
                  <span v-if="l.latitude == null" :class="[ui.selo, ui.seloNeutro]" title="Sem ponto no mapa"><i class="fa-solid fa-map-pin text-[9px]" aria-hidden="true" />Sem mapa</span>
                </div>
              </div>
            </div>

            <!-- Cidade -->
            <p class="hidden md:block text-sm text-slate-600 dark:text-slate-300 truncate">{{ l.city }}/{{ l.state }}</p>

            <!-- Publicação -->
            <div class="col-start-1 md:col-start-auto flex items-center gap-2">
              <button
                type="button"
                role="switch"
                :aria-checked="l.is_published"
                class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-60"
                :class="l.is_published ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
                :disabled="publicando === l.id"
                :title="l.is_published ? 'Voltar para rascunho' : 'Publicar no guia'"
                :aria-label="l.is_published ? `Despublicar ${l.name}` : `Publicar ${l.name}`"
                @click="alternarPublicacao(l)"
              >
                <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="l.is_published ? 'translate-x-[18px]' : 'translate-x-0.5'" />
              </button>
              <span class="text-xs" :class="l.is_published ? (encerrado(l) ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400') : 'text-slate-500 dark:text-slate-400'">
                {{ l.is_published ? (encerrado(l) ? 'Publicado (fora: encerrado)' : 'Publicado') : 'Rascunho' }}
              </span>
            </div>

            <!-- Ações -->
            <div class="row-start-1 col-start-2 md:row-start-auto md:col-start-auto flex items-center justify-end">
              <button type="button" :class="ui.icone" title="Editar" :aria-label="`Editar ${l.name}`" @click="abrirEdicao(l)">
                <i class="fa-solid fa-pen text-xs" aria-hidden="true" />
              </button>
              <button type="button" :class="[ui.icone, 'hover:!text-red-600']" title="Excluir" :aria-label="`Excluir ${l.name}`" @click="excluindo = l">
                <i class="fa-solid fa-trash-can text-xs" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
        <p v-if="filtrando" class="px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          {{ filtrados.length }} de {{ locais.length }} locais ·
          <button type="button" class="font-normal text-purple-600 dark:text-purple-400 hover:underline" @click="limparFiltros">limpar filtros</button>
        </p>
      </template>
    </div>

    </div>

    <GuiaLocalModal :show="modalAberto" :local="editando" :cidade-padrao="cidadePadrao" @close="modalAberto = false" @salvo="atualizarNaLista" />
    <GuiaConfirmar
      :show="!!excluindo"
      :title="`Excluir “${excluindo?.name ?? ''}”?`"
      :itens="[
        'O local é apagado e sai do guia na hora. Não dá para desfazer.',
        'As fotos continuam guardadas no armazenamento.',
        'Para só esconder do guia, use Rascunho em vez de excluir.',
      ]"
      confirm-label="Excluir local"
      variante="perigo"
      :carregando="apagando"
      @close="excluindo = null"
      @confirm="excluir"
    />
  </div>
</template>
