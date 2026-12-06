<script setup lang="ts">
/**
 * Criar ou editar uma categoria do guia (tipo de negócio da loja).
 * A foto sobe na hora para o R2 (guia/site/categorias/) e entra ao salvar.
 * Trocar ou tirar a foto não apaga a anterior do armazenamento.
 */
const props = defineProps<{
  show: boolean
  /** null = nova categoria */
  categoria: CategoriaGuia | null
  /** Grupos que já existem (sugestões) */
  grupos: string[]
}>()
const emit = defineEmits<{ close: []; salvo: [categoria: CategoriaGuia, nova: boolean] }>()

const toast = useToast()
const ui = guiaUi

type Tipo = CategoriaGuia['catalog_kind']
const PADROES: Record<Tipo, { add: string; secao: string; item: string; plural: string; icone: string }> = {
  product: { add: 'Adicionar produto', secao: 'Produtos', item: 'produto', plural: 'produtos', icone: 'i-lucide-shopping-bag' },
  service: { add: 'Adicionar serviço', secao: 'Serviços', item: 'serviço', plural: 'serviços', icone: 'i-lucide-wrench' },
  vehicle: { add: 'Adicionar veículo', secao: 'Veículos disponíveis', item: 'veículo', plural: 'veículos', icone: 'i-lucide-car' },
}
const TIPOS: Array<{ valor: Tipo; rotulo: string; ajuda: string }> = [
  { valor: 'product', rotulo: 'Produtos', ajuda: 'Cardápio, vitrine' },
  { valor: 'service', rotulo: 'Serviços', ajuda: 'Com agenda opcional' },
  { valor: 'vehicle', rotulo: 'Veículos', ajuda: 'Marca, modelo, ano, km' },
]

interface Form {
  id: string
  label: string
  group_label: string
  catalog_kind: Tipo
  product_fields: string[]
  add_label: string
  section_label: string
  item_label: string
  item_label_plural: string
  icon: string
  image_key: string | null
  imagem_url: string | null
  active: boolean
}

function vazio(): Form {
  const p = PADROES.product
  return {
    id: '', label: '', group_label: '', catalog_kind: 'product', product_fields: [],
    add_label: p.add, section_label: p.secao, item_label: p.item, item_label_plural: p.plural, icon: p.icone,
    image_key: null, imagem_url: null, active: true,
  }
}

const form = reactive<Form>(vazio())
const idEditadoAMao = ref(false)
const salvando = ref(false)
const enviando = ref<number | null>(null)
const tentou = ref(false)
const nova = computed(() => !props.categoria)
const tipoTravado = computed(() => !!props.categoria && props.categoria.lojas > 0)

watch(() => props.show, (aberto) => {
  if (!aberto) return
  tentou.value = false
  idEditadoAMao.value = false
  const c = props.categoria
  Object.assign(form, c
    ? {
        id: c.id, label: c.label, group_label: c.group_label, catalog_kind: c.catalog_kind, product_fields: [...c.product_fields],
        add_label: c.add_label, section_label: c.section_label, item_label: c.item_label, item_label_plural: c.item_label_plural,
        icon: c.icon, image_key: c.image_key, imagem_url: c.imagem_url, active: c.active,
      }
    : vazio())
})

/** Código sugerido a partir do nome: minúsculas, sem acento, com _ */
function sugerirId(nome: string): string {
  let s = normalizarGuia(nome).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  if (s && !/^[a-z]/.test(s)) s = `c_${s}`.slice(0, 40)
  return s
}
watch(() => form.label, (nome) => {
  if (nova.value && !idEditadoAMao.value) form.id = sugerirId(nome)
})

function trocarTipo(t: Tipo) {
  if (tipoTravado.value || form.catalog_kind === t) return
  const antes = PADROES[form.catalog_kind]
  const depois = PADROES[t]
  // Troca os textos que ainda estão no padrão do tipo anterior
  if (form.add_label === antes.add) form.add_label = depois.add
  if (form.section_label === antes.secao) form.section_label = depois.secao
  if (form.item_label === antes.item) form.item_label = depois.item
  if (form.item_label_plural === antes.plural) form.item_label_plural = depois.plural
  if (form.icon === antes.icone) form.icon = depois.icone
  form.catalog_kind = t
  if (t !== 'product') form.product_fields = []
}

function alternarCampo(c: string) {
  form.product_fields = form.product_fields.includes(c) ? form.product_fields.filter(x => x !== c) : [...form.product_fields, c]
}

const erros = computed(() => {
  const e: Partial<Record<keyof Form, string>> = {}
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(form.id)) e.id = 'Use letras minúsculas sem acento, números e _ (começando por letra, de 2 a 41).'
  if (!form.label.trim()) e.label = 'Informe o nome.'
  else if (form.label.trim().length > 60) e.label = 'Até 60 caracteres.'
  if (!form.group_label.trim()) e.group_label = 'Informe o grupo.'
  else if (form.group_label.trim().length > 40) e.group_label = 'Até 40 caracteres.'
  for (const [k, max] of [['add_label', 60], ['section_label', 60], ['item_label', 40], ['item_label_plural', 40]] as const) {
    if (!form[k].trim()) e[k] = 'Preencha.'
    else if (form[k].trim().length > max) e[k] = `Até ${max} caracteres.`
  }
  if (form.icon.trim() && !/^i-lucide-[a-z0-9-]{1,50}$/.test(form.icon.trim())) e.icon = 'Use o nome do ícone Lucide, ex.: i-lucide-store.'
  return e
})

