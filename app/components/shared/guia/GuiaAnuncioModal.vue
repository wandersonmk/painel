<script setup lang="ts">
/**
 * Adicionar ou editar um anúncio de uma loja do guia pelo painel (13/12/2026).
 * Os campos do formulário da loja, conforme o tipo do anúncio (produto, serviço ou
 * veículo), e as fotos (a primeira é a capa). Anúncio novo: depois de criar, a
 * janela continua aberta para enviar as fotos.
 */
const props = defineProps<{
  show: boolean
  org: string
  lojaNome: string
  /** Tipo dos anúncios da loja (do tipo de negócio); vale para anúncio novo */
  kind: 'product' | 'service' | 'vehicle' | null
  /** Rótulo do item no tipo de negócio (ex.: "produto", "serviço", "veículo") */
  itemLabel?: string | null
  anuncio: AnuncioAdminGuia | null
  maxFotos: number
}>()
const emit = defineEmits<{ close: []; salvo: [anuncio: AnuncioAdminGuia, criado: boolean] }>()

const ui = guiaUi
const toast = useToast()

const COMBUSTIVEIS: Record<string, string> = { flex: 'Flex', gasoline: 'Gasolina', ethanol: 'Etanol', diesel: 'Diesel', electric: 'Elétrico', hybrid: 'Híbrido', cng: 'GNV' }
const CAMBIOS: Record<string, string> = { manual: 'Manual', automatic: 'Automático', cvt: 'CVT', automated: 'Automatizado' }
const CARROCERIAS: Record<string, string> = { hatch: 'Hatch', sedan: 'Sedã', suv: 'SUV', pickup: 'Picape', van: 'Van', coupe: 'Cupê', convertible: 'Conversível', wagon: 'Perua', minivan: 'Minivan', utility: 'Utilitário', motorcycle: 'Moto', truck: 'Caminhão', other: 'Outro' }

/** O anúncio em edição (anúncio novo passa a ter um depois de criado) */
const atual = ref<AnuncioAdminGuia | null>(null)
const kind = computed(() => atual.value?.kind ?? props.kind ?? 'product')
const ehVeiculo = computed(() => kind.value === 'vehicle')
const ehProduto = computed(() => kind.value === 'product')
const ehServico = computed(() => kind.value === 'service')
const moderado = computed(() => atual.value?.moderacao_status ?? null)

interface Estado {
  title: string
  category: string
  description: string
  price_type: 'fixed' | 'from' | 'on_request'
  preco: string
  flavor: string
  size: string
  duracao: string
  brand: string
  model: string
  version: string
  body_type: string
  year_manufacture: string
  year_model: string
  mileage: string
  fuel: string
  transmission: string
  color: string
  doors: string
  is_published: boolean
  is_available: boolean
}

