<script setup lang="ts">
/**
 * Aba "Planos" do Guia comercial (guia_11):
 *   - Planos: preço do Pix Automático, preço do Pix avulso (vazio = sem avulso), limite de
 *     anúncios no ar e "mostrar para os lojistas" do Mensal e do Anual (preço novo vale só para
 *     assinaturas novas; o limite vale na hora para as lojas do plano);
 *   - Clientes do app Agzap: limite padrão de quem tem a Agzap com o guia;
 *   - Limite específico de uma empresa (vale acima de tudo);
 *   - Assinaturas do guia: empresa, forma de pagamento, plano, vencimento, estado, débito
 *     automático e anúncios no ar.
 */
const toast = useToast()
const ui = guiaUi

const dados = ref<DadosPlanosGuia | null>(null)
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    const r = await guiaApi<DadosPlanosGuia>('/api/admin/guia/planos')
    dados.value = r
    aplicarPlanos(r.planos)
    formAgzap.limite = String(r.config.limite_agzap_padrao)
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar os planos do guia.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ---------------------------------------------------------------- Planos
interface FormPlano { nome: string; descricao: string; valor: string; avulso: string; limite: string; ativo: boolean }
const forms = reactive<Record<string, FormPlano>>({})
const salvandoPlano = ref<string | null>(null)
const tentouPlano = ref<Record<string, boolean>>({})

const valorTexto = (v: number) => v.toFixed(2).replace('.', ',')
const lerValor = (v: string) => Number(String(v).replace(/\s/g, '').replace(/\./g, '').replace(',', '.'))

function aplicarPlanos(planos: PlanoGuiaAdmin[]) {
  for (const p of planos) {
    forms[p.codigo] = {
      nome: p.nome,
      descricao: p.descricao,
      valor: valorTexto(p.valor),
      avulso: p.valor_avulso == null ? '' : valorTexto(p.valor_avulso),
      limite: String(p.limite_anuncios),
      ativo: p.ativo,
    }
  }
}

/** Preço do avulso digitado (null = vazio = o plano não oferece avulso) */
const lerAvulso = (v: string) => (v.trim() ? lerValor(v) : null)

function errosPlano(codigo: string): { nome?: string; valor?: string; avulso?: string; limite?: string; descricao?: string } {
  const f = forms[codigo]
  if (!f) return {}
  const e: { nome?: string; valor?: string; avulso?: string; limite?: string; descricao?: string } = {}
  if (!f.nome.trim() || f.nome.trim().length > 40) e.nome = 'De 1 a 40 caracteres.'
  if (f.descricao.trim().length > 200) e.descricao = 'Até 200 caracteres.'
  const v = lerValor(f.valor)
  if (!Number.isFinite(v) || v < 1 || v > 100000) e.valor = 'De R$ 1,00 a R$ 100.000,00.'
  const a = lerAvulso(f.avulso)
  if (a !== null && (!Number.isFinite(a) || a < 1 || a > 100000)) e.avulso = 'De R$ 1,00 a R$ 100.000,00, ou vazio.'
  const l = Number(f.limite)
  if (!Number.isInteger(l) || l < 1 || l > 10000) e.limite = 'De 1 a 10.000.'
  return e
}

function planoAlterado(p: PlanoGuiaAdmin): boolean {
  const f = forms[p.codigo]
  if (!f) return false
  const a = lerAvulso(f.avulso)
  const avulsoMudou = (a === null) !== (p.valor_avulso === null) || (a !== null && p.valor_avulso !== null && Math.round(a * 100) !== Math.round(p.valor_avulso * 100))
  return f.nome.trim() !== p.nome || f.descricao.trim() !== p.descricao || Math.round(lerValor(f.valor) * 100) !== Math.round(p.valor * 100)
    || avulsoMudou || Number(f.limite) !== p.limite_anuncios || f.ativo !== p.ativo
}

/** Lojas do plano que ficariam acima do novo limite (o teste grátis usa o limite do Mensal) */
function lojasAcima(p: PlanoGuiaAdmin): number {
  const l = Number(forms[p.codigo]?.limite)
  if (!dados.value || !Number.isInteger(l)) return 0
  return dados.value.assinaturas.filter(a =>
    ((a.origem_limite === 'plano' && a.plano === p.nome) || (a.origem_limite === 'teste' && p.codigo === 'mensal')) && a.no_ar > l,
  ).length
}

