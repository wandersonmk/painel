<script setup lang="ts">
/**
 * Aba Lojas › "Convidar empresa" / "Cadastrar empresa" (05/12/2026).
 *
 * - Convite: monta o link do cadastro do guia já preenchido com o que o admin
 *   souber (tudo opcional). A empresa abre, confere, completa e cria a senha.
 *   Não grava nada no banco: o cadastro do guia é aberto.
 * - Cadastro: o admin preenche e a conta nasce na hora (empresa só do guia, com
 *   a loja no ar). A pessoa cria a senha pela página "Crie a sua senha" do guia;
 *   o painel entrega a mensagem pronta para mandar no WhatsApp.
 */
const props = defineProps<{ show: boolean; modo: 'convite' | 'cadastro' }>()
const emit = defineEmits<{ close: []; cadastrada: [] }>()

const toast = useToast()
const ui = guiaUi
const base = enderecoGuia()

const aba = ref<'convite' | 'cadastro'>(props.modo)
const OPCOES_ABA = [
  { v: 'convite', r: 'Mandar convite', i: 'fa-paper-plane' },
  { v: 'cadastro', r: 'Cadastrar eu mesmo', i: 'fa-user-plus' },
] as const
const vazio = () => ({ nome: '', empresa: '', documento: '', whatsapp: '', email: '', cidade: '', segmento: '' })
const f = reactive(vazio())

// Tipos de negócio (categorias ativas do guia)
const categorias = ref<CategoriaGuia[]>([])
const carregandoCategorias = ref(false)
const erroCategorias = ref('')
async function carregarCategorias() {
  carregandoCategorias.value = true
  erroCategorias.value = ''
  try {
    const todas = (await guiaApi<{ categorias: CategoriaGuia[] }>('/api/admin/guia/categorias')).categorias
    categorias.value = todas.filter(c => c.active).sort((a, b) => a.group_label.localeCompare(b.group_label, 'pt-BR') || a.sort - b.sort)
  } catch (e) {
    erroCategorias.value = mensagemGuia(e, 'Não foi possível carregar os tipos de negócio.')
  } finally {
    carregandoCategorias.value = false
  }
}
const grupos = computed(() => {
  const mapa = new Map<string, CategoriaGuia[]>()
  for (const c of categorias.value) mapa.set(c.group_label || 'Outros', [...(mapa.get(c.group_label || 'Outros') ?? []), c])
  return [...mapa.entries()]
})

// Ao abrir: formulário limpo, na aba pedida
const concluido = ref<{ nome: string; empresa: string; email: string; whatsapp: string } | null>(null)
const salvando = ref(false)
const erro = ref('')
watch(() => props.show, (aberto) => {
  if (!aberto) return
  Object.assign(f, vazio())
  aba.value = props.modo
  concluido.value = null
  erro.value = ''
  if (!categorias.value.length) carregarCategorias()
}, { immediate: true })

// ───────── Convite ─────────
const linkConvite = computed(() => (base ? linkConviteGuia(base, f) : ''))
const mensagemConvite = computed(() => {
  const ola = f.nome.trim() ? `Olá, ${f.nome.trim().split(/\s+/)[0]}!` : 'Olá!'
  const quem = f.empresa.trim() ? `a ${f.empresa.trim()}` : 'a sua empresa'
  return `${ola} Queremos ${quem} no Guia comercial de Itu, Salto, Indaiatuba e Sorocaba. É só abrir o link, conferir os dados e criar a sua senha:\n${linkConvite.value}`
})

async function copiar(texto: string, aviso: string) {
  if (await copiarTextoGuia(texto)) toast.success(aviso)
  else toast.error('Não foi possível copiar. Selecione o texto e copie à mão.')
}

// ───────── Cadastro ─────────
function faltando(): string {
  if (f.nome.trim().length < 2) return 'Informe o nome do responsável.'
  if (f.empresa.trim().length < 2) return 'Informe o nome da empresa.'
  if (whatsappNacional(f.whatsapp).length < 10) return 'Informe o WhatsApp com DDD.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return 'Informe um e-mail válido.'
  const doc = f.documento.replace(/\D/g, '')
  if (doc && doc.length !== 11 && doc.length !== 14) return 'CPF com 11 dígitos ou CNPJ com 14 (ou deixe em branco).'
  if (!f.cidade) return 'Escolha a cidade.'
  if (!f.segmento) return 'Escolha o tipo de negócio.'
  return ''
}

