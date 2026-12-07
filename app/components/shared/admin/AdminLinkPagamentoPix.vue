<script setup lang="ts">
/**
 * Aba "Link de pagamento" do "Renovar assinatura" (07/12/2026, decidido com o dono).
 * O super admin escolhe o plano e o período, vê o valor deste cliente (e pode mudá-lo só para ele,
 * sem mexer na aba Planos nem nos outros clientes), gera o link do Pix Automático da empresa, copia
 * ou manda pelo WhatsApp e acompanha "aberto" e "pago".
 * Quem cria a cobrança é o app (POST /api/admin/pix-link repassa para ele, com o mesmo código do link
 * que o cliente gera lá). Quando o cliente paga, o app renova a assinatura, aplica o plano e liga o
 * Pix Automático, como em qualquer Pix do app.
 * A aba só existe enquanto está aberta: fechar a aba ou o modal para a conferência.
 */
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'

type Periodo = 'mensal' | 'anual'
type OrigemValor = 'conta' | 'cliente' | 'tabela'
type Situacao = 'aguardando' | 'pago' | 'expirado' | 'indisponivel'

interface PlanoDoCliente {
  codigo: string
  nome: string
  tabelaMensal: number
  tabelaAnual: number
  proprioMensal: number | null
  proprioAnual: number | null
}
interface PrecosCliente {
  planoCodigo: string | null
  telaDePlanos: boolean
  subscriptionPlan?: string | null
  precoConta?: { mensal: number | null; anual: number | null }
  planos: PlanoDoCliente[]
}
interface LinkGerado {
  link: string
  pagamentoId: string
  empresa: string
  planoNome: string
  valor: number
  periodo: Periodo
  valeAte: string
  vencimentoPrevisto?: string | null
  abertoEm: string | null
}
interface LinkNoBanco {
  pagamentoId: string
  url: string | null
  origem: 'app' | 'painel' | null
  plano: string
  planoCodigo: string | null
  valor: number
  periodo: Periodo
  criadoEm: string
  valeAte: string
  abertoEm: string | null
  situacao: Situacao
  pagoEm: string | null
  vencimentoNovo: string | null
}
interface SituacaoPix {
  debito: { status: string; ativo: boolean; valor: number | null; atualizadoEm: string | null } | null
  link: LinkNoBanco | null
  ultimoPago: { pagamentoId: string; valor: number; periodo: Periodo; pagoEm: string | null; vencimentoNovo: string | null } | null
}
interface PagadorSugerido {
  documento: string | null
  endereco: { cep: string; rua: string; numero: string; bairro: string; cidade: string; estado: string; complemento: string }
  faltando: string[]
}
interface Opcao {
  chave: string
  /** null = o plano e o valor atuais da conta antiga */
  codigo: string | null
  nome: string
  atual: boolean
  delivery: boolean
  valor: Record<Periodo, number | null>
  origem: Record<Periodo, OrigemValor>
  tabela: Record<Periodo, number | null>
}

const props = defineProps<{
  clienteId: string
  clienteNome: string
  clienteWhatsapp?: string | null
  assinatura?: { subscription_plan?: string | null; subscription_period?: string | null; plano_codigo?: string | null; cobranca_stripe?: boolean | null; parceiro_nome?: string | null } | null
}>()
// atualizado = mudou algo que a lista de clientes mostra (valor da conta ou assinatura paga)
const emit = defineEmits<{ atualizado: [] }>()

const toast = useToast()
const FUSO = 'America/Sao_Paulo'
const CONTA = '__conta'

// ── Formatos ───────────────────────────────────────────────────────────────
const so = (v: string) => v.replace(/\D/g, '')
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO }) : '')
const diaMes = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' }) : '')
const horaBR = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
const centavosParaTexto = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const porPeriodoDe = (p: Periodo) => (p === 'anual' ? 'por ano' : 'por mês')
const curtoDe = (p: Periodo) => (p === 'anual' ? '/ano' : '/mês')

function mensagemDoErro(e: any, padrao: string): string {
  const d = e?.data
  const m = d && typeof d === 'object' ? String(d.message || d.statusMessage || '').trim() : ''
  if (m && !/^(internal )?server error$/i.test(m)) return m
  // Erro antes do pedido (ex.: sessão expirada em useAdminAuthHeaders)
  if (!e?.response && e?.message && !String(e.message).startsWith('[')) return String(e.message)
  return padrao
}

// ── Planos e valores deste cliente ─────────────────────────────────────────
const carregando = ref(true)
const erroCarga = ref('')
const precos = ref<PrecosCliente | null>(null)
const periodo = ref<Periodo>(props.assinatura?.subscription_period === '12months' ? 'anual' : 'mensal')
const escolha = ref<string | null>(null)
const aceiteDelivery = ref(false)

const planoDaConta = computed(() => precos.value?.planoCodigo ?? null)
// Conta antiga: paga, sem plano escolhido. Pode renovar pelo valor que já paga (plano: null).
const contaAntiga = computed(() => !planoDaConta.value && ((precos.value?.subscriptionPlan ?? props.assinatura?.subscription_plan) ?? 'free') !== 'free')

