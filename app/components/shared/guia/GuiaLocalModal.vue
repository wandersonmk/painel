<script setup lang="ts">
/**
 * Novo local público ou editar local (guia.public_places), em abas:
 * Dados, Endereço, Funcionamento, Contato, Fotos e Publicação.
 * As datas do evento são de Brasília. As fotos ficam na pasta do local no R2
 * (guia/site/locais/<id>/), por isso entram depois que o local é criado.
 * A primeira foto é a capa. Tirar uma foto não apaga o arquivo do armazenamento.
 */
const props = defineProps<{
  show: boolean
  /** Local editado; null = novo */
  local: LocalGuia | null
  /** Cidade e UF sugeridas no local novo (as mais usadas na lista) */
  cidadePadrao?: { city: string; state: string } | null
}>()
const emit = defineEmits<{ close: []; salvo: [local: LocalGuia] }>()

const toast = useToast()
const ui = guiaUi

type Aba = 'dados' | 'endereco' | 'funcionamento' | 'contato' | 'fotos' | 'publicacao'
const ABAS: Array<{ id: Aba; rotulo: string; icone: string }> = [
  { id: 'dados', rotulo: 'Dados', icone: 'fa-circle-info' },
  { id: 'endereco', rotulo: 'Endereço', icone: 'fa-location-dot' },
  { id: 'funcionamento', rotulo: 'Funcionamento', icone: 'fa-clock' },
  { id: 'contato', rotulo: 'Contato', icone: 'fa-phone' },
  { id: 'fotos', rotulo: 'Fotos', icone: 'fa-images' },
  { id: 'publicacao', rotulo: 'Publicação', icone: 'fa-eye' },
]
const aba = ref<Aba>('dados')
const atual = ref<LocalGuia | null>(null)

const HORARIOS = ['Aberto 24 horas', 'Todos os dias, das 6h às 22h', 'Terça a domingo, das 9h às 17h']
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']

// ───────── Formulário ─────────

interface FormLocal {
  name: string
  kind: string
  description: string
  zip: string
  address: string
  district: string
  city: string
  state: string
  coords: string
  hours: string
  is_free: boolean
  price_info: string
  tem_datas: boolean
  inicio_data: string
  inicio_hora: string
  fim_data: string
  fim_hora: string
  website: string
  instagram: string
  phone: string
  is_published: boolean
  sort: number | string
  /** "O que tem lá": uma atração por linha */
  attractions: string
  source_name: string
  source_url: string
}

const soDigitos = (v: string) => String(v ?? '').replace(/\D/g, '')

