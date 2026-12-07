<script setup lang="ts">
/**
 * Aba "Configurações" do Guia comercial (guia.marketplace_settings): nome e
 * frase do topo do guia, o WhatsApp do botão "Anuncie sua empresa" e o
 * rastreamento de tráfego pago (Meta Pixel, Google Tag Manager e GA4).
 * Salvar = disquete verde flutuante (mesmo padrão das regras de afiliados).
 * O domínio aparece só para leitura: a ligação do domínio depende do app do guia.
 */
const toast = useToast()
const ui = guiaUi

/** Configuração com os IDs de rastreamento (vazio = desligado) */
type ConfigComPixels = ConfigGuia & { meta_pixel_id?: string | null; gtm_id?: string | null; ga4_id?: string | null }

const config = ref<ConfigComPixels | null>(null)
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)
const salvando = ref(false)
const tentou = ref(false)

const form = reactive({ name: '', tagline: '', whatsapp: '', meta: '', gtm: '', ga4: '' })

// ---------------------------------------------------------------- Rastreamento (pixels)
const META_RE = /^[0-9]{6,20}$/
const GTM_RE = /^GTM-[A-Z0-9]{4,12}$/
const GA4_RE = /^G-[A-Z0-9]{4,16}$/

/** IDs como vão para o banco */
const pixel = computed(() => ({
  meta: form.meta.replace(/\s/g, ''),
  gtm: form.gtm.replace(/\s/g, '').toUpperCase(),
  ga4: form.ga4.replace(/\s/g, '').toUpperCase(),
}))

type CampoPixel = 'meta' | 'gtm' | 'ga4'
const camposPixel: { chave: CampoPixel; id: string; rotulo: string; placeholder: string; inputmode: 'numeric' | 'text'; ajuda: string }[] = [
  {
    chave: 'meta',
    id: 'gc-meta',
    rotulo: 'Meta Pixel ID',
    placeholder: '123456789012345',
    inputmode: 'numeric',
    ajuda: 'Gerenciador de Eventos da Meta › Fontes de dados › seu pixel: os números embaixo do nome.',
  },
  {
    chave: 'gtm',
    id: 'gc-gtm',
    rotulo: 'Google Tag Manager',
    placeholder: 'GTM-XXXXXXX',
    inputmode: 'text',
    ajuda: 'tagmanager.google.com: o ID do contêiner aparece no topo, ao lado do nome.',
  },
  {
    chave: 'ga4',
    id: 'gc-ga4',
    rotulo: 'Google Analytics 4',
    placeholder: 'G-XXXXXXXXXX',
    inputmode: 'text',
    ajuda: 'Analytics › Administrador › Fluxos de dados › seu site: o “ID da métrica”.',
  },
]

const eventosPixel = [
  { quando: 'Troca de página', meta: 'PageView', ga4: 'page_view', gtm: 'guia_page_view' },
  { quando: 'Abre loja ou anúncio', meta: 'ViewContent', ga4: 'view_item', gtm: 'guia_view_content' },
  { quando: 'Busca no guia', meta: 'Search', ga4: 'search', gtm: 'guia_search' },
  { quando: 'WhatsApp, telefone ou agenda', meta: 'Contact', ga4: 'generate_lead', gtm: 'guia_contact' },
  { quando: 'Cadastro pelo “Anuncie”', meta: 'CompleteRegistration', ga4: 'sign_up', gtm: 'guia_sign_up' },
  { quando: 'Assinatura paga', meta: 'Purchase', ga4: 'purchase', gtm: 'guia_purchase' },
]

function digitarPixel(chave: CampoPixel, valor: string) {
  form[chave] = chave === 'meta' ? valor.replace(/\s/g, '') : valor.replace(/\s/g, '').toUpperCase()
}

