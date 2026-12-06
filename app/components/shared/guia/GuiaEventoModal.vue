<script setup lang="ts">
/**
 * Novo evento oficial ou editar evento oficial (guia.public_events, organization_id nulo).
 * Datas no horário de Brasília. Sem término, o banco põe 23h59 do dia do início.
 * Num local público, o banco completa com o endereço do local o que ficar vazio.
 * O banner vai para guia/site/eventos/ no R2.
 */
const props = defineProps<{
  show: boolean
  /** Evento oficial editado; null = novo */
  evento: EventoGuia | null
  /** Locais públicos para escolher onde acontece */
  locais: LocalGuia[]
}>()
const emit = defineEmits<{ close: []; salvo: [evento: EventoGuia] }>()

const toast = useToast()
const ui = guiaUi

interface FormEvento {
  title: string
  description: string
  inicio_data: string
  inicio_hora: string
  tem_fim: boolean
  fim_data: string
  fim_hora: string
  place_id: string
  venue_name: string
  address: string
  district: string
  city: string
  link_url: string
  banner_key: string | null
  banner_url: string | null
  is_published: boolean
}

function formDe(e: EventoGuia | null): FormEvento {
  const ini = partesBrasilia(e?.starts_at)
  const fim = partesBrasilia(e?.ends_at)
  // 23:59 do mesmo dia = gravado sem término
  const semFim = !e || (fim.data === ini.data && !fim.hora)
  return {
    title: e?.title ?? '',
    description: e?.description ?? '',
    inicio_data: ini.data,
    inicio_hora: ini.hora,
    tem_fim: !semFim,
    fim_data: semFim ? '' : fim.data,
    fim_hora: semFim ? '' : fim.hora,
    place_id: e?.place_id ?? '',
    venue_name: e?.venue_name ?? '',
    address: e?.address ?? '',
    district: e?.district ?? '',
    city: e?.city ?? '',
    link_url: e?.link_url ?? '',
    banner_key: e?.banner_key ?? null,
    banner_url: e?.banner_url ?? null,
    is_published: e?.is_published ?? true,
  }
}

const form = reactive<FormEvento>(formDe(null))
const tentou = ref(false)
const salvando = ref(false)
const enviando = ref(false)
const progresso = ref(0)

watch(() => props.show, (aberto) => {
  if (!aberto) return
  Object.assign(form, formDe(props.evento))
  tentou.value = false
})