function mascaraCep(v: string): string {
  const d = soDigitos(v).slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

function mascaraTelefone(v: string): string {
  let d = soDigitos(v)
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

/** "-23.2003, -47.2869" -> { lat, lon }; vazio = null; inválido = undefined */
function lerCoordenadas(v: string): { lat: number; lon: number } | null | undefined {
  let s = v.trim()
  if (!s) return null
  // Sem ponto, a vírgula entre números é a casa decimal ("-23,2003 -47,2869")
  if (!s.includes('.')) s = s.replace(/(\d),(\d)/g, '$1.$2')
  const NUM = /-?\d+(?:\.\d+)?/g
  const nums = s.match(NUM)
  if (!nums || nums.length !== 2 || s.replace(NUM, '').replace(/[\s,;]/g, '') !== '') return undefined
  const lat = Number(nums[0])
  const lon = Number(nums[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined
  return { lat, lon }
}

function formDe(l: LocalGuia | null): FormLocal {
  const ini = partesBrasilia(l?.starts_at)
  const fim = partesBrasilia(l?.ends_at)
  return {
    name: l?.name ?? '',
    kind: l?.kind ?? 'outro',
    description: l?.description ?? '',
    zip: mascaraCep(l?.zip ?? ''),
    address: l?.address ?? '',
    district: l?.district ?? '',
    city: l ? l.city : props.cidadePadrao?.city ?? '',
    state: l ? l.state : props.cidadePadrao?.state ?? 'SP',
    coords: l?.latitude != null && l?.longitude != null ? `${l.latitude}, ${l.longitude}` : '',
    hours: l?.hours ?? '',
    is_free: l?.is_free ?? true,
    price_info: l?.price_info ?? '',
    tem_datas: !!(l?.starts_at || l?.ends_at),
    inicio_data: ini.data,
    inicio_hora: ini.hora,
    fim_data: fim.data,
    fim_hora: fim.hora,
    website: l?.website ?? '',
    instagram: l?.instagram ? `@${l.instagram}` : '',
    phone: mascaraTelefone(l?.phone ?? ''),
    is_published: l?.is_published ?? false,
    sort: l?.sort ?? 0,
    attractions: (l?.attractions ?? []).join('\n'),
    source_name: l?.source_name ?? '',
    source_url: l?.source_url ?? '',
  }
}

/** O que vai para o banco (mesmo formato das colunas) */
function payloadDe(f: FormLocal): Record<string, unknown> {
  const c = lerCoordenadas(f.coords)
  const fimData = f.fim_data || (f.fim_hora ? f.inicio_data : '')
  return {
    name: f.name.trim(),
    kind: f.kind,
    description: f.description.trim(),
    zip: soDigitos(f.zip),
    address: f.address.trim(),
    district: f.district.trim(),
    city: f.city.trim(),
    state: f.state.trim().toUpperCase(),
    latitude: c ? c.lat : null,
    longitude: c ? c.lon : null,
    hours: f.hours.trim(),
    is_free: f.is_free,
    price_info: f.price_info.trim(),
    starts_at: f.tem_datas ? isoDeBrasilia(f.inicio_data, f.inicio_hora) : null,
    ends_at: f.tem_datas && fimData ? isoDeBrasilia(fimData, f.fim_hora, true) : null,
    website: f.website.trim(),
    instagram: f.instagram.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, ''),
    phone: (() => { const d = soDigitos(f.phone); return d.length > 11 && d.startsWith('55') ? d.slice(2) : d })(),
    is_published: f.is_published,
    sort: f.sort === '' ? 0 : Number(f.sort),
    attractions: f.attractions.split('\n').map(a => a.trim()).filter(Boolean),
    source_name: f.source_name.trim(),
    source_url: f.source_url.trim(),
  }
}

const form = reactive<FormLocal>(formDe(null))
const base = ref<Record<string, unknown>>(payloadDe(formDe(null)))
const tentou = ref(false)
const salvando = ref(false)
const pedindoFechar = ref(false)

function aplicar(l: LocalGuia | null) {
  Object.assign(form, formDe(l))
  base.value = payloadDe(formDe(l))
  tentou.value = false
}

watch(() => props.show, (aberto) => {
  if (!aberto) return
  atual.value = props.local
  aplicar(props.local)
  aba.value = 'dados'
  pedindoFechar.value = false
  tirando.value = null
})

const payload = computed(() => payloadDe(form))
const alterados = computed(() => Object.keys(payload.value).filter(k => JSON.stringify(payload.value[k]) !== JSON.stringify(base.value[k])))
const sujo = computed(() => !atual.value || alterados.value.length > 0)

// ───────── Validação ─────────

type Erros = Partial<Record<'name' | 'description' | 'attractions' | 'source_name' | 'source_url' | 'zip' | 'address' | 'district' | 'city' | 'state' | 'coords' | 'hours' | 'price_info' | 'inicio' | 'fim' | 'website' | 'instagram' | 'phone' | 'sort', string>>
const ABA_DO_CAMPO: Record<keyof Erros, Aba> = {
  name: 'dados', description: 'dados', attractions: 'dados',
  zip: 'endereco', address: 'endereco', district: 'endereco', city: 'endereco', state: 'endereco', coords: 'endereco',
  hours: 'funcionamento', price_info: 'funcionamento', inicio: 'funcionamento', fim: 'funcionamento',
  website: 'contato', instagram: 'contato', phone: 'contato', source_name: 'contato', source_url: 'contato',
  sort: 'publicacao',
}

const erros = computed<Erros>(() => {
  const e: Erros = {}
  const p = payload.value
  const nome = String(p.name)
  if (nome.length < 2) e.name = 'Informe o nome (pelo menos 2 letras).'
  else if (nome.length > 120) e.name = 'Até 120 caracteres.'
  if (String(p.description).length > 4000) e.description = 'Até 4000 caracteres.'
  const atracoes = p.attractions as string[]
  if (atracoes.length > 12) e.attractions = 'Até 12 atrações (uma por linha).'
  else if (atracoes.some(a => a.length > 200)) e.attractions = 'Cada atração: até 200 caracteres.'
  else if (atracoes.join('').length > 1200) e.attractions = 'Texto longo demais (até 1200 letras no total).'
  if (String(p.source_name).length > 120) e.source_name = 'Até 120 caracteres.'
  const fonte = String(p.source_url)
  if (fonte && (fonte.length > 500 || !/^https:\/\/\S+$/i.test(fonte))) e.source_url = 'Use o endereço completo, com https://'
  const cep = String(p.zip)
  if (cep && cep.length !== 8) e.zip = 'O CEP tem 8 números.'
  if (String(p.address).length > 200) e.address = 'Até 200 caracteres.'
  if (String(p.district).length > 80) e.district = 'Até 80 caracteres.'
  const cidade = String(p.city)
  if (cidade.length < 2) e.city = 'Informe a cidade.'
  else if (cidade.length > 80) e.city = 'Até 80 caracteres.'
  if (!/^[A-Z]{2}$/.test(String(p.state))) e.state = 'Escolha a UF.'
  if (lerCoordenadas(form.coords) === undefined) e.coords = 'Use o formato -23.2003, -47.2869 (latitude, longitude).'
  if (String(p.hours).length > 200) e.hours = 'Até 200 caracteres.'
  if (String(p.price_info).length > 120) e.price_info = 'Até 120 caracteres.'
  if (form.tem_datas) {
    if (!p.starts_at) e.inicio = 'Informe a data de início.'
    else if (p.ends_at && Date.parse(String(p.ends_at)) < Date.parse(String(p.starts_at))) e.fim = 'O fim deve ser depois do início.'
  }
  const site = String(p.website)
  if (site.length > 300) e.website = 'Até 300 caracteres.'
  else if (site && !/^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(site)) e.website = 'Endereço inválido. Ex.: www.salto.sp.gov.br'
  const ig = String(p.instagram)
  if (ig && !/^[\w.]{1,30}$/.test(ig)) e.instagram = 'Perfil inválido. Ex.: @perfil'
  const tel = String(p.phone)
  if (tel && tel.length !== 10 && tel.length !== 11) e.phone = 'Informe o DDD e o número.'
  const ordem = Number(p.sort)
  if (!Number.isInteger(ordem) || ordem < 0 || ordem > 9999) e.sort = 'Número inteiro de 0 a 9999.'
  return e
})
const errosPorAba = computed(() => {
  const m: Partial<Record<Aba, number>> = {}
  if (!tentou.value) return m
  for (const k of Object.keys(erros.value) as Array<keyof Erros>) m[ABA_DO_CAMPO[k]] = (m[ABA_DO_CAMPO[k]] ?? 0) + 1
  return m
})
const erro = (k: keyof Erros) => (tentou.value ? erros.value[k] : undefined)

// ───────── Salvar ─────────

async function salvar() {
  tentou.value = true
  const chaves = Object.keys(erros.value) as Array<keyof Erros>
  if (chaves.length) {
    aba.value = ABA_DO_CAMPO[chaves[0]!]
    toast.warning('Confira os campos marcados.')
    return
  }
  if (salvando.value) return
  const novo = !atual.value
  if (!novo && !alterados.value.length) {
    emit('close')
    return
  }
  salvando.value = true
  try {
    const body: Record<string, unknown> = novo
      ? { ...payload.value }
      : { id: atual.value!.id, ...Object.fromEntries(alterados.value.map(k => [k, payload.value[k]])) }
    const r = await guiaApi<{ local: LocalGuia }>('/api/admin/guia/locais/salvar', { method: 'POST', body })
    atual.value = r.local
    aplicar(r.local)
    emit('salvo', r.local)
    if (novo) {
      toast.success('Local criado. Agora você pode enviar as fotos.')
      aba.value = 'fotos'
    } else {
      toast.success('Local salvo')
      emit('close')
    }
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o local.'))
  } finally {
    salvando.value = false
  }
}

const ocupado = computed(() => salvando.value || !!enviando.value || salvandoFotos.value)

function pedirFechar() {
  if (ocupado.value) return
  if (atual.value ? alterados.value.length : JSON.stringify(payload.value) !== JSON.stringify(payloadDe(formDe(null)))) {
    pedindoFechar.value = true
    return
  }
  emit('close')
}

// ───────── Endereço: ponto no mapa ─────────

const ponto = computed(() => lerCoordenadas(form.coords) || null)
const linkMapa = computed(() => (ponto.value ? `https://www.google.com/maps?q=${ponto.value.lat},${ponto.value.lon}` : ''))
const localizando = ref(false)
function usarLocalizacaoAtual() {
  if (!import.meta.client || !('geolocation' in navigator)) {
    toast.warning('Este navegador não informa a localização.')
    return
  }
  localizando.value = true
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      localizando.value = false
      form.coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`
      toast.success(`Localização atual usada (precisão de cerca de ${Math.round(pos.coords.accuracy)} m). Confira no mapa.`)
    },
    (err) => {
      localizando.value = false
      toast.warning(err.code === err.PERMISSION_DENIED ? 'Permita o acesso à localização no navegador e tente de novo.' : 'Localização não obtida. Cole as coordenadas do Google Maps.')
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  )
}

// ───────── Fotos ─────────

const fotos = computed(() => atual.value?.fotos ?? [])
const enviando = ref<{ n: number; total: number; pct: number } | null>(null)
const salvandoFotos = ref(false)
const tirando = ref<string | null>(null)
const inputFotos = ref<HTMLInputElement | null>(null)

async function escolherFotos(ev: Event) {
  const el = ev.target as HTMLInputElement
  const arquivos = Array.from(el.files ?? [])
  el.value = ''
  if (!arquivos.length || !atual.value) return
  const espaco = MAX_FOTOS_LOCAL_GUIA - fotos.value.length
  if (espaco <= 0) {
    toast.warning(`O local já tem ${MAX_FOTOS_LOCAL_GUIA} fotos. Tire uma para enviar outra.`)
    return
  }
  if (arquivos.length > espaco) toast.warning(`Cabem mais ${espaco} foto(s). As outras ficaram de fora.`)
  const lista = arquivos.slice(0, espaco)
  let ok = 0
  for (let i = 0; i < lista.length; i++) {
    const arq = lista[i]!
    enviando.value = { n: i + 1, total: lista.length, pct: 0 }
    try {
      const img = await prepararImagemGuia(arq, 1920)
      const r = await enviarImagemGuia('local', img, {
        localId: atual.value!.id,
        aoProgredir: p => { if (enviando.value) enviando.value.pct = p },
      })
      if (r.local) {
        atual.value = r.local
        emit('salvo', r.local)
      }
      ok++
    } catch (e) {
      toast.error(`${arq.name}: ${mensagemGuia(e, 'não foi possível enviar.')}`)
      if (e instanceof ErroGuia && e.configuracao) break
    }
  }
  enviando.value = null
  if (ok) toast.success(ok === 1 ? 'Foto enviada' : `${ok} fotos enviadas`)
}

async function gravarFotos(keys: string[], aviso: string) {
  if (!atual.value) return
  salvandoFotos.value = true
  try {
    const r = await guiaApi<{ local: LocalGuia }>('/api/admin/guia/locais/fotos', { method: 'POST', body: { id: atual.value.id, photo_keys: keys } })
    atual.value = r.local
    emit('salvo', r.local)
    toast.success(aviso)
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar as fotos.'))
  } finally {
    salvandoFotos.value = false
    tirando.value = null
  }
}

function moverFoto(i: number, delta: -1 | 1) {
  const keys = fotos.value.map(f => f.key)
  const j = i + delta
  if (j < 0 || j >= keys.length) return
  ;[keys[i], keys[j]] = [keys[j]!, keys[i]!]
  gravarFotos(keys, j === 0 || i === 0 ? 'Capa trocada' : 'Ordem das fotos salva')
}
function tornarCapa(i: number) {
  const keys = fotos.value.map(f => f.key)
  const [k] = keys.splice(i, 1)
  gravarFotos([k!, ...keys], 'Capa trocada')
}
function tirarFoto(key: string) {
  gravarFotos(fotos.value.map(f => f.key).filter(k => k !== key), 'Foto tirada do local')
}

// ───────── Publicação ─────────

const situacaoEvento = computed(() => situacaoEventoGuia({ starts_at: payload.value.starts_at as string | null, ends_at: payload.value.ends_at as string | null }))
const titulo = computed(() => (atual.value ? 'Editar local' : 'Novo local'))
</script>

<template>
  <GuiaModal
    :show="show"
    :title="titulo"
    :subtitle="atual ? atual.name : 'Parque, praça, evento, ponto turístico...'"
    max-width="max-w-3xl"
    :travado="ocupado"
    @close="pedirFechar"
  >
    <!-- Abas -->
    <div class="-mt-2 mb-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
      <nav class="flex gap-1 min-w-max" role="tablist">
        <button
          v-for="(a, i) in ABAS"
          :key="a.id"
          type="button"
          role="tab"
          :aria-selected="aba === a.id"
          class="relative inline-flex items-center gap-2 px-3 py-2.5 text-sm font-normal border-b-2 -mb-px transition-colors"
          :class="aba === a.id
            ? 'border-purple-600 text-purple-700 dark:text-purple-300'
            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
          @click="aba = a.id"
        >
          <span class="flex size-5 items-center justify-center rounded-full text-[10px] tabular-nums" :class="aba === a.id ? 'bg-purple-600 text-white' : 'bg-slate-100 dark:bg-white/10'">{{ i + 1 }}</span>
          {{ a.rotulo }}
          <span v-if="errosPorAba[a.id]" class="size-1.5 rounded-full bg-red-500" :title="`${errosPorAba[a.id]} campo(s) para conferir`" />
          <span v-else-if="a.id === 'fotos' && atual" class="text-[11px] text-slate-400 tabular-nums">{{ fotos.length }}</span>
        </button>
      </nav>
    </div>

    <form id="guia-local-form" @submit.prevent="salvar">
      <!-- Dados -->
      <div v-show="aba === 'dados'" class="space-y-4">
        <div>
          <label :class="ui.rotulo" for="gl-nome">Nome do local</label>
          <input id="gl-nome" v-model="form.name" :class="ui.input" maxlength="120" placeholder="Ex.: Parque Rocha Moutonnée">
          <p v-if="erro('name')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('name') }}</p>
        </div>
        <div>
          <p :class="ui.rotulo">Tipo</p>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              v-for="k in ORDEM_TIPOS_LOCAL"
              :key="k"
              type="button"
              class="h-9 rounded-md text-sm font-normal border transition-colors flex items-center gap-2 px-3"
              :class="form.kind === k
                ? 'bg-purple-50 dark:bg-purple-500/10 border-purple-400 text-purple-700 dark:text-purple-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-purple-300'"
              :aria-pressed="form.kind === k"
              @click="form.kind = k"
            >
              <i class="fa-solid text-xs w-4 text-center" :class="TIPOS_LOCAL_GUIA[k]!.icone" aria-hidden="true" />
              <span class="truncate">{{ TIPOS_LOCAL_GUIA[k]!.rotulo }}</span>
            </button>
          </div>
        </div>
        <div>
          <label :class="ui.rotulo" for="gl-desc">Descrição <span class="text-slate-400">({{ form.description.length }}/4000)</span></label>
          <textarea id="gl-desc" v-model="form.description" :class="ui.textarea" rows="6" maxlength="4000" placeholder="O que é, o que tem para fazer, estrutura (estacionamento, banheiro, acessibilidade)." />
          <p v-if="erro('description')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('description') }}</p>
        </div>
        <div>
          <label :class="ui.rotulo" for="gl-atracoes">O que tem lá <span class="text-slate-400">(uma por linha, até 12)</span></label>
          <textarea id="gl-atracoes" v-model="form.attractions" :class="ui.textarea" rows="5" placeholder="Trilha com mirante&#10;Playground&#10;Quiosques com churrasqueira" />
          <p v-if="erro('attractions')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('attractions') }}</p>
          <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">Só o que a fonte confirma. Aparece em "O que tem lá" na página do local.</p>
        </div>
      </div>

      <!-- Endereço -->
      <div v-show="aba === 'endereco'" class="space-y-4">
        <div class="grid grid-cols-6 gap-3">
          <div class="col-span-6 sm:col-span-2">
            <label :class="ui.rotulo" for="gl-cep">CEP</label>
            <input id="gl-cep" :value="form.zip" :class="ui.input" inputmode="numeric" placeholder="00000-000" @input="form.zip = mascaraCep(($event.target as HTMLInputElement).value)">
            <p v-if="erro('zip')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('zip') }}</p>
          </div>
          <div class="col-span-6 sm:col-span-4">
            <label :class="ui.rotulo" for="gl-end">Rua e número</label>
            <input id="gl-end" v-model="form.address" :class="ui.input" maxlength="200" placeholder="Ex.: Av. Dom Pedro II, 1200">
            <p v-if="erro('address')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('address') }}</p>
          </div>
          <div class="col-span-6 sm:col-span-2">
            <label :class="ui.rotulo" for="gl-bairro">Bairro</label>
            <input id="gl-bairro" v-model="form.district" :class="ui.input" maxlength="80">
            <p v-if="erro('district')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('district') }}</p>
          </div>
          <div class="col-span-4 sm:col-span-3">
            <label :class="ui.rotulo" for="gl-cidade">Cidade</label>
            <input id="gl-cidade" v-model="form.city" :class="ui.input" maxlength="80">
            <p v-if="erro('city')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('city') }}</p>
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label :class="ui.rotulo" for="gl-uf">UF</label>
            <select id="gl-uf" v-model="form.state" :class="ui.input">
              <option v-for="uf in UFS" :key="uf" :value="uf">{{ uf }}</option>
            </select>
            <p v-if="erro('state')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('state') }}</p>
          </div>
        </div>

        <div class="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-2">
          <label :class="ui.rotulo" for="gl-coords">Ponto no mapa (opcional)</label>
          <input id="gl-coords" v-model="form.coords" :class="[ui.input, 'tabular-nums']" inputmode="decimal" placeholder="-23.2003, -47.2869">
          <p v-if="erro('coords')" class="text-xs text-red-600 dark:text-red-400">{{ erro('coords') }}</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">Latitude e longitude. No Google Maps, clique com o botão direito no local (ou segure o dedo) e copie os números.</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" :class="[ui.botao, 'h-8 text-xs']" :disabled="localizando" @click="usarLocalizacaoAtual">
              <i class="fa-solid text-[11px]" :class="localizando ? 'fa-circle-notch animate-spin' : 'fa-location-crosshairs'" aria-hidden="true" />Usar a localização atual
            </button>
            <a v-if="linkMapa" :href="linkMapa" target="_blank" rel="noopener" :class="[ui.botao, 'h-8 text-xs']">
              <i class="fa-solid fa-arrow-up-right-from-square text-[11px]" aria-hidden="true" />Conferir no Google Maps
            </a>
            <button v-if="form.coords" type="button" :class="[ui.botao, 'h-8 text-xs']" @click="form.coords = ''">
              <i class="fa-solid fa-xmark text-[11px]" aria-hidden="true" />Tirar o ponto
            </button>
          </div>
        </div>
      </div>

      <!-- Funcionamento -->
      <div v-show="aba === 'funcionamento'" class="space-y-4">
        <div>
          <label :class="ui.rotulo" for="gl-horario">Horário</label>
          <input id="gl-horario" v-model="form.hours" :class="ui.input" maxlength="200" placeholder="Ex.: Todos os dias, das 6h às 22h">
          <p v-if="erro('hours')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('hours') }}</p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              v-for="h in HORARIOS"
              :key="h"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs font-normal border transition-colors"
              :class="form.hours === h ? 'bg-purple-50 dark:bg-purple-500/10 border-purple-400 text-purple-700 dark:text-purple-300' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-purple-300'"
              @click="form.hours = h"
            >
              {{ h }}
            </button>
          </div>
        </div>

        <div class="flex items-start gap-3">
          <button
            type="button"
            role="switch"
            :aria-checked="form.is_free"
            class="relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
            :class="form.is_free ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
            aria-label="Entrada gratuita"
            @click="form.is_free = !form.is_free"
          >
            <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="form.is_free ? 'translate-x-[18px]' : 'translate-x-0.5'" />
          </button>
          <div>
            <p class="text-sm text-slate-800 dark:text-slate-100">Entrada gratuita</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">{{ form.is_free ? 'Aparece como gratuito no guia.' : 'Informe o preço abaixo.' }}</p>
          </div>
        </div>
        <div>
          <label :class="ui.rotulo" for="gl-preco">{{ form.is_free ? 'Observação (opcional)' : 'Preço da entrada' }} <span class="text-slate-400">({{ form.price_info.length }}/120)</span></label>
          <input id="gl-preco" v-model="form.price_info" :class="ui.input" maxlength="120" :placeholder="form.is_free ? 'Ex.: Estacionamento pago' : 'Ex.: R$ 20 inteira, R$ 10 meia'">
          <p v-if="erro('price_info')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('price_info') }}</p>
        </div>

        <div class="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-3">
          <label class="flex items-start gap-2.5 cursor-pointer">
            <input v-model="form.tem_datas" type="checkbox" class="mt-0.5 size-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500">
            <span>
              <span class="block text-sm text-slate-800 dark:text-slate-100">Tem data marcada</span>
              <span class="block text-xs text-slate-500 dark:text-slate-400">Feira, festa, exposição temporária... Sai do guia sozinho quando termina. Horário de Brasília.</span>
            </span>
          </label>
          <div v-if="form.tem_datas" class="grid grid-cols-2 gap-3">
            <div>
              <label :class="ui.rotulo" for="gl-ini">Início</label>
              <input id="gl-ini" v-model="form.inicio_data" type="date" :class="ui.input">
            </div>
            <div>
              <label :class="ui.rotulo" for="gl-ini-h">Hora (opcional)</label>
              <input id="gl-ini-h" v-model="form.inicio_hora" type="time" :class="ui.input">
            </div>
            <p v-if="erro('inicio')" class="col-span-2 -mt-2 text-xs text-red-600 dark:text-red-400">{{ erro('inicio') }}</p>
            <div>
              <label :class="ui.rotulo" for="gl-fim">Fim (opcional)</label>
              <input id="gl-fim" v-model="form.fim_data" type="date" :class="ui.input" :min="form.inicio_data || undefined">
            </div>
            <div>
              <label :class="ui.rotulo" for="gl-fim-h">Hora do fim</label>
              <input id="gl-fim-h" v-model="form.fim_hora" type="time" :class="ui.input">
            </div>
            <p v-if="erro('fim')" class="col-span-2 -mt-2 text-xs text-red-600 dark:text-red-400">{{ erro('fim') }}</p>
            <p class="col-span-2 text-xs text-slate-500 dark:text-slate-400">Sem fim informado, o evento vale até o fim do dia do início. Fim sem data usa o dia do início.</p>
          </div>
        </div>
      </div>

      <!-- Contato -->
      <div v-show="aba === 'contato'" class="space-y-4">
        <div>
          <label :class="ui.rotulo" for="gl-site">Site</label>
          <input id="gl-site" v-model="form.website" :class="ui.input" maxlength="300" inputmode="url" autocapitalize="off" placeholder="www.salto.sp.gov.br">
          <p v-if="erro('website')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('website') }}</p>
          <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">Página oficial (prefeitura, turismo, evento).</p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label :class="ui.rotulo" for="gl-ig">Instagram</label>
            <input id="gl-ig" v-model="form.instagram" :class="ui.input" maxlength="80" autocapitalize="off" placeholder="@perfil">
            <p v-if="erro('instagram')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('instagram') }}</p>
          </div>
          <div>
            <label :class="ui.rotulo" for="gl-tel">Telefone</label>
            <input id="gl-tel" :value="form.phone" :class="ui.input" inputmode="tel" placeholder="(11) 4029-0000" @input="form.phone = mascaraTelefone(($event.target as HTMLInputElement).value)">
            <p v-if="erro('phone')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('phone') }}</p>
          </div>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label :class="ui.rotulo" for="gl-fonte">Fonte das informações</label>
            <input id="gl-fonte" v-model="form.source_name" :class="ui.input" maxlength="120" placeholder="Ex.: Prefeitura de Salto – Turismo">
            <p v-if="erro('source_name')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('source_name') }}</p>
          </div>
          <div>
            <label :class="ui.rotulo" for="gl-fonte-url">Link da fonte</label>
            <input id="gl-fonte-url" v-model="form.source_url" :class="ui.input" maxlength="500" inputmode="url" autocapitalize="off" placeholder="https://">
            <p v-if="erro('source_url')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('source_url') }}</p>
          </div>
          <p class="sm:col-span-2 -mt-1 text-xs text-slate-500 dark:text-slate-400">Aparece discreta na página do local ("Informações: …"). Ajuda o visitante a conferir horários.</p>
        </div>
      </div>

      <!-- Fotos -->
      <div v-show="aba === 'fotos'" class="space-y-3">
        <div v-if="!atual" class="rounded-md border border-dashed border-slate-300 dark:border-slate-700 px-4 py-10 text-center">
          <i class="fa-solid fa-images text-2xl text-slate-300 dark:text-slate-700 mb-2 block" aria-hidden="true" />
          <p class="text-sm text-slate-700 dark:text-slate-200">Salve o local primeiro</p>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">As fotos ficam na pasta do local e entram depois que ele é criado.</p>
          <button type="submit" form="guia-local-form" :class="[ui.botaoPrimario, 'mt-4']" :disabled="salvando">
            <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-check'" aria-hidden="true" />Criar local e enviar fotos
          </button>
        </div>
        <template v-else>
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-sm text-slate-600 dark:text-slate-300">
              <span class="font-medium text-slate-900 dark:text-white">{{ fotos.length }} de {{ MAX_FOTOS_LOCAL_GUIA }}</span> fotos · a primeira é a capa.
            </p>
            <button
              type="button"
              :class="[ui.botaoPrimario, 'ml-auto']"
              :disabled="!!enviando || salvandoFotos || fotos.length >= MAX_FOTOS_LOCAL_GUIA"
              @click="inputFotos?.click()"
            >
              <i class="fa-solid text-xs" :class="enviando ? 'fa-circle-notch animate-spin' : 'fa-upload'" aria-hidden="true" />Enviar fotos
            </button>
            <input ref="inputFotos" type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" tabindex="-1" @change="escolherFotos">
          </div>

          <div v-if="enviando" class="flex items-center gap-3">
            <span class="text-xs text-slate-500 dark:text-slate-400 shrink-0">Foto {{ enviando.n }} de {{ enviando.total }}</span>
            <div class="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
              <div class="h-full bg-purple-600 transition-[width]" :style="{ width: `${enviando.pct}%` }" />
            </div>
            <span class="text-xs tabular-nums text-slate-500">{{ enviando.pct }}%</span>
          </div>

          <p v-if="!fotos.length && !enviando" class="rounded-md border border-dashed border-slate-300 dark:border-slate-700 px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhuma foto ainda. JPG, PNG ou WEBP; imagens grandes são reduzidas antes de enviar.
          </p>

          <ul v-else class="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <li v-for="(f, i) in fotos" :key="f.key" class="group relative overflow-hidden rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-white/5">
              <div class="aspect-[4/3]">
                <img v-if="f.url" :src="f.url" :alt="`Foto ${i + 1}`" class="size-full object-cover" loading="lazy">
                <div v-else class="size-full flex items-center justify-center text-xs text-slate-400">Sem endereço público</div>
              </div>
              <span v-if="i === 0" :class="[ui.selo, ui.seloRoxo, 'absolute left-1.5 top-1.5']"><i class="fa-solid fa-star text-[9px]" aria-hidden="true" />Capa</span>

              <div v-if="tirando === f.key" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-2 text-center">
                <p class="text-xs text-white">Tirar esta foto do local?</p>
                <div class="flex gap-1.5">
                  <button type="button" class="h-7 px-2.5 rounded-md text-xs bg-red-600 hover:bg-red-700 text-white disabled:opacity-60" :disabled="salvandoFotos" @click="tirarFoto(f.key)">Tirar</button>
                  <button type="button" class="h-7 px-2.5 rounded-md text-xs bg-white/90 hover:bg-white text-slate-800" :disabled="salvandoFotos" @click="tirando = null">Manter</button>
                </div>
              </div>

              <div v-else class="flex items-center justify-between gap-1 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-1 py-0.5">
                <div class="flex">
                  <button type="button" :class="[ui.icone, 'size-7']" :disabled="i === 0 || salvandoFotos || !!enviando" title="Mover para trás" aria-label="Mover para trás" @click="moverFoto(i, -1)">
                    <i class="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />
                  </button>
                  <button type="button" :class="[ui.icone, 'size-7']" :disabled="i === fotos.length - 1 || salvandoFotos || !!enviando" title="Mover para frente" aria-label="Mover para frente" @click="moverFoto(i, 1)">
                    <i class="fa-solid fa-arrow-right text-[11px]" aria-hidden="true" />
                  </button>
                  <button v-if="i > 0" type="button" :class="[ui.icone, 'size-7']" :disabled="salvandoFotos || !!enviando" title="Usar como capa" aria-label="Usar como capa" @click="tornarCapa(i)">
                    <i class="fa-regular fa-star text-[11px]" aria-hidden="true" />
                  </button>
                </div>
                <button type="button" :class="[ui.icone, 'size-7 hover:!text-red-600']" :disabled="salvandoFotos || !!enviando" title="Tirar foto" aria-label="Tirar foto" @click="tirando = f.key">
                  <i class="fa-solid fa-trash-can text-[11px]" aria-hidden="true" />
                </button>
              </div>
            </li>
          </ul>
          <p class="text-xs text-slate-500 dark:text-slate-400">As fotos são salvas na hora; não precisam do botão Salvar. Tirar uma foto não apaga o arquivo guardado.</p>
        </template>
      </div>

      <!-- Publicação -->
      <div v-show="aba === 'publicacao'" class="space-y-4">
        <div class="flex items-start gap-3">
          <button
            type="button"
            role="switch"
            :aria-checked="form.is_published"
            class="relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
            :class="form.is_published ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
            aria-label="Publicar no guia"
            @click="form.is_published = !form.is_published"
          >
            <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="form.is_published ? 'translate-x-[18px]' : 'translate-x-0.5'" />
          </button>
          <div>
            <p class="text-sm text-slate-800 dark:text-slate-100">Publicar no guia</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">{{ form.is_published ? 'Aparece em Locais públicos, na cidade escolhida.' : 'Fica como rascunho: não aparece no guia.' }}</p>
          </div>
        </div>
        <div v-if="form.is_published && situacaoEvento === 'encerrado'" class="rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          As datas deste evento já passaram: ele não aparece no guia, mesmo publicado.
        </div>
        <div class="sm:max-w-xs">
          <label :class="ui.rotulo" for="gl-ordem">Ordem</label>
          <input id="gl-ordem" v-model.number="form.sort" type="number" min="0" max="9999" step="1" :class="ui.input">
          <p v-if="erro('sort')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('sort') }}</p>
          <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">Menor número aparece primeiro. Com o mesmo número, vale a ordem alfabética.</p>
        </div>
      </div>
    </form>

    <template #footer>
      <template v-if="pedindoFechar">
        <p class="mr-auto text-xs text-amber-700 dark:text-amber-300">
          {{ atual ? 'As alterações não salvas serão perdidas. As fotos já enviadas continuam salvas.' : 'O local ainda não foi salvo e o que foi preenchido será perdido.' }}
        </p>
        <button type="button" :class="ui.botao" @click="pedindoFechar = false">Continuar editando</button>
        <button type="button" :class="ui.botaoAviso" @click="pedindoFechar = false; $emit('close')">Fechar sem salvar</button>
      </template>
      <template v-else>
        <p v-if="atual && alterados.length" class="mr-auto text-xs text-slate-500 dark:text-slate-400">Alterações não salvas</p>
        <button type="button" :class="ui.botao" :disabled="ocupado" @click="pedirFechar">{{ atual && !alterados.length ? 'Fechar' : 'Cancelar' }}</button>
        <button type="submit" form="guia-local-form" :class="ui.botaoPrimario" :disabled="ocupado || (!!atual && !alterados.length)">
          <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-check'" aria-hidden="true" />
          {{ atual ? 'Salvar alterações' : form.is_published ? 'Criar e publicar' : 'Criar rascunho' }}
        </button>
      </template>
    </template>
  </GuiaModal>
</template>
