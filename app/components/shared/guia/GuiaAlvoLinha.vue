<script setup lang="ts">
/**
 * Anúncio ou loja do guia numa linha: foto (ou logo), título, de qual loja e
 * empresa é, e selos (tipo, destaque, fora do guia).
 */
const props = defineProps<{
  alvo: AlvoGuia
  /** Mostra o selo do destaque atual */
  mostrarEstado?: boolean
  /** Mostra "Fora do guia" quando não aparece no site */
  mostrarNoAr?: boolean
}>()

const ui = guiaUi
const ehLoja = computed(() => props.alvo.tipo === 'loja')
const tipo = computed(() => (ehLoja.value
  ? { rotulo: 'Loja', icone: 'fa-store' }
  : TIPO_CATALOGO[props.alvo.tipo_catalogo ?? ''] ?? { rotulo: 'Anúncio', icone: 'fa-tag' }))
const vigente = computed(() => destaqueVigenteGuia(props.alvo))
const empresaDiferente = computed(() => !!props.alvo.empresa_nome && normalizarGuia(props.alvo.empresa_nome) !== normalizarGuia(props.alvo.loja_nome))
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div class="relative h-12 w-16 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-white/5">
      <img
        v-if="alvo.imagem_url"
        :src="alvo.imagem_url"
        :alt="alvo.titulo"
        class="size-full"
        :class="ehLoja ? 'object-contain p-1' : 'object-cover'"
        loading="lazy"
      >
      <i v-else class="fa-solid absolute inset-0 m-auto size-fit text-slate-400 dark:text-slate-500" :class="tipo.icone" aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium text-slate-900 dark:text-white">{{ alvo.titulo }}</p>
      <p class="truncate text-xs text-slate-500 dark:text-slate-400">
        <template v-if="ehLoja">
          <template v-if="empresaDiferente">Empresa: {{ alvo.empresa_nome }} · </template>{{ alvo.cidade || 'Cidade não informada' }}
        </template>
        <template v-else>
          {{ alvo.loja_nome || 'Loja sem nome' }}<template v-if="empresaDiferente"> ({{ alvo.empresa_nome }})</template><template v-if="alvo.cidade"> · {{ alvo.cidade }}</template>
        </template>
      </p>
      <div class="mt-1 flex flex-wrap items-center gap-1">
        <span :class="[ui.selo, 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300']">
          <i class="fa-solid text-[9px]" :class="tipo.icone" aria-hidden="true" />{{ tipo.rotulo }}
        </span>
        <template v-if="mostrarEstado">
          <span v-if="vigente" :class="[ui.selo, ui.seloAmarelo]" :title="situacaoDestaque(alvo).rotulo">
            <i class="fa-solid fa-star text-[9px]" aria-hidden="true" />
            {{ alvo.featured_until ? `Destaque até ${fmtDataGuia(alvo.featured_until, 'diaMes')}` : 'Destaque sem prazo' }}
          </span>
          <span v-else-if="alvo.is_featured" :class="[ui.selo, ui.seloNeutro]">Destaque vencido</span>
        </template>
        <span v-if="mostrarNoAr && !alvo.no_ar" :class="[ui.selo, ui.seloNeutro]">
          <i class="fa-solid fa-eye-slash text-[9px]" aria-hidden="true" />Fora do guia
        </span>
        <slot name="selos" />
      </div>
    </div>
    <slot name="fim" />
  </div>
</template>
