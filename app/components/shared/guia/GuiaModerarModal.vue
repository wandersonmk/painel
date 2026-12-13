<script setup lang="ts">
/**
 * Banir ou colocar em análise um anúncio de uma loja do guia (13/12/2026).
 * - Banir: violou os Termos. Sai do guia na hora; a loja vê o selo "Banido", o
 *   motivo, a mensagem e o aviso de que novas violações podem suspender a conta.
 * - Em análise: suspeita. Sai do guia enquanto a equipe confere; a loja não mexe nele.
 * Grava pela rota /api/admin/guia/anuncios/moderar (histórico em guia.moderacoes).
 */
const props = defineProps<{
  show: boolean
  acao: 'banido' | 'analise'
  org: string
  lojaNome: string
  anuncio: AnuncioAdminGuia | null
  /** Banimentos que a loja já teve (para o aviso de suspensão) */
  banimentos: number
}>()
const emit = defineEmits<{
  close: []
  feito: [r: { anuncio: AnuncioAdminGuia; banimentos: number; aviso: string | null }]
}>()

const ui = guiaUi
const toast = useToast()

const motivo = ref<MotivoModeracaoGuia | ''>('')
const mensagem = ref('')
const salvando = ref(false)
const erro = ref('')

watch(() => [props.show, props.anuncio?.id], () => {
  if (!props.show) return
  // Em análise → banido: começa com o motivo da análise
  motivo.value = (props.anuncio?.moderacao_motivo as MotivoModeracaoGuia | null) ?? ''
  mensagem.value = props.anuncio?.moderacao_mensagem ?? ''
  erro.value = ''
}, { immediate: true })

const banir = computed(() => props.acao === 'banido')
const titulo = computed(() => (banir.value ? 'Banir anúncio?' : 'Colocar o anúncio em análise?'))
const proximoBanimento = computed(() => props.banimentos + 1)
const avisoSuspensao = computed(() => banir.value && proximoBanimento.value >= BANIMENTOS_PARA_SUSPENDER)

const oQueAcontece = computed(() => banir.value
  ? [
      { icone: 'fa-eye-slash', texto: 'O anúncio some do guia na hora, para todo mundo.' },
      { icone: 'fa-bell', texto: 'A loja vê no painel dela o selo "Banido", o motivo, esta mensagem e o aviso de que novas violações podem suspender a conta.' },
      { icone: 'fa-lock', texto: 'A loja não consegue editar, publicar nem excluir este anúncio.' },
      { icone: 'fa-check', texto: 'A loja e os outros anúncios continuam no ar. Dá para retirar o banimento depois.' },
    ]
  : [
      { icone: 'fa-eye-slash', texto: 'O anúncio sai do guia na hora, enquanto a equipe confere.' },
      { icone: 'fa-bell', texto: 'A loja vê no painel dela que o anúncio está em análise, com o motivo e esta mensagem.' },
      { icone: 'fa-lock', texto: 'A loja não consegue editar, publicar nem excluir este anúncio até a análise terminar.' },
      { icone: 'fa-check', texto: 'Depois você libera (volta como estava) ou bane.' },
    ])

const detalheAnuncio = computed(() => {
  const a = props.anuncio
  if (!a) return ''
  return [TIPO_CATALOGO[a.kind]?.rotulo ?? 'Anúncio', precoAnuncioGuia(a), a.created_at ? `cadastrado em ${fmtDataGuia(a.created_at)}` : ''].filter(Boolean).join(' · ')
})

