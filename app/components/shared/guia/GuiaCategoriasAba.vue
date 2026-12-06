<script setup lang="ts">
/**
 * Aba "Categorias" do Guia comercial: os tipos de negócio do guia
 * (guia.marketplace_segments), agrupados, com foto. Criar, editar,
 * ativar/desativar e mudar a ordem dentro do grupo. Categoria não se apaga
 * (regra do banco): desativada, some do guia.
 */
const toast = useToast()
const ui = guiaUi

const categorias = ref<CategoriaGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    categorias.value = (await guiaApi<{ categorias: CategoriaGuia[] }>('/api/admin/guia/categorias')).categorias
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar as categorias.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ───────── Filtros e grupos ─────────
const busca = ref('')
const situacao = ref<'todas' | 'ativas' | 'inativas'>('todas')

const ordenadas = computed(() => [...categorias.value].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'pt-BR')))

/** Grupos na ordem do guia (pela menor ordem de cada grupo) */
const grupos = computed(() => {
  const mapa = new Map<string, CategoriaGuia[]>()
  for (const c of ordenadas.value) {
    const lista = mapa.get(c.group_label) ?? []
    lista.push(c)
    mapa.set(c.group_label, lista)
  }
  return [...mapa.entries()].map(([nome, itens]) => ({ nome, itens }))
})
const nomesGrupos = computed(() => grupos.value.map(g => g.nome))

const q = computed(() => normalizarGuia(busca.value))
const temFiltro = computed(() => !!busca.value || situacao.value !== 'todas')
const visivel = (c: CategoriaGuia) =>
  (situacao.value === 'todas' || (situacao.value === 'ativas') === c.active)
  && (!q.value || normalizarGuia(`${c.label} ${c.id} ${c.group_label}`).includes(q.value))
const gruposVisiveis = computed(() => grupos.value
  .map(g => ({ ...g, visiveis: g.itens.filter(visivel) }))
  .filter(g => g.visiveis.length))

const numeros = computed(() => ({
  total: categorias.value.length,
  ativas: categorias.value.filter(c => c.active).length,
  semFoto: categorias.value.filter(c => !c.image_key).length,
}))

const ROTULO_TIPO: Record<string, string> = { product: 'Produtos', service: 'Serviços', vehicle: 'Veículos' }

// ───────── Ativar / desativar ─────────
const ocupado = ref<Record<string, boolean>>({})
const desativando = ref<CategoriaGuia | null>(null)

async function definirAtiva(c: CategoriaGuia, ativa: boolean) {
  ocupado.value[c.id] = true
  try {
    const r = await guiaApi<{ categoria: CategoriaGuia }>('/api/admin/guia/categorias/salvar', { method: 'POST', body: { id: c.id, active: ativa } })
    categorias.value = categorias.value.map(x => (x.id === c.id ? { ...x, ...r.categoria, lojas: x.lojas } : x))
    toast.success(ativa ? `Categoria ativada: ${c.label}` : `Categoria desativada: ${c.label}`)
    desativando.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível alterar a categoria.'))
  } finally {
    ocupado.value[c.id] = false
  }
}

function alternarAtiva(c: CategoriaGuia) {
  if (c.active) desativando.value = c
  else definirAtiva(c, true)
}

// ───────── Ordem dentro do grupo ─────────
const salvandoOrdem = ref(false)
async function mover(grupo: string, id: string, delta: -1 | 1) {
  if (salvandoOrdem.value) return
  const itens = grupos.value.find(g => g.nome === grupo)?.itens ?? []
  const i = itens.findIndex(c => c.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= itens.length) return
  const nova = [...itens]
  const [movida] = nova.splice(i, 1)
  nova.splice(j, 0, movida!)
  // Reaproveita os números de ordem do grupo (os grupos não trocam de lugar)
  const valores = itens.map(c => c.sort).sort((a, b) => a - b)
  for (let k = 1; k < valores.length; k++) if (valores[k]! <= valores[k - 1]!) valores[k] = valores[k - 1]! + 1
  const lista = nova.map((c, k) => ({ id: c.id, sort: valores[k]! }))
  const antes = categorias.value
  categorias.value = categorias.value.map((c) => {
    const n = lista.find(x => x.id === c.id)
    return n ? { ...c, sort: n.sort } : c
  })
  salvandoOrdem.value = true
  try {
    await guiaApi('/api/admin/guia/categorias/ordem', { method: 'POST', body: { itens: lista } })
  } catch (e) {
    categorias.value = antes
    toast.error(mensagemGuia(e, 'Não foi possível salvar a nova ordem.'))
  } finally {
    salvandoOrdem.value = false
  }
}