async function salvarPlano(p: PlanoGuiaAdmin) {
  tentouPlano.value[p.codigo] = true
  if (Object.keys(errosPlano(p.codigo)).length) {
    toast.warning('Confira os campos do plano.')
    return
  }
  const f = forms[p.codigo]!
  salvandoPlano.value = p.codigo
  try {
    const r = await guiaApi<{ plano: PlanoGuiaAdmin }>('/api/admin/guia/planos/salvar', {
      method: 'POST',
      body: {
        codigo: p.codigo,
        nome: f.nome.trim(),
        descricao: f.descricao.trim(),
        valor: lerValor(f.valor),
        valor_avulso: lerAvulso(f.avulso),
        limite_anuncios: Number(f.limite),
        ativo: f.ativo,
      },
    })
    toast.success(`Plano ${r.plano.nome} salvo`)
    tentouPlano.value[p.codigo] = false
    await carregar()
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o plano.'))
  } finally {
    salvandoPlano.value = null
  }
}

// ---------------------------------------------------------------- Limite dos clientes Agzap
const formAgzap = reactive({ limite: '' })
const salvandoAgzap = ref(false)
const erroAgzap = computed(() => {
  const l = Number(formAgzap.limite)
  return Number.isInteger(l) && l >= 1 && l <= 10000 ? '' : 'De 1 a 10.000.'
})
const agzapAlterado = computed(() => !!dados.value && Number(formAgzap.limite) !== dados.value.config.limite_agzap_padrao)
const clientesAgzap = computed(() => dados.value?.assinaturas.filter(a => a.estado === 'agzap').length ?? 0)

async function salvarAgzap() {
  if (erroAgzap.value) {
    toast.warning('Limite inválido: de 1 a 10.000.')
    return
  }
  salvandoAgzap.value = true
  try {
    await guiaApi('/api/admin/guia/planos/limite-agzap', { method: 'POST', body: { limite: Number(formAgzap.limite) } })
    toast.success('Limite dos clientes Agzap salvo')
    await carregar()
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o limite.'))
  } finally {
    salvandoAgzap.value = false
  }
}

// ---------------------------------------------------------------- Limite específico da empresa
const modalLimite = reactive({ aberto: false, editando: false, org: '', nome: '', limite: '', motivo: '', busca: '', salvando: false, tentou: false })

const opcoesEmpresa = computed(() => {
  const q = normalizarGuia(modalLimite.busca)
  const ja = new Set(dados.value?.limites.map(l => l.organization_id) ?? [])
  return (dados.value?.assinaturas ?? [])
    .filter(a => a.loja_nome && !ja.has(a.organization_id))
    .filter(a => !q || normalizarGuia(`${a.empresa_nome ?? ''} ${a.loja_nome ?? ''}`).includes(q))
    .slice(0, 40)
})

function escolherEmpresa(a: AssinaturaLinhaGuia) {
  modalLimite.org = a.organization_id
  modalLimite.nome = nomeLinha(a)
  if (!modalLimite.limite) modalLimite.limite = String(a.limite)
}
function novoLimite() {
  Object.assign(modalLimite, { aberto: true, editando: false, org: '', nome: '', limite: '', motivo: '', busca: '', salvando: false, tentou: false })
}
function editarLimite(l: LimiteEmpresaGuia) {
  Object.assign(modalLimite, {
    aberto: true, editando: true, org: l.organization_id, nome: l.empresa_nome || l.loja_nome || 'Empresa',
    limite: String(l.limite_anuncios), motivo: l.motivo ?? '', busca: '', salvando: false, tentou: false,
  })
}
const erroModalLimite = computed(() => {
  if (!modalLimite.org) return 'Escolha a empresa.'
  const l = Number(modalLimite.limite)
  if (!Number.isInteger(l) || l < 1 || l > 10000) return 'Limite de 1 a 10.000.'
  return ''
})

async function salvarLimite() {
  modalLimite.tentou = true
  if (erroModalLimite.value) return
  modalLimite.salvando = true
  try {
    await guiaApi('/api/admin/guia/planos/limite-empresa', {
      method: 'POST',
      body: { organizationId: modalLimite.org, limite: Number(modalLimite.limite), motivo: modalLimite.motivo.trim() },
    })
    toast.success(`Limite de ${modalLimite.nome} salvo`)
    modalLimite.aberto = false
    await carregar()
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível salvar o limite.'))
  } finally {
    modalLimite.salvando = false
  }
}

