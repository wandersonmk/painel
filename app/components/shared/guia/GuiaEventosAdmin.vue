<script setup lang="ts">
/**
 * Sub-aba "Eventos" de "Eventos e locais" (guia.public_events, guia_15):
 *   - eventos oficiais (agenda da cidade): criar, editar, publicar e excluir;
 *   - eventos das lojas: só ver e moderar (ocultar um evento impróprio, com motivo,
 *     ou mostrar de novo). Quem edita é o lojista, no portal.
 * Evento encerrado sai do guia sozinho e continua guardado (a lista mostra os
 * encerrados dos últimos 120 dias). Eventos de teste aparecem com o selo "Teste".
 */
const props = defineProps<{
  /** Locais públicos (para escolher onde acontece o evento oficial) */
  locais: LocalGuia[]
}>()

const toast = useToast()
const ui = guiaUi

const eventos = ref<EventoGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)
const agora = ref(Date.now())

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    eventos.value = (await guiaApi<{ eventos: EventoGuia[] }>('/api/admin/guia/eventos')).eventos
    agora.value = Date.now()
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar os eventos.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ───────── Situação ─────────

type Situacao = 'proximo' | 'acontecendo' | 'encerrado'
function situacao(e: EventoGuia): Situacao {
  if (Date.parse(e.ends_at) <= agora.value) return 'encerrado'
  if (Date.parse(e.starts_at) <= agora.value) return 'acontecendo'
  return 'proximo'
}
const SELO: Record<Situacao, { rotulo: string; cls: string; icone: string }> = {
  proximo: { rotulo: 'Próximo', cls: ui.seloRoxo, icone: 'fa-calendar-day' },
  acontecendo: { rotulo: 'Acontecendo', cls: ui.seloVerde, icone: 'fa-tower-broadcast' },
  encerrado: { rotulo: 'Encerrado', cls: ui.seloNeutro, icone: 'fa-calendar-xmark' },
}
/** Aparece no guia agora? (a loja fora do ar também tira, mas isso o banco resolve) */
const noGuia = (e: EventoGuia) => e.is_published && !e.is_hidden && situacao(e) !== 'encerrado'

const fmtData = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
function quando(e: EventoGuia): string {
  const ini = new Date(e.starts_at)
  const fim = new Date(e.ends_at)
  if (fmtDia.format(ini) === fmtDia.format(fim)) {
    const h = fmtHora.format(fim)
    return h === '23:59' ? fmtData.format(ini) : `${fmtData.format(ini)} às ${h}`
  }
  return `${fmtData.format(ini)} até ${fmtData.format(fim)}`
}
const onde = (e: EventoGuia) => [e.venue_name, e.district, `${e.city}/${e.state}`].filter(Boolean).join(' · ')

// ───────── Números e filtros ─────────

type Filtro = 'por_vir' | 'lojas' | 'oficiais' | 'ocultos' | 'encerrados' | 'teste' | 'todos'
const filtro = ref<Filtro>('por_vir')
const busca = ref('')
const cidade = ref('')

const numeros = computed(() => {
  const es = eventos.value
  const porVir = es.filter(e => situacao(e) !== 'encerrado')
  return {
    porVir: porVir.length,
    lojas: porVir.filter(e => e.organization_id).length,
    oficiais: porVir.filter(e => !e.organization_id).length,
    ocultos: es.filter(e => e.is_hidden).length,
    encerrados: es.filter(e => situacao(e) === 'encerrado').length,
  }
})

