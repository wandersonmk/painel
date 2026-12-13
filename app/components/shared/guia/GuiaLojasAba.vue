<script setup lang="ts">
/**
 * Aba "Lojas" do Guia comercial: as lojas do guia (e as empresas com o guia
 * liberado que ainda não têm loja). Redesenhada em 13/12/2026 (prévia aprovada pelo
 * dono): nomes inteiros, cartões do topo que filtram a lista, PDF geral (com o
 * filtro da tela) e o detalhe da loja num painel lateral (GuiaLojaDetalhe), com a
 * empresa, a assinatura, o movimento, os anúncios e a moderação.
 * As janelas de ligar/desligar o guia, renovar, destacar e o menu ⋯ continuam aqui
 * e servem tanto a lista quanto o detalhe.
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

// ───────── Filtros (os cartões do topo e a lista de situações filtram igual) ─────────
type Situacao = 'todas' | 'lojas' | 'liberado' | 'no_ar' | 'anuncios' | 'destaque' | 'vencida' | 'fora' | 'sem_loja' | 'teste' | 'moderados'
const NOMES_FILTRO: Record<Situacao, string> = {
  todas: 'Todas as lojas',
  lojas: 'Lojas criadas',
  liberado: 'Guia liberado',
  no_ar: 'No ar no guia',
  anuncios: 'Com anúncio publicado',
  destaque: 'Lojas em destaque',
  vencida: 'Assinatura vencida',
  fora: 'Fora do guia',
  sem_loja: 'Sem loja criada',
  teste: 'Em teste grátis',
  moderados: 'Com anúncio banido ou em análise',
}

const busca = ref('')
const cidade = ref('')
const situacao = ref<Situacao>('todas')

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

/** Vencimento da assinatura do guia (textos da coluna "Vencimento" da Agzap) */
const assinaturaDe = (l: LojaGuia) => situacaoAssinaturaGuia(l.assinatura)

/** A loja entra no filtro de situação? (o mesmo teste dos números dos cartões) */
function passaSituacao(l: LojaGuia, s: Situacao): boolean {
  switch (s) {
    case 'lojas': return l.tem_loja
    case 'liberado': return l.guia_habilitado
    case 'no_ar': return l.no_ar
    case 'anuncios': return l.anuncios_publicados > 0
    case 'destaque': return destaqueVigenteGuia(l)
    case 'vencida': return l.tem_loja && !l.assinatura_em_dia
    case 'fora': return l.tem_loja && !l.no_ar
    case 'sem_loja': return !l.tem_loja
    case 'teste': return assinaturaDe(l).emTeste
    case 'moderados': return l.anuncios_banidos + l.anuncios_analise > 0
    default: return true
  }
}

