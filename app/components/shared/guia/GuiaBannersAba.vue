<script setup lang="ts">
/**
 * Aba "Banners" do Guia comercial: os banners que giram no topo do guia
 * (guia.marketplace_settings.banners, até 8). Cada um tem a imagem do
 * computador, a do celular, título, subtítulo e destino. Mudar a ordem,
 * editar e tirar (a imagem continua guardada no armazenamento).
 */
const toast = useToast()
const ui = guiaUi
const MAX = 8

const banners = ref<BannerGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    banners.value = (await guiaApi<{ banners: BannerGuia[] }>('/api/admin/guia/config')).banners
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar os banners.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

/** Destino do banner na lista */
function destinoDe(b: BannerGuia): { icone: string; rotulo: string; detalhe: string; fora: boolean } {
  if (/^\/marketplace\/anuncio\//i.test(b.link)) {
    return b.destino
      ? { icone: 'fa-tag', rotulo: `Anúncio: ${b.destino.titulo}`, detalhe: b.destino.loja_nome || b.link, fora: !b.destino.no_ar }
      : { icone: 'fa-tag', rotulo: 'Anúncio não encontrado', detalhe: b.link, fora: true }
  }
  if (/^\/marketplace\/loja\//i.test(b.link)) {
    return b.destino
      ? { icone: 'fa-store', rotulo: `Loja: ${b.destino.titulo}`, detalhe: b.destino.cidade || b.link, fora: !b.destino.no_ar }
      : { icone: 'fa-store', rotulo: 'Loja não encontrada', detalhe: b.link, fora: true }
  }
  if (b.link) {
    const interno = b.link.startsWith('/')
    return { icone: interno ? 'fa-link' : 'fa-arrow-up-right-from-square', rotulo: interno ? 'Página do guia' : 'Link externo', detalhe: b.link, fora: false }
  }
  return { icone: 'fa-link-slash', rotulo: 'Sem link', detalhe: 'O banner não leva a lugar nenhum.', fora: false }
}

const paraSalvar = (lista: BannerGuia[]) => lista.map(b => ({ key: b.key, mobile_key: b.mobile_key, title: b.title, subtitle: b.subtitle, link: b.link }))

const salvandoLista = ref(false)
async function salvarLista(lista: BannerGuia[], aviso: string): Promise<boolean> {
  salvandoLista.value = true
  const antes = banners.value
  banners.value = lista
  try {
    await guiaApi('/api/admin/guia/banners', { method: 'POST', body: { banners: paraSalvar(lista) } })
    toast.success(aviso)
    return true
  } catch (e) {
    banners.value = antes
    toast.error(mensagemGuia(e, 'Não foi possível salvar os banners.'))
    return false
  } finally {
    salvandoLista.value = false
  }
}

function mover(i: number, delta: -1 | 1) {
  const j = i + delta
  if (j < 0 || j >= banners.value.length || salvandoLista.value) return
  const lista = [...banners.value]
  const [b] = lista.splice(i, 1)
  lista.splice(j, 0, b!)
  salvarLista(lista, 'Ordem dos banners salva')
}

const removendo = ref<number | null>(null)
async function remover() {
  const i = removendo.value
  if (i === null) return
  if (await salvarLista(banners.value.filter((_, k) => k !== i), 'Banner removido')) removendo.value = null
}