async function confirmar() {
  if (!props.anuncio || salvando.value) return
  erro.value = ''
  if (!motivo.value) {
    erro.value = 'Escolha o motivo.'
    return
  }
  if (motivo.value === 'outro' && !mensagem.value.trim()) {
    erro.value = 'Em "Outro", explique o motivo na mensagem para a loja.'
    return
  }
  salvando.value = true
  try {
    const r = await guiaApi<{ anuncio: AnuncioAdminGuia; banimentos: number; aviso: string | null }>('/api/admin/guia/anuncios/moderar', {
      method: 'POST',
      body: { org: props.org, id: props.anuncio.id, acao: props.acao, motivo: motivo.value, mensagem: mensagem.value.trim() },
    })
    toast.success(banir.value ? `Anúncio banido: ${nomeAnuncioGuia(props.anuncio)}` : `Anúncio em análise: ${nomeAnuncioGuia(props.anuncio)}`)
    if (r.aviso) toast.warning(r.aviso)
    emit('feito', r)
  } catch (e) {
    erro.value = mensagemGuia(e, 'Não foi possível concluir.')
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <GuiaModal :show="show" :title="titulo" :subtitle="`Loja: ${lojaNome}`" max-width="max-w-2xl" :travado="salvando" @close="emit('close')">
    <div v-if="anuncio" class="space-y-4">
      <!-- O anúncio -->
      <div class="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-white/[0.02] p-2.5">
        <div class="size-12 rounded-lg overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
          <img v-if="anuncio.capa_url" :src="anuncio.capa_url" alt="" class="size-full object-cover">
          <i v-else class="fa-solid text-slate-400" :class="TIPO_CATALOGO[anuncio.kind]?.icone ?? 'fa-tag'" aria-hidden="true" />
        </div>
        <div class="min-w-0">
          <p class="text-sm font-medium leading-snug text-slate-900 dark:text-white break-words">{{ nomeAnuncioGuia(anuncio) }}</p>
          <p class="text-xs text-slate-500 dark:text-slate-400">{{ detalheAnuncio }}</p>
        </div>
      </div>

      <!-- Motivo -->
      <fieldset class="space-y-2">
        <legend :class="ui.rotulo">Motivo</legend>
        <label
          v-for="(m, codigo) in MOTIVOS_MODERACAO_GUIA"
          :key="codigo"
          class="flex items-start gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors"
          :class="motivo === codigo
            ? (banir ? 'border-red-500 bg-red-50/70 dark:bg-red-500/10 ring-1 ring-red-500' : 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10 ring-1 ring-amber-500')
            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'"
        >
          <input v-model="motivo" type="radio" name="motivo-moderacao" :value="codigo" class="mt-0.5 size-4 shrink-0" :class="banir ? 'accent-red-600' : 'accent-amber-600'">
          <span class="min-w-0">
            <span class="block text-sm text-slate-900 dark:text-white">{{ m.rotulo }}</span>
            <span class="block text-xs font-light text-slate-500 dark:text-slate-400">{{ m.dica }}</span>
          </span>
        </label>
      </fieldset>

      <!-- Mensagem -->
      <div>
        <label for="moderar-mensagem" :class="ui.rotulo">Mensagem para a loja <span v-if="motivo !== 'outro'" class="text-slate-400">(opcional)</span></label>
        <textarea
          id="moderar-mensagem"
          v-model="mensagem"
          rows="3"
          maxlength="500"
          :class="ui.textarea"
          :placeholder="banir ? 'Ex.: Venda de arma de fogo não é permitida no Agzap Guia.' : 'Ex.: Estamos conferindo se o produto pode ser anunciado.'"
        />
        <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">A loja vê esta mensagem junto com o motivo.</p>
      </div>

      <!-- O que acontece -->
      <div class="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-3 space-y-2">
        <p class="text-sm font-medium text-amber-800 dark:text-amber-300">O que acontece</p>
        <p v-for="item in oQueAcontece" :key="item.texto" class="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
          <i class="fa-solid mt-0.5 w-4 text-center text-xs text-amber-700 dark:text-amber-400 shrink-0" :class="item.icone" aria-hidden="true" />{{ item.texto }}
        </p>
      </div>

      <!-- Aviso de suspensão -->
      <div v-if="avisoSuspensao" class="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-3.5 py-3 flex items-start gap-2.5">
        <i class="fa-solid fa-triangle-exclamation mt-0.5 text-red-600 dark:text-red-400" aria-hidden="true" />
        <p class="text-sm text-red-800 dark:text-red-200">
          Este será o {{ proximoBanimento }}º banimento desta loja. Depois de banir, avalie suspender a conta no guia: no detalhe da loja, em "Suspender a loja".
        </p>
      </div>

      <p v-if="erro" class="text-sm text-red-600 dark:text-red-400" role="alert">{{ erro }}</p>
    </div>

    <template #footer>
      <button type="button" :class="ui.botao" :disabled="salvando" @click="emit('close')">Cancelar</button>
      <button type="button" :class="banir ? ui.botaoPerigo : ui.botaoAviso" :disabled="salvando || !anuncio" @click="confirmar">
        <i class="fa-solid text-xs" :class="salvando ? 'fa-circle-notch animate-spin' : banir ? 'fa-ban' : 'fa-magnifying-glass'" aria-hidden="true" />
        {{ banir ? 'Banir anúncio' : 'Colocar em análise' }}
      </button>
    </template>
  </GuiaModal>
</template>