const filtradas = computed(() => {
  const q = normalizarGuia(busca.value)
  return lojas.value.filter((l) => {
    if (cidade.value && chaveCidade(l) !== cidade.value) return false
    if (!passaSituacao(l, situacao.value)) return false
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
/** Cartão do topo: liga o filtro; clicar de novo tira */
function filtrarPor(s: Situacao) {
  situacao.value = situacao.value === s ? 'todas' : s
}

const numeros = computed(() => ({
  lojas: lojas.value.filter(l => passaSituacao(l, 'lojas')).length,
  liberado: lojas.value.filter(l => passaSituacao(l, 'liberado')).length,
  no_ar: lojas.value.filter(l => passaSituacao(l, 'no_ar')).length,
  publicados: lojas.value.reduce((s, l) => s + l.anuncios_publicados, 0),
  destaque: lojas.value.filter(l => passaSituacao(l, 'destaque')).length,
  vencida: lojas.value.filter(l => passaSituacao(l, 'vencida')).length,
}))

const CARTOES: Array<{ filtro: Situacao; rotulo: string; icone: string; valor: () => number; alerta?: boolean }> = [
  { filtro: 'lojas', rotulo: 'Lojas criadas', icone: 'fa-store text-purple-500', valor: () => numeros.value.lojas },
  { filtro: 'liberado', rotulo: 'Guia liberado', icone: 'fa-toggle-on text-emerald-500', valor: () => numeros.value.liberado },
  { filtro: 'no_ar', rotulo: 'No ar no guia', icone: 'fa-eye text-blue-500', valor: () => numeros.value.no_ar },
  { filtro: 'anuncios', rotulo: 'Anúncios publicados', icone: 'fa-tags text-amber-500', valor: () => numeros.value.publicados },
  { filtro: 'destaque', rotulo: 'Lojas em destaque', icone: 'fa-star text-amber-500', valor: () => numeros.value.destaque },
  { filtro: 'vencida', rotulo: 'Assinatura vencida', icone: 'fa-calendar-xmark text-red-500', valor: () => numeros.value.vencida, alerta: true },
]

const tituloLista = computed(() => {
  const n = filtradas.value.length
  const qtd = `${n} ${n === 1 ? 'loja' : 'lojas'}`
  if (!temFiltro.value) return `Todas as lojas · ${n}`
  return situacao.value !== 'todas' ? `${qtd} · ${NOMES_FILTRO[situacao.value].toLowerCase()}` : qtd
})

// ───────── Auxiliares ─────────
const nomeEmpresa = (l: LojaGuia) => l.empresa_nome || l.loja_nome || 'Empresa sem nome'
const nomeLoja = (l: LojaGuia) => l.loja_nome || nomeEmpresa(l)
function iniciais(l: LojaGuia) {
  const t = nomeLoja(l)
  const ps = t.split(/\s+/).filter(p => p.length > 2)
  return (ps.length ? ps : t.split(/\s+/)).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || '?'
}
const CORES_INICIAIS = [
  'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300',
  'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  'bg-pink-100 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300',
  'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
]
const corIniciais = (l: LojaGuia) => CORES_INICIAIS[[...l.organization_id].reduce((s, c) => s + c.charCodeAt(0), 0) % CORES_INICIAIS.length]

/** Por que a loja não aparece no guia (só dado real) */
function motivoFora(l: LojaGuia): string {
  if (!l.tem_loja) return 'Loja ainda não criada'
  if (!l.guia_habilitado) return 'Guia desligado para a empresa'
  if (l.empresa_ativa === false) return 'Empresa desativada na Agzap'
  if (!l.segmento_id) return 'Tipo de negócio não escolhido'
  if (!l.assinatura_em_dia) return l.assinatura ? 'Assinatura vencida' : 'Sem assinatura'
  return 'Fora do guia'
}

function formaPagamento(l: LojaGuia): string {
  const s = assinaturaDe(l)
  if (s.emTeste) return 'Teste grátis'
  if (s.stripe) return 'Cartão (Stripe)'
  return l.assinatura ? 'Pix ou dinheiro' : ''
}
/** Linha da assinatura: "Em dia · 20 dias", "Vence amanhã", "Vencida há 2 dias" */
function rotuloAssinatura(l: LojaGuia): { texto: string; cls: string; data: string } {
  const s = assinaturaDe(l)
  if (!l.assinatura) return { texto: 'Sem assinatura', cls: 'text-red-600 dark:text-red-400', data: '' }
  const venc = s.vencimento ? fmtDataGuia(s.vencimento) : ''
  if (s.dias === null) return { texto: s.foraDoAr ? 'Faça renovação' : 'Sem vencimento', cls: s.cls, data: '' }
  if (s.dias < 0) {
    const ha = -s.dias
    return { texto: `Vencida há ${ha} ${ha === 1 ? 'dia' : 'dias'}`, cls: 'text-red-600 dark:text-red-400', data: `Venceu ${venc}` }
  }
  if (s.dias === 0) return { texto: 'Vence hoje', cls: 'text-amber-700 dark:text-amber-400', data: `Vence ${venc}` }
  if (s.dias === 1) return { texto: 'Vence amanhã', cls: 'text-amber-700 dark:text-amber-400', data: `Vence ${venc}` }
  if (s.dias <= 3) return { texto: `Vence em ${s.dias} dias`, cls: 'text-amber-700 dark:text-amber-400', data: `Vence ${venc}` }
  return { texto: `Em dia · ${s.dias} dias`, cls: 'text-slate-700 dark:text-slate-200', data: `Vence ${venc}` }
}
/** Renovar aparece na linha quando a assinatura venceu ou vence em até 3 dias */
function pedeRenovar(l: LojaGuia): boolean {
  if (!l.tem_loja && !l.assinatura) return false
  const s = assinaturaDe(l)
  return !l.assinatura || s.foraDoAr || (s.dias !== null && s.dias <= 3)
}

/** Loja no ar com o estado atual (mesma regra da rota) */
function calcularNoAr(l: LojaGuia): boolean {
  return l.guia_habilitado && l.tem_loja && l.empresa_ativa !== false && !!l.segmento_id && l.assinatura_em_dia
}

function paraAlvo(l: LojaGuia): AlvoGuia {
  return {
    tipo: 'loja',
    id: l.organization_id,
    organization_id: l.organization_id,
    titulo: nomeLoja(l),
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

// ───────── Detalhe da loja (painel lateral) ─────────
const aberta = ref<string | null>(null)
/** A loja do painel vem da lista (assinatura, destaque e guia mudam aqui e lá ao mesmo tempo) */
const lojaAberta = computed(() => lojas.value.find(l => l.organization_id === aberta.value) ?? null)
// As setas andam na lista filtrada; se a loja aberta saiu do filtro, andam na lista toda
const listaDasSetas = computed(() => (filtradas.value.some(l => l.organization_id === aberta.value) ? filtradas.value : lojas.value))
const posicaoAberta = computed(() => {
  const i = listaDasSetas.value.findIndex(l => l.organization_id === aberta.value)
  return { atual: i + 1, total: listaDasSetas.value.length }
})
function andar(passo: number) {
  const i = listaDasSetas.value.findIndex(l => l.organization_id === aberta.value)
  const alvo = listaDasSetas.value[i + passo]
  if (alvo) aberta.value = alvo.organization_id
}
function aoContar(org: string, c: Pick<LojaGuia, 'anuncios' | 'anuncios_publicados' | 'anuncios_analise' | 'anuncios_banidos' | 'banimentos'>) {
  lojas.value = lojas.value.map(l => (l.organization_id === org ? { ...l, ...c } : l))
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

function pedirGuia(l: LojaGuia, ligar: boolean) {
  confirmarGuia.value = { loja: l, ligar }
}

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
    toast.success(`Destaque removido: ${nomeLoja(l)}`)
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
  aberta.value = null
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

// ───────── PDF geral (as lojas da lista, com o filtro da tela) ─────────
const gerandoPdf = ref(false)
async function exportarPdf() {
  if (gerandoPdf.value) return
  gerandoPdf.value = true
  try {
    const lista = filtradas.value
    const partes = [
      situacao.value !== 'todas' ? NOMES_FILTRO[situacao.value] : '',
      cidade.value ? cidades.value.find(c => c.valor === cidade.value)?.rotulo ?? '' : '',
      busca.value ? `busca "${busca.value}"` : '',
    ].filter(Boolean)
    const vencidas = lista.filter(l => passaSituacao(l, 'vencida')).length
    await pdfLojasGuia({
      filtro: partes.length ? partes.join(' · ') : 'Todas as lojas',
      numeros: [
        { rotulo: 'Lojas criadas', valor: lista.filter(l => l.tem_loja).length },
        { rotulo: 'Guia liberado', valor: lista.filter(l => l.guia_habilitado).length },
        { rotulo: 'No ar', valor: lista.filter(l => l.no_ar).length },
        { rotulo: 'Anúncios no ar', valor: lista.reduce((s, l) => s + l.anuncios_publicados, 0) },
        { rotulo: 'Em destaque', valor: lista.filter(l => destaqueVigenteGuia(l)).length },
        { rotulo: 'Vencidas', valor: vencidas, alerta: vencidas > 0 },
      ],
      linhas: lista.map((l) => {
        const a = rotuloAssinatura(l)
        const s = assinaturaDe(l)
        const alertas = [
          l.anuncios_banidos ? `${l.anuncios_banidos} ${l.anuncios_banidos === 1 ? 'banido' : 'banidos'}` : '',
          l.anuncios_analise ? `${l.anuncios_analise} em análise` : '',
        ].filter(Boolean).join(' · ')
        const cor: CorTextoPdf = !l.assinatura || s.foraDoAr ? 'vermelho' : s.dias !== null && s.dias <= 3 ? 'amarelo' : 'normal'
        return {
          loja: nomeLoja(l),
          empresa: l.empresa_nome && l.empresa_nome !== nomeLoja(l) ? l.empresa_nome : (l.tem_loja ? '' : 'Sem loja criada'),
          cidade: rotuloCidade(l),
          anuncios: l.tem_loja ? (l.anuncios ? `${l.anuncios_publicados} de ${l.anuncios}` : '0') : '—',
          anunciosAlerta: alertas,
          assinatura: a.data || a.texto,
          assinaturaCor: cor,
          assinaturaForma: formaPagamento(l),
          noGuia: l.no_ar ? (destaqueVigenteGuia(l) ? 'No ar · destaque' : 'No ar') : `Fora · ${motivoFora(l).toLowerCase()}`,
          noGuiaCor: (l.no_ar ? 'verde' : 'vermelho') as CorTextoPdf,
          atencao: (l.tem_loja && !l.assinatura_em_dia) || l.anuncios_banidos > 0,
        }
      }),
    })
  } catch (e) {
    toast.error(mensagemGuia(e, 'Não foi possível gerar o PDF.'))
  } finally {
    gerandoPdf.value = false
  }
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

    <!-- Números (clicar filtra a lista) -->
    <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
      <button
        v-for="c in CARTOES"
        :key="c.filtro"
        type="button"
        :aria-pressed="situacao === c.filtro"
        class="text-left rounded-md border px-4 py-3 transition-colors"
        :class="situacao === c.filtro
          ? 'border-purple-600 bg-purple-50 dark:bg-purple-500/10 ring-1 ring-purple-600'
          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm dark:shadow-none hover:border-purple-300 dark:hover:border-purple-500/40'"
        @click="filtrarPor(c.filtro)"
      >
        <span class="text-xs flex items-center gap-1.5" :class="situacao === c.filtro ? 'text-purple-700 dark:text-purple-300' : 'text-slate-500 dark:text-slate-400'">
          <i class="fa-solid text-[11px]" :class="c.icone" aria-hidden="true" />{{ c.rotulo }}
        </span>
        <span class="mt-1 flex items-baseline justify-between gap-2">
          <span class="text-xl font-medium tabular-nums" :class="c.alerta && c.valor() > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white'">
            <span v-if="carregando" class="inline-block h-6 w-10 rounded bg-slate-100 dark:bg-white/5 animate-pulse align-middle" />
            <template v-else>{{ c.valor() }}</template>
          </span>
          <span class="text-[11px]" :class="situacao === c.filtro ? 'text-purple-700 dark:text-purple-300' : 'text-slate-400'">{{ situacao === c.filtro ? 'Filtrando' : 'Filtrar' }}</span>
        </span>
      </button>
    </div>

    <!-- Busca e filtros -->
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
        <input v-model="busca" type="search" :class="[ui.input, 'pl-8']" placeholder="Buscar empresa, loja, categoria..." aria-label="Buscar loja">
      </div>
      <select v-model="cidade" :class="[ui.input, 'w-auto min-w-0 flex-1 sm:flex-none sm:w-52']" aria-label="Filtrar por cidade">
        <option value="">Todas as cidades</option>
        <option v-for="c in cidades" :key="c.valor" :value="c.valor">{{ c.rotulo }} ({{ c.n }})</option>
      </select>
      <select v-model="situacao" :class="[ui.input, 'w-auto min-w-0 flex-1 sm:flex-none sm:w-56']" aria-label="Filtrar por situação">
        <option v-for="(rotulo, valor) in NOMES_FILTRO" :key="valor" :value="valor">{{ valor === 'todas' ? 'Todas as situações' : rotulo }}</option>
      </select>
      <span v-if="situacao !== 'todas'" class="inline-flex items-center gap-1.5 h-8 pl-3 pr-1.5 rounded-full bg-purple-600 text-white text-xs">
        Filtro: {{ NOMES_FILTRO[situacao] }}
        <button type="button" class="size-5 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center" aria-label="Tirar o filtro" @click="situacao = 'todas'">
          <i class="fa-solid fa-xmark text-[10px]" aria-hidden="true" />
        </button>
      </span>
      <button v-if="temFiltro" type="button" class="text-xs font-normal text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline" @click="limparFiltros">Limpar tudo</button>
      <div class="flex gap-2 ml-auto">
        <button type="button" :class="ui.botao" :disabled="carregando || gerandoPdf || !filtradas.length" @click="exportarPdf">
          <i class="fa-solid text-xs" :class="gerandoPdf ? 'fa-circle-notch animate-spin' : 'fa-file-pdf text-red-600'" aria-hidden="true" />
          {{ temFiltro ? `Exportar PDF (${filtradas.length} ${filtradas.length === 1 ? 'loja' : 'lojas'})` : 'Exportar PDF' }}
        </button>
        <button type="button" :class="[ui.botao, 'w-10 px-0']" :disabled="carregando" aria-label="Atualizar" title="Atualizar" @click="carregar">
          <i class="fa-solid fa-arrows-rotate text-sm" :class="{ 'animate-spin': carregando }" aria-hidden="true" />
        </button>
      </div>
    </div>

    <GuiaErroCarga v-if="erro" :mensagem="erro" :configuracao="erroConfig" @tentar="carregar" />

    <div v-else :class="[ui.card, 'overflow-hidden']">
      <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
        <p class="text-[15px] font-medium text-slate-900 dark:text-white">{{ tituloLista }}</p>
        <p class="text-xs text-slate-500 dark:text-slate-400">Clique na loja para ver tudo dela: dados, assinatura e anúncios</p>
      </div>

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
        <!-- Telas largas: tabela -->
        <div class="hidden lg:block overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="bg-slate-50/60 dark:bg-white/[0.02] border-b border-slate-100 dark:border-slate-800">
                <th scope="col" :class="[ui.colHead, 'text-left font-medium px-4 py-2 w-[33%]']">Loja e empresa</th>
                <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[12%]']">Anúncios</th>
                <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[18%]']">Assinatura</th>
                <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[15%]']">No guia</th>
                <th scope="col" :class="[ui.colHead, 'text-left font-medium px-3 py-2 w-[10%]']">Destaque</th>
                <th scope="col" :class="[ui.colHead, 'text-right font-medium px-4 py-2 w-[12%]']">Ações</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              <tr
                v-for="l in filtradas"
                :key="l.organization_id"
                class="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                :class="{ 'bg-purple-50/50 dark:bg-purple-500/[0.06]': aberta === l.organization_id }"
                @click="aberta = l.organization_id"
              >
                <!-- Loja e empresa -->
                <td class="px-4 py-3 align-top">
                  <div class="flex items-start gap-3">
                    <div class="size-10 rounded-md overflow-hidden flex items-center justify-center shrink-0 text-[13px] font-medium" :class="l.logo_url ? 'bg-slate-100 dark:bg-white/5' : corIniciais(l)">
                      <img v-if="l.logo_url" :src="l.logo_url" :alt="''" class="size-full object-contain p-0.5" loading="lazy">
                      <span v-else>{{ iniciais(l) }}</span>
                    </div>
                    <div class="min-w-0">
                      <button type="button" class="block text-left text-sm font-medium leading-snug text-slate-900 dark:text-white hover:text-purple-700 dark:hover:text-purple-300 break-words" @click.stop="aberta = l.organization_id">
                        {{ nomeLoja(l) }}
                      </button>
                      <p v-if="l.empresa_nome && l.empresa_nome !== nomeLoja(l)" class="mt-px text-xs text-slate-600 dark:text-slate-300 break-words">Empresa: {{ l.empresa_nome }}</p>
                      <p class="mt-px text-xs text-slate-500 dark:text-slate-400 break-words">
                        <template v-if="l.tem_loja">{{ [l.segmento || 'Sem categoria', rotuloCidade(l)].join(' · ') }}</template>
                        <template v-else>Sem loja criada · {{ rotuloCidade(l) }}</template>
                      </p>
                      <div v-if="l.origem_cadastro === 'guia' || l.app_agzap" class="mt-1 flex flex-wrap gap-1">
                        <span v-if="l.origem_cadastro === 'guia'" :class="[ui.selo, ui.seloRoxo]" title="Cadastro feito pelo guia">Veio pelo guia</span>
                        <span v-if="l.app_agzap" :class="[ui.selo, ui.seloVerde]" title="Tem acesso ao app Agzap"><i class="fa-solid fa-mobile-screen-button text-[9px]" aria-hidden="true" />App Agzap</span>
                      </div>
                    </div>
                  </div>
                </td>
                <!-- Anúncios -->
                <td class="px-3 py-3 align-top">
                  <template v-if="l.tem_loja">
                    <p class="text-slate-900 dark:text-white tabular-nums">{{ l.anuncios_publicados }} {{ l.anuncios_publicados === 1 ? 'publicado' : 'publicados' }}</p>
                    <p class="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{{ l.anuncios ? `de ${l.anuncios}` : 'nenhum cadastrado' }}<template v-if="l.max_anuncios !== null"> · máx. {{ l.max_anuncios }}</template></p>
                    <p v-if="l.anuncios_banidos" class="text-xs text-red-600 dark:text-red-400">{{ l.anuncios_banidos }} {{ l.anuncios_banidos === 1 ? 'banido' : 'banidos' }}</p>
                    <p v-if="l.anuncios_analise" class="text-xs text-amber-700 dark:text-amber-400">{{ l.anuncios_analise }} em análise</p>
                  </template>
                  <span v-else class="text-slate-400">—</span>
                </td>
                <!-- Assinatura -->
                <td class="px-3 py-3 align-top">
                  <template v-if="l.tem_loja || l.assinatura">
                    <p :class="rotuloAssinatura(l).cls">{{ rotuloAssinatura(l).texto }}</p>
                    <p v-if="rotuloAssinatura(l).data" class="text-xs text-slate-500 dark:text-slate-400">{{ rotuloAssinatura(l).data }}</p>
                    <p v-if="formaPagamento(l)" class="text-xs" :class="assinaturaDe(l).emTeste ? 'text-purple-600 dark:text-purple-300' : 'text-slate-500 dark:text-slate-400'">{{ formaPagamento(l) }}</p>
                  </template>
                  <span v-else class="text-slate-400">—</span>
                </td>
                <!-- No guia -->
                <td class="px-3 py-3 align-top">
                  <span v-if="l.no_ar" :class="[ui.selo, ui.seloVerde]"><i class="fa-solid fa-eye text-[9px]" aria-hidden="true" />No ar</span>
                  <template v-else>
                    <span :class="[ui.selo, l.tem_loja ? ui.seloVermelho : ui.seloNeutro]"><i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />Fora do ar</span>
                    <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">{{ motivoFora(l) }}</p>
                  </template>
                </td>
                <!-- Destaque -->
                <td class="px-3 py-3 align-top">
                  <span v-if="destaqueVigenteGuia(l)" :class="[ui.selo, ui.seloAmarelo]" :title="situacaoDestaque(l).rotulo">
                    <i class="fa-solid fa-star text-[9px]" aria-hidden="true" />{{ l.featured_until ? `até ${fmtDataGuia(l.featured_until, 'diaMes')}` : 'sem prazo' }}
                  </span>
                  <span v-else-if="l.is_featured" :class="[ui.selo, ui.seloNeutro]">Vencido</span>
                  <span v-else class="text-slate-400">—</span>
                </td>
                <!-- Ações -->
                <td class="px-4 py-3 align-top">
                  <div class="flex justify-end items-center gap-1">
                    <button
                      v-if="pedeRenovar(l)"
                      type="button"
                      class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs border border-purple-200 dark:border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-500/15"
                      title="Renovar a assinatura do guia"
                      @click.stop="renovando = l"
                    >Renovar</button>
                    <button type="button" :class="ui.icone" :aria-label="`Abrir ${nomeLoja(l)}`" @click.stop="aberta = l.organization_id">
                      <i class="fa-solid fa-chevron-right text-xs" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Celular e telas médias: cartões -->
        <ul class="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          <li v-for="l in filtradas" :key="l.organization_id">
            <div role="button" tabindex="0" class="flex items-start gap-3 px-3 sm:px-4 py-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]" @click="aberta = l.organization_id" @keydown.enter.prevent="aberta = l.organization_id">
              <div class="size-10 rounded-md overflow-hidden flex items-center justify-center shrink-0 text-[13px] font-medium" :class="l.logo_url ? 'bg-slate-100 dark:bg-white/5' : corIniciais(l)">
                <img v-if="l.logo_url" :src="l.logo_url" :alt="''" class="size-full object-contain p-0.5" loading="lazy">
                <span v-else>{{ iniciais(l) }}</span>
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium leading-snug text-slate-900 dark:text-white break-words">{{ nomeLoja(l) }}</p>
                <p v-if="l.empresa_nome && l.empresa_nome !== nomeLoja(l)" class="text-xs text-slate-600 dark:text-slate-300 break-words">Empresa: {{ l.empresa_nome }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 break-words">{{ l.tem_loja ? [l.segmento || 'Sem categoria', rotuloCidade(l)].join(' · ') : `Sem loja criada · ${rotuloCidade(l)}` }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1">
                  <span v-if="l.no_ar" :class="[ui.selo, ui.seloVerde]">No ar</span>
                  <span v-else :class="[ui.selo, ui.seloNeutro]">{{ motivoFora(l) }}</span>
                  <span v-if="l.tem_loja || l.assinatura" class="text-xs" :class="rotuloAssinatura(l).cls">{{ rotuloAssinatura(l).texto }}</span>
                  <span v-if="l.tem_loja" class="text-xs text-slate-500 dark:text-slate-400">· {{ l.anuncios_publicados }}/{{ l.anuncios }} anúncios</span>
                  <span v-if="l.anuncios_banidos" :class="[ui.selo, ui.seloVermelho]">{{ l.anuncios_banidos }} {{ l.anuncios_banidos === 1 ? 'banido' : 'banidos' }}</span>
                  <span v-if="l.anuncios_analise" :class="[ui.selo, ui.seloAmarelo]">{{ l.anuncios_analise }} em análise</span>
                  <span v-if="destaqueVigenteGuia(l)" :class="[ui.selo, ui.seloAmarelo]"><i class="fa-solid fa-star text-[9px]" aria-hidden="true" />Destaque</span>
                </div>
              </div>
              <button v-if="pedeRenovar(l)" type="button" class="shrink-0 h-8 px-2.5 rounded-md text-xs border border-purple-200 dark:border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300" @click.stop="renovando = l">Renovar</button>
              <i class="fa-solid fa-chevron-right text-[10px] text-slate-400 mt-3 shrink-0" aria-hidden="true" />
            </div>
          </li>
        </ul>
      </template>
    </div>

    <p class="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
      <i class="fa-solid fa-circle-info mt-0.5" aria-hidden="true" />
      <span>Ligar ou desligar o guia, destacar, liberar o app Agzap e cuidar dos anúncios ficam no detalhe da loja. A loja só aparece no guia com o guia liberado, a empresa ativa, o tipo de negócio escolhido e a assinatura do guia em dia (toda loja nova ganha 2 dias de teste grátis; vencida, fica 1 dia de folga e depois sai do guia até ser renovada).</span>
    </p>

    <!-- Detalhe da loja -->
    <GuiaLojaDetalhe
      :show="!!lojaAberta"
      :loja="lojaAberta"
      :posicao="posicaoAberta"
      @close="aberta = null"
      @anterior="andar(-1)"
      @proxima="andar(1)"
      @renovar="renovando = $event"
      @guia="pedirGuia"
      @destacar="destacando = paraAlvo($event)"
      @tirar-destaque="tirando = $event"
      @menu="menuLoja = $event"
      @contagem="aoContar"
    />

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
      max-width="max-w-xl"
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
              <span class="block text-xs font-light text-slate-500 dark:text-slate-400 break-all">/loja/{{ menuLoja.slug }}</span>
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
      :title="`Tirar o destaque de ${tirando ? nomeLoja(tirando) : ''}?`"
      :itens="['A loja volta para a ordem normal no guia.', 'Dá para destacar de novo quando quiser.']"
      confirm-label="Tirar destaque"
      variante="aviso"
      :carregando="salvandoTirar"
      @close="tirando = null"
      @confirm="tirarDestaque"
    />
  </div>
</template>