// ───────── Foto ─────────
const inputFoto = ref<HTMLInputElement | null>(null)
async function aoEscolherFoto(ev: Event) {
  const el = ev.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (!file) return
  enviando.value = 0
  try {
    const img = await prepararImagemGuia(file, 1200)
    const r = await enviarImagemGuia('categoria', img, { aoProgredir: p => (enviando.value = p) })
    form.image_key = r.key
    form.imagem_url = r.url
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível enviar a foto.'))
  } finally {
    enviando.value = null
  }
}

async function salvar() {
  tentou.value = true
  if (Object.keys(erros.value).length || salvando.value || enviando.value !== null) return
  salvando.value = true
  try {
    const body: Record<string, unknown> = {
      novo: nova.value,
      id: form.id,
      label: form.label,
      group_label: form.group_label,
      add_label: form.add_label,
      section_label: form.section_label,
      item_label: form.item_label,
      item_label_plural: form.item_label_plural,
      icon: form.icon.trim() || 'i-lucide-store',
      product_fields: form.catalog_kind === 'product' ? form.product_fields : [],
      image_key: form.image_key,
      active: form.active,
    }
    if (!tipoTravado.value) body.catalog_kind = form.catalog_kind
    const r = await guiaApi<{ categoria: CategoriaGuia }>('/api/admin/guia/categorias/salvar', { method: 'POST', body })
    toast.success(nova.value ? `Categoria criada: ${r.categoria.label}` : `Categoria salva: ${r.categoria.label}`)
    emit('salvo', { ...r.categoria, lojas: props.categoria?.lojas ?? 0 }, nova.value)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar a categoria.'))
  } finally {
    salvando.value = false
  }
}

const borda = (k: keyof Form) => (tentou.value && erros.value[k] ? '!border-red-400 dark:!border-red-500/60' : '')
</script>