async function cadastrar() {
  if (salvando.value) return
  erro.value = faltando()
  if (erro.value) return
  salvando.value = true
  try {
    await guiaApi('/api/admin/guia/lojas/cadastrar', { method: 'POST', body: { ...f } })
    concluido.value = { nome: f.nome.trim(), empresa: f.empresa.trim(), email: f.email.trim().toLowerCase(), whatsapp: f.whatsapp }
    emit('cadastrada')
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível cadastrar a empresa.')
  } finally {
    salvando.value = false
  }
}

const linkSenha = computed(() => (base && concluido.value
  ? `${base}/auth/forgot-password?primeiro=1&email=${encodeURIComponent(concluido.value.email)}`
  : ''))
const mensagemAcesso = computed(() => {
  const c = concluido.value
  if (!c) return ''
  return `Olá, ${c.nome.split(/\s+/)[0]}! A ${c.empresa} já está no Guia comercial de Itu, Salto, Indaiatuba e Sorocaba. Para entrar e cuidar da sua loja, abra o link abaixo e peça o link de criar senha (ele chega no e-mail ${c.email}):\n${linkSenha.value}`
})
</script>

<template>
  <GuiaModal
    :show="show"
    :title="concluido ? 'Empresa cadastrada' : aba === 'convite' ? 'Convidar empresa' : 'Cadastrar empresa'"
    :subtitle="concluido ? undefined : aba === 'convite' ? 'A empresa recebe o cadastro do guia já preenchido e só cria a senha.' : 'Você preenche e a loja já entra no guia. A empresa só cria a senha.'"
    max-width="max-w-2xl"
    :travado="salvando"
    @close="emit('close')"
  >
    <!-- Endereço do guia não configurado (produção sem a variável) -->
    <div v-if="!base" class="mb-4 rounded-md border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
      <i class="fa-solid fa-triangle-exclamation mt-0.5" aria-hidden="true" />
      <span>Falta o endereço do guia: configure <code>NUXT_PUBLIC_GUIA_URL</code> no painel (Vercel) para gerar os links.</span>
    </div>

    <!-- Cadastro feito: mensagem para mandar -->
    <div v-if="concluido" class="space-y-4">
      <div class="flex items-start gap-3">
        <div class="size-10 shrink-0 rounded-full bg-emerald-100 dark:bg-emerald-500/15 flex items-center justify-center">
          <i class="fa-solid fa-check text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        </div>
        <div class="text-sm text-slate-600 dark:text-slate-300">
          <p class="text-slate-900 dark:text-white">{{ concluido.empresa }} já está no guia, com a loja no ar.</p>
          <p class="mt-1">Falta só {{ concluido.nome.split(' ')[0] }} criar a senha. Mande a mensagem abaixo: o link abre a página do guia com o e-mail preenchido, e o link de criar senha chega em <span class="text-slate-900 dark:text-white">{{ concluido.email }}</span>.</p>
        </div>
      </div>
      <textarea :value="mensagemAcesso" readonly rows="5" :class="[ui.textarea, 'text-xs']" />
      <div class="flex flex-col sm:flex-row gap-2">
        <a
          :href="linkWhatsappGuia(concluido.whatsapp, mensagemAcesso)"
          target="_blank"
          rel="noopener"
          :class="[ui.botaoPrimario, !base && 'pointer-events-none opacity-60']"
        ><i class="fa-brands fa-whatsapp" aria-hidden="true" />Enviar no WhatsApp</a>
        <button type="button" :class="ui.botao" :disabled="!base" @click="copiar(mensagemAcesso, 'Mensagem copiada')">
          <i class="fa-regular fa-copy text-xs" aria-hidden="true" />Copiar mensagem
        </button>
      </div>
    </div>

    <template v-else>
      <!-- Convite ou cadastro -->
      <div class="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-white/5 mb-4" role="tablist">
        <button
          v-for="o in OPCOES_ABA"
          :key="o.v"
          type="button"
          role="tab"
          :aria-selected="aba === o.v"
          class="h-9 rounded text-sm font-normal flex items-center justify-center gap-2 transition-colors"
          :class="aba === o.v ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
          @click="aba = o.v; erro = ''"
        >
          <i class="fa-solid text-xs" :class="o.i" aria-hidden="true" />{{ o.r }}
        </button>
      </div>

      <p class="text-xs text-slate-500 dark:text-slate-400 mb-3">
        <template v-if="aba === 'convite'">Tudo é opcional: o que você preencher já chega preenchido para a empresa.</template>
        <template v-else>Campos com * são obrigatórios. A conta nasce só com o guia (sem o app Agzap).</template>
      </p>

      <form class="grid grid-cols-1 sm:grid-cols-2 gap-3" @submit.prevent="aba === 'cadastro' ? cadastrar() : undefined">
        <label class="block">
          <span :class="ui.rotulo">Nome do responsável<template v-if="aba === 'cadastro'"> *</template></span>
          <input v-model="f.nome" type="text" maxlength="120" autocomplete="off" :class="ui.input" placeholder="Nome e sobrenome">
        </label>
        <label class="block">
          <span :class="ui.rotulo">Nome da empresa<template v-if="aba === 'cadastro'"> *</template></span>
          <input v-model="f.empresa" type="text" maxlength="120" autocomplete="off" :class="ui.input" placeholder="Como os clientes conhecem">
        </label>
        <label class="block">
          <span :class="ui.rotulo">WhatsApp<template v-if="aba === 'cadastro'"> *</template></span>
          <input :value="f.whatsapp" type="tel" inputmode="tel" autocomplete="off" :class="ui.input" placeholder="(11) 99999-0000" @input="f.whatsapp = mascaraWhatsapp(($event.target as HTMLInputElement).value)">
        </label>
        <label class="block">
          <span :class="ui.rotulo">E-mail<template v-if="aba === 'cadastro'"> * (vai ser o login)</template></span>
          <input v-model="f.email" type="email" inputmode="email" autocomplete="off" maxlength="200" :class="ui.input" placeholder="contato@empresa.com.br">
        </label>
        <label class="block">
          <span :class="ui.rotulo">Cidade<template v-if="aba === 'cadastro'"> *</template></span>
          <select v-model="f.cidade" :class="ui.input">
            <option value="">Escolha a cidade</option>
            <option v-for="c in CIDADES_GUIA" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label class="block">
          <span :class="ui.rotulo">Tipo de negócio<template v-if="aba === 'cadastro'"> *</template></span>
          <select v-model="f.segmento" :class="ui.input" :disabled="carregandoCategorias || !!erroCategorias">
            <option value="">{{ carregandoCategorias ? 'Carregando...' : 'Escolha o tipo' }}</option>
            <optgroup v-for="[grupo, lista] in grupos" :key="grupo" :label="grupo">
              <option v-for="c in lista" :key="c.id" :value="c.id">{{ c.label }}</option>
            </optgroup>
          </select>
          <span v-if="erroCategorias" class="mt-1 block text-[11px] text-red-600 dark:text-red-400">
            {{ erroCategorias }} <button type="button" class="underline" @click="carregarCategorias">Tentar de novo</button>
          </span>
        </label>
        <label class="block sm:col-span-2">
          <span :class="ui.rotulo">CPF ou CNPJ (opcional)</span>
          <input :value="f.documento" type="text" inputmode="numeric" autocomplete="off" :class="[ui.input, 'sm:max-w-xs']" placeholder="000.000.000-00 ou 00.000.000/0000-00" @input="f.documento = mascaraDocumento(($event.target as HTMLInputElement).value)">
        </label>
        <button type="submit" class="hidden" aria-hidden="true" tabindex="-1" />
      </form>

      <!-- Convite: link e mensagem prontos -->
      <div v-if="aba === 'convite'" class="mt-4 space-y-2">
        <span :class="ui.rotulo">Mensagem com o link</span>
        <textarea :value="base ? mensagemConvite : ''" readonly rows="4" :class="[ui.textarea, 'text-xs']" />
      </div>

      <p v-if="erro" class="mt-3 text-sm text-red-600 dark:text-red-400 flex items-start gap-1.5">
        <i class="fa-solid fa-circle-exclamation mt-0.5" aria-hidden="true" />{{ erro }}
      </p>
    </template>

    <template #footer>
      <template v-if="concluido">
        <button type="button" :class="ui.botao" @click="emit('close')">Fechar</button>
      </template>
      <template v-else-if="aba === 'convite'">
        <button type="button" :class="ui.botao" :disabled="!base" @click="copiar(linkConvite, 'Link copiado')">
          <i class="fa-solid fa-link text-xs" aria-hidden="true" />Copiar link
        </button>
        <a
          :href="base ? linkWhatsappGuia(f.whatsapp, mensagemConvite) : undefined"
          target="_blank"
          rel="noopener"
          :class="[ui.botaoPrimario, !base && 'pointer-events-none opacity-60']"
        ><i class="fa-brands fa-whatsapp" aria-hidden="true" />Enviar no WhatsApp</a>
      </template>
      <template v-else>
        <button type="button" :class="ui.botao" :disabled="salvando" @click="emit('close')">Cancelar</button>
        <button type="button" :class="ui.botaoPrimario" :disabled="salvando" @click="cadastrar">
          <i v-if="salvando" class="fa-solid fa-circle-notch animate-spin text-xs" aria-hidden="true" />
          {{ salvando ? 'Cadastrando...' : 'Cadastrar empresa' }}
        </button>
      </template>
    </template>
  </GuiaModal>
</template>