// ───────── Criar / editar ─────────
const modalAberto = ref(false)
const editando = ref<CategoriaGuia | null>(null)
function abrirNova() {
  editando.value = null
  modalAberto.value = true
}
function abrirEdicao(c: CategoriaGuia) {
  editando.value = c
  modalAberto.value = true
}
function aoSalvar(c: CategoriaGuia, nova: boolean) {
  categorias.value = nova ? [...categorias.value, c] : categorias.value.map(x => (x.id === c.id ? c : x))
  modalAberto.value = false
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar categoria ou grupo">
      </div>
      <select v-model="situacao" :class="[ui.input, 'w-auto flex-1 sm:flex-none sm:w-44']" aria-label="Filtrar por situação">
        <option value="todas">Todas</option>
        <option value="ativas">Ativas</option>
        <option value="inativas">Desativadas</option>
      </select>
      <span v-if="!carregando && !erro" class="text-xs text-slate-500 dark:text-slate-400">
        {{ numeros.total }} categorias · {{ numeros.ativas }} ativas<template v-if="numeros.semFoto"> · {{ numeros.semFoto }} sem foto</template>
      </span>
      <div class="ml-auto flex items-center gap-2">
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
        <button type="button" :class="ui.botaoPrimario" :disabled="!!erro" @click="abrirNova">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Nova categoria
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else-if="carregando && !categorias.length" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <div v-for="i in 8" :key="i" class="h-24 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
    </div>

    <div v-else-if="!gruposVisiveis.length" :class="[ui.card, 'px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400']">
      <template v-if="temFiltro">Nenhuma categoria com esse filtro.</template>
      <template v-else>Nenhuma categoria cadastrada.</template>
    </div>

    <template v-else>
    <section v-for="g in gruposVisiveis" :key="g.nome" class="space-y-2">
      <h3 class="text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
        {{ g.nome }}
        <span class="text-xs font-normal text-slate-400">{{ g.itens.length }}</span>
      </h3>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <div
          v-for="c in g.visiveis"
          :key="c.id"
          :class="[ui.card, 'p-3 flex gap-3', !c.active ? 'opacity-60' : '']"
        >
          <button type="button" class="size-16 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5 flex items-center justify-center" :title="`Editar ${c.label}`" @click="abrirEdicao(c)">
            <img v-if="c.imagem_url" :src="c.imagem_url" :alt="c.label" class="size-full object-cover" loading="lazy">
            <i v-else class="fa-solid fa-image text-slate-300 dark:text-slate-600" aria-hidden="true" />
          </button>
          <div class="min-w-0 flex-1">
            <button type="button" class="block max-w-full text-left" @click="abrirEdicao(c)">
              <p class="text-sm font-medium text-slate-900 dark:text-white truncate">{{ c.label }}</p>
            </button>
            <p class="text-[11px] font-mono text-slate-400 truncate">{{ c.id }}</p>
            <div class="mt-1 flex flex-wrap items-center gap-1">
              <span :class="[ui.selo, ui.seloNeutro]">{{ ROTULO_TIPO[c.catalog_kind] ?? c.catalog_kind }}</span>
              <span v-if="c.lojas" :class="[ui.selo, ui.seloRoxo]">{{ c.lojas }} {{ c.lojas === 1 ? 'loja' : 'lojas' }}</span>
              <span v-if="!c.active" :class="[ui.selo, ui.seloAmarelo]">Desativada</span>
              <span v-if="!c.image_key" :class="[ui.selo, ui.seloNeutro]">Sem foto</span>
            </div>
          </div>
          <div class="flex flex-col items-center gap-0.5 shrink-0">
            <button
              type="button"
              :class="ui.icone"
              :disabled="salvandoOrdem || !!busca || situacao !== 'todas' || g.itens[0]?.id === c.id"
              title="Subir"
              aria-label="Subir"
              @click="mover(g.nome, c.id, -1)"
            >
              <i class="fa-solid fa-arrow-up text-xs" aria-hidden="true" />
            </button>
            <button
              type="button"
              :class="ui.icone"
              :disabled="salvandoOrdem || !!busca || situacao !== 'todas' || g.itens[g.itens.length - 1]?.id === c.id"
              title="Descer"
              aria-label="Descer"
              @click="mover(g.nome, c.id, 1)"
            >
              <i class="fa-solid fa-arrow-down text-xs" aria-hidden="true" />
            </button>
            <button
              type="button"
              :class="ui.icone"
              :disabled="ocupado[c.id]"
              :title="c.active ? 'Desativar' : 'Ativar'"
              :aria-label="c.active ? 'Desativar' : 'Ativar'"
              @click="alternarAtiva(c)"
            >
              <i class="fa-solid text-xs" :class="ocupado[c.id] ? 'fa-circle-notch animate-spin' : c.active ? 'fa-eye' : 'fa-eye-slash'" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
    </template>

    <p v-if="!erro && (busca || situacao !== 'todas')" class="text-xs text-slate-500 dark:text-slate-400">Para mudar a ordem, limpe a busca e o filtro.</p>

    <GuiaCategoriaModal :show="modalAberto" :categoria="editando" :grupos="nomesGrupos" @close="modalAberto = false" @salvo="aoSalvar" />
    <GuiaConfirmar
      :show="!!desativando"
      :title="`Desativar a categoria ${desativando?.label ?? ''}?`"
      :itens="[
        'Ela sai dos filtros do guia e da escolha do tipo de negócio (inclusive no cadastro pelo guia).',
        desativando?.lojas ? `${desativando.lojas} ${desativando.lojas === 1 ? 'loja já usa' : 'lojas já usam'} esta categoria e continuam com ela.` : 'Nenhuma loja usa esta categoria hoje.',
        'Nada é apagado: dá para ativar de novo quando quiser.',
      ]"
      confirm-label="Desativar"
      variante="aviso"
      :carregando="!!desativando && ocupado[desativando.id]"
      @close="desativando = null"
      @confirm="desativando && definirAtiva(desativando, false)"
    />
  </div>
</template>