<template>
  <GuiaModal
    :show="show"
    :title="nova ? 'Nova categoria' : 'Editar categoria'"
    subtitle="Tipo de negócio que a loja escolhe no guia. Define o formulário dos anúncios."
    max-width="max-w-3xl"
    :travado="salvando"
    @close="$emit('close')"
  >
    <form id="guia-categoria-form" class="grid gap-5 md:grid-cols-[14rem_minmax(0,1fr)]" @submit.prevent="salvar">
      <!-- Foto -->
      <div class="space-y-2">
        <p :class="ui.rotulo">Foto</p>
        <button
          type="button"
          class="group relative flex aspect-square w-full max-w-[14rem] items-center justify-center overflow-hidden rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-white/[0.03] hover:border-purple-400"
          :disabled="enviando !== null || salvando"
          @click="inputFoto?.click()"
        >
          <img v-if="form.imagem_url" :src="form.imagem_url" alt="Foto da categoria" class="size-full object-cover">
          <span v-else-if="form.image_key" class="px-3 text-center text-xs text-slate-500">Foto guardada (sem endereço público configurado)</span>
          <span v-else class="flex flex-col items-center gap-1 text-sm text-slate-500"><i class="fa-solid fa-image text-xl text-slate-400" aria-hidden="true" />Escolher foto</span>
          <span v-if="enviando !== null" class="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-white">Enviando {{ enviando }}%</span>
          <span v-else-if="form.image_key" class="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white opacity-0 group-hover:opacity-100 transition-opacity">Trocar</span>
        </button>
        <input ref="inputFoto" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" tabindex="-1" @change="aoEscolherFoto">
        <button v-if="form.image_key" type="button" class="text-xs font-normal text-slate-500 hover:text-red-600 underline" :disabled="salvando" @click="form.image_key = null; form.imagem_url = null">
          Tirar a foto
        </button>
        <p class="text-[11px] text-slate-500 dark:text-slate-400">JPG, PNG ou WEBP. Sem foto, o guia mostra o ícone.</p>

        <label class="flex items-center gap-2 pt-2 cursor-pointer select-none">
          <input v-model="form.active" type="checkbox" class="size-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500">
          <span class="text-sm text-slate-700 dark:text-slate-200">Ativa no guia</span>
        </label>
      </div>

      <!-- Dados -->
      <div class="space-y-4 min-w-0">
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label :class="ui.rotulo" for="guia-cat-nome">Nome</label>
            <input id="guia-cat-nome" v-model="form.label" :class="[ui.input, borda('label')]" maxlength="60" placeholder="Ex.: Pet shop">
            <p v-if="tentou && erros.label" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.label }}</p>
          </div>
          <div>
            <label :class="ui.rotulo" for="guia-cat-grupo">Grupo</label>
            <input id="guia-cat-grupo" v-model="form.group_label" :class="[ui.input, borda('group_label')]" maxlength="40" list="guia-cat-grupos" placeholder="Ex.: Comércio">
            <datalist id="guia-cat-grupos">
              <option v-for="g in grupos" :key="g" :value="g" />
            </datalist>
            <p v-if="tentou && erros.group_label" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.group_label }}</p>
          </div>
        </div>

        <div>
          <label :class="ui.rotulo" for="guia-cat-id">Código</label>
          <input
            id="guia-cat-id"
            v-model="form.id"
            :class="[ui.input, 'font-mono', borda('id')]"
            :disabled="!nova"
            maxlength="41"
            placeholder="ex.: pet_shop"
            @input="idEditadoAMao = true"
          >
          <p v-if="tentou && erros.id" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.id }}</p>
          <p v-else class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{{ nova ? 'Fica gravado na loja e não muda depois.' : 'O código não muda depois de criado.' }}</p>
        </div>

        <div>
          <p :class="ui.rotulo">Tipo de catálogo</p>
          <div class="grid grid-cols-3 gap-2">
            <button
              v-for="t in TIPOS"
              :key="t.valor"
              type="button"
              class="rounded-md border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed"
              :class="form.catalog_kind === t.valor
                ? 'border-purple-500 bg-purple-50 dark:bg-purple-500/10'
                : 'border-slate-200 dark:border-slate-700 hover:border-purple-300 dark:hover:border-purple-500/40 disabled:opacity-50'"
              :disabled="tipoTravado && form.catalog_kind !== t.valor"
              :aria-pressed="form.catalog_kind === t.valor"
              @click="trocarTipo(t.valor)"
            >
              <span class="block text-sm font-normal text-slate-900 dark:text-white">{{ t.rotulo }}</span>
              <span class="block text-[11px] text-slate-500 dark:text-slate-400">{{ t.ajuda }}</span>
            </button>
          </div>
          <p v-if="tipoTravado" class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {{ categoria?.lojas }} {{ categoria?.lojas === 1 ? 'loja usa' : 'lojas usam' }} esta categoria: o tipo de catálogo não muda.
          </p>
        </div>

        <div v-if="form.catalog_kind === 'product'">
          <p :class="ui.rotulo">Campos extras do produto</p>
          <div class="flex flex-wrap gap-3">
            <label v-for="c in [{ v: 'flavor', r: 'Sabor' }, { v: 'size', r: 'Tamanho' }]" :key="c.v" class="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" class="size-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500" :checked="form.product_fields.includes(c.v)" @change="alternarCampo(c.v)">
              <span class="text-sm text-slate-700 dark:text-slate-200">{{ c.r }}</span>
            </label>
          </div>
        </div>

        <div class="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-3">
          <p class="text-sm font-medium text-slate-900 dark:text-white">Textos da loja</p>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label :class="ui.rotulo" for="guia-cat-add">Botão de adicionar</label>
              <input id="guia-cat-add" v-model="form.add_label" :class="[ui.input, borda('add_label')]" maxlength="60">
            </div>
            <div>
              <label :class="ui.rotulo" for="guia-cat-secao">Título da seção na loja</label>
              <input id="guia-cat-secao" v-model="form.section_label" :class="[ui.input, borda('section_label')]" maxlength="60">
            </div>
            <div>
              <label :class="ui.rotulo" for="guia-cat-item">Nome do item</label>
              <input id="guia-cat-item" v-model="form.item_label" :class="[ui.input, borda('item_label')]" maxlength="40">
            </div>
            <div>
              <label :class="ui.rotulo" for="guia-cat-plural">Nome do item no plural</label>
              <input id="guia-cat-plural" v-model="form.item_label_plural" :class="[ui.input, borda('item_label_plural')]" maxlength="40">
            </div>
          </div>
          <p v-if="tentou && (erros.add_label || erros.section_label || erros.item_label || erros.item_label_plural)" class="text-xs text-red-600 dark:text-red-400">Preencha os quatro textos (até 60 e 40 caracteres).</p>
          <div>
            <label :class="ui.rotulo" for="guia-cat-icone">Ícone (usado quando não há foto)</label>
            <input id="guia-cat-icone" v-model="form.icon" :class="[ui.input, 'font-mono', borda('icon')]" maxlength="60" placeholder="i-lucide-store">
            <p v-if="tentou && erros.icon" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.icon }}</p>
            <p v-else class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Nome do ícone Lucide usado pelo app do guia (lucide.dev), com o prefixo i-lucide-.</p>
          </div>
        </div>
      </div>
    </form>
    <template #footer>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="$emit('close')">Cancelar</button>
      <button type="submit" form="guia-categoria-form" :class="ui.botaoPrimario" :disabled="salvando || enviando !== null">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-check'" aria-hidden="true" />
        {{ nova ? 'Criar categoria' : 'Salvar' }}
      </button>
    </template>
  </GuiaModal>
</template>