const removendo = reactive({ aberto: false, item: null as LimiteEmpresaGuia | null, carregando: false })
function pedirRemocao(l: LimiteEmpresaGuia) {
  Object.assign(removendo, { aberto: true, item: l, carregando: false })
}
async function remover() {
  const l = removendo.item
  if (!l) return
  removendo.carregando = true
  try {
    await guiaApi('/api/admin/guia/planos/limite-empresa', { method: 'POST', body: { organizationId: l.organization_id, limite: null } })
    toast.success('Limite específico removido')
    removendo.aberto = false
    await carregar()
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível remover o limite.'))
  } finally {
    removendo.carregando = false
  }
}

// ---------------------------------------------------------------- Assinaturas
type FiltroEstado = 'todas' | EstadoAssinaturaLinha
const filtro = ref<FiltroEstado>('todas')
const busca = ref('')
const filtros = computed(() => {
  const lista = dados.value?.assinaturas ?? []
  const n = (e: EstadoAssinaturaLinha) => lista.filter(a => a.estado === e).length
  return [
    { valor: 'todas' as const, rotulo: 'Todas', total: lista.length },
    { valor: 'em_dia' as const, rotulo: 'Em dia', total: n('em_dia') },
    { valor: 'vence_logo' as const, rotulo: 'Vence logo', total: n('vence_logo') },
    { valor: 'teste' as const, rotulo: 'Teste grátis', total: n('teste') },
    { valor: 'agzap' as const, rotulo: 'Agzap', total: n('agzap') },
    { valor: 'vencida' as const, rotulo: 'Vencidas', total: n('vencida') },
  ]
})
const assinaturasFiltradas = computed(() => {
  const q = normalizarGuia(busca.value)
  return (dados.value?.assinaturas ?? [])
    .filter(a => filtro.value === 'todas' || a.estado === filtro.value)
    .filter(a => !q || normalizarGuia(`${a.empresa_nome ?? ''} ${a.loja_nome ?? ''}`).includes(q))
})
const nomeLinha = (a: { empresa_nome: string | null; loja_nome: string | null }) => a.empresa_nome || a.loja_nome || 'Empresa sem nome'
/** Linha do cartão no celular: método · plano · vencimento (sem repetir "Teste grátis · Teste grátis") */
function resumoLinha(a: AssinaturaLinhaGuia): string {
  const metodo = a.metodo ? (METODO_ASSINATURA_GUIA[a.metodo] ?? a.metodo) : 'Sem pagamento'
  const partes = [metodo]
  if (a.plano && a.plano !== metodo) partes.push(a.plano)
  partes.push(`vence ${a.vencimento ? fmtDataGuia(a.vencimento) : '—'}`)
  return partes.join(' · ')
}

/** O que o lojista vê com os valores digitados */
function resumoPlano(codigo: string): string {
  const f = forms[codigo]
  const p = dados.value?.planos.find(x => x.codigo === codigo)
  if (!f || !p) return ''
  if (!f.ativo) return 'Escondido: não aparece na tela de Assinatura (quem já assinou continua).'
  const por = p.periodo === '12months' ? 'ano' : 'mês'
  const v = lerValor(f.valor)
  const a = lerAvulso(f.avulso)
  const auto = Number.isFinite(v) ? `${moedaGuia(v)}/${por} no Pix Automático` : 'Pix Automático'
  if (a === null || !Number.isFinite(a)) return `${auto}; sem pagamento avulso.`
  const dif = Math.round((a - v) * 100) / 100
  return `${auto}; "pagar só este ${por}" por ${moedaGuia(a)}${dif > 0 ? ` (o automático economiza ${moedaGuia(dif)} por ${por})` : ''}.`
}

const periodoTexto = (p: string) => (p === '12months' ? 'Anual · uma cobrança por ano' : 'Mensal · cobrança todo mês')
</script>