const opcoes = computed<Opcao[]>(() => {
  const r = precos.value
  if (!r) return []
  const conta = r.precoConta ?? { mensal: null, anual: null }
  const lista: Opcao[] = []
  if (contaAntiga.value) {
    lista.push({
      chave: CONTA, codigo: null, nome: 'Plano atual da conta', atual: true, delivery: false,
      valor: { mensal: conta.mensal, anual: conta.anual },
      origem: { mensal: 'conta', anual: 'conta' },
      tabela: { mensal: null, anual: null },
    })
  }
  for (const p of r.planos) {
    const atual = p.codigo === r.planoCodigo
    // A mesma ordem do app (server/utils/precosPlanos.ts): no plano da conta, o valor gravado
    // na conta; depois o valor só deste cliente; por fim o da aba Planos
    const valorDe = (contaV: number | null, proprio: number | null, tabela: number): [number, OrigemValor] =>
      atual && contaV ? [contaV, 'conta'] : proprio ? [proprio, 'cliente'] : [tabela, 'tabela']
    const [vm, om] = valorDe(conta.mensal, p.proprioMensal, p.tabelaMensal)
    const [va, oa] = valorDe(conta.anual, p.proprioAnual, p.tabelaAnual)
    lista.push({
      chave: p.codigo, codigo: p.codigo, nome: p.nome, atual, delivery: p.codigo.startsWith('delivery_'),
      valor: { mensal: vm, anual: va },
      origem: { mensal: om, anual: oa },
      tabela: { mensal: p.tabelaMensal, anual: p.tabelaAnual },
    })
  }
  return lista
})
const opcao = computed(() => opcoes.value.find(o => o.chave === escolha.value) ?? null)
const valorEscolhido = computed(() => (opcao.value ? opcao.value.valor[periodo.value] : null))
const origemEscolhida = computed(() => (opcao.value ? opcao.value.origem[periodo.value] : null))
// Delivery pede o aceite das regras só quando é plano novo (o app não pede no plano em que a conta já está)
const pedeAceiteDelivery = computed(() => !!opcao.value?.delivery && !opcao.value.atual)

const rotuloOrigem: Record<OrigemValor, string> = {
  conta: 'Valor da conta',
  cliente: 'Só deste cliente',
  tabela: 'Tabela',
}
function classeOrigem(o: OrigemValor) {
  if (o === 'tabela') return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
  return 'bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300'
}

async function carregarPrecos() {
  const r = await $fetch<PrecosCliente>('/api/admin/precos-cliente', {
    query: { clienteId: props.clienteId },
    headers: await useAdminAuthHeaders(),
  })
  precos.value = r
}

function escolhaPadrao() {
  if (escolha.value && opcoes.value.some(o => o.chave === escolha.value)) return
  const atual = opcoes.value.find(o => o.atual)
  escolha.value = atual?.chave ?? null
}
watch(escolha, () => {
  aceiteDelivery.value = false
  fecharEdicao()
})
watch(periodo, () => fecharEdicao())

// ── Mudar o valor só para este cliente ─────────────────────────────────────
const editando = ref(false)
const valorCentavos = ref(0)
const salvandoValor = ref(false)
const erroValor = ref('')

function abrirEdicao() {
  valorCentavos.value = Math.round((valorEscolhido.value ?? 0) * 100)
  erroValor.value = ''
  editando.value = true
}
function fecharEdicao() {
  editando.value = false
  erroValor.value = ''
}
function digitarValor(e: Event) {
  const input = e.target as HTMLInputElement
  const digits = input.value.replace(/\D/g, '').slice(0, 9)
  valorCentavos.value = digits ? parseInt(digits, 10) : 0
  input.value = valorCentavos.value > 0 ? centavosParaTexto(valorCentavos.value) : ''
}
const podeVoltarTabela = computed(() => !!opcao.value?.codigo && origemEscolhida.value !== 'tabela')

async function salvarValor(voltarTabela = false) {
  const o = opcao.value
  if (!o || salvandoValor.value) return
  const valor = voltarTabela ? null : valorCentavos.value / 100
  if (valor !== null && (!(valor > 0) || valor > 1_000_000)) {
    erroValor.value = 'Informe um valor maior que zero e até R$ 1.000.000,00.'
    return
  }
  salvandoValor.value = true
  erroValor.value = ''
  try {
    await $fetch('/api/admin/preco-plano-cliente', {
      method: 'POST',
      headers: await useAdminAuthHeaders(),
      body: { clienteId: props.clienteId, codigo: o.codigo, [periodo.value]: valor },
    })
    await carregarPrecos()
    fecharEdicao()
    toast.success(voltarTabela ? 'Voltou ao valor da tabela para este cliente' : 'Valor salvo só para este cliente')
    // O valor da conta aparece na lista e no "Renovar agora"
    if (o.atual) emit('atualizado')
  } catch (e: any) {
    erroValor.value = mensagemDoErro(e, 'Não consegui salvar o valor. Tente de novo.')
  } finally {
    salvandoValor.value = false
  }
}

// ── Situação do Pix no banco ───────────────────────────────────────────────
const debito = ref<SituacaoPix['debito']>(null)
const ultimoPago = ref<SituacaoPix['ultimoPago']>(null)
/** Pix aberto desta empresa (QR pendente dentro do prazo), com ou sem link */
const pixAberto = ref<LinkNoBanco | null>(null)

async function lerSituacao(pagamentoId?: string) {
  return $fetch<SituacaoPix>('/api/admin/pix-link', {
    query: { empresaId: props.clienteId, ...(pagamentoId ? { pagamentoId } : {}) },
    headers: await useAdminAuthHeaders(),
  })
}