function mascaraTelefone(v: string): string {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

function aplicar(c: ConfigComPixels) {
  config.value = c
  form.name = c.name ?? ''
  form.tagline = c.tagline ?? ''
  form.whatsapp = mascaraTelefone(c.whatsapp ?? '')
  form.meta = c.meta_pixel_id ?? ''
  form.gtm = c.gtm_id ?? ''
  form.ga4 = c.ga4_id ?? ''
  tentou.value = false
}

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    aplicar((await guiaApi<{ config: ConfigComPixels }>('/api/admin/guia/config')).config)
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar a configuração do guia.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

/** Só os dígitos, sem o 55 na frente quando veio com ele */
function normalizarWhats(v: string | null | undefined): string {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length > 11 && d.startsWith('55') ? d.slice(2) : d
}
const digitosWhats = computed(() => normalizarWhats(form.whatsapp))

const alterado = computed(() => {
  const c = config.value
  if (!c) return false
  return form.name.trim() !== (c.name ?? '')
    || form.tagline.trim() !== (c.tagline ?? '')
    || digitosWhats.value !== normalizarWhats(c.whatsapp)
    || pixel.value.meta !== (c.meta_pixel_id ?? '')
    || pixel.value.gtm !== (c.gtm_id ?? '')
    || pixel.value.ga4 !== (c.ga4_id ?? '')
})

const erros = computed(() => {
  const e: { name?: string; tagline?: string; whatsapp?: string; meta?: string; gtm?: string; ga4?: string } = {}
  const nome = form.name.trim()
  if (!nome) e.name = 'Informe o nome do guia.'
  else if (nome.length > 80) e.name = 'Até 80 caracteres.'
  if (form.tagline.trim().length > 200) e.tagline = 'Até 200 caracteres.'
  const w = digitosWhats.value
  if (w && (w.length < 10 || w.length > 13)) e.whatsapp = 'Informe o DDD e o número.'
  const p = pixel.value
  if (p.meta && !META_RE.test(p.meta)) e.meta = 'Use só os números do ID do pixel (ex.: 123456789012345).'
  if (p.gtm && !GTM_RE.test(p.gtm)) e.gtm = 'Use o formato GTM-XXXXXXX.'
  if (p.ga4 && !GA4_RE.test(p.ga4)) e.ga4 = 'Use o formato G-XXXXXXXXXX.'
  return e
})

async function salvar() {
  tentou.value = true
  if (Object.keys(erros.value).length) {
    toast.warning('Confira os campos marcados.')
    return
  }
  if (salvando.value || !alterado.value) return
  salvando.value = true
  try {
    const r = await guiaApi<{ config: ConfigComPixels }>('/api/admin/guia/config', {
      method: 'POST',
      body: {
        name: form.name.trim(),
        tagline: form.tagline.trim(),
        whatsapp: digitosWhats.value || null,
        meta_pixel_id: pixel.value.meta || null,
        gtm_id: pixel.value.gtm || null,
        ga4_id: pixel.value.ga4 || null,
      },
    })
    aplicar(r.config)
    toast.success('Configuração do guia salva')
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar a configuração.'))
  } finally {
    salvando.value = false
  }
}

const linkWhats = computed(() => {
  const d = digitosWhats.value
  if (d.length < 10 || d.length > 13) return ''
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}`
})
</script>

<template>
  <div class="space-y-4">
    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else-if="carregando && !config" :class="[ui.card, 'p-5 space-y-4']">
      <div v-for="i in 3" :key="i" class="space-y-1.5">
        <div class="h-3 w-24 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
        <div class="h-10 w-full rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
      </div>
    </div>

    <template v-else-if="config">
      <section :class="ui.card">
        <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-store text-xs text-purple-500" aria-hidden="true" />Guia
          </h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Nome e chamada que aparecem no topo do guia.</p>
        </div>
        <form class="p-5 space-y-4" @submit.prevent="salvar">
          <div>
            <label :class="ui.rotulo" for="gc-nome">Nome <span class="text-slate-400">({{ form.name.length }}/80)</span></label>
            <input id="gc-nome" v-model="form.name" :class="ui.input" maxlength="80">
            <p v-if="tentou && erros.name" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.name }}</p>
          </div>
          <div>
            <label :class="ui.rotulo" for="gc-frase">Frase <span class="text-slate-400">({{ form.tagline.length }}/200)</span></label>
            <textarea id="gc-frase" v-model="form.tagline" :class="ui.textarea" rows="2" maxlength="200" />
            <p v-if="tentou && erros.tagline" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.tagline }}</p>
          </div>
          <div class="sm:max-w-sm">
            <label :class="ui.rotulo" for="gc-whats">WhatsApp do “Anuncie sua empresa”</label>
            <input
              id="gc-whats"
              :value="form.whatsapp"
              :class="ui.input"
              inputmode="tel"
              placeholder="(11) 90000-0000"
              @input="form.whatsapp = mascaraTelefone(($event.target as HTMLInputElement).value)"
            >
            <p v-if="tentou && erros.whatsapp" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros.whatsapp }}</p>
            <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Quem quer anunciar fala com a equipe por este número. Vazio esconde o botão.
              <a v-if="linkWhats" :href="linkWhats" target="_blank" rel="noopener" class="text-purple-600 dark:text-purple-400 hover:underline whitespace-nowrap">Testar o link</a>
            </p>
          </div>
          <!-- Enter nos campos também salva -->
          <button type="submit" class="sr-only" tabindex="-1">Salvar</button>
        </form>
      </section>

      <!-- Rastreamento de tráfego pago -->
      <section :class="ui.card">
        <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-bullseye text-xs text-purple-500" aria-hidden="true" />Rastreamento (pixels)
          </h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Para medir as campanhas de anúncios. Roda no guia, nas telas de entrada e cadastro e no pagamento da assinatura,
            e só liga depois que o visitante aceita os cookies. Campo vazio = desligado.
          </p>
        </div>
        <form class="p-5 space-y-4" @submit.prevent="salvar">
          <div class="grid gap-4 lg:grid-cols-3">
            <div v-for="c in camposPixel" :key="c.chave" class="min-w-0">
              <div class="flex items-center justify-between gap-2 mb-1">
                <label class="block text-xs font-normal text-slate-500 dark:text-slate-400" :for="c.id">{{ c.rotulo }}</label>
                <span :class="[ui.selo, pixel[c.chave] && !erros[c.chave] ? ui.seloVerde : ui.seloNeutro]">
                  <i class="fa-solid text-[8px]" :class="pixel[c.chave] && !erros[c.chave] ? 'fa-circle' : 'fa-power-off'" aria-hidden="true" />
                  {{ pixel[c.chave] && !erros[c.chave] ? 'Ligado' : 'Desligado' }}
                </span>
              </div>
              <input
                :id="c.id"
                :value="form[c.chave]"
                :class="[ui.input, 'font-mono']"
                :inputmode="c.inputmode"
                :placeholder="c.placeholder"
                autocomplete="off"
                spellcheck="false"
                maxlength="24"
                @input="digitarPixel(c.chave, ($event.target as HTMLInputElement).value)"
              >
              <p v-if="tentou && erros[c.chave]" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ erros[c.chave] }}</p>
              <p v-else class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ c.ajuda }}</p>
            </div>
          </div>

          <p class="flex items-start gap-2 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <i class="fa-solid fa-triangle-exclamation mt-0.5" aria-hidden="true" />
            <span>Se o GA4 já estiver configurado dentro do GTM, deixe o campo do GA4 vazio para não contar as visitas em dobro.</span>
          </p>

          <details class="group rounded-md border border-slate-200 dark:border-slate-800">
            <summary class="flex cursor-pointer select-none items-center gap-2 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white">
              <i class="fa-solid fa-chevron-right text-[9px] transition-transform group-open:rotate-90" aria-hidden="true" />
              Eventos que o guia envia
            </summary>
            <div class="border-t border-slate-100 dark:border-slate-800 px-3 pb-3">
              <div class="overflow-x-auto">
                <table class="mt-2 w-full min-w-[520px] text-xs">
                  <thead>
                    <tr class="text-left">
                      <th :class="[ui.colHead, 'py-1.5 pr-3 font-medium']">Quando</th>
                      <th :class="[ui.colHead, 'py-1.5 pr-3 font-medium']">Meta</th>
                      <th :class="[ui.colHead, 'py-1.5 pr-3 font-medium']">GA4</th>
                      <th :class="[ui.colHead, 'py-1.5 font-medium']">GTM (dataLayer)</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                    <tr v-for="ev in eventosPixel" :key="ev.gtm">
                      <td class="py-1.5 pr-3 text-slate-700 dark:text-slate-200">{{ ev.quando }}</td>
                      <td class="py-1.5 pr-3 font-mono text-slate-600 dark:text-slate-300">{{ ev.meta }}</td>
                      <td class="py-1.5 pr-3 font-mono text-slate-600 dark:text-slate-300">{{ ev.ga4 }}</td>
                      <td class="py-1.5 font-mono text-slate-600 dark:text-slate-300">{{ ev.gtm }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <ul class="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400 list-disc pl-4">
                <li>No GTM, crie acionadores de “Evento personalizado” com esses nomes. Os dados vão em guia_nome, guia_id, guia_categoria, guia_loja, guia_termo, guia_metodo, guia_valor e guia_plano.</li>
                <li>O guia já conta cada troca de página. No GA4, em Fluxos de dados › Medição otimizada, desligue “Alterações de página com base em eventos do histórico do navegador”.</li>
                <li>Para testar: Meta › Gerenciador de Eventos › Testar eventos; GTM › Visualizar (Preview).</li>
              </ul>
            </div>
          </details>
          <button type="submit" class="sr-only" tabindex="-1">Salvar</button>
        </form>
      </section>

      <!-- Chave do Claude (só o app do guia usa; salva sozinha) -->
      <GuiaIaChaveCard />

      <!-- Chave do Brevo: e-mails do guia com a marca Agzap Guia (salva sozinha) -->
      <GuiaEmailChaveCard />

      <section :class="ui.card">
        <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-globe text-xs text-purple-500" aria-hidden="true" />Domínio do guia
          </h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Só leitura aqui: a ligação do domínio é feita no app do guia.</p>
        </div>
        <div class="px-5 py-4 flex flex-wrap items-center gap-3">
          <p class="text-sm font-mono text-slate-800 dark:text-slate-100">{{ config.domain || 'Nenhum domínio próprio' }}</p>
          <span v-if="config.domain" :class="[ui.selo, config.domain_status === 'verified' ? ui.seloVerde : ui.seloAmarelo]">
            <i class="fa-solid text-[9px]" :class="config.domain_status === 'verified' ? 'fa-circle-check' : 'fa-hourglass-half'" aria-hidden="true" />
            {{ config.domain_status === 'verified' ? 'Verificado' : 'Aguardando verificação' }}
          </span>
        </div>
      </section>

      <p class="text-xs text-slate-500 dark:text-slate-400">Última alteração: {{ fmtDataGuia(config.updated_at, 'longa') }}</p>

      <!-- espaço pro botão flutuante não cobrir os últimos campos -->
      <div class="h-16" aria-hidden="true" />

      <!-- Salvar: disquete verde flutuante, com bolinha laranja quando há alteração -->
      <Transition name="guia-salvar">
        <button
          v-if="alterado || salvando"
          type="button"
          class="fixed z-30 bottom-6 right-4 sm:right-6 w-12 h-12 rounded-full bg-green-600 hover:bg-green-700 text-white shadow-lg shadow-green-600/30 transition-all active:scale-90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
          :disabled="salvando"
          :title="salvando ? 'Salvando…' : 'Salvar configuração'"
          :aria-label="salvando ? 'Salvando' : 'Salvar configuração'"
          @click="salvar"
        >
          <span v-if="salvando" class="inline-block w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          <i v-else class="fa-solid fa-floppy-disk text-lg" aria-hidden="true" />
          <span v-if="alterado && !salvando" class="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-orange-500 border-2 border-white dark:border-slate-900 rounded-full animate-ping" />
          <span v-if="alterado && !salvando" class="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-orange-500 border-2 border-white dark:border-slate-900 rounded-full" />
        </button>
      </Transition>
    </template>
  </div>
</template>

<style scoped>
.guia-salvar-enter-active,
.guia-salvar-leave-active {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.guia-salvar-enter-from,
.guia-salvar-leave-to {
  transform: scale(0.9);
  opacity: 0;
}
</style>