const fmtPreco = (v: number | null) => (v == null ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

function estadoDe(a: AnuncioAdminGuia | null): Estado {
  return {
    title: a?.title ?? '',
    category: a?.category ?? '',
    description: a?.description ?? '',
    price_type: a?.price_type ?? 'fixed',
    preco: fmtPreco(a?.price ?? null),
    flavor: a?.flavor ?? '',
    size: a?.size ?? '',
    duracao: a?.duration_minutes != null ? String(a.duration_minutes) : '',
    brand: a?.brand ?? '',
    model: a?.model ?? '',
    version: a?.version ?? '',
    body_type: a?.body_type ?? 'other',
    year_manufacture: a?.year_manufacture != null ? String(a.year_manufacture) : '',
    year_model: a?.year_model != null ? String(a.year_model) : '',
    mileage: a?.mileage != null ? String(a.mileage) : '',
    fuel: a?.fuel ?? '',
    transmission: a?.transmission ?? '',
    color: a?.color ?? '',
    doors: a?.doors != null ? String(a.doors) : '',
    is_published: a ? a.is_published || !!a.moderacao_publicado_antes : true,
    is_available: a?.is_available ?? true,
  }
}

const estado = reactive<Estado>(estadoDe(null))
const salvando = ref(false)
const erro = ref('')

watch(() => [props.show, props.anuncio?.id], () => {
  if (!props.show) return
  atual.value = props.anuncio ? { ...props.anuncio, fotos: [...props.anuncio.fotos] } : null
  Object.assign(estado, estadoDe(atual.value))
  erro.value = ''
  removendoFoto.value = null
}, { immediate: true })

/** "1.500,50" ou "1500,5" → 1500.5 */
function lerPreco(t: string): number | null {
  const s = t.replace(/[^\d,]/g, '').replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
function formatarPreco() {
  const n = lerPreco(estado.preco)
  if (n != null) estado.preco = fmtPreco(n)
}

const pedePreco = computed(() => estado.price_type !== 'on_request' || ehProduto.value)

async function salvar() {
  if (salvando.value) return
  erro.value = ''
  if (ehVeiculo.value) {
    if (!estado.brand.trim() || !estado.model.trim()) return void (erro.value = 'Informe a marca e o modelo.')
  } else if (!estado.title.trim()) {
    return void (erro.value = 'Informe o nome do anúncio.')
  }
  if (pedePreco.value && lerPreco(estado.preco) == null) return void (erro.value = ehServico.value ? 'Informe o valor ou escolha "Sob consulta".' : ehVeiculo.value ? 'Informe o valor ou marque "Sob consulta".' : 'Informe o valor.')

  const campos: Record<string, unknown> = {
    description: estado.description,
    price_type: ehProduto.value ? 'fixed' : estado.price_type,
    price: pedePreco.value ? lerPreco(estado.preco) : null,
    is_published: estado.is_published,
    is_available: estado.is_available,
  }
  if (ehVeiculo.value) {
    Object.assign(campos, {
      brand: estado.brand, model: estado.model, version: estado.version, body_type: estado.body_type,
      year_manufacture: estado.year_manufacture || null, year_model: estado.year_model || null,
      mileage: estado.mileage ? estado.mileage.replace(/\D/g, '') : null,
      fuel: estado.fuel || null, transmission: estado.transmission || null, color: estado.color, doors: estado.doors || null,
    })
  } else {
    Object.assign(campos, { title: estado.title, category: estado.category })
    if (ehProduto.value) Object.assign(campos, { flavor: estado.flavor, size: estado.size })
    if (ehServico.value) campos.duration_minutes = estado.duracao || null
  }

  salvando.value = true
  try {
    const r = await guiaApi<{ anuncio: AnuncioAdminGuia; criado: boolean }>('/api/admin/guia/anuncios/salvar', {
      method: 'POST',
      body: { org: props.org, id: atual.value?.id ?? undefined, campos },
    })
    atual.value = r.anuncio
    Object.assign(estado, estadoDe(r.anuncio))
    emit('salvo', r.anuncio, r.criado)
    if (r.criado) toast.success('Anúncio criado. Agora você pode enviar as fotos.')
    else {
      toast.success(`Anúncio salvo: ${nomeAnuncioGuia(r.anuncio)}`)
      emit('close')
    }
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível salvar o anúncio.')
  } finally {
    salvando.value = false
  }
}

// ───────── Fotos ─────────
const entrada = ref<HTMLInputElement | null>(null)
const enviando = ref<{ feitas: number; total: number; pct: number } | null>(null)
const removendoFoto = ref<string | null>(null)
const mexendoFoto = ref<string | null>(null)
const fotos = computed(() => atual.value?.fotos ?? [])
const podeMaisFotos = computed(() => fotos.value.length < props.maxFotos)

function aplicarFotos(r: { fotos: FotoAnuncioGuia[]; capa_url: string | null }) {
  if (!atual.value) return
  atual.value = { ...atual.value, fotos: r.fotos, capa_url: r.capa_url, photo_count: r.fotos.length }
  emit('salvo', atual.value, false)
}

async function escolherFotos(e: Event) {
  const input = e.target as HTMLInputElement
  const arquivos = [...(input.files ?? [])]
  input.value = ''
  if (!arquivos.length || !atual.value) return
  const vagas = props.maxFotos - fotos.value.length
  if (vagas <= 0) return void toast.warning(`Este anúncio já tem o máximo de ${props.maxFotos} fotos.`)
  const lista = arquivos.slice(0, vagas)
  if (arquivos.length > vagas) toast.warning(`Só cabem mais ${vagas} ${vagas === 1 ? 'foto' : 'fotos'} neste anúncio.`)
  enviando.value = { feitas: 0, total: lista.length, pct: 0 }
  try {
    for (const arquivo of lista) {
      const imagem = await prepararImagemGuia(arquivo, 1920)
      const r = await enviarFotoAnuncioGuia(props.org, atual.value.id, imagem, (pct) => { if (enviando.value) enviando.value.pct = pct })
      aplicarFotos(r)
      enviando.value.feitas++
      enviando.value.pct = 0
    }
    toast.success(lista.length === 1 ? 'Foto enviada.' : `${lista.length} fotos enviadas.`)
  } catch (err) {
    toast.error(mensagemGuia(err, 'Não foi possível enviar a foto.'))
  } finally {
    enviando.value = null
  }
}

async function mexerNaFoto(foto: FotoAnuncioGuia, acao: 'remover' | 'capa') {
  if (!atual.value || mexendoFoto.value) return
  mexendoFoto.value = foto.id
  try {
    const r = await guiaApi<{ fotos: FotoAnuncioGuia[]; capa_url: string | null }>('/api/admin/guia/anuncios/foto', {
      method: 'POST',
      body: { org: props.org, itemId: atual.value.id, fotoId: foto.id, acao },
    })
    aplicarFotos(r)
    removendoFoto.value = null
  } catch (err) {
    toast.error(mensagemGuia(err, acao === 'remover' ? 'Não foi possível remover a foto.' : 'Não foi possível trocar a capa.'))
  } finally {
    mexendoFoto.value = null
  }
}

const titulo = computed(() => (atual.value ? 'Editar anúncio' : `Novo ${props.itemLabel || TIPO_CATALOGO[kind.value]?.rotulo.toLowerCase() || 'anúncio'}`))
const ocupado = computed(() => salvando.value || !!enviando.value)
</script>

<template>
  <GuiaModal :show="show" :title="titulo" :subtitle="`Loja: ${lojaNome} · ${TIPO_CATALOGO[kind]?.rotulo ?? 'Anúncio'}`" max-width="max-w-3xl" :travado="ocupado" @close="emit('close')">
    <div class="space-y-5">
      <!-- Moderado -->
      <div v-if="moderado" class="rounded-xl border px-3.5 py-3 flex items-start gap-2.5" :class="moderado === 'banido' ? 'border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10' : 'border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10'">
        <i class="fa-solid mt-0.5" :class="moderado === 'banido' ? 'fa-ban text-red-600 dark:text-red-400' : 'fa-magnifying-glass text-amber-700 dark:text-amber-400'" aria-hidden="true" />
        <p class="text-sm text-slate-700 dark:text-slate-200">
          {{ moderado === 'banido' ? 'Este anúncio está banido' : 'Este anúncio está em análise' }} ({{ rotuloMotivoModeracao(atual?.moderacao_motivo) }}). Você pode corrigir os dados, mas ele continua fora do guia até a moderação ser retirada.
        </p>
      </div>

      <!-- Dados -->
      <div class="grid grid-cols-1 sm:grid-cols-6 gap-3">
        <template v-if="ehVeiculo">
          <div class="sm:col-span-2">
            <label for="an-marca" :class="ui.rotulo">Marca</label>
            <input id="an-marca" v-model="estado.brand" type="text" maxlength="60" :class="ui.input" placeholder="Ex.: Volkswagen">
          </div>
          <div class="sm:col-span-2">
            <label for="an-modelo" :class="ui.rotulo">Modelo</label>
            <input id="an-modelo" v-model="estado.model" type="text" maxlength="80" :class="ui.input" placeholder="Ex.: Gol">
          </div>
          <div class="sm:col-span-2">
            <label for="an-versao" :class="ui.rotulo">Versão</label>
            <input id="an-versao" v-model="estado.version" type="text" maxlength="120" :class="ui.input" placeholder="Ex.: 1.0 MPI">
          </div>
          <div class="sm:col-span-2">
            <label for="an-carroceria" :class="ui.rotulo">Carroceria</label>
            <select id="an-carroceria" v-model="estado.body_type" :class="ui.input">
              <option v-for="(r, v) in CARROCERIAS" :key="v" :value="v">{{ r }}</option>
            </select>
          </div>
          <div>
            <label for="an-fab" :class="ui.rotulo">Ano fab.</label>
            <input id="an-fab" v-model="estado.year_manufacture" type="text" inputmode="numeric" maxlength="4" :class="ui.input">
          </div>
          <div>
            <label for="an-mod" :class="ui.rotulo">Ano modelo</label>
            <input id="an-mod" v-model="estado.year_model" type="text" inputmode="numeric" maxlength="4" :class="ui.input">
          </div>
          <div class="sm:col-span-2">
            <label for="an-km" :class="ui.rotulo">Quilometragem</label>
            <input id="an-km" v-model="estado.mileage" type="text" inputmode="numeric" :class="ui.input" placeholder="0 = zero km">
          </div>
          <div class="sm:col-span-2">
            <label for="an-comb" :class="ui.rotulo">Combustível</label>
            <select id="an-comb" v-model="estado.fuel" :class="ui.input">
              <option value="">Não informado</option>
              <option v-for="(r, v) in COMBUSTIVEIS" :key="v" :value="v">{{ r }}</option>
            </select>
          </div>
          <div class="sm:col-span-2">
            <label for="an-cambio" :class="ui.rotulo">Câmbio</label>
            <select id="an-cambio" v-model="estado.transmission" :class="ui.input">
              <option value="">Não informado</option>
              <option v-for="(r, v) in CAMBIOS" :key="v" :value="v">{{ r }}</option>
            </select>
          </div>
          <div>
            <label for="an-cor" :class="ui.rotulo">Cor</label>
            <input id="an-cor" v-model="estado.color" type="text" maxlength="40" :class="ui.input">
          </div>
          <div>
            <label for="an-portas" :class="ui.rotulo">Portas</label>
            <select id="an-portas" v-model="estado.doors" :class="ui.input">
              <option value="">—</option>
              <option v-for="n in [0, 2, 3, 4, 5, 6]" :key="n" :value="String(n)">{{ n }}</option>
            </select>
          </div>
        </template>

        <template v-else>
          <div class="sm:col-span-4">
            <label for="an-nome" :class="ui.rotulo">Nome</label>
            <input id="an-nome" v-model="estado.title" type="text" maxlength="160" :class="ui.input" :placeholder="ehServico ? 'Ex.: Corte de cabelo masculino' : 'Ex.: Vara de pesca telescópica 3,6 m'">
          </div>
          <div class="sm:col-span-2">
            <label for="an-secao" :class="ui.rotulo">Seção na loja <span class="text-slate-400">(opcional)</span></label>
            <input id="an-secao" v-model="estado.category" type="text" maxlength="60" :class="ui.input" placeholder="Ex.: Pesca">
          </div>
          <template v-if="ehProduto">
            <div class="sm:col-span-3">
              <label for="an-sabor" :class="ui.rotulo">Sabor ou variação <span class="text-slate-400">(opcional)</span></label>
              <input id="an-sabor" v-model="estado.flavor" type="text" maxlength="80" :class="ui.input">
            </div>
            <div class="sm:col-span-3">
              <label for="an-tamanho" :class="ui.rotulo">Tamanho <span class="text-slate-400">(opcional)</span></label>
              <input id="an-tamanho" v-model="estado.size" type="text" maxlength="40" :class="ui.input">
            </div>
          </template>
          <div v-if="ehServico" class="sm:col-span-2">
            <label for="an-duracao" :class="ui.rotulo">Duração em minutos <span class="text-slate-400">(opcional)</span></label>
            <input id="an-duracao" v-model="estado.duracao" type="text" inputmode="numeric" maxlength="3" :class="ui.input" placeholder="Ex.: 45">
          </div>
        </template>
      </div>

      <!-- Preço -->
      <div class="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
        <div v-if="ehServico" class="sm:col-span-4">
          <p :class="ui.rotulo">Tipo de preço</p>
          <div class="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-white/5">
            <button
              v-for="o in [{ v: 'fixed', r: 'Valor fixo' }, { v: 'from', r: 'A partir de' }, { v: 'on_request', r: 'Sob consulta' }]"
              :key="o.v"
              type="button"
              class="h-8 rounded-md text-sm transition-colors"
              :class="estado.price_type === o.v ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
              @click="estado.price_type = o.v as Estado['price_type']"
            >{{ o.r }}</button>
          </div>
        </div>
        <div v-if="pedePreco" class="sm:col-span-2">
          <label for="an-preco" :class="ui.rotulo">{{ ehServico && estado.price_type === 'from' ? 'A partir de (R$)' : 'Valor (R$)' }}</label>
          <input id="an-preco" v-model="estado.preco" type="text" inputmode="decimal" :class="ui.input" placeholder="0,00" @blur="formatarPreco">
        </div>
        <label v-if="ehVeiculo" class="sm:col-span-4 flex items-center gap-2 h-10 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" class="size-4 accent-purple-600" :checked="estado.price_type === 'on_request'" @change="estado.price_type = ($event.target as HTMLInputElement).checked ? 'on_request' : 'fixed'">
          Sob consulta (o anúncio mostra "Sob consulta" no lugar do valor)
        </label>
      </div>

      <div>
        <label for="an-descricao" :class="ui.rotulo">Descrição</label>
        <textarea id="an-descricao" v-model="estado.description" rows="4" maxlength="5000" :class="ui.textarea" />
      </div>

      <!-- Publicação -->
      <div class="flex flex-wrap gap-x-6 gap-y-2">
        <label class="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200" :class="{ 'opacity-60': moderado }">
          <input v-model="estado.is_published" type="checkbox" class="size-4 accent-purple-600" :disabled="!!moderado">
          Publicado no guia
          <span v-if="moderado" class="text-xs text-slate-500">(vale quando a moderação sair)</span>
        </label>
        <label class="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input v-model="estado.is_available" type="checkbox" class="size-4 accent-purple-600">
          {{ ehVeiculo ? 'Disponível (desmarcado = vendido)' : 'Disponível' }}
        </label>
      </div>

      <!-- Fotos -->
      <div class="pt-4 border-t border-slate-200 dark:border-slate-800">
        <div class="flex items-center justify-between gap-3 mb-2">
          <div>
            <p class="text-sm font-medium text-slate-900 dark:text-white">Fotos</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              <template v-if="atual">{{ fotos.length }} de {{ maxFotos }} · a primeira é a capa</template>
              <template v-else>Crie o anúncio para enviar as fotos.</template>
            </p>
          </div>
          <button v-if="atual" type="button" :class="ui.botao" :disabled="!podeMaisFotos || ocupado" @click="entrada?.click()">
            <i class="fa-solid text-xs" :class="enviando ? 'fa-circle-notch animate-spin' : 'fa-image'" aria-hidden="true" />
            <template v-if="enviando">Enviando {{ enviando.feitas + 1 }} de {{ enviando.total }}<template v-if="enviando.pct"> ({{ enviando.pct }}%)</template></template>
            <template v-else>Enviar fotos</template>
          </button>
          <input ref="entrada" type="file" accept="image/jpeg,image/png,image/webp" multiple class="hidden" @change="escolherFotos">
        </div>
        <div v-if="atual && fotos.length" class="grid grid-cols-3 sm:grid-cols-5 gap-2">
          <div v-for="(f, i) in fotos" :key="f.id" class="group relative aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-slate-800">
            <img v-if="f.url" :src="f.url" alt="" class="size-full object-cover" loading="lazy">
            <span v-if="i === 0" class="absolute left-1 top-1 px-1.5 py-0.5 rounded bg-purple-600 text-white text-[10px]">Capa</span>
            <div class="absolute inset-x-0 bottom-0 flex justify-end gap-1 p-1 bg-gradient-to-t from-black/60 to-transparent">
              <template v-if="removendoFoto === f.id">
                <button type="button" class="h-7 px-2 rounded bg-red-600 text-white text-[11px]" :disabled="!!mexendoFoto" @click="mexerNaFoto(f, 'remover')">
                  <i v-if="mexendoFoto === f.id" class="fa-solid fa-circle-notch animate-spin text-[10px]" aria-hidden="true" />Remover
                </button>
                <button type="button" class="h-7 px-2 rounded bg-white/90 text-slate-700 text-[11px]" @click="removendoFoto = null">Não</button>
              </template>
              <template v-else>
                <button v-if="i > 0" type="button" class="size-7 rounded bg-white/90 text-slate-700 text-[11px]" title="Usar como capa" aria-label="Usar como capa" :disabled="!!mexendoFoto" @click="mexerNaFoto(f, 'capa')">
                  <i class="fa-solid text-[10px]" :class="mexendoFoto === f.id ? 'fa-circle-notch animate-spin' : 'fa-star'" aria-hidden="true" />
                </button>
                <button type="button" class="size-7 rounded bg-white/90 text-red-600 text-[11px]" title="Remover foto" aria-label="Remover foto" :disabled="!!mexendoFoto" @click="removendoFoto = f.id">
                  <i class="fa-solid fa-trash text-[10px]" aria-hidden="true" />
                </button>
              </template>
            </div>
          </div>
        </div>
      </div>

      <p v-if="erro" class="text-sm text-red-600 dark:text-red-400" role="alert">{{ erro }}</p>
    </div>

    <template #footer>
      <button type="button" :class="ui.botao" :disabled="ocupado" @click="emit('close')">{{ atual ? 'Fechar' : 'Cancelar' }}</button>
      <button type="button" :class="ui.botaoPrimario" :disabled="ocupado" @click="salvar">
        <i v-if="salvando" class="fa-solid fa-circle-notch animate-spin text-xs" aria-hidden="true" />
        {{ atual ? 'Salvar' : 'Criar anúncio' }}
      </button>
    </template>
  </GuiaModal>
</template>
