<script setup lang="ts">
/**
 * Novo banner ou editar banner do topo do guia: imagem do computador
 * (1920 x 640), do celular (1080 x 810, opcional), título, subtítulo e destino
 * (nada, um anúncio, uma loja ou um link). As imagens sobem para o R2
 * (guia/site/banners/) ao salvar; a lista inteira é gravada de novo.
 * Trocar uma imagem não apaga a anterior do armazenamento.
 */
const props = defineProps<{
  show: boolean
  /** Lista atual (na ordem do guia) */
  banners: BannerGuia[]
  /** Posição do banner editado; null = novo */
  indice: number | null
}>()
const emit = defineEmits<{ close: []; salvo: [] }>()

const toast = useToast()
const ui = guiaUi

type TipoLink = 'nenhum' | 'anuncio' | 'loja' | 'link'
const ANUNCIO_RE = /^\/marketplace\/anuncio\/([0-9a-f-]{36})\/?$/i
const LOJA_RE = /^\/marketplace\/loja\/([a-z0-9-]+)\/?$/i

function tipoDoLink(link: string): TipoLink {
  if (!link) return 'nenhum'
  if (ANUNCIO_RE.test(link)) return 'anuncio'
  if (LOJA_RE.test(link)) return 'loja'
  return 'link'
}

const editando = computed(() => (props.indice === null ? null : props.banners[props.indice] ?? null))
const form = reactive({ title: '', subtitle: '', tipoLink: 'nenhum' as TipoLink, link: '' })
const destino = ref<AlvoGuia | null>(null)
const destinoSumiu = ref(false)
const tentou = ref(false)

// Imagens novas (sobem ao salvar)
const arquivoPc = ref<File | null>(null)
const previaPc = ref<string | null>(null)
const arquivoCel = ref<File | null>(null)
const previaCel = ref<string | null>(null)
const tirarCel = ref(false)
const etapa = ref<{ nome: string; pct: number } | null>(null)
const salvando = ref(false)

function limparPrevias() {
  if (previaPc.value) URL.revokeObjectURL(previaPc.value)
  if (previaCel.value) URL.revokeObjectURL(previaCel.value)
  previaPc.value = null
  previaCel.value = null
  arquivoPc.value = null
  arquivoCel.value = null
}

watch(() => props.show, (aberto) => {
  if (!aberto) {
    limparPrevias()
    return
  }
  limparPrevias()
  tentou.value = false
  tirarCel.value = false
  const b = editando.value
  const link = b?.link ?? ''
  const tipo = tipoDoLink(link)
  Object.assign(form, { title: b?.title ?? '', subtitle: b?.subtitle ?? '', tipoLink: tipo, link: tipo === 'link' ? link : '' })
  destino.value = b?.destino ?? null
  destinoSumiu.value = (tipo === 'anuncio' || tipo === 'loja') && !b?.destino
})
onBeforeUnmount(limparPrevias)

const srcPc = computed(() => previaPc.value ?? editando.value?.url ?? null)
const srcCel = computed(() => previaCel.value ?? (tirarCel.value ? null : editando.value?.mobile_url ?? null))
const temCel = computed(() => !!arquivoCel.value || (!!editando.value?.mobile_key && !tirarCel.value))

function trocarTipoLink(t: TipoLink) {
  form.tipoLink = t
  if (destino.value && destino.value.tipo !== t) destino.value = null
  destinoSumiu.value = false
}

const linkFinal = computed(() => {
  if (form.tipoLink === 'anuncio') return destino.value?.tipo === 'anuncio' ? `/marketplace/anuncio/${destino.value.id}` : ''
  if (form.tipoLink === 'loja') return destino.value?.tipo === 'loja' && destino.value.slug ? `/marketplace/loja/${destino.value.slug}` : ''
  if (form.tipoLink === 'link') return form.link.trim()
  return ''
})

const erros = computed(() => {
  const e: { pc?: string; title?: string; subtitle?: string; link?: string } = {}
  if (!editando.value && !arquivoPc.value) e.pc = 'Escolha a imagem do computador.'
  if (form.title.trim().length > 80) e.title = 'Até 80 caracteres.'
  if (form.subtitle.trim().length > 160) e.subtitle = 'Até 160 caracteres.'
  if (form.tipoLink === 'anuncio' && destino.value?.tipo !== 'anuncio') e.link = 'Escolha o anúncio.'
  if (form.tipoLink === 'loja' && destino.value?.tipo !== 'loja') e.link = 'Escolha a loja.'
  if (form.tipoLink === 'link') {
    const l = form.link.trim()
    if (!l) e.link = 'Informe o endereço.'
    else if (!/^(\/|https?:\/\/)\S+$/i.test(l) || l.length > 500) e.link = 'Comece com / (página do guia) ou https://'
  }
  return e
})