const FILTROS: Array<{ valor: Filtro; rotulo: string }> = [
  { valor: 'por_vir', rotulo: 'Por vir' },
  { valor: 'lojas', rotulo: 'Das lojas (por vir)' },
  { valor: 'oficiais', rotulo: 'Oficiais (por vir)' },
  { valor: 'ocultos', rotulo: 'Ocultos' },
  { valor: 'encerrados', rotulo: 'Encerrados' },
  { valor: 'teste', rotulo: 'De teste' },
  { valor: 'todos', rotulo: 'Todos' },
]
const cidades = computed(() => [...new Set(eventos.value.map(e => e.city).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')))

const filtrados = computed(() => {
  const q = normalizarGuia(busca.value)
  const lista = eventos.value.filter((e) => {
    const s = situacao(e)
    if (filtro.value === 'por_vir' && s === 'encerrado') return false
    if (filtro.value === 'lojas' && (s === 'encerrado' || !e.organization_id)) return false
    if (filtro.value === 'oficiais' && (s === 'encerrado' || e.organization_id)) return false
    if (filtro.value === 'ocultos' && !e.is_hidden) return false
    if (filtro.value === 'encerrados' && s !== 'encerrado') return false
    if (filtro.value === 'teste' && !e.is_test) return false
    if (cidade.value && e.city !== cidade.value) return false
    if (q && !normalizarGuia(`${e.title} ${e.venue_name} ${e.city} ${e.store?.name ?? ''}`).includes(q)) return false
    return true
  })
  // Encerrados: do mais recente ao mais antigo; o resto em ordem de data
  return filtro.value === 'encerrados' ? [...lista].reverse() : lista
})

// ───────── Ações ─────────

function atualizarNaLista(e: EventoGuia) {
  const i = eventos.value.findIndex(x => x.id === e.id)
  if (i >= 0) eventos.value.splice(i, 1, e)
  else eventos.value.push(e)
  eventos.value.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  agora.value = Date.now()
}

const modalAberto = ref(false)
const editando = ref<EventoGuia | null>(null)
function abrirNovo() {
  editando.value = null
  modalAberto.value = true
}
function abrirEdicao(e: EventoGuia) {
  editando.value = e
  modalAberto.value = true
}

// Ocultar (com motivo) ou mostrar de novo
const ocultando = ref<EventoGuia | null>(null)
const motivo = ref('')
const salvandoOculto = ref(false)
function pedirOcultar(e: EventoGuia) {
  ocultando.value = e
  motivo.value = ''
}
async function mudarOculto(e: EventoGuia, oculto: boolean) {
  if (salvandoOculto.value) return
  salvandoOculto.value = true
  try {
    const r = await guiaApi<{ evento: EventoGuia }>('/api/admin/guia/eventos/ocultar', { method: 'POST', body: { id: e.id, oculto, motivo: motivo.value.trim() } })
    atualizarNaLista(r.evento)
    toast.success(oculto ? `“${e.title}” ocultado do guia` : `“${e.title}” voltou ao guia`)
    ocultando.value = null
  } catch (err) {
    toast.error(mensagemGuia(err, 'Não foi possível mudar o evento.'))
  } finally {
    salvandoOculto.value = false
  }
}

const excluindo = ref<EventoGuia | null>(null)
const apagando = ref(false)
async function excluir() {
  const e = excluindo.value
  if (!e || apagando.value) return
  apagando.value = true
  try {
    await guiaApi('/api/admin/guia/eventos/excluir', { method: 'POST', body: { id: e.id } })
    eventos.value = eventos.value.filter(x => x.id !== e.id)
    toast.success(`“${e.title}” excluído`)
    excluindo.value = null
  } catch (err) {
    toast.error(mensagemGuia(err, 'Não foi possível excluir o evento.'))
  } finally {
    apagando.value = false
  }
}

const guiaBase = computed(() => enderecoGuia())
const linkNoGuia = (e: EventoGuia) => (guiaBase.value ? `${guiaBase.value}/marketplace/eventos/${e.id}` : '')
const linkDaLoja = (e: EventoGuia) => (guiaBase.value && e.store?.slug ? `${guiaBase.value}/marketplace/loja/${e.store.slug}` : '')
</script>

<template>
  <div class="space-y-4">
    <!-- Números -->
    <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
      <div v-for="n in [
        { rotulo: 'Por vir', valor: numeros.porVir, icone: 'fa-calendar-days' },
        { rotulo: 'Das lojas', valor: numeros.lojas, icone: 'fa-store' },
        { rotulo: 'Oficiais', valor: numeros.oficiais, icone: 'fa-landmark' },
        { rotulo: 'Ocultos', valor: numeros.ocultos, icone: 'fa-eye-slash' },
        { rotulo: 'Encerrados (120 dias)', valor: numeros.encerrados, icone: 'fa-calendar-xmark' },
      ]" :key="n.rotulo" :class="[ui.card, 'px-4 py-3']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid text-[10px]" :class="n.icone" aria-hidden="true" />{{ n.rotulo }}</p>
        <p class="text-xl font-medium text-slate-900 dark:text-white tabular-nums mt-0.5">{{ carregando && !eventos.length ? '—' : n.valor }}</p>
      </div>
    </div>

    <!-- Busca e filtros -->
    <div class="flex flex-col lg:flex-row lg:items-center gap-2">
      <div class="relative flex-1 min-w-0">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar por nome, local ou loja" aria-label="Buscar evento">
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <select v-model="cidade" :class="[ui.input, '!w-auto min-w-[9rem]']" aria-label="Cidade">
          <option value="">Todas as cidades</option>
          <option v-for="c in cidades" :key="c" :value="c">{{ c }}</option>
        </select>
        <select v-model="filtro" :class="[ui.input, '!w-auto min-w-[10rem]']" aria-label="Situação">
          <option v-for="f in FILTROS" :key="f.valor" :value="f.valor">{{ f.rotulo }}</option>
        </select>
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
        <button type="button" :class="ui.botaoPrimario" :disabled="!!erro || carregando" @click="abrirNovo">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Evento oficial
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="ui.card">
      <div v-if="carregando && !eventos.length" class="divide-y divide-slate-100 dark:divide-slate-800">
        <div v-for="i in 4" :key="i" class="flex items-center gap-3 px-4 py-3">
          <div class="h-12 w-20 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <div v-else-if="!filtrados.length" class="px-5 py-12 text-center">
        <i class="fa-solid fa-calendar-days text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
        <p class="text-sm text-slate-700 dark:text-slate-200">{{ eventos.length ? 'Nenhum evento com esses filtros' : 'Nenhum evento cadastrado' }}</p>
        <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">As lojas cadastram os eventos delas no portal. Aqui você cria os oficiais (agenda da cidade).</p>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-slate-800">
        <li v-for="e in filtrados" :key="e.id" class="flex items-start gap-3 px-3 md:px-4 py-3" :class="e.is_hidden && 'bg-red-50/40 dark:bg-red-500/[0.04]'">
          <div class="h-12 w-20 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5 flex items-center justify-center">
            <img v-if="e.banner_url" :src="e.banner_url" :alt="e.title" class="size-full object-cover" loading="lazy">
            <i v-else class="fa-solid fa-calendar-day text-slate-400" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-slate-900 dark:text-white line-clamp-2 md:line-clamp-1 break-words">{{ e.title }}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 flex flex-col md:flex-row md:items-center md:gap-1 min-w-0">
              <span class="truncate"><i class="fa-solid fa-clock text-[10px] mr-1" aria-hidden="true" />{{ quando(e) }}</span>
              <span class="hidden md:inline text-slate-300 dark:text-slate-600">·</span>
              <span class="truncate"><i class="fa-solid fa-location-dot text-[10px] mr-1" aria-hidden="true" />{{ onde(e) }}</span>
            </p>
            <div class="mt-1 flex flex-wrap items-center gap-1">
              <span :class="[ui.selo, SELO[situacao(e)].cls]"><i class="fa-solid text-[9px]" :class="SELO[situacao(e)].icone" aria-hidden="true" />{{ SELO[situacao(e)].rotulo }}</span>
              <span v-if="e.organization_id" :class="[ui.selo, ui.seloNeutro]">
                <i class="fa-solid fa-store text-[9px]" aria-hidden="true" />
                <a v-if="linkDaLoja(e)" :href="linkDaLoja(e)" target="_blank" rel="noopener" class="hover:underline">{{ e.store?.name ?? 'Loja' }}</a>
                <template v-else>{{ e.store?.name ?? 'Loja' }}</template>
              </span>
              <span v-else :class="[ui.selo, ui.seloRoxo]"><i class="fa-solid fa-landmark text-[9px]" aria-hidden="true" />Oficial</span>
              <span v-if="e.is_hidden" :class="[ui.selo, ui.seloVermelho]" :title="e.hidden_reason || undefined"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />Oculto{{ e.hidden_reason ? `: ${e.hidden_reason}` : '' }}</span>
              <span v-else-if="!e.is_published" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-pen-ruler text-[9px]" aria-hidden="true" />Fora do guia</span>
              <span v-if="e.is_test" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-flask text-[9px]" aria-hidden="true" />Teste</span>
            </div>
          </div>
          <div class="flex shrink-0 items-center">
            <a v-if="noGuia(e) && linkNoGuia(e)" :href="linkNoGuia(e)" target="_blank" rel="noopener" :class="ui.icone" title="Ver no guia" :aria-label="`Ver ${e.title} no guia`">
              <i class="fa-solid fa-arrow-up-right-from-square text-xs" aria-hidden="true" />
            </a>
            <template v-if="!e.organization_id">
              <button type="button" :class="ui.icone" title="Editar" :aria-label="`Editar ${e.title}`" @click="abrirEdicao(e)">
                <i class="fa-solid fa-pen text-xs" aria-hidden="true" />
              </button>
              <button type="button" :class="[ui.icone, 'hover:!text-red-600']" title="Excluir" :aria-label="`Excluir ${e.title}`" @click="excluindo = e">
                <i class="fa-solid fa-trash-can text-xs" aria-hidden="true" />
              </button>
            </template>
            <button
              v-if="e.is_hidden"
              type="button"
              :class="[ui.botao, 'h-8 px-2.5 text-xs']"
              :disabled="salvandoOculto"
              @click="mudarOculto(e, false)"
            >
              <i class="fa-solid fa-eye text-[10px]" aria-hidden="true" />Mostrar
            </button>
            <button v-else type="button" :class="[ui.icone, 'hover:!text-red-600']" title="Ocultar do guia" :aria-label="`Ocultar ${e.title}`" @click="pedirOcultar(e)">
              <i class="fa-solid fa-eye-slash text-xs" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </div>

    <GuiaEventoModal :show="modalAberto" :evento="editando" :locais="props.locais" @close="modalAberto = false" @salvo="atualizarNaLista" />

    <!-- Ocultar com motivo -->
    <GuiaModal :show="!!ocultando" :title="`Ocultar “${ocultando?.title ?? ''}”?`" max-width="max-w-md" :travado="salvandoOculto" @close="ocultando = null">
      <ul class="space-y-1.5 text-sm text-slate-600 dark:text-slate-300 mb-4">
        <li class="flex gap-2"><i class="fa-solid fa-circle text-[5px] mt-2 text-slate-400" aria-hidden="true" />O evento sai do guia e da página da loja na hora.</li>
        <li v-if="ocultando?.organization_id" class="flex gap-2"><i class="fa-solid fa-circle text-[5px] mt-2 text-slate-400" aria-hidden="true" />O lojista vê "Oculto pela administração" e o motivo, e não consegue desfazer.</li>
        <li class="flex gap-2"><i class="fa-solid fa-circle text-[5px] mt-2 text-slate-400" aria-hidden="true" />Nada é apagado: dá para mostrar de novo depois.</li>
      </ul>
      <label :class="ui.rotulo" for="ge-motivo">Motivo (o lojista vê) <span class="text-slate-400">({{ motivo.length }}/300)</span></label>
      <textarea id="ge-motivo" v-model="motivo" :class="ui.textarea" rows="3" maxlength="300" placeholder="Ex.: conteúdo impróprio, evento repetido, data errada." />
      <template #footer>
        <button type="button" :class="ui.botao" :disabled="salvandoOculto" @click="ocultando = null">Cancelar</button>
        <button type="button" :class="ui.botaoPerigo" :disabled="salvandoOculto" @click="ocultando && mudarOculto(ocultando, true)">
          <i class="fa-solid text-xs" :class="salvandoOculto ? 'fa-circle-notch animate-spin' : 'fa-eye-slash'" aria-hidden="true" />Ocultar evento
        </button>
      </template>
    </GuiaModal>

    <GuiaConfirmar
      :show="!!excluindo"
      :title="`Excluir “${excluindo?.title ?? ''}”?`"
      :itens="[
        'O evento oficial é apagado e sai do guia na hora. Não dá para desfazer.',
        'O banner continua guardado no armazenamento.',
        'Para só tirar do guia, edite e desmarque Publicar.',
      ]"
      confirm-label="Excluir evento"
      variante="perigo"
      :carregando="apagando"
      @close="excluindo = null"
      @confirm="excluir"
    />
  </div>
</template>