const locaisOrdenados = computed(() => [...props.locais]
  .filter(l => l.is_published)
  .sort((a, b) => a.city.localeCompare(b.city, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR')))
const localEscolhido = computed(() => props.locais.find(l => l.id === form.place_id) ?? null)

// Escolheu um local público: o endereço vem dele (dá para trocar o nome mostrado)
watch(() => form.place_id, (id, antes) => {
  if (!id || id === antes) return
  const l = props.locais.find(x => x.id === id)
  if (!l) return
  form.venue_name = l.name
  form.address = l.address
  form.district = l.district
  form.city = l.city
})

const erros = computed(() => {
  const e: Partial<Record<'title' | 'inicio' | 'fim' | 'city' | 'link' | 'description', string>> = {}
  const t = form.title.trim()
  if (t.length < 3 || t.length > 120) e.title = 'Nome de 3 a 120 letras.'
  if (form.description.length > 3000) e.description = 'Até 3000 caracteres.'
  const inicio = isoDeBrasilia(form.inicio_data, form.inicio_hora)
  if (!inicio || !form.inicio_hora) e.inicio = 'Informe o dia e a hora do início.'
  if (form.tem_fim) {
    const fim = isoDeBrasilia(form.fim_data, form.fim_hora, true)
    if (!fim) e.fim = 'Informe o dia do término.'
    else if (inicio && Date.parse(fim) <= Date.parse(inicio)) e.fim = 'O término deve ser depois do início.'
  }
  if (!form.place_id && form.city.trim().length < 2) e.city = 'Escolha a cidade (ou um local público).'
  const link = form.link_url.trim()
  if (link && !/^(https?:\/\/)?[^\s<>"]+\.[^\s<>"]+$/i.test(link)) e.link = 'Link inválido. Ex.: https://www.salto.sp.gov.br/agenda'
  return e
})
const erro = (k: keyof typeof erros.value) => (tentou.value ? erros.value[k] : undefined)

async function aoEscolherBanner(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || enviando.value) return
  enviando.value = true
  progresso.value = 0
  try {
    const imagem = await prepararImagemGuia(file, 1920)
    const r = await enviarImagemGuia('evento', imagem, { aoProgredir: (p) => { progresso.value = p } })
    form.banner_key = r.key
    form.banner_url = r.url
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível enviar a imagem.'))
  } finally {
    enviando.value = false
  }
}

async function salvar() {
  tentou.value = true
  if (Object.keys(erros.value).length) {
    toast.warning('Confira os campos marcados.')
    return
  }
  if (salvando.value) return
  salvando.value = true
  try {
    const link = form.link_url.trim()
    const body: Record<string, unknown> = {
      id: props.evento?.id,
      title: form.title.trim(),
      description: form.description.trim(),
      starts_at: isoDeBrasilia(form.inicio_data, form.inicio_hora),
      ends_at: form.tem_fim ? isoDeBrasilia(form.fim_data, form.fim_hora, true) : null,
      place_id: form.place_id || null,
      venue_name: form.venue_name.trim(),
      address: form.address.trim(),
      district: form.district.trim(),
      city: form.city.trim(),
      state: localEscolhido.value?.state || 'SP',
      zip: '',
      latitude: null,
      longitude: null,
      banner_key: form.banner_key,
      link_url: link && !/^https?:\/\//i.test(link) ? `https://${link}` : link,
      is_published: form.is_published,
    }
    const r = await guiaApi<{ evento: EventoGuia }>('/api/admin/guia/eventos/salvar', { method: 'POST', body })
    emit('salvo', r.evento)
    toast.success(props.evento ? 'Evento salvo' : 'Evento criado')
    emit('close')
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o evento.'))
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <GuiaModal
    :show="show"
    :title="evento ? 'Editar evento oficial' : 'Novo evento oficial'"
    subtitle="Agenda da cidade: aparece em Eventos e locais até terminar."
    max-width="max-w-2xl"
    :travado="salvando || enviando"
    @close="$emit('close')"
  >
    <form id="guia-evento-form" class="space-y-5" @submit.prevent="salvar">
      <!-- Banner -->
      <div>
        <p :class="ui.rotulo">Banner <span class="text-slate-400">(opcional; deitado, 1920×1080)</span></p>
        <div class="relative aspect-[16/9] w-full sm:w-96 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
          <img v-if="form.banner_url" :src="form.banner_url" alt="" class="size-full object-cover">
          <div v-else class="text-center text-xs text-slate-400 px-4">
            <i class="fa-solid fa-image text-2xl mb-1 block" aria-hidden="true" />Sem banner: o guia mostra uma capa com a data.
          </div>
          <div v-if="enviando" class="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-xs tabular-nums">
            <i class="fa-solid fa-circle-notch animate-spin mr-2" aria-hidden="true" />Enviando… {{ progresso }}%
          </div>
        </div>
        <div class="mt-2 flex gap-2">
          <label :class="[ui.botao, 'h-9 cursor-pointer']" :aria-disabled="enviando">
            <i class="fa-solid fa-upload text-xs" aria-hidden="true" />{{ form.banner_key ? 'Trocar' : 'Enviar imagem' }}
            <input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" :disabled="enviando" @change="aoEscolherBanner">
          </label>
          <button v-if="form.banner_key" type="button" :class="[ui.botao, 'h-9']" :disabled="enviando" @click="form.banner_key = null; form.banner_url = null">
            <i class="fa-solid fa-xmark text-xs" aria-hidden="true" />Tirar
          </button>
        </div>
      </div>

      <div>
        <label :class="ui.rotulo" for="ge-nome">Nome do evento</label>
        <input id="ge-nome" v-model="form.title" :class="ui.input" maxlength="120" placeholder="Ex.: Festa Junina da Praça">
        <p v-if="erro('title')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('title') }}</p>
      </div>

      <!-- Quando -->
      <div class="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <div>
          <label :class="ui.rotulo" for="ge-ini-data">Dia (Brasília)</label>
          <input id="ge-ini-data" v-model="form.inicio_data" type="date" :class="ui.input">
        </div>
        <div>
          <label :class="ui.rotulo" for="ge-ini-hora">Começa às</label>
          <input id="ge-ini-hora" v-model="form.inicio_hora" type="time" :class="ui.input">
        </div>
        <p v-if="erro('inicio')" class="sm:col-span-2 -mt-2 text-xs text-red-600 dark:text-red-400">{{ erro('inicio') }}</p>
      </div>
      <label class="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
        <input v-model="form.tem_fim" type="checkbox" class="size-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500">
        Informar término <span class="text-xs text-slate-500 dark:text-slate-400">(sem término: até 23h59 do dia)</span>
      </label>
      <div v-if="form.tem_fim" class="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <div>
          <label :class="ui.rotulo" for="ge-fim-data">Termina no dia</label>
          <input id="ge-fim-data" v-model="form.fim_data" type="date" :class="ui.input">
        </div>
        <div>
          <label :class="ui.rotulo" for="ge-fim-hora">Às</label>
          <input id="ge-fim-hora" v-model="form.fim_hora" type="time" :class="ui.input">
        </div>
        <p v-if="erro('fim')" class="sm:col-span-2 -mt-2 text-xs text-red-600 dark:text-red-400">{{ erro('fim') }}</p>
      </div>

      <!-- Onde -->
      <div class="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
        <div class="pt-3">
          <label :class="ui.rotulo" for="ge-local">Local público (opcional)</label>
          <select id="ge-local" v-model="form.place_id" :class="ui.input">
            <option value="">Nenhum: informar o endereço</option>
            <option v-for="l in locaisOrdenados" :key="l.id" :value="l.id">{{ l.city }} · {{ l.name }}</option>
          </select>
          <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Com um local, o evento aparece também na página dele ("Próximos eventos aqui").</p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <label :class="ui.rotulo" for="ge-venue">Nome do local</label>
            <input id="ge-venue" v-model="form.venue_name" :class="ui.input" maxlength="120" placeholder="Ex.: Praça XV de Novembro">
          </div>
          <div class="sm:col-span-2">
            <label :class="ui.rotulo" for="ge-end">Endereço</label>
            <input id="ge-end" v-model="form.address" :class="ui.input" maxlength="200">
          </div>
          <div>
            <label :class="ui.rotulo" for="ge-bairro">Bairro</label>
            <input id="ge-bairro" v-model="form.district" :class="ui.input" maxlength="80">
          </div>
          <div>
            <label :class="ui.rotulo" for="ge-cidade">Cidade</label>
            <select id="ge-cidade" v-model="form.city" :class="ui.input">
              <option value="">Escolha</option>
              <option v-for="c in CIDADES_GUIA" :key="c" :value="c">{{ c }}</option>
            </select>
            <p v-if="erro('city')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('city') }}</p>
          </div>
        </div>
      </div>

      <div>
        <label :class="ui.rotulo" for="ge-desc">Descrição <span class="text-slate-400">({{ form.description.length }}/3000)</span></label>
        <textarea id="ge-desc" v-model="form.description" :class="ui.textarea" rows="5" maxlength="3000" placeholder="Atrações, programação, se é gratuito (só o que a fonte oficial informa)." />
        <p v-if="erro('description')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('description') }}</p>
      </div>

      <div>
        <label :class="ui.rotulo" for="ge-link">Link (opcional)</label>
        <input id="ge-link" v-model="form.link_url" :class="ui.input" maxlength="500" inputmode="url" autocapitalize="off" placeholder="https://www.salto.sp.gov.br/agenda">
        <p v-if="erro('link')" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erro('link') }}</p>
        <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">Página oficial do evento. O guia não vende ingressos.</p>
      </div>

      <label class="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
        <input v-model="form.is_published" type="checkbox" class="size-4 rounded border-slate-300 text-purple-600 focus:ring-purple-500">
        Publicar no guia
      </label>
    </form>

    <template #footer>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="$emit('close')">Cancelar</button>
      <button type="submit" form="guia-evento-form" :class="ui.botaoPrimario" :disabled="salvando || enviando">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : 'fa-check'" aria-hidden="true" />
        {{ evento ? 'Salvar evento' : 'Criar evento' }}
      </button>
    </template>
  </GuiaModal>
</template>