const modalAberto = ref(false)
const indice = ref<number | null>(null)
function abrirNovo() {
  indice.value = null
  modalAberto.value = true
}
function abrirEdicao(i: number) {
  indice.value = i
  modalAberto.value = true
}
async function aoSalvar() {
  modalAberto.value = false
  await carregar()
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <p class="text-sm text-slate-600 dark:text-slate-300">
        <span class="font-medium text-slate-900 dark:text-white">{{ carregando ? '—' : banners.length }} de {{ MAX }}</span>
        banners · giram no topo da página inicial do guia, nesta ordem.
      </p>
      <div class="ml-auto flex items-center gap-2">
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
        <button type="button" :class="ui.botaoPrimario" :disabled="!!erro || carregando || banners.length >= MAX" @click="abrirNovo">
          <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Novo banner
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="ui.card">
      <div v-if="carregando && !banners.length" class="p-4 space-y-3">
        <div v-for="i in 3" :key="i" class="flex items-center gap-4">
          <div class="aspect-[3/1] w-48 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/2 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <div v-else-if="!banners.length" class="px-5 py-12 text-center">
        <i class="fa-solid fa-images text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
        <p class="text-sm text-slate-700 dark:text-slate-200">Nenhum banner</p>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Sem banners, o topo do guia mostra só o nome e a frase.</p>
      </div>

      <ul v-else class="divide-y divide-slate-100 dark:divide-slate-800">
        <li v-for="(b, i) in banners" :key="b.key + i" class="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-3 sm:px-4 py-3">
          <!-- Prévias: computador (3:1) e celular (4:3) -->
          <div class="flex items-end gap-2 shrink-0">
            <div class="aspect-[3/1] w-[calc(100%-4.5rem)] sm:w-52 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5 flex items-center justify-center">
              <img v-if="b.url" :src="b.url" :alt="b.title || `Banner ${i + 1}`" class="size-full object-cover" loading="lazy">
              <i v-else class="fa-solid fa-image text-slate-300" aria-hidden="true" />
            </div>
            <div class="relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5" :title="b.mobile_key ? 'Imagem do celular' : 'Sem imagem de celular: o celular recorta a do computador'">
              <img v-if="b.mobile_url" :src="b.mobile_url" alt="" class="size-full object-cover" loading="lazy">
              <img v-else-if="b.url" :src="b.url" alt="" class="size-full object-cover object-right opacity-40" loading="lazy">
              <i class="fa-solid fa-mobile-screen absolute bottom-1 left-1 text-[10px] text-white drop-shadow" aria-hidden="true" />
            </div>
          </div>

          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-slate-900 dark:text-white truncate">{{ b.title || 'Sem título' }}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400 truncate">{{ b.subtitle || '—' }}</p>
            <p class="mt-0.5 flex items-center gap-1.5 min-w-0 text-xs text-slate-500 dark:text-slate-400">
              <i class="fa-solid text-[10px] text-slate-400" :class="destinoDe(b).icone" aria-hidden="true" />
              <span class="truncate">{{ destinoDe(b).rotulo }}<span class="text-slate-400"> · {{ destinoDe(b).detalhe }}</span></span>
            </p>
            <div v-if="destinoDe(b).fora || !b.mobile_key" class="mt-1 flex flex-wrap gap-1">
              <span v-if="destinoDe(b).fora" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />Destino fora do guia</span>
              <span v-if="!b.mobile_key" :class="[ui.selo, ui.seloNeutro]"><i class="fa-solid fa-mobile-screen text-[9px]" aria-hidden="true" />Sem imagem de celular</span>
            </div>
          </div>

          <div class="flex items-center shrink-0">
            <button type="button" :class="ui.icone" :disabled="i === 0 || salvandoLista" title="Subir" aria-label="Subir" @click="mover(i, -1)">
              <i class="fa-solid fa-arrow-up text-xs" aria-hidden="true" />
            </button>
            <button type="button" :class="ui.icone" :disabled="i === banners.length - 1 || salvandoLista" title="Descer" aria-label="Descer" @click="mover(i, 1)">
              <i class="fa-solid fa-arrow-down text-xs" aria-hidden="true" />
            </button>
            <button type="button" :class="ui.icone" :disabled="salvandoLista" title="Editar" aria-label="Editar banner" @click="abrirEdicao(i)">
              <i class="fa-solid fa-pen text-xs" aria-hidden="true" />
            </button>
            <button type="button" :class="[ui.icone, 'hover:!text-red-600']" :disabled="salvandoLista" title="Tirar" aria-label="Tirar banner" @click="removendo = i">
              <i class="fa-solid fa-trash-can text-xs" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </div>

    <GuiaBannerModal :show="modalAberto" :banners="banners" :indice="indice" @close="modalAberto = false" @salvo="aoSalvar" />
    <GuiaConfirmar
      :show="removendo !== null"
      :title="`Tirar o banner ${removendo !== null && banners[removendo]?.title ? `“${banners[removendo]!.title}”` : (removendo ?? 0) + 1}?`"
      :itens="['Ele sai do topo do guia na hora.', 'As imagens continuam guardadas no armazenamento.']"
      confirm-label="Tirar banner"
      variante="perigo"
      :carregando="salvandoLista"
      @close="removendo = null"
      @confirm="remover"
    />
  </div>
</template>