function escolherImagem(ev: Event, qual: 'pc' | 'cel') {
  const el = ev.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    toast.warning('Envie a imagem em JPG, PNG ou WEBP.')
    return
  }
  if (qual === 'pc') {
    if (previaPc.value) URL.revokeObjectURL(previaPc.value)
    arquivoPc.value = file
    previaPc.value = URL.createObjectURL(file)
  } else {
    if (previaCel.value) URL.revokeObjectURL(previaCel.value)
    arquivoCel.value = file
    previaCel.value = URL.createObjectURL(file)
    tirarCel.value = false
  }
}

function tirarImagemCelular() {
  if (previaCel.value) URL.revokeObjectURL(previaCel.value)
  previaCel.value = null
  arquivoCel.value = null
  if (editando.value?.mobile_key) tirarCel.value = true
}

const inputPc = ref<HTMLInputElement | null>(null)
const inputCel = ref<HTMLInputElement | null>(null)

async function salvar() {
  tentou.value = true
  if (Object.keys(erros.value).length || salvando.value) return
  if (props.indice === null && props.banners.length >= 8) {
    toast.warning('O guia aceita até 8 banners.')
    return
  }
  salvando.value = true
  try {
    let key = editando.value?.key ?? ''
    let mobileKey = tirarCel.value ? null : editando.value?.mobile_key ?? null
    if (arquivoPc.value) {
      etapa.value = { nome: 'Imagem do computador', pct: 0 }
      const img = await prepararImagemGuia(arquivoPc.value, 2400)
      key = (await enviarImagemGuia('banner', img, { aoProgredir: p => (etapa.value = { nome: 'Imagem do computador', pct: p }) })).key
    }
    if (arquivoCel.value) {
      etapa.value = { nome: 'Imagem do celular', pct: 0 }
      const img = await prepararImagemGuia(arquivoCel.value, 1600)
      mobileKey = (await enviarImagemGuia('banner', img, { aoProgredir: p => (etapa.value = { nome: 'Imagem do celular', pct: p }) })).key
    }
    etapa.value = null
    const novo = { key, mobile_key: mobileKey, title: form.title.trim(), subtitle: form.subtitle.trim(), link: linkFinal.value }
    const lista = props.banners.map(b => ({ key: b.key, mobile_key: b.mobile_key, title: b.title, subtitle: b.subtitle, link: b.link }))
    if (props.indice === null) lista.push(novo)
    else lista[props.indice] = novo
    await guiaApi('/api/admin/guia/banners', { method: 'POST', body: { banners: lista } })
    toast.success(props.indice === null ? 'Banner adicionado' : 'Banner atualizado')
    emit('salvo')
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o banner.'))
  } finally {
    salvando.value = false
    etapa.value = null
  }
}

const TIPOS_LINK: Array<{ valor: TipoLink; rotulo: string; icone: string }> = [
  { valor: 'nenhum', rotulo: 'Sem link', icone: 'fa-link-slash' },
  { valor: 'anuncio', rotulo: 'Um anúncio', icone: 'fa-tag' },
  { valor: 'loja', rotulo: 'Uma loja', icone: 'fa-store' },
  { valor: 'link', rotulo: 'Link', icone: 'fa-arrow-up-right-from-square' },
]
</script>