// O Pix aberto é de outro plano, período ou valor que o escolhido: gerar cancela ele
const cancelaPixAberto = computed(() => {
  const a = pixAberto.value
  const o = opcao.value
  if (!a || !o) return false
  const codigo = o.codigo ?? planoDaConta.value
  return a.periodo !== periodo.value || (a.planoCodigo ?? null) !== (codigo ?? null) || a.valor !== valorEscolhido.value
})

// ── Gerar o link ───────────────────────────────────────────────────────────
type Etapa = 'escolher' | 'pagador' | 'link'
const etapa = ref<Etapa>('escolher')
const gerando = ref(false)
const erro = ref('')
const dados = ref<LinkGerado | null>(null)
const situacao = ref<Situacao>('aguardando')
const pago = ref<{ pagoEm: string | null; vencimentoNovo: string | null } | null>(null)

const motivoNaoGera = computed<string | null>(() => {
  if (debito.value?.ativo) return 'O Pix Automático deste cliente já está ativo: as cobranças já saem sozinhas.'
  if (!opcao.value) return 'Escolha o plano.'
  if (!(valorEscolhido.value && valorEscolhido.value > 0)) return `Este plano está sem valor ${periodo.value} para este cliente. Salve o valor antes.`
  if (pedeAceiteDelivery.value && !aceiteDelivery.value) return 'Confirme que o cliente conhece as regras do plano Delivery.'
  return null
})
const podeGerar = computed(() => !gerando.value && !editando.value && !motivoNaoGera.value)

async function gerar(comPagador = false) {
  const o = opcao.value
  if (!o || gerando.value || (!comPagador && !podeGerar.value)) return
  erro.value = ''
  gerando.value = true
  try {
    const r = await $fetch<LinkGerado>('/api/admin/pix-link', {
      method: 'POST',
      headers: await useAdminAuthHeaders(),
      body: {
        empresaId: props.clienteId,
        plano: o.codigo,
        periodo: periodo.value,
        aceitouRegraDelivery: pedeAceiteDelivery.value && aceiteDelivery.value,
        ...(comPagador ? { pagador: { ...form, documento: so(form.documento), cep: so(form.cep), estado: form.estado.trim().toUpperCase() } } : {}),
      },
    })
    mostrarLink({ ...r, empresa: r.empresa || props.clienteNome })
  } catch (e: any) {
    const status = e?.statusCode ?? e?.response?.status
    const info = e?.data?.data
    if (status === 422 && Array.isArray(info?.faltando)) {
      preencher(info.pagador)
      faltando.value = info.faltando
      erroPagador.value = comPagador ? mensagemDoErro(e, '') : ''
      tentouEnviar.value = comPagador
      etapa.value = 'pagador'
    } else if (comPagador) {
      erroPagador.value = mensagemDoErro(e, 'Não consegui gerar o link. Tente de novo em instantes.')
    } else {
      erro.value = mensagemDoErro(e, 'Não consegui gerar o link. Tente de novo em instantes.')
    }
  } finally {
    gerando.value = false
  }
}

function mostrarLink(d: LinkGerado) {
  dados.value = d
  situacao.value = 'aguardando'
  pago.value = null
  copiado.value = false
  etapa.value = 'link'
  comecarEspera()
}

function voltarParaEscolha() {
  pararEspera()
  erro.value = ''
  etapa.value = 'escolher'
  // O Pix aberto agora (o deste link, ou outro que o cliente abriu no app) e o débito
  void atualizarSituacao()
}
async function atualizarSituacao() {
  try {
    const s = await lerSituacao()
    debito.value = s.debito
    ultimoPago.value = s.ultimoPago
    pixAberto.value = s.link && s.link.situacao === 'aguardando' ? s.link : null
  } catch {
    // Fica o que já estava na tela
  }
}

