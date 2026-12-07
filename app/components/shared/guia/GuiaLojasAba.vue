<script setup lang="ts">
/**
 * Aba "Lojas" do Guia comercial: as lojas do guia (e as empresas com o guia
 * liberado que ainda não têm loja), com empresa, categoria, cidade, anúncios,
 * guia liberado, vencimento da assinatura do guia e se está no ar. Liga/desliga o
 * guia da empresa (mesma rota do modal Módulos), renova a assinatura do guia (Pix,
 * dinheiro ou cortesia) e cuida do destaque da loja.
 */
const toast = useToast()
const ui = guiaUi

const lojas = ref<LojaGuia[]>([])
const carregando = ref(true)
const erro = ref('')
const erroConfig = ref(false)

async function carregar() {
  carregando.value = true
  erro.value = ''
  erroConfig.value = false
  try {
    lojas.value = (await guiaApi<{ lojas: LojaGuia[] }>('/api/admin/guia/lojas')).lojas
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível carregar as lojas.')
    erroConfig.value = e instanceof ErroGuia && e.configuracao
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
defineExpose({ carregar })

// ───────── Filtros ─────────
const busca = ref('')
const cidade = ref('')
const situacao = ref<'todas' | 'no_ar' | 'fora' | 'sem_loja' | 'teste' | 'vencida'>('todas')

const chaveCidade = (l: Pick<LojaGuia, 'cidade' | 'estado'>) => `${normalizarGuia(l.cidade)}|${l.estado}`
const rotuloCidade = (l: Pick<LojaGuia, 'cidade' | 'estado'>) => [l.cidade, l.estado].filter(Boolean).join('/') || 'Sem cidade'

const cidades = computed(() => {
  const mapa = new Map<string, { rotulo: string; n: number }>()
  for (const l of lojas.value) {
    const k = chaveCidade(l)
    const c = mapa.get(k) ?? { rotulo: rotuloCidade(l), n: 0 }
    c.n++
    mapa.set(k, c)
  }
  return [...mapa.entries()].map(([valor, c]) => ({ valor, ...c })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
})

const filtradas = computed(() => {
  const q = normalizarGuia(busca.value)
  return lojas.value.filter((l) => {
    if (cidade.value && chaveCidade(l) !== cidade.value) return false
    if (situacao.value === 'no_ar' && !l.no_ar) return false
    if (situacao.value === 'fora' && (l.no_ar || !l.tem_loja)) return false
    if (situacao.value === 'sem_loja' && l.tem_loja) return false
    if (situacao.value === 'teste' && !assinaturaDe(l).emTeste) return false
    if (situacao.value === 'vencida' && l.assinatura_em_dia) return false
    if (q && !normalizarGuia(`${l.empresa_nome ?? ''} ${l.loja_nome ?? ''} ${l.cidade} ${l.segmento ?? ''} ${l.slug ?? ''}`).includes(q)) return false
    return true
  })
})
const temFiltro = computed(() => !!busca.value || !!cidade.value || situacao.value !== 'todas')
function limparFiltros() {
  busca.value = ''
  cidade.value = ''
  situacao.value = 'todas'
}

const numeros = computed(() => ({
  lojas: lojas.value.filter(l => l.tem_loja).length,
  liberadas: lojas.value.filter(l => l.guia_habilitado).length,
  noAr: lojas.value.filter(l => l.no_ar).length,
  publicados: lojas.value.reduce((s, l) => s + l.anuncios_publicados, 0),
  destaques: lojas.value.filter(l => destaqueVigenteGuia(l)).length,
  vencidas: lojas.value.filter(l => l.tem_loja && !l.assinatura_em_dia).length,
}))

// ───────── Auxiliares ─────────
const nomeEmpresa = (l: LojaGuia) => l.empresa_nome || l.loja_nome || 'Empresa sem nome'
const inicial = (l: LojaGuia) => nomeEmpresa(l).trim().charAt(0).toUpperCase() || '?'

/** Por que a loja não aparece no guia (só dado real) */
function motivoFora(l: LojaGuia): string {
  if (!l.tem_loja) return 'Loja ainda não criada'
  if (!l.guia_habilitado) return 'Guia desligado para a empresa'
  if (l.empresa_ativa === false) return 'Empresa desativada na Agzap'
  if (!l.segmento_id) return 'Tipo de negócio não escolhido'
  if (!l.assinatura_em_dia) return l.assinatura ? 'Assinatura vencida' : 'Sem assinatura'
  return 'Fora do guia'
}

/** Vencimento da assinatura do guia (textos da coluna "Vencimento" da Agzap) */
const assinaturaDe = (l: LojaGuia) => situacaoAssinaturaGuia(l.assinatura)

/** Loja no ar com o estado atual (mesma regra da rota) */
function calcularNoAr(l: LojaGuia): boolean {
  return l.guia_habilitado && l.tem_loja && l.empresa_ativa !== false && !!l.segmento_id && l.assinatura_em_dia
}

function paraAlvo(l: LojaGuia): AlvoGuia {
  return {
    tipo: 'loja',
    id: l.organization_id,
    organization_id: l.organization_id,
    titulo: l.loja_nome || nomeEmpresa(l),
    tipo_catalogo: null,
    loja_nome: l.loja_nome,
    empresa_nome: l.empresa_nome,
    cidade: rotuloCidade(l),
    imagem_url: l.logo_url,
    slug: l.slug,
    no_ar: l.no_ar,
    is_featured: l.is_featured,
    featured_until: l.featured_until,
    featured_at: l.featured_at,
  }
}

function aplicarDestaque(orgId: string, estado: EstadoDestaqueGuia) {
  lojas.value = lojas.value.map(l => (l.organization_id === orgId ? { ...l, ...estado } : l))
}

// ───────── Guia liberado (public.empresas.guia_habilitado) ─────────
const confirmarGuia = ref<{ loja: LojaGuia; ligar: boolean } | null>(null)
const salvandoGuia = ref(false)

const itensConfirmarGuia = computed(() => {
  const c = confirmarGuia.value
  if (!c) return []
  if (c.ligar) {
    return [
      'A empresa passa a ter o Guia comercial (o mesmo interruptor "Guia comercial" do modal Módulos).',
      c.loja.tem_loja
        ? 'A loja volta ao guia se já tiver tipo de negócio escolhido.'
        : 'A loja é criada agora, com o nome, o WhatsApp e o endereço da empresa. No primeiro acesso ao guia, a empresa escolhe o tipo de negócio e a loja entra no ar.',
      'Nada muda no app da Agzap.',
    ]
  }
  return [
    'A loja e os anúncios saem do guia na hora, e a empresa deixa de conseguir editar a loja.',
    'Nada é apagado: ao ligar de novo, tudo volta como estava.',
    'Nada muda no app da Agzap.',
  ]
})

async function salvarGuia() {
  const c = confirmarGuia.value
  if (!c || salvandoGuia.value) return
  salvandoGuia.value = true
  try {
    const r = await guiaApi<{ lojaGuia?: string; avisoLojaGuia?: string | null } | undefined>('/api/admin/modulos', { method: 'POST', body: { clienteId: c.loja.organization_id, guiaHabilitado: c.ligar } })
    lojas.value = lojas.value.map(l => (l.organization_id === c.loja.organization_id
      ? { ...l, guia_habilitado: c.ligar, no_ar: calcularNoAr({ ...l, guia_habilitado: c.ligar }) }
      : l))
    toast.success(c.ligar ? `Guia ligado: ${nomeEmpresa(c.loja)}` : `Guia desligado: ${nomeEmpresa(c.loja)}`)
    if (r?.lojaGuia === 'falhou' && r.avisoLojaGuia) toast.warning(r.avisoLojaGuia)
    confirmarGuia.value = null
    // Loja criada agora: recarrega para mostrar a linha com os dados da loja
    if (r?.lojaGuia === 'criada') carregar()
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível alterar o guia da empresa.'))
  } finally {
    salvandoGuia.value = false
  }
}

// ───────── Destaque da loja ─────────
const destacando = ref<AlvoGuia | null>(null)
const tirando = ref<LojaGuia | null>(null)
const salvandoTirar = ref(false)

async function tirarDestaque() {
  const l = tirando.value
  if (!l || salvandoTirar.value) return
  salvandoTirar.value = true
  try {
    const estado = await guiaApi<EstadoDestaqueGuia>('/api/admin/guia/destaque', { method: 'POST', body: { tipo: 'loja', id: l.organization_id, acao: 'tirar' } })
    aplicarDestaque(l.organization_id, estado)
    toast.success(`Destaque removido: ${l.loja_nome || nomeEmpresa(l)}`)
    tirando.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível tirar o destaque.'))
  } finally {
    salvandoTirar.value = false
  }
}

function aoSalvarDestaque(estado: EstadoDestaqueGuia) {
  if (destacando.value) aplicarDestaque(destacando.value.id, estado)
  destacando.value = null
}

// ───────── Renovar a assinatura do guia ─────────
const renovando = ref<LojaGuia | null>(null)

function aoRenovar(a: Pick<AssinaturaGuia, 'status' | 'plano' | 'periodo' | 'renova_em' | 'teste_ate'>) {
  const alvo = renovando.value
  renovando.value = null
  if (!alvo) return
  lojas.value = lojas.value.map((l) => {
    if (l.organization_id !== alvo.organization_id) return l
    const assinatura: AssinaturaGuia = {
      stripe_subscription_id: l.assinatura?.stripe_subscription_id ?? null,
      cancela_no_fim: l.assinatura?.cancela_no_fim ?? false,
      ...a,
    }
    const nova = { ...l, assinatura, assinatura_em_dia: !situacaoAssinaturaGuia(assinatura).foraDoAr }
    return { ...nova, no_ar: calcularNoAr(nova) }
  })
}

// ───────── Mais opções (⋯): app Agzap e módulos (07/12/2026, pedido do dono) ─────────
// A conta que veio pelo guia nasce sem o app (empresas.app_agzap_habilitado = false).
// "Liberar o app Agzap" liga a mesma chave do modal Módulos; os outros módulos
// (Delivery, CRM...) ficam no modal Módulos, aberto em Clientes por "Módulos do app".
const menuLoja = ref<LojaGuia | null>(null)
const liberandoApp = ref<LojaGuia | null>(null)
const salvandoApp = ref(false)

function pedirLiberarApp(l: LojaGuia) {
  menuLoja.value = null
  liberandoApp.value = l
}

async function liberarApp() {
  const l = liberandoApp.value
  if (!l || salvandoApp.value) return
  salvandoApp.value = true
  try {
    await guiaApi('/api/admin/modulos', { method: 'POST', body: { clienteId: l.organization_id, appAgzapHabilitado: true } })
    lojas.value = lojas.value.map(x => (x.organization_id === l.organization_id ? { ...x, app_agzap: true } : x))
    toast.success(`App Agzap liberado: ${nomeEmpresa(l)}. Os módulos ficam em ⋯ › Módulos do app.`)
    liberandoApp.value = null
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível liberar o app Agzap.'))
  } finally {
    salvandoApp.value = false
  }
}

/** Abre Clientes com o modal Módulos desta empresa (admin.vue lê ?modulos=) */
function abrirModulosApp(l: LojaGuia) {
  menuLoja.value = null
  navigateTo({ path: '/admin', query: { modulos: l.organization_id } })
}

const linkLojaNoGuia = (l: LojaGuia) => (l.slug ? `${enderecoGuia() || 'https://guia.agzap.com.br'}/loja/${l.slug}` : null)

const itensLiberarApp = [
  'A empresa vira cliente do app Agzap: entra em app.agzap.com.br com o mesmo e-mail e senha do guia.',
  'Sem plano pago, o app abre na tela de assinatura: ela escolhe o plano e paga, ou você renova em Clientes.',
  'Com o app pago em dia, o guia fica incluído. A loja e os anúncios continuam como estão.',
  'Ela sai da aba Guia de Clientes e passa a contar como cliente Agzap. Delivery e os outros módulos ligam em ⋯ › Módulos do app.',
]

// ───────── Nova empresa (convite ou cadastro feito pelo admin) ─────────
const novaEmpresa = ref<'convite' | 'cadastro' | null>(null)
const modoNovaEmpresa = ref<'convite' | 'cadastro'>('convite')
function abrirNovaEmpresa(modo: 'convite' | 'cadastro') {
  modoNovaEmpresa.value = modo
  novaEmpresa.value = modo
}
</script>

<template>
  <div class="space-y-4">
    <!-- Trazer empresas para o guia -->
    <div class="flex flex-col sm:flex-row sm:items-center gap-2">
      <p class="text-xs text-slate-500 dark:text-slate-400 sm:flex-1">
        Mande um convite com o cadastro já preenchido, ou cadastre a empresa você mesmo. Já é cliente da Agzap? Ligue o "Guia comercial" em Clientes › Módulos: a loja é criada na hora.
      </p>
      <div class="grid grid-cols-2 sm:flex gap-2">
        <button type="button" :class="ui.botao" @click="abrirNovaEmpresa('cadastro')">
          <i class="fa-solid fa-user-plus text-xs" aria-hidden="true" />Cadastrar empresa
        </button>
        <button type="button" :class="ui.botaoPrimario" @click="abrirNovaEmpresa('convite')">
          <i class="fa-solid fa-paper-plane text-xs" aria-hidden="true" />Convidar empresa
        </button>
      </div>
    </div>

    <!-- Números -->
    <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
      <div v-for="n in [
        { rotulo: 'Lojas criadas', valor: numeros.lojas, icone: 'fa-store text-purple-500' },
        { rotulo: 'Guia liberado', valor: numeros.liberadas, icone: 'fa-toggle-on text-emerald-500' },
        { rotulo: 'No ar no guia', valor: numeros.noAr, icone: 'fa-eye text-blue-500' },
        { rotulo: 'Anúncios publicados', valor: numeros.publicados, icone: 'fa-tags text-amber-500' },
        { rotulo: 'Lojas em destaque', valor: numeros.destaques, icone: 'fa-star text-amber-500' },
        { rotulo: 'Assinatura vencida', valor: numeros.vencidas, icone: 'fa-calendar-xmark text-red-500' },
      ]" :key="n.rotulo" :class="[ui.card, 'px-4 py-3']">
        <p class="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><i class="fa-solid text-[11px]" :class="n.icone" aria-hidden="true" />{{ n.rotulo }}</p>
        <p class="mt-1 text-xl font-medium tabular-nums text-slate-900 dark:text-white">
          <span v-if="carregando" class="inline-block h-6 w-10 rounded bg-slate-100 dark:bg-white/5 animate-pulse align-middle" />
          <template v-else>{{ n.valor }}</template>
        </p>
      </div>
    </div>

    <!-- Busca e filtros -->
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar empresa, loja, categoria...">
      </div>
      <select v-model="cidade" :class="[ui.input, 'w-auto min-w-0 flex-1 sm:flex-none sm:w-56']" aria-label="Filtrar por cidade">
        <option value="">Todas as cidades</option>
        <option v-for="c in cidades" :key="c.valor" :value="c.valor">{{ c.rotulo }} ({{ c.n }})</option>
      </select>
      <select v-model="situacao" :class="[ui.input, 'w-auto min-w-0 flex-1 sm:flex-none sm:w-48']" aria-label="Filtrar por situação">
        <option value="todas">Todas as situações</option>
        <option value="no_ar">No ar no guia</option>
        <option value="fora">Fora do guia</option>
        <option value="sem_loja">Sem loja criada</option>
        <option value="teste">Em teste grátis</option>
        <option value="vencida">Assinatura vencida</option>
      </select>
      <button v-if="temFiltro" type="button" class="text-xs font-normal text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline" @click="limparFiltros">Limpar</button>
      <button type="button" :class="[ui.botao, 'w-10 px-0 ml-auto']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
        <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
      </button>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="ui.card">
      <!-- Carregando -->
      <div v-if="carregando && !lojas.length" class="p-4 space-y-3">
        <div v-for="i in 4" :key="i" class="flex items-center gap-3">
          <div class="size-10 rounded-md bg-slate-100 dark:bg-white/5 animate-pulse shrink-0" />
          <div class="flex-1 space-y-1.5">
            <div class="h-3.5 w-1/3 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
            <div class="h-3 w-1/4 rounded bg-slate-100 dark:bg-white/5 animate-pulse" />
          </div>
        </div>
      </div>

      <!-- Vazio -->
      <div v-else-if="!filtradas.length" class="px-5 py-14 text-center">
        <i class="fa-solid fa-store text-slate-300 dark:text-slate-700 text-3xl mb-3 block" aria-hidden="true" />
        <p v-if="temFiltro" class="text-sm text-slate-500 dark:text-slate-400">
          Nenhuma loja com esses filtros. <button type="button" class="underline" @click="limparFiltros">Limpar filtros</button>
        </p>
        <template v-else>
          <p class="text-sm text-slate-700 dark:text-slate-200">Nenhuma loja no guia ainda.</p>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            O guia de uma empresa liga em Clientes › Módulos ("Guia comercial"). Empresas que se cadastram pelo guia já entram aqui.
          </p>
        </template>
      </div>

      <template v-else>
        <!-- Cabeçalho (telas largas) -->
        <div class="hidden xl:flex items-center gap-3 px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-white/[0.02]">
          <span :class="[ui.colHead, 'flex-1 min-w-0 pl-[3.25rem]']">Empresa e loja</span>
          <span :class="[ui.colHead, 'hidden 2xl:block w-40 shrink-0']">Categoria</span>
          <span :class="[ui.colHead, 'hidden 2xl:block w-36 shrink-0']">Cidade</span>
          <span :class="[ui.colHead, 'hidden 2xl:block w-24 shrink-0 text-right']">Anúncios</span>
          <span :class="[ui.colHead, 'w-28 shrink-0']">Guia</span>
          <span :class="[ui.colHead, 'w-44 shrink-0']">Vencimento</span>
          <span :class="[ui.colHead, 'w-36 shrink-0']">No guia</span>
          <span :class="[ui.colHead, 'w-52 shrink-0 text-right']">Destaque</span>
          <span class="w-8 shrink-0" aria-hidden="true" />
        </div>

        <ul class="divide-y divide-slate-100 dark:divide-slate-800">
          <li v-for="l in filtradas" :key="l.organization_id" class="flex flex-col xl:flex-row xl:items-center gap-3 px-3 sm:px-4 py-3">
            <!-- Empresa e loja -->
            <div class="flex items-center gap-3 min-w-0 flex-1">
              <div class="size-10 rounded-md overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                <img v-if="l.logo_url" :src="l.logo_url" :alt="l.loja_nome || ''" class="size-full object-contain p-0.5" loading="lazy">
                <span v-else class="text-sm text-slate-500 dark:text-slate-400">{{ inicial(l) }}</span>
              </div>
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-900 dark:text-white truncate">{{ nomeEmpresa(l) }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 truncate">
                  <template v-if="l.tem_loja">
                    Loja: {{ l.loja_nome }}<span v-if="l.slug" class="text-slate-400"> · /loja/{{ l.slug }}</span>
                  </template>
                  <template v-else>Sem loja criada</template>
                </p>
                <!-- O que não cabe nas colunas desta largura -->
                <p class="2xl:hidden text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {{ l.segmento || 'Sem categoria' }} · {{ rotuloCidade(l) }} · {{ l.anuncios_publicados }}/{{ l.anuncios }} anúncios
                </p>
                <div v-if="l.origem_cadastro === 'guia' || l.app_agzap" class="mt-1 flex flex-wrap gap-1">
                  <span v-if="l.origem_cadastro === 'guia'" :class="[ui.selo, ui.seloRoxo]" title="Cadastro feito pelo guia">Veio pelo guia</span>
                  <span v-if="l.app_agzap" :class="[ui.selo, ui.seloVerde]" title="Tem acesso ao app Agzap"><i class="fa-solid fa-mobile-screen-button text-[9px]" aria-hidden="true" />App Agzap</span>
                </div>
              </div>
              <!-- Mais opções (telas estreitas: na linha da empresa) -->
              <button type="button" :class="[ui.icone, 'ml-auto xl:hidden']" title="Mais opções" aria-label="Mais opções da empresa" @click="menuLoja = l">
                <i class="fa-solid fa-ellipsis-vertical text-sm" aria-hidden="true" />
              </button>
            </div>

            <div class="hidden 2xl:block w-40 shrink-0 text-sm truncate" :class="l.segmento ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400'">
              {{ l.segmento || (l.tem_loja ? 'Não escolhida' : '—') }}
            </div>
            <div class="hidden 2xl:block w-36 shrink-0 text-sm text-slate-600 dark:text-slate-300 truncate">{{ rotuloCidade(l) }}</div>
            <div class="hidden 2xl:block w-24 shrink-0 text-right text-sm tabular-nums">
              <template v-if="l.tem_loja">
                <span class="text-slate-900 dark:text-white">{{ l.anuncios_publicados }}</span>
                <span class="text-xs text-slate-400"> / {{ l.anuncios }}</span>
                <p v-if="l.max_anuncios !== null" class="text-[11px] text-slate-400">máx. {{ l.max_anuncios }}</p>
              </template>
              <span v-else class="text-slate-400">—</span>
            </div>

            <!-- Guia liberado -->
            <div class="xl:w-28 shrink-0 flex items-center gap-2">
              <button
                type="button"
                role="switch"
                :aria-checked="l.guia_habilitado"
                class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
                :class="l.guia_habilitado ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'"
                :title="l.guia_habilitado ? 'Desligar o guia desta empresa' : 'Ligar o guia desta empresa'"
                @click="confirmarGuia = { loja: l, ligar: !l.guia_habilitado }"
              >
                <span class="inline-block size-4 rounded-full bg-white shadow transition-transform" :class="l.guia_habilitado ? 'translate-x-[18px]' : 'translate-x-0.5'" />
              </button>
              <span class="text-xs text-slate-600 dark:text-slate-300">{{ l.guia_habilitado ? 'Liberado' : 'Desligado' }}</span>
            </div>

            <!-- Vencimento da assinatura do guia -->
            <div class="xl:w-44 shrink-0 flex items-center gap-2 min-w-0">
              <template v-if="l.tem_loja || l.assinatura">
                <div class="min-w-0">
                  <p class="text-sm truncate" :class="assinaturaDe(l).cls" :title="assinaturaDe(l).vencimento ? `Vencimento: ${fmtDataGuia(assinaturaDe(l).vencimento)}` : undefined">
                    {{ assinaturaDe(l).rotulo }}
                  </p>
                  <p class="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    <span v-if="assinaturaDe(l).emTeste" class="text-purple-600 dark:text-purple-300">Teste grátis</span>
                    <span v-else-if="assinaturaDe(l).stripe">Cartão (Stripe)</span>
                    <span v-else-if="l.assinatura">Pix ou dinheiro</span>
                    <template v-if="assinaturaDe(l).vencimento"> · {{ fmtDataGuia(assinaturaDe(l).vencimento) }}</template>
                  </p>
                </div>
                <button
                  type="button"
                  class="ml-auto xl:ml-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-normal border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                  title="Renovar a assinatura do guia"
                  @click="renovando = l"
                >
                  <i class="fa-solid fa-rotate-right text-[10px] text-purple-500" aria-hidden="true" />Renovar
                </button>
              </template>
              <span v-else class="text-xs text-slate-400">—</span>
            </div>

            <!-- No guia -->
            <div class="xl:w-36 shrink-0">
              <span v-if="l.no_ar" :class="[ui.selo, ui.seloVerde]"><i class="fa-solid fa-eye text-[9px]" aria-hidden="true" />No ar</span>
              <span v-else :class="[ui.selo, ui.seloNeutro]" :title="motivoFora(l)"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />{{ motivoFora(l) }}</span>
            </div>

            <!-- Destaque -->
            <div class="xl:w-52 shrink-0 flex flex-wrap items-center xl:justify-end gap-1.5">
              <template v-if="l.tem_loja">
                <span v-if="destaqueVigenteGuia(l)" :class="[ui.selo, ui.seloAmarelo]" :title="situacaoDestaque(l).rotulo">
                  <i class="fa-solid fa-star text-[9px]" aria-hidden="true" />{{ l.featured_until ? `até ${fmtDataGuia(l.featured_until, 'diaMes')}` : 'sem prazo' }}
                </span>
                <span v-else-if="l.is_featured" :class="[ui.selo, ui.seloNeutro]">Destaque vencido</span>
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-normal border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  @click="destacando = paraAlvo(l)"
                >
                  <i class="fa-solid text-[10px] text-amber-500" :class="destaqueVigenteGuia(l) ? 'fa-calendar-plus' : 'fa-star'" aria-hidden="true" />
                  {{ destaqueVigenteGuia(l) ? 'Estender' : 'Destacar' }}
                </button>
                <button
                  v-if="l.is_featured"
                  type="button"
                  :class="ui.icone"
                  title="Tirar destaque"
                  aria-label="Tirar destaque"
                  @click="tirando = l"
                >
                  <i class="fa-solid fa-xmark text-xs" aria-hidden="true" />
                </button>
              </template>
              <span v-else class="text-xs text-slate-400">—</span>
            </div>

            <!-- Mais opções (telas largas: última coluna) -->
            <div class="hidden xl:flex w-8 shrink-0 justify-end">
              <button type="button" :class="ui.icone" title="Mais opções" aria-label="Mais opções da empresa" @click="menuLoja = l">
                <i class="fa-solid fa-ellipsis-vertical text-sm" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <p class="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
      <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
      <span>"Liberado" é o interruptor "Guia comercial" do modal Módulos da empresa. A loja só aparece no guia com o guia liberado, a empresa ativa, o tipo de negócio escolhido e a assinatura do guia em dia (toda loja nova ganha 2 dias de teste grátis; vencida, fica 1 dia de folga e depois sai do guia até ser renovada).</span>
    </p>

    <!-- Ligar / desligar o guia da empresa -->
    <GuiaConfirmar
      :show="!!confirmarGuia"
      :title="confirmarGuia?.ligar ? `Ligar o guia de ${confirmarGuia ? nomeEmpresa(confirmarGuia.loja) : ''}?` : `Desligar o guia de ${confirmarGuia ? nomeEmpresa(confirmarGuia.loja) : ''}?`"
      :itens="itensConfirmarGuia"
      :confirm-label="confirmarGuia?.ligar ? 'Ligar o guia' : 'Desligar o guia'"
      :variante="confirmarGuia?.ligar ? 'normal' : 'perigo'"
      :carregando="salvandoGuia"
      @close="confirmarGuia = null"
      @confirm="salvarGuia"
    />

    <!-- Mais opções da empresa (⋯) -->
    <GuiaModal
      :show="!!menuLoja"
      :title="menuLoja ? nomeEmpresa(menuLoja) : ''"
      :subtitle="menuLoja?.tem_loja ? `Loja: ${menuLoja.loja_nome}` : 'Sem loja criada'"
      max-width="max-w-md"
      @close="menuLoja = null"
    >
      <div v-if="menuLoja" class="space-y-2">
        <p :class="ui.rotulo">App Agzap</p>
        <button
          v-if="!menuLoja.app_agzap"
          type="button"
          class="w-full flex items-start gap-3 rounded-lg border border-purple-200 dark:border-purple-500/30 bg-purple-50/60 dark:bg-purple-500/10 px-3.5 py-3 text-left hover:bg-purple-50 dark:hover:bg-purple-500/15 transition-colors"
          @click="pedirLiberarApp(menuLoja)"
        >
          <i class="fa-solid fa-mobile-screen-button mt-0.5 text-purple-600 dark:text-purple-300" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-sm text-slate-900 dark:text-white">Liberar o app Agzap</span>
            <span class="block text-xs font-light text-slate-500 dark:text-slate-400">Hoje a conta é só do guia. Ela vira cliente do app, com o mesmo e-mail e senha.</span>
          </span>
        </button>
        <div v-else class="flex items-start gap-3 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 px-3.5 py-3">
          <i class="fa-solid fa-circle-check mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-sm text-slate-900 dark:text-white">App Agzap liberado</span>
            <span class="block text-xs font-light text-slate-500 dark:text-slate-400">A conta usa o app e o guia. Para tirar o app, use o interruptor "App Agzap" em Módulos do app.</span>
          </span>
        </div>
        <button
          type="button"
          class="w-full flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          @click="abrirModulosApp(menuLoja)"
        >
          <i class="fa-solid fa-puzzle-piece mt-0.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          <span class="min-w-0">
            <span class="block text-sm text-slate-900 dark:text-white">Módulos do app</span>
            <span class="block text-xs font-light text-slate-500 dark:text-slate-400">Delivery, CRM, agenda e os outros módulos. Abre em Clientes.</span>
          </span>
        </button>

        <template v-if="linkLojaNoGuia(menuLoja)">
          <p :class="[ui.rotulo, 'pt-2']">Guia</p>
          <a
            :href="linkLojaNoGuia(menuLoja)!"
            target="_blank"
            rel="noopener"
            class="w-full flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <i class="fa-solid fa-arrow-up-right-from-square mt-0.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span class="min-w-0">
              <span class="block text-sm text-slate-900 dark:text-white">Ver a loja no guia</span>
              <span class="block text-xs font-light text-slate-500 dark:text-slate-400 truncate">/loja/{{ menuLoja.slug }}</span>
            </span>
          </a>
        </template>
      </div>
    </GuiaModal>

    <!-- Liberar o app Agzap -->
    <GuiaConfirmar
      :show="!!liberandoApp"
      :title="`Liberar o app Agzap para ${liberandoApp ? nomeEmpresa(liberandoApp) : ''}?`"
      :itens="itensLiberarApp"
      confirm-label="Liberar o app Agzap"
      :carregando="salvandoApp"
      @close="liberandoApp = null"
      @confirm="liberarApp"
    />

    <!-- Renovar a assinatura do guia -->
    <GuiaRenovarAssinaturaModal :show="!!renovando" :loja="renovando" @close="renovando = null" @renovada="aoRenovar" />

    <!-- Convidar / cadastrar empresa -->
    <GuiaNovaEmpresaModal :show="!!novaEmpresa" :modo="modoNovaEmpresa" @close="novaEmpresa = null" @cadastrada="carregar" />

    <!-- Destaque -->
    <GuiaDestaqueModal :show="!!destacando" :alvo="destacando" @close="destacando = null" @salvo="aoSalvarDestaque" />
    <GuiaConfirmar
      :show="!!tirando"
      :title="`Tirar o destaque de ${tirando?.loja_nome || ''}?`"
      :itens="['A loja volta para a ordem normal no guia.', 'Dá para destacar de novo quando quiser.']"
      confirm-label="Tirar destaque"
      variante="aviso"
      :carregando="salvandoTirar"
      @close="tirando = null"
      @confirm="tirarDestaque"
    />
  </div>
</template>