<template>
  <GuiaModal
    :show="show"
    :title="indice === null ? 'Novo banner' : 'Editar banner'"
    subtitle="Foto, texto e para onde o banner leva ao clicar."
    max-width="max-w-3xl"
    :travado="salvando"
    @close="$emit('close')"
  >
    <form id="guia-banner-form" class="space-y-5" @submit.prevent="salvar">
      <!-- Imagens -->
      <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <div>
          <p :class="ui.rotulo">Computador · 1920 × 640 px{{ indice === null ? ' (obrigatória)' : '' }}</p>
          <button
            type="button"
            class="group relative flex aspect-[3/1] w-full items-center justify-center overflow-hidden rounded-md border border-dashed bg-slate-50 dark:bg-white/[0.03] hover:border-purple-400"
            :class="tentou && erros.pc ? 'border-red-400' : 'border-slate-300 dark:border-slate-700'"
            :disabled="salvando"
            @click="inputPc?.click()"
          >
            <img v-if="srcPc" :src="srcPc" alt="Prévia no computador" class="size-full object-cover">
            <span v-else-if="editando" class="px-3 text-center text-xs text-slate-500">Imagem guardada (sem endereço público configurado)</span>
            <span v-else class="flex flex-col items-center gap-1 text-sm text-slate-500"><i class="fa-solid fa-image text-xl text-slate-400" aria-hidden="true" />Escolher imagem</span>
            <span v-if="srcPc" class="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 group-hover:opacity-100 transition-opacity">Trocar</span>
          </button>
          <input ref="inputPc" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" tabindex="-1" @change="escolherImagem($event, 'pc')">
          <p v-if="tentou && erros.pc" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.pc }}</p>
        </div>
        <div>
          <p :class="ui.rotulo">Celular · 1080 × 810 px</p>
          <button
            type="button"
            class="group relative flex aspect-[4/3] w-full max-w-[12rem] items-center justify-center overflow-hidden rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-white/[0.03] hover:border-purple-400"
            :disabled="salvando"
            @click="inputCel?.click()"
          >
            <img v-if="srcCel" :src="srcCel" alt="Prévia no celular" class="size-full object-cover">
            <span v-else-if="temCel" class="px-2 text-center text-xs text-slate-500">Imagem guardada</span>
            <span v-else class="flex flex-col items-center gap-1 px-2 text-center text-xs text-slate-500"><i class="fa-solid fa-mobile-screen text-lg text-slate-400" aria-hidden="true" />Opcional</span>
          </button>
          <input ref="inputCel" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" tabindex="-1" @change="escolherImagem($event, 'cel')">
          <button v-if="temCel" type="button" class="mt-1 text-xs font-normal text-slate-500 hover:text-red-600 underline" :disabled="salvando" @click="tirarImagemCelular">
            Tirar imagem do celular
          </button>
        </div>
      </div>
      <p class="text-xs text-slate-500 dark:text-slate-400 -mt-2">
        Proporção 3:1 no computador e 4:3 no celular. Sem a imagem do celular, o celular mostra a do computador recortada.
        Envie a foto sem texto: o título e o subtítulo aparecem escritos por cima.
      </p>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <label :class="ui.rotulo" for="guia-banner-titulo">Título <span class="text-slate-400">({{ form.title.length }}/80)</span></label>
          <input id="guia-banner-titulo" v-model="form.title" :class="ui.input" maxlength="80" placeholder="Ex.: Anuncie sua empresa no guia">
          <p v-if="tentou && erros.title" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.title }}</p>
        </div>
        <div>
          <label :class="ui.rotulo" for="guia-banner-sub">Subtítulo <span class="text-slate-400">({{ form.subtitle.length }}/160)</span></label>
          <input id="guia-banner-sub" v-model="form.subtitle" :class="ui.input" maxlength="160">
          <p v-if="tentou && erros.subtitle" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.subtitle }}</p>
        </div>
      </div>

      <!-- Destino -->
      <div class="space-y-2">
        <p :class="ui.rotulo">Ao clicar no banner, levar para</p>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            v-for="t in TIPOS_LINK"
            :key="t.valor"
            type="button"
            class="h-9 rounded-md text-sm font-normal border transition-colors flex items-center justify-center gap-2"
            :class="form.tipoLink === t.valor
              ? 'bg-purple-600 border-purple-600 text-white'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-purple-300 dark:hover:border-purple-500/40'"
            :aria-pressed="form.tipoLink === t.valor"
            @click="trocarTipoLink(t.valor)"
          >
            <i class="fa-solid text-xs" :class="t.icone" aria-hidden="true" />{{ t.rotulo }}
          </button>
        </div>

        <template v-if="form.tipoLink === 'anuncio' || form.tipoLink === 'loja'">
          <div v-if="destino && destino.tipo === form.tipoLink" class="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
            <GuiaAlvoLinha :alvo="destino" mostrar-no-ar>
              <template #fim>
                <button type="button" class="text-xs font-normal text-purple-600 dark:text-purple-400 hover:underline shrink-0" :disabled="salvando" @click="destino = null">Trocar</button>
              </template>
            </GuiaAlvoLinha>
            <p class="font-mono text-xs text-slate-400 truncate">{{ linkFinal }}</p>
          </div>
          <template v-else>
            <div v-if="destinoSumiu" class="rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {{ form.tipoLink === 'anuncio' ? 'O anúncio deste banner não foi encontrado.' : 'A loja deste banner não foi encontrada.' }} Escolha outro destino abaixo.
            </div>
            <GuiaBuscaAlvo :tipo="form.tipoLink" rolagem="max-h-64" @escolher="(a: AlvoGuia) => { destino = a; destinoSumiu = false }" />
          </template>
        </template>

        <template v-else-if="form.tipoLink === 'link'">
          <input v-model="form.link" :class="[ui.input, 'font-mono']" placeholder="https://... ou /marketplace/lojas" autocapitalize="off" inputmode="url">
          <p class="text-xs text-slate-500 dark:text-slate-400">Endereço completo (abre em outra aba) ou uma página do guia começando com /.</p>
        </template>
        <p v-else class="text-xs text-slate-500 dark:text-slate-400">O banner só aparece, sem levar a lugar nenhum.</p>
        <p v-if="tentou && erros.link" class="text-xs text-red-600 dark:text-red-400">{{ erros.link }}</p>
      </div>

      <div v-if="etapa" class="flex items-center gap-3">
        <span class="text-xs text-slate-500 dark:text-slate-400 shrink-0">{{ etapa.nome }}</span>
        <div class="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
          <div class="h-full bg-purple-600 transition-[width]" :style="{ width: `${etapa.pct}%` }" />
        </div>
        <span class="text-xs tabular-nums text-slate-500">{{ etapa.pct }}%</span>
      </div>
    </form>
    <template #footer>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="$emit('close')">Cancelar</button>
      <button type="submit" form="guia-banner-form" :class="ui.botaoPrimario" :disabled="salvando">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-check'" aria-hidden="true" />
        {{ indice === null ? 'Adicionar banner' : 'Salvar' }}
      </button>
    </template>
  </GuiaModal>
</template>