// ── Dados de cobrança (quando o app pede: 422 com `faltando`) ─────────────
const form = reactive({ documento: '', cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', estado: '' })
const faltando = ref<string[]>([])
const erroPagador = ref('')
const tentouEnviar = ref(false)
const buscandoCep = ref(false)

function preencher(p: PagadorSugerido | null | undefined) {
  if (!p) return
  form.documento = p.documento ?? form.documento
  form.cep = p.endereco?.cep ?? form.cep
  form.rua = p.endereco?.rua ?? form.rua
  form.numero = p.endereco?.numero ?? form.numero
  form.complemento = p.endereco?.complemento ?? form.complemento
  form.bairro = p.endereco?.bairro ?? form.bairro
  form.cidade = p.endereco?.cidade ?? form.cidade
  form.estado = p.endereco?.estado ?? form.estado
}
const errosForm = computed(() => {
  const e: Record<string, string> = {}
  const doc = so(form.documento)
  if (doc.length !== 11 && doc.length !== 14) e.documento = 'CPF com 11 ou CNPJ com 14 números'
  if (so(form.cep).length !== 8) e.cep = 'CEP com 8 números'
  if (!form.rua.trim()) e.rua = 'Informe a rua'
  if (!form.numero.trim()) e.numero = 'Informe o número'
  if (!form.bairro.trim()) e.bairro = 'Informe o bairro'
  if (!form.cidade.trim()) e.cidade = 'Informe a cidade'
  if (!/^[A-Za-z]{2}$/.test(form.estado.trim())) e.estado = 'UF com 2 letras'
  return e
})
const erroCampo = (campo: string) => ((tentouEnviar.value || faltando.value.includes(campo)) ? errosForm.value[campo] : undefined)

async function buscarCep() {
  const cep = so(form.cep)
  if (cep.length !== 8) return
  buscandoCep.value = true
  try {
    const r: any = await $fetch(`https://viacep.com.br/ws/${cep}/json/`)
    if (!r?.erro) {
      form.rua = r.logradouro || form.rua
      form.bairro = r.bairro || form.bairro
      form.cidade = r.localidade || form.cidade
      form.estado = String(r.uf || form.estado || '').toUpperCase()
    }
  } catch {
    // Sem a consulta, preenche à mão
  } finally {
    buscandoCep.value = false
  }
}
function enviarPagador() {
  tentouEnviar.value = true
  if (Object.keys(errosForm.value).length) return
  void gerar(true)
}

// ── Acompanhar: aberto e pago (a cada 5 s, até 30 min) ─────────────────────
const ESPERA_MS = 5000
const ESPERA_MAX_MS = 30 * 60_000
let espera: ReturnType<typeof setInterval> | null = null
let esperaDesde = 0
let conferindo = false
const esperaParou = ref(false)

function pararEspera() {
  if (espera) { clearInterval(espera); espera = null }
}
function comecarEspera() {
  pararEspera()
  esperaParou.value = false
  esperaDesde = Date.now()
  espera = setInterval(() => {
    if (Date.now() - esperaDesde > ESPERA_MAX_MS) {
      pararEspera()
      esperaParou.value = true
      return
    }
    if (document.hidden) return
    void conferir()
  }, ESPERA_MS)
}
async function conferir() {
  const d = dados.value
  if (!d || conferindo) return
  conferindo = true
  try {
    const r = await lerSituacao(d.pagamentoId)
    debito.value = r.debito
    const l = r.link
    // Gerou outro link enquanto esta conferência voltava: ela não vale mais
    const atual = dados.value
    if (!l || !atual || l.pagamentoId !== atual.pagamentoId) return
    atual.abertoEm = l.abertoEm ?? atual.abertoEm
    situacao.value = l.situacao
    if (l.situacao === 'pago') {
      pararEspera()
      pago.value = { pagoEm: l.pagoEm, vencimentoNovo: l.vencimentoNovo }
      pixAberto.value = null
      toast.success(`${props.clienteNome}: Pix pago, assinatura renovada`)
      emit('atualizado')
    } else if (l.situacao !== 'aguardando') {
      pararEspera()
      pixAberto.value = null
    }
  } catch {
    // Tenta de novo na próxima volta
  } finally {
    conferindo = false
  }
}
function conferirDeNovo() {
  comecarEspera()
  void conferir()
}

const textoAberto = computed(() => {
  const iso = dados.value?.abertoEm
  if (!iso) return 'Ainda não foi aberto'
  const dia = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: FUSO })
  const quando = new Date(iso)
  if (dia(quando) === dia(new Date())) return `Aberto hoje, ${horaBR(iso)}`
  if (dia(quando) === dia(new Date(Date.now() - 86_400_000))) return `Aberto ontem, ${horaBR(iso)}`
  return `Aberto em ${diaMes(iso)}, ${horaBR(iso)}`
})

// ── Copiar e WhatsApp ──────────────────────────────────────────────────────
const copiado = ref(false)
async function copiar() {
  if (!dados.value?.link) return
  try {
    await navigator.clipboard.writeText(dados.value.link)
    copiado.value = true
    setTimeout(() => { copiado.value = false }, 2500)
  } catch {
    toast.error('Não consegui copiar. Selecione o link e copie.')
  }
}

// "plano START para a empresa TESTE", com o nome da empresa em negrito: o mesmo texto do link do app
const nomeEmpresa = computed(() => (dados.value?.empresa || props.clienteNome || '').replace(/\*/g, '').trim().toLocaleUpperCase('pt-BR'))
const nomePlano = computed(() => (dados.value?.planoNome || '').replace(/\*/g, '').trim().toLocaleUpperCase('pt-BR'))
const mensagem = computed(() => {
  const d = dados.value
  if (!d) return ''
  const plano = nomePlano.value ? ` do plano ${nomePlano.value}` : ''
  const empresa = nomeEmpresa.value ? ` para a empresa *${nomeEmpresa.value}*` : ''
  return `Olá! Segue o link para pagar a assinatura Agzap${plano}${empresa} (${reais(d.valor)} ${porPeriodoDe(d.periodo)}) no Pix Automático: ${d.link} Vale até ${diaMes(d.valeAte)}.`
})
/** A mesma mensagem na tela, com o negrito do WhatsApp em negrito de verdade */
const mensagemPartes = computed(() => mensagem.value
  .split(/(\*[^*]+\*)/)
  .filter(Boolean)
  .map(p => (p.length > 2 && p.startsWith('*') && p.endsWith('*') ? { texto: p.slice(1, -1), negrito: true } : { texto: p, negrito: false })))

// WhatsApp do cadastro com DDI 55 (a mesma regra do app para a Woovi); sem ele, o WhatsApp pergunta o contato
const whatsappCliente = computed(() => {
  const d = so(props.clienteWhatsapp || '')
  if (d.length === 10 || d.length === 11) return `55${d}`
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d
  return ''
})
function enviarWhatsApp() {
  if (!mensagem.value) return
  const destino = whatsappCliente.value ? `https://wa.me/${whatsappCliente.value}` : 'https://wa.me/'
  window.open(`${destino}?text=${encodeURIComponent(mensagem.value)}`, '_blank', 'noopener')
}