<template>
  <div class="space-y-4">
    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else-if="carregando && !dados" class="space-y-4">
      <div class="grid gap-4 md:grid-cols-2">
        <div v-for="i in 2" :key="i" :class="[ui.card, 'p-5 space-y-3']">
          <div class="h-4 w-24 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="h-10 w-full rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
          <div class="h-10 w-full rounded-md bg-slate-100 dark:bg-white/5 animate-pulse" />
        </div>
      </div>
      <div :class="[ui.card, 'h-40 animate-pulse']" />
    </div>

    <template v-else-if="dados">
      <!-- Planos -->
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section v-for="p in dados.planos" :key="p.codigo" :class="ui.card">
          <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-tag text-xs text-purple-500" aria-hidden="true" />Plano {{ p.nome }}
              </h3>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{{ periodoTexto(p.periodo) }}</p>
            </div>
            <!-- Mostrar para os lojistas (guia.planos.ativo) -->
            <div v-if="forms[p.codigo]" class="flex items-center gap-2 shrink-0">
              <span class="text-xs" :class="forms[p.codigo]!.ativo ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'">
                {{ forms[p.codigo]!.ativo ? 'Visível' : 'Escondido' }}
              </span>
              <button
                type="button"
                role="switch"
                :aria-checked="forms[p.codigo]!.ativo"
                :aria-label="`Mostrar o plano ${p.nome} para os lojistas`"
                title="Mostrar para os lojistas"
                class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
                :class="forms[p.codigo]!.ativo ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
                @click="forms[p.codigo]!.ativo = !forms[p.codigo]!.ativo"
              >
                <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="forms[p.codigo]!.ativo ? 'translate-x-[18px]' : 'translate-x-0.5'" />
              </button>
            </div>
          </div>
          <form v-if="forms[p.codigo]" class="p-5 space-y-4" @submit.prevent="salvarPlano(p)">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label :class="ui.rotulo" :for="`gp-valor-${p.codigo}`">Pix Automático (R$)</label>
                <input :id="`gp-valor-${p.codigo}`" v-model="forms[p.codigo]!.valor" :class="ui.input" inputmode="decimal" placeholder="39,90">
                <p v-if="tentouPlano[p.codigo] && errosPlano(p.codigo).valor" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ errosPlano(p.codigo).valor }}</p>
              </div>
              <div>
                <label :class="ui.rotulo" :for="`gp-avulso-${p.codigo}`">Pix avulso (R$)</label>
                <input :id="`gp-avulso-${p.codigo}`" v-model="forms[p.codigo]!.avulso" :class="ui.input" inputmode="decimal" placeholder="Vazio = sem avulso">
                <p v-if="tentouPlano[p.codigo] && errosPlano(p.codigo).avulso" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ errosPlano(p.codigo).avulso }}</p>
              </div>
              <div>
                <label :class="ui.rotulo" :for="`gp-limite-${p.codigo}`">Anúncios no ar</label>
                <input :id="`gp-limite-${p.codigo}`" v-model="forms[p.codigo]!.limite" :class="ui.input" inputmode="numeric" placeholder="20">
                <p v-if="tentouPlano[p.codigo] && errosPlano(p.codigo).limite" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ errosPlano(p.codigo).limite }}</p>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label :class="ui.rotulo" :for="`gp-nome-${p.codigo}`">Nome</label>
                <input :id="`gp-nome-${p.codigo}`" v-model="forms[p.codigo]!.nome" :class="ui.input" maxlength="40">
                <p v-if="tentouPlano[p.codigo] && errosPlano(p.codigo).nome" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ errosPlano(p.codigo).nome }}</p>
              </div>
              <div>
                <label :class="ui.rotulo" :for="`gp-desc-${p.codigo}`">Frase curta</label>
                <input :id="`gp-desc-${p.codigo}`" v-model="forms[p.codigo]!.descricao" :class="ui.input" maxlength="200" placeholder="Opcional">
              </div>
            </div>

            <!-- O que o lojista vê -->
            <p class="flex items-start gap-2 rounded-md bg-slate-50 dark:bg-white/5 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
              <i class="fa-solid fa-eye mt-0.5 text-slate-400" aria-hidden="true" />
              <span>{{ resumoPlano(p.codigo) }}</span>
            </p>

            <p v-if="lojasAcima(p) > 0" class="flex items-start gap-2 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <i class="fa-solid fa-triangle-exclamation mt-0.5" aria-hidden="true" />
              <span>{{ lojasAcima(p) }} {{ lojasAcima(p) === 1 ? 'loja tem' : 'lojas têm' }} mais anúncios no ar que este limite: os que passarem ficam pausados (a loja escolhe quais voltam).</span>
            </p>

            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                Preço novo vale só para assinaturas novas. O limite vale na hora.
              </p>
              <button type="submit" :class="ui.botaoPrimario" :disabled="!planoAlterado(p) || salvandoPlano === p.codigo">
                <span v-if="salvandoPlano === p.codigo" class="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <i v-else class="fa-solid fa-floppy-disk" aria-hidden="true" />
                Salvar plano
              </button>
            </div>
          </form>
        </section>
      </div>

      <!-- Limites (grid-cols-1 no celular: sem ele, o texto sem quebra dos limites alarga a coluna) -->
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section :class="ui.card">
          <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-robot text-xs text-purple-500" aria-hidden="true" />Clientes do app Agzap
            </h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Com o app Agzap e o guia, o guia acompanha a assinatura paga da Agzap (teste grátis da Agzap não conta).
            </p>
          </div>
          <form class="p-5 space-y-3" @submit.prevent="salvarAgzap">
            <div class="flex items-end gap-3">
              <div class="w-40">
                <label :class="ui.rotulo" for="gp-agzap">Anúncios no ar</label>
                <input id="gp-agzap" v-model="formAgzap.limite" :class="ui.input" inputmode="numeric">
              </div>
              <button type="submit" :class="ui.botaoPrimario" :disabled="!agzapAlterado || salvandoAgzap">
                <span v-if="salvandoAgzap" class="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <i v-else class="fa-solid fa-floppy-disk" aria-hidden="true" />
                Salvar
              </button>
            </div>
            <p v-if="agzapAlterado && erroAgzap" class="text-xs text-red-600 dark:text-red-400">{{ erroAgzap }}</p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              {{ clientesAgzap }} {{ clientesAgzap === 1 ? 'empresa acompanha' : 'empresas acompanham' }} a Agzap agora.
            </p>
          </form>
        </section>

        <section :class="ui.card">
          <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-sliders text-xs text-purple-500" aria-hidden="true" />Limite específico por empresa
              </h3>
              <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Vale no lugar do plano e do limite da Agzap.</p>
            </div>
            <button type="button" :class="ui.botao" class="shrink-0" @click="novoLimite">
              <i class="fa-solid fa-plus text-xs" aria-hidden="true" />Adicionar
            </button>
          </div>
          <ul v-if="dados.limites.length" class="divide-y divide-slate-100 dark:divide-slate-800">
            <li v-for="l in dados.limites" :key="l.organization_id" class="px-5 py-3 flex items-center gap-3">
              <div class="min-w-0 flex-1">
                <p class="text-sm text-slate-900 dark:text-white truncate">{{ nomeLinha(l) }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {{ l.no_ar }} de {{ l.limite_anuncios }} no ar<template v-if="l.motivo"> · {{ l.motivo }}</template>
                </p>
              </div>
              <span :class="[ui.selo, ui.seloRoxo]">{{ l.limite_anuncios }} anúncios</span>
              <button type="button" :class="ui.icone" title="Editar limite" aria-label="Editar limite" @click="editarLimite(l)">
                <i class="fa-solid fa-pen text-xs" aria-hidden="true" />
              </button>
              <button type="button" :class="ui.icone" title="Remover limite" aria-label="Remover limite" @click="pedirRemocao(l)">
                <i class="fa-solid fa-trash-can text-xs" aria-hidden="true" />
              </button>
            </li>
          </ul>
          <p v-else class="px-5 py-6 text-center text-sm text-slate-500 dark:text-slate-400">Nenhuma empresa com limite específico.</p>
        </section>
      </div>

      <!-- Assinaturas -->
      <section :class="ui.card">
        <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0">
            <h3 class="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-receipt text-xs text-purple-500" aria-hidden="true" />Assinaturas do guia
            </h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Pix pela Woovi, renovação pelo painel e quem acompanha a Agzap.</p>
          </div>
          <div class="flex items-center gap-2">
            <div class="relative w-full sm:w-56">
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
              <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar empresa ou loja">
            </div>
            <button type="button" :class="ui.icone" title="Atualizar" aria-label="Atualizar" :disabled="carregando" @click="carregar">
              <i class="fa-solid fa-rotate text-xs" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div class="px-5 pt-3 overflow-x-auto">
          <div class="flex items-center gap-1.5 w-max">
            <button
              v-for="f in filtros"
              :key="f.valor"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs transition-colors whitespace-nowrap"
              :class="filtro === f.valor
                ? 'bg-purple-600 text-white'
                : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'"
              @click="filtro = f.valor"
            >
              {{ f.rotulo }} <span class="opacity-70">{{ f.total }}</span>
            </button>
          </div>
        </div>

        <!-- Computador: tabela -->
        <div class="hidden md:block overflow-x-auto mt-2">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left border-b border-slate-100 dark:border-slate-800">
                <th :class="[ui.colHead, 'px-5 py-2']">Empresa</th>
                <th :class="[ui.colHead, 'px-3 py-2']">Método</th>
                <th :class="[ui.colHead, 'px-3 py-2']">Plano</th>
                <th :class="[ui.colHead, 'px-3 py-2']">Vencimento</th>
                <th :class="[ui.colHead, 'px-3 py-2']">Estado</th>
                <th :class="[ui.colHead, 'px-5 py-2 text-right']">No ar</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              <tr v-for="a in assinaturasFiltradas" :key="a.organization_id" class="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                <td class="px-5 py-2.5 max-w-[260px]">
                  <p class="text-slate-900 dark:text-white truncate">{{ nomeLinha(a) }}</p>
                  <p v-if="a.loja_nome && a.empresa_nome && a.loja_nome !== a.empresa_nome" class="text-xs text-slate-500 dark:text-slate-400 truncate">{{ a.loja_nome }}</p>
                </td>
                <td class="px-3 py-2.5 whitespace-nowrap">
                  <p class="text-slate-700 dark:text-slate-200">{{ a.metodo ? (METODO_ASSINATURA_GUIA[a.metodo] ?? a.metodo) : '—' }}</p>
                  <span v-if="a.debito_status && DEBITO_GUIA[a.debito_status]" :class="[ui.selo, ui[DEBITO_GUIA[a.debito_status]!.selo], 'mt-0.5']">{{ DEBITO_GUIA[a.debito_status]!.rotulo }}</span>
                </td>
                <td class="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                  {{ a.plano || '—' }}
                  <span v-if="a.valor_autorizado && a.debito_status === 'ativo'" class="block text-xs text-slate-500 dark:text-slate-400">{{ moedaGuia(a.valor_autorizado) }} autorizado</span>
                </td>
                <td class="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">{{ a.vencimento ? fmtDataGuia(a.vencimento) : '—' }}</td>
                <td class="px-3 py-2.5 whitespace-nowrap">
                  <span :class="[ui.selo, ui[ESTADO_ASSINATURA_GUIA[a.estado].selo]]">{{ ESTADO_ASSINATURA_GUIA[a.estado].rotulo }}</span>
                </td>
                <td class="px-5 py-2.5 whitespace-nowrap text-right">
                  <span class="tabular-nums" :class="a.no_ar >= a.limite ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-200'">{{ a.no_ar }} / {{ a.limite }}</span>
                  <span class="block text-[11px] text-slate-500 dark:text-slate-400">
                    {{ ORIGEM_LIMITE_GUIA[a.origem_limite] }}<template v-if="a.pausados"> · {{ a.pausados }} pausado{{ a.pausados === 1 ? '' : 's' }}</template>
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Celular: cartões -->
        <ul class="md:hidden divide-y divide-slate-100 dark:divide-slate-800 mt-2">
          <li v-for="a in assinaturasFiltradas" :key="a.organization_id" class="px-5 py-3 space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <p class="text-sm text-slate-900 dark:text-white truncate min-w-0">{{ nomeLinha(a) }}</p>
              <span :class="[ui.selo, ui[ESTADO_ASSINATURA_GUIA[a.estado].selo], 'shrink-0']">{{ ESTADO_ASSINATURA_GUIA[a.estado].rotulo }}</span>
            </div>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              {{ resumoLinha(a) }}
            </p>
            <div class="flex flex-wrap items-center gap-1.5">
              <span v-if="a.debito_status && DEBITO_GUIA[a.debito_status]" :class="[ui.selo, ui[DEBITO_GUIA[a.debito_status]!.selo]]">{{ DEBITO_GUIA[a.debito_status]!.rotulo }}</span>
              <span :class="[ui.selo, a.no_ar >= a.limite ? ui.seloAmarelo : ui.seloNeutro]">{{ a.no_ar }} de {{ a.limite }} no ar</span>
              <span v-if="a.pausados" :class="[ui.selo, ui.seloNeutro]">{{ a.pausados }} pausado{{ a.pausados === 1 ? '' : 's' }}</span>
            </div>
          </li>
        </ul>

        <p v-if="!assinaturasFiltradas.length" class="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">Nenhuma assinatura nesta situação.</p>
      </section>
    </template>

    <!-- Limite específico: adicionar ou editar -->
    <GuiaModal
      :show="modalLimite.aberto"
      :title="modalLimite.editando ? `Limite de ${modalLimite.nome}` : 'Limite específico'"
      subtitle="Anúncios no ar desta empresa, no lugar do limite do plano ou da Agzap."
      :travado="modalLimite.salvando"
      @close="modalLimite.aberto = false"
    >
      <div class="space-y-4">
        <div v-if="!modalLimite.editando">
          <label :class="ui.rotulo" for="gp-busca-emp">Empresa</label>
          <div v-if="modalLimite.org" class="flex items-center justify-between gap-2 rounded-md border border-purple-300 dark:border-purple-500/40 bg-purple-50 dark:bg-purple-500/10 px-3 py-2">
            <span class="text-sm text-slate-900 dark:text-white truncate">{{ modalLimite.nome }}</span>
            <button type="button" class="text-xs text-purple-700 dark:text-purple-300 hover:underline shrink-0" @click="modalLimite.org = ''">Trocar</button>
          </div>
          <template v-else>
            <input id="gp-busca-emp" v-model="modalLimite.busca" type="search" :class="ui.input" placeholder="Buscar empresa ou loja">
            <ul class="mt-2 max-h-56 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              <li v-for="a in opcoesEmpresa" :key="a.organization_id">
                <button
                  type="button"
                  class="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                  @click="escolherEmpresa(a)"
                >
                  <p class="text-sm text-slate-900 dark:text-white truncate">{{ nomeLinha(a) }}</p>
                  <p class="text-xs text-slate-500 dark:text-slate-400 truncate">{{ a.no_ar }} de {{ a.limite }} no ar · {{ ORIGEM_LIMITE_GUIA[a.origem_limite] }}</p>
                </button>
              </li>
              <li v-if="!opcoesEmpresa.length" class="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">Nenhuma loja encontrada.</li>
            </ul>
          </template>
        </div>
        <div class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
          <div>
            <label :class="ui.rotulo" for="gp-lim-emp">Anúncios no ar</label>
            <input id="gp-lim-emp" v-model="modalLimite.limite" :class="ui.input" inputmode="numeric" placeholder="20">
          </div>
          <div>
            <label :class="ui.rotulo" for="gp-motivo">Motivo <span class="text-slate-400">(opcional)</span></label>
            <input id="gp-motivo" v-model="modalLimite.motivo" :class="ui.input" maxlength="300" placeholder="Ex.: parceria, plano especial">
          </div>
        </div>
        <p v-if="modalLimite.tentou && erroModalLimite" class="text-xs text-red-600 dark:text-red-400">{{ erroModalLimite }}</p>
      </div>
      <template #footer>
        <button type="button" :class="ui.botao" :disabled="modalLimite.salvando" @click="modalLimite.aberto = false">Cancelar</button>
        <button type="button" :class="ui.botaoPrimario" :disabled="modalLimite.salvando" @click="salvarLimite">
          <span v-if="modalLimite.salvando" class="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          Salvar limite
        </button>
      </template>
    </GuiaModal>

    <GuiaConfirmar
      :show="removendo.aberto"
      title="Remover o limite específico?"
      :itens="removendo.item ? [
        `${nomeLinha(removendo.item)} volta a seguir o limite do plano (ou da Agzap).`,
        'Se passar do limite, os anúncios a mais ficam pausados; a loja escolhe quais voltam.',
      ] : []"
      confirm-label="Remover limite"
      variante="aviso"
      :carregando="removendo.carregando"
      @close="removendo.aberto = false"
      @confirm="remover"
    />
  </div>
</template>