// ── Abrir a aba ────────────────────────────────────────────────────────────
async function carregar() {
  carregando.value = true
  erroCarga.value = ''
  try {
    const [, s] = await Promise.all([carregarPrecos(), lerSituacao()])
    debito.value = s.debito
    ultimoPago.value = s.ultimoPago
    pixAberto.value = s.link && s.link.situacao === 'aguardando' ? s.link : null
    // O Pix aberto já tem link: a aba abre nele (mesmo plano e período marcados)
    const a = pixAberto.value
    if (a) {
      periodo.value = a.periodo
      const chave = a.planoCodigo ?? (contaAntiga.value ? CONTA : null)
      if (chave && opcoes.value.some(o => o.chave === chave)) escolha.value = chave
    }
    escolhaPadrao()
    if (a?.url) {
      mostrarLink({
        link: a.url,
        pagamentoId: a.pagamentoId,
        empresa: props.clienteNome,
        planoNome: a.plano,
        valor: a.valor,
        periodo: a.periodo,
        valeAte: a.valeAte,
        vencimentoPrevisto: null,
        abertoEm: a.abertoEm,
      })
    }
  } catch (e: any) {
    erroCarga.value = mensagemDoErro(e, 'Não consegui carregar os planos e o Pix deste cliente.')
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)
onBeforeUnmount(pararEspera)

const cobrancaStripe = computed(() => props.assinatura?.cobranca_stripe === true)
const avisoPlano = computed<string | null>(() => {
  const o = opcao.value
  if (!o?.codigo || o.atual) return null
  if (contaAntiga.value) return `Conta antiga, sem plano: quando pagar, ela passa a seguir os limites e módulos do ${o.nome}, e o valor da conta vira o deste plano.`
  if (planoDaConta.value) return `Troca de plano: quando pagar, a conta passa a ter os limites e módulos do ${o.nome}, e os ajustes feitos à mão no plano atual são substituídos.`
  return `Quando pagar, a conta entra no ${o.nome} (limites e módulos do plano).`
})

const classeOpcao = (ativa: boolean) => (ativa
  ? 'border-purple-500 bg-purple-50 ring-1 ring-purple-500 dark:bg-purple-500/15'
  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60')
const classeCampo = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
const classeRotulo = 'mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400'
</script>

<template>
  <div class="space-y-5">
    <!-- Carregando / erro ao abrir -->
    <div v-if="carregando" class="flex flex-col items-center gap-3 py-12 text-sm text-slate-500 dark:text-slate-400">
      <i class="fa-solid fa-circle-notch fa-spin text-xl text-purple-500 motion-reduce:animate-none" aria-hidden="true" />
      Carregando os planos deste cliente…
    </div>
    <div v-else-if="erroCarga" class="space-y-3 py-6 text-center">
      <p class="text-sm text-rose-600 dark:text-rose-400">{{ erroCarga }}</p>
      <button type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-normal text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" @click="carregar">
        Tentar de novo
      </button>
    </div>

    <!-- 1. Escolher plano, período e valor -->
    <div v-else-if="etapa === 'escolher'" class="grid gap-5 md:grid-cols-2 md:gap-6">
      <div class="min-w-0 space-y-5">
        <div>
          <p id="link-pix-periodo" :class="classeRotulo">Período</p>
          <div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/70" role="radiogroup" aria-labelledby="link-pix-periodo">
            <button
              v-for="p in (['mensal', 'anual'] as const)"
              :key="p"
              type="button"
              role="radio"
              :aria-checked="periodo === p"
              class="rounded-lg px-2 py-1.5 text-sm font-normal transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60"
              :class="periodo === p
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'"
              @click="periodo = p"
            >
              {{ p === 'mensal' ? 'Mensal' : 'Anual' }}
            </button>
          </div>
        </div>

        <div>
          <p id="link-pix-planos" :class="classeRotulo">Plano</p>
          <div class="space-y-2" role="radiogroup" aria-labelledby="link-pix-planos">
            <button
              v-for="o in opcoes"
              :key="o.chave"
              type="button"
              role="radio"
              :aria-checked="escolha === o.chave"
              class="flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/60"
              :class="classeOpcao(escolha === o.chave)"
              @click="escolha = o.chave"
            >
              <span class="min-w-0">
                <span class="block truncate text-sm font-medium text-slate-900 dark:text-white">{{ o.nome }}</span>
                <span v-if="o.atual && o.codigo" class="text-xs text-slate-500 dark:text-slate-400">Plano atual da conta</span>
                <span v-else-if="!o.codigo" class="text-xs text-slate-500 dark:text-slate-400">Conta antiga: o valor que ela paga</span>
              </span>
              <span class="flex shrink-0 flex-col items-end gap-0.5">
                <span class="text-sm tabular-nums text-slate-700 dark:text-slate-200">
                  <template v-if="o.valor[periodo]">{{ reais(o.valor[periodo]!) }}<span class="text-xs text-slate-500 dark:text-slate-400">{{ curtoDe(periodo) }}</span></template>
                  <template v-else><span class="text-xs text-rose-600 dark:text-rose-400">sem valor</span></template>
                </span>
                <span class="rounded-full px-1.5 py-px text-[10px] font-medium" :class="classeOrigem(o.origem[periodo])">{{ rotuloOrigem[o.origem[periodo]] }}</span>
              </span>
            </button>
            <p v-if="!opcoes.length" class="text-xs text-slate-500 dark:text-slate-400">Nenhum plano ativo na aba Planos.</p>
          </div>
        </div>

        <!-- Valor só para este cliente -->
        <div v-if="opcao" class="rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700/70">
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs text-slate-500 dark:text-slate-400">Valor {{ periodo }} deste cliente no {{ opcao.codigo ? opcao.nome : 'plano atual' }}</p>
              <p class="text-lg font-light tabular-nums text-slate-900 dark:text-white">
                {{ valorEscolhido ? reais(valorEscolhido) : '—' }} <span class="text-xs text-slate-500 dark:text-slate-400">{{ porPeriodoDe(periodo) }}</span>
              </p>
              <p v-if="origemEscolhida === 'tabela'" class="text-xs text-slate-500 dark:text-slate-400">Valor da aba Planos (nenhum valor próprio para este cliente).</p>
              <p v-else-if="origemEscolhida === 'cliente'" class="text-xs text-slate-500 dark:text-slate-400">Valor só deste cliente<template v-if="opcao.tabela[periodo]"> (tabela: {{ reais(opcao.tabela[periodo]!) }})</template>.</p>
              <p v-else class="text-xs text-slate-500 dark:text-slate-400">O que a conta paga hoje<template v-if="opcao.tabela[periodo]"> (tabela: {{ reais(opcao.tabela[periodo]!) }})</template>.</p>
            </div>
            <button v-if="!editando" type="button" class="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" @click="abrirEdicao">
              <i class="fa-solid fa-pen mr-1 text-xs" aria-hidden="true" />Mudar valor
            </button>
          </div>

          <div v-if="editando" class="mt-3 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700/70">
            <label for="link-pix-valor" class="block text-xs text-slate-500 dark:text-slate-400">Novo valor {{ periodo }} (R$)</label>
            <input
              id="link-pix-valor"
              type="text"
              inputmode="numeric"
              :value="valorCentavos > 0 ? centavosParaTexto(valorCentavos) : ''"
              :class="classeCampo"
              class="tabular-nums"
              placeholder="0,00"
              @input="digitarValor"
            />
            <p class="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Muda só o valor deste cliente neste plano. A aba Planos e os outros clientes continuam como estão.
              <template v-if="opcao.atual"> É o plano em que a conta está: este passa a ser o valor que a conta paga.</template>
            </p>
            <p v-if="erroValor" role="alert" class="text-xs text-rose-600 dark:text-rose-400">{{ erroValor }}</p>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                :disabled="salvandoValor"
                class="rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-normal text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-50"
                @click="salvarValor(false)"
              >
                <i v-if="salvandoValor" class="fa-solid fa-spinner fa-spin mr-1" aria-hidden="true" />Salvar só para este cliente
              </button>
              <button type="button" :disabled="salvandoValor" class="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" @click="fecharEdicao">
                Cancelar
              </button>
              <button v-if="podeVoltarTabela" type="button" :disabled="salvandoValor" class="text-xs font-normal text-purple-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-purple-300" @click="salvarValor(true)">
                Voltar ao valor da tabela<template v-if="opcao.tabela[periodo]"> ({{ reais(opcao.tabela[periodo]!) }})</template>
              </button>
            </div>
          </div>
        </div>

        <label v-if="pedeAceiteDelivery" class="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input v-model="aceiteDelivery" type="checkbox" class="mt-0.5 text-purple-600" />
          <span>O cliente conhece as regras do plano Delivery</span>
        </label>
      </div>

      <div class="min-w-0 space-y-3">
        <div v-if="debito?.ativo" class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <i class="fa-solid fa-circle-check mr-1" aria-hidden="true" />
          O Pix Automático deste cliente já está ativo: as cobranças saem sozinhas. Para trocar de plano, o débito automático precisa ser cancelado antes.
        </div>

        <div v-if="pixAberto" class="rounded-lg border px-3 py-2.5 text-xs leading-relaxed" :class="cancelaPixAberto ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300' : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300'">
          <p class="font-medium">Há um Pix aberto para este cliente</p>
          <p>
            {{ pixAberto.plano }}, {{ reais(pixAberto.valor) }} {{ porPeriodoDe(pixAberto.periodo) }}, vale até {{ dataBR(pixAberto.valeAte) }}{{ pixAberto.url ? '' : ' (aberto no app, sem link)' }}.
            <template v-if="cancelaPixAberto"> Gerar o link desta escolha cancela esse Pix, e o link dele passa a mostrar "indisponível".</template>
            <template v-else> Gerar o link desta escolha usa esse mesmo Pix.</template>
          </p>
        </div>

        <p v-if="cobrancaStripe" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          Este cliente paga no cartão (Stripe). Quando este Pix for pago, o cartão é cancelado sem cobrança proporcional, e os dias já pagos no cartão continuam valendo.
        </p>
        <p v-if="avisoPlano" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          {{ avisoPlano }}
        </p>

        <div class="rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700/70">
          <p class="mb-1.5 text-sm font-medium text-slate-900 dark:text-white">O que acontece quando o cliente pagar</p>
          <ul class="list-disc space-y-1 pl-[18px] text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <li>A assinatura renova sozinha ({{ periodo === 'anual' ? '+12 meses' : '+1 mês' }}) e o plano escolhido entra na conta.</li>
            <li>O Pix Automático fica ativo: as próximas cobranças saem sozinhas da conta de quem autorizou, {{ periodo === 'anual' ? 'uma por ano' : 'uma por mês' }}.</li>
            <li>Gerar um link de outro plano, período ou valor cancela qualquer outro Pix aberto desta empresa (inclusive um que o cliente abriu no app), e o link antigo passa a mostrar "indisponível". O mesmo plano, período e valor devolve o mesmo link.</li>
          </ul>
        </div>

        <p v-if="ultimoPago && !pixAberto" class="text-xs text-slate-500 dark:text-slate-400">
          Último Pix pago: {{ dataBR(ultimoPago.pagoEm) }} ({{ reais(ultimoPago.valor) }} {{ porPeriodoDe(ultimoPago.periodo) }}).
        </p>

        <p v-if="erro" role="alert" class="text-sm text-rose-600 dark:text-rose-400">{{ erro }}</p>
        <p v-else-if="motivoNaoGera && !debito?.ativo" class="text-xs text-slate-500 dark:text-slate-400">{{ motivoNaoGera }}</p>

        <button
          type="button"
          :disabled="!podeGerar"
          class="w-full rounded-lg bg-purple-600 px-4 py-2.5 font-normal text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-purple-600"
          @click="gerar(false)"
        >
          <i v-if="gerando" class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true" />
          {{ gerando ? 'Gerando o link…' : 'Gerar link' }}
        </button>
      </div>
    </div>

    <!-- 2. Dados de cobrança que faltam (o app pede CPF/CNPJ e endereço para o Pix Automático) -->
    <form v-else-if="etapa === 'pagador'" class="mx-auto max-w-xl space-y-3" novalidate @submit.prevent="enviarPagador">
      <p class="text-sm text-slate-600 dark:text-slate-400">
        O Pix Automático pede o CPF ou CNPJ e o endereço de cobrança desta empresa. Ficam guardados para os próximos Pix; quem receber o link não preenche nada.
      </p>
      <div>
        <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-doc">CPF ou CNPJ</label>
        <input id="link-pix-doc" v-model="form.documento" inputmode="numeric" autocomplete="off" :class="classeCampo" placeholder="Somente números" />
        <p v-if="erroCampo('documento')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('documento') }}</p>
      </div>
      <div class="grid grid-cols-6 gap-2.5">
        <div class="col-span-3">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-cep">CEP</label>
          <div class="relative">
            <input id="link-pix-cep" v-model="form.cep" inputmode="numeric" autocomplete="off" :class="classeCampo" placeholder="00000-000" @blur="buscarCep" />
            <i v-if="buscandoCep" class="fa-solid fa-circle-notch fa-spin absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400" aria-hidden="true" />
          </div>
          <p v-if="erroCampo('cep')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('cep') }}</p>
        </div>
        <div class="col-span-3">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-numero">Número</label>
          <input id="link-pix-numero" v-model="form.numero" autocomplete="off" :class="classeCampo" />
          <p v-if="erroCampo('numero')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('numero') }}</p>
        </div>
        <div class="col-span-6">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-rua">Rua</label>
          <input id="link-pix-rua" v-model="form.rua" autocomplete="off" :class="classeCampo" />
          <p v-if="erroCampo('rua')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('rua') }}</p>
        </div>
        <div class="col-span-6">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-compl">Complemento <span class="text-slate-400">(opcional)</span></label>
          <input id="link-pix-compl" v-model="form.complemento" autocomplete="off" :class="classeCampo" />
        </div>
        <div class="col-span-6 sm:col-span-2">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-bairro">Bairro</label>
          <input id="link-pix-bairro" v-model="form.bairro" autocomplete="off" :class="classeCampo" />
          <p v-if="erroCampo('bairro')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('bairro') }}</p>
        </div>
        <div class="col-span-4 sm:col-span-3">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-cidade">Cidade</label>
          <input id="link-pix-cidade" v-model="form.cidade" autocomplete="off" :class="classeCampo" />
          <p v-if="erroCampo('cidade')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('cidade') }}</p>
        </div>
        <div class="col-span-2 sm:col-span-1">
          <label class="mb-1 block text-xs text-slate-500 dark:text-slate-400" for="link-pix-uf">UF</label>
          <input id="link-pix-uf" v-model="form.estado" maxlength="2" autocomplete="off" :class="[classeCampo, 'uppercase']" />
          <p v-if="erroCampo('estado')" class="mt-1 text-xs text-rose-600 dark:text-rose-400">{{ erroCampo('estado') }}</p>
        </div>
      </div>
      <p v-if="erroPagador" role="alert" class="text-sm text-rose-600 dark:text-rose-400">{{ erroPagador }}</p>
      <div class="flex gap-2 pt-1 sm:justify-end">
        <button type="button" class="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 font-normal text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 sm:w-40 sm:flex-none" @click="voltarParaEscolha">
          Voltar
        </button>
        <button type="submit" :disabled="gerando" class="flex-1 rounded-lg bg-purple-600 px-4 py-2.5 font-normal text-white hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-48 sm:flex-none">
          <i v-if="gerando" class="fa-solid fa-spinner fa-spin mr-1.5" aria-hidden="true" />
          {{ gerando ? 'Gerando o link…' : 'Gerar link' }}
        </button>
      </div>
    </form>

    <!-- 3. Link pronto -->
    <div v-else-if="etapa === 'link' && dados" class="grid gap-5 md:grid-cols-2 md:items-start md:gap-6">
      <div class="min-w-0 space-y-4">
        <div>
          <p class="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Plano {{ dados.planoNome }} · <span class="font-medium text-slate-900 dark:text-white">{{ dados.empresa }}</span></p>
          <p class="text-2xl font-light tabular-nums text-slate-900 dark:text-white">
            {{ reais(dados.valor) }} <span class="text-sm text-slate-500 dark:text-slate-400">{{ porPeriodoDe(dados.periodo) }}</span>
          </p>
          <p v-if="dados.vencimentoPrevisto && situacao === 'aguardando'" class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Pagando agora, a assinatura fica paga até <span class="text-slate-700 dark:text-slate-200">{{ dataBR(dados.vencimentoPrevisto) }}</span>.
          </p>
        </div>

        <div class="space-y-1.5">
          <label for="link-pix-url" class="block text-xs text-slate-500 dark:text-slate-400">Link para enviar</label>
          <div class="flex gap-2">
            <input id="link-pix-url" :value="dados.link" readonly class="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white" @focus="($event.target as HTMLInputElement).select()" />
            <button type="button" class="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" @click="copiar">
              <i class="fa-solid mr-1" :class="copiado ? 'fa-check text-emerald-600' : 'fa-copy'" aria-hidden="true" />{{ copiado ? 'Copiado' : 'Copiar' }}
            </button>
          </div>
          <button
            type="button"
            :disabled="situacao !== 'aguardando'"
            class="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-sm font-normal text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            @click="enviarWhatsApp"
          >
            <i class="fa-brands fa-whatsapp" aria-hidden="true" />Enviar pelo WhatsApp
          </button>
          <p class="text-xs text-slate-500 dark:text-slate-400">
            {{ whatsappCliente ? 'Abre a conversa com o WhatsApp do cadastro deste cliente.' : 'Sem WhatsApp válido no cadastro: o WhatsApp pede para escolher o contato.' }}
          </p>
        </div>

        <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/40">
          <p class="mb-0.5 text-xs text-slate-500 dark:text-slate-400">Mensagem que vai junto (dá para editar no WhatsApp)</p>
          <p class="break-words text-[13px] font-light text-slate-900 dark:text-white">
            <template v-for="(parte, i) in mensagemPartes" :key="i"><strong v-if="parte.negrito" class="font-semibold">{{ parte.texto }}</strong><template v-else>{{ parte.texto }}</template></template>
          </p>
        </div>
      </div>

      <div class="min-w-0 space-y-3">
        <!-- Pago -->
        <div v-if="situacao === 'pago'" class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <p class="text-sm font-medium text-emerald-800 dark:text-emerald-300"><i class="fa-solid fa-circle-check mr-1" aria-hidden="true" />Pago</p>
          <p class="mt-1 text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
            <template v-if="pago?.pagoEm">Pago em {{ dataBR(pago.pagoEm) }}, {{ horaBR(pago.pagoEm) }}. </template>
            A assinatura foi renovada<template v-if="pago?.vencimentoNovo"> até {{ dataBR(pago.vencimentoNovo) }}</template><template v-if="debito?.ativo"> e o Pix Automático ficou ativo</template>.
            <template v-if="!debito?.ativo"> O débito automático liga assim que o banco confirmar a autorização.</template>
          </p>
        </div>
        <!-- Indisponível / expirado -->
        <div v-else-if="situacao === 'indisponivel'" class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <p class="mb-0.5 text-sm font-medium">Este link não vale mais</p>
          Este Pix foi cancelado: outro Pix foi gerado para esta empresa (no app ou aqui) ou a autorização foi recusada no banco. Quem abrir o link vê "indisponível". Gere outro link se precisar.
        </div>
        <div v-else-if="situacao === 'expirado'" class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <p class="mb-0.5 text-sm font-medium">O prazo deste link terminou</p>
          Valeu até {{ dataBR(dados.valeAte) }}. Gere outro link se o cliente ainda for pagar.
        </div>
        <!-- Esperando -->
        <div v-else class="rounded-xl border border-purple-200 bg-purple-50/60 px-4 py-3 dark:border-purple-500/30 dark:bg-purple-500/10">
          <p class="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
            <i v-if="!esperaParou" class="fa-solid fa-circle-notch fa-spin text-purple-500 motion-reduce:animate-none" aria-hidden="true" />
            <i v-else class="fa-regular fa-clock text-slate-400" aria-hidden="true" />
            {{ esperaParou ? 'Parei de conferir sozinho depois de 30 minutos' : 'Esperando o pagamento' }}
          </p>
          <p class="mt-1 text-xs" :class="dados.abertoEm ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'">
            <i class="fa-regular mr-1" :class="dados.abertoEm ? 'fa-eye' : 'fa-eye-slash'" aria-hidden="true" />{{ textoAberto }}
          </p>
          <button v-if="esperaParou" type="button" class="mt-2 text-xs font-normal text-purple-700 underline-offset-2 hover:underline dark:text-purple-300" @click="conferirDeNovo">
            Conferir de novo
          </button>
        </div>

        <p class="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <i class="fa-regular fa-clock mt-0.5" aria-hidden="true" />
          <span>O link vale até <span class="text-slate-700 dark:text-slate-200">{{ dataBR(dados.valeAte) }}</span>, o prazo deste Pix.</span>
        </p>
        <p v-if="cobrancaStripe && situacao === 'aguardando'" class="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
          Cliente no cartão (Stripe): o cartão é cancelado quando este Pix for pago.
        </p>
        <p v-if="situacao === 'aguardando'" class="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Gerar um link de outro plano, período ou valor cancela este Pix, e este link passa a mostrar "indisponível".
        </p>

        <button type="button" class="w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" @click="voltarParaEscolha">
          {{ situacao === 'pago' ? 'Voltar aos planos' : 'Gerar outro link' }}
        </button>
      </div>
    </div>
  </div>
</template>
