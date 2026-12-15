<script setup lang="ts">
const route = useRoute()
const { isCollapsed, isMobileOpen, toggle, closeMobile } = useSidebar()
const { user } = useAuth()

const navItems = [
  { label: 'Dashboard', icon: 'fa-gauge-high', to: '/dashboard' },
  { label: 'Clientes', icon: 'fa-users', to: '/admin' },
  { label: 'Parceiros', icon: 'fa-handshake', to: '/parceiros' },
  { label: 'Afiliados', icon: 'fa-people-arrows', to: '/afiliados' },
  { label: 'Guia comercial', icon: 'fa-map-location-dot', to: '/guia' },
  { label: 'Financeiro', icon: 'fa-wallet', to: '/financeiro' },
  { label: 'Aulas do App', icon: 'fa-circle-play', to: '/aulas-app' },
  { label: 'Modelos de Assistente', icon: 'fa-wand-magic-sparkles', to: '/assistentes-app' },
  { label: 'Configurações', icon: 'fa-gear', to: '/configuracoes' },
]

function isActive(to: string) {
  return route.path === to
}

const userInitial = computed(() => user.value?.email?.charAt(0).toUpperCase() || '?')

// Fecha o off-canvas mobile sempre que mudar de rota
watch(() => route.path, () => closeMobile())

// Saques de afiliados aguardando pagamento: número ao lado de "Afiliados".
// Mesmo estado que a página /afiliados atualiza ao pagar/recusar. Consulta leve
// (?resumo=1, um count) ao abrir e ao trocar de página, no máximo 1x por minuto.
// Quem não é superAdmin recebe 401/403 e fica sem número.
const saquesAbertos = useState<number>('afiliados_saques_abertos', () => 0)
let ultimaContagem = 0
async function contarSaquesAbertos() {
  if (!import.meta.client || Date.now() - ultimaContagem < 60_000) return
  ultimaContagem = Date.now()
  try {
    const resp = await $fetch<{ success: boolean; data?: { abertos: number } }>('/api/admin/afiliados/saques', {
      query: { resumo: 1 },
      headers: await useAdminAuthHeaders(),
    })
    if (resp.success && resp.data) saquesAbertos.value = Number(resp.data.abertos) || 0
  }
  catch { /* sem número: não atrapalha o menu */ }
}
onMounted(contarSaquesAbertos)
watch(() => route.path, contarSaquesAbertos)

// Compras de créditos de parceiros pagas com Pix e ainda não vistas: número ao lado de
// "Parceiros". O cartão em /parceiros (AdminComprasPix) atualiza o mesmo estado.
const comprasPix = useState<number>('parceiros_compras_pix', () => 0)
let ultimaContagemPix = 0
async function contarComprasPix() {
  if (!import.meta.client || Date.now() - ultimaContagemPix < 60_000) return
  ultimaContagemPix = Date.now()
  try {
    const resp = await $fetch<{ success: boolean; data?: { novos: number } }>('/api/admin/pedidos-credito', {
      query: { resumo: 1 },
      headers: await useAdminAuthHeaders(),
    })
    if (resp.success && resp.data) comprasPix.value = Number(resp.data.novos) || 0
  }
  catch { /* sem número: não atrapalha o menu */ }
}
onMounted(contarComprasPix)
watch(() => route.path, contarComprasPix)

const avisoDoItem = (to: string) => {
  if (to === '/afiliados' && saquesAbertos.value > 0) {
    return { numero: saquesAbertos.value, titulo: `${saquesAbertos.value} ${saquesAbertos.value === 1 ? 'saque aguardando pagamento' : 'saques aguardando pagamento'}` }
  }
  if (to === '/parceiros' && comprasPix.value > 0) {
    return { numero: comprasPix.value, titulo: `${comprasPix.value} ${comprasPix.value === 1 ? 'compra de créditos por Pix' : 'compras de créditos por Pix'}` }
  }
  return null
}
</script>

<template>
  <!-- Backdrop (mobile only) -->
  <div
    v-if="isMobileOpen"
    @click="closeMobile"
    class="md:hidden fixed inset-0 z-30 bg-black/60 backdrop-blur-sm transition-opacity"
    aria-hidden="true"
  />

  <aside
    class="fixed left-0 top-0 h-screen z-40 flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-[transform,width] duration-300 ease-in-out"
    :class="[
      isCollapsed ? 'md:w-16' : 'md:w-60',
      'w-60',
      isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
    ]"
  >
    <!-- Brand + collapse toggle -->
    <div
      class="flex items-center border-b border-slate-200 dark:border-slate-800 overflow-hidden"
      :class="isCollapsed ? 'md:px-2 md:justify-center px-3.5 justify-between gap-2 py-4' : 'px-3.5 py-4 justify-between gap-2'"
    >
      <Transition name="sidebar-label">
        <div v-if="!isCollapsed || isMobileOpen" class="overflow-hidden">
          <img src="/logo.modoClaro.png" alt="Agzap" class="h-10 w-auto object-contain dark:hidden" /><img
            src="/logo.wrn.png"
            alt="Agzap"
            class="h-10 w-auto object-contain hidden dark:block"
          />
        </div>
      </Transition>
      <!-- Desktop collapse button -->
      <button
        @click="toggle"
        class="hidden md:flex shrink-0 w-7 h-7 items-center justify-center rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors duration-150"
        :title="isCollapsed ? 'Expandir menu' : 'Colapsar menu'"
        :aria-label="isCollapsed ? 'Expandir menu' : 'Colapsar menu'"
        type="button"
      >
        <i
          class="fa-solid text-xs transition-transform duration-300"
          :class="isCollapsed ? 'fa-angles-right' : 'fa-angles-left'"
          aria-hidden="true"
        />
      </button>
      <!-- Mobile close button -->
      <button
        @click="closeMobile"
        class="md:hidden shrink-0 w-7 h-7 flex items-center justify-center rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors duration-150"
        aria-label="Fechar menu"
        type="button"
      >
        <i class="fa-solid fa-xmark text-sm" aria-hidden="true" />
      </button>
    </div>

    <!-- Nav items -->
    <nav class="flex-1 py-4 px-2 flex flex-col gap-1 overflow-hidden">
      <NuxtLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        class="flex items-center gap-3 px-2.5 py-2.5 rounded transition-all duration-150 group relative"
        :class="isActive(item.to)
          ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'"
        :title="isCollapsed && !isMobileOpen ? item.label : undefined"
      >
        <i
          class="fa-solid text-sm shrink-0 transition-colors"
          :class="[item.icon, isActive(item.to) ? 'text-purple-600 dark:text-purple-300' : 'text-slate-400 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200']"
          aria-hidden="true"
        />
        <Transition name="sidebar-label">
          <span
            v-if="!isCollapsed || isMobileOpen"
            class="text-sm font-medium truncate whitespace-nowrap leading-none"
          >{{ item.label }}</span>
        </Transition>

        <!-- Saques de afiliados e compras por Pix: número (menu aberto) ou ponto (recolhido) -->
        <template v-if="avisoDoItem(item.to)">
          <span
            v-if="!isCollapsed || isMobileOpen"
            class="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-medium tabular-nums bg-red-500 text-white"
            :title="avisoDoItem(item.to)?.titulo"
          >{{ avisoDoItem(item.to)?.numero }}</span>
          <span v-else class="absolute top-1.5 left-6 size-2 rounded-full bg-red-500" aria-hidden="true" />
        </template>

        <!-- Tooltip when collapsed (desktop only) -->
        <div
          v-if="isCollapsed && !isMobileOpen"
          class="hidden md:block absolute left-full ml-3 px-2.5 py-1.5 bg-slate-800 text-slate-100 text-xs font-medium rounded whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity duration-150 shadow-xl border border-slate-700"
        >{{ item.label }}</div>
      </NuxtLink>
    </nav>

    <!-- User footer -->
    <div class="border-t border-slate-200 dark:border-slate-800">
      <div
        v-if="!isCollapsed || isMobileOpen"
        class="px-3 py-3 flex items-center gap-2.5"
      >
        <div class="w-8 h-8 rounded-full bg-purple-600 flex items-center justify-center shrink-0 shadow">
          <span class="text-white text-xs font-bold">{{ userInitial }}</span>
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate leading-tight">{{ user?.email || 'Não autenticado' }}</p>
          <div class="flex items-center gap-1.5 mt-0.5">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
            <span class="text-[10px] text-slate-500">Online</span>
          </div>
        </div>
      </div>
      <div v-else class="px-2 py-3 flex justify-center">
        <div class="w-8 h-8 rounded-full bg-purple-600 flex items-center justify-center shrink-0 shadow" :title="user?.email">
          <span class="text-white text-xs font-bold">{{ userInitial }}</span>
        </div>
      </div>
    </div>

  </aside>
</template>

<style scoped>
.sidebar-label-enter-active {
  transition: opacity 0.2s ease, max-width 0.3s ease;
  max-width: 200px;
}
.sidebar-label-leave-active {
  transition: opacity 0.1s ease, max-width 0.2s ease;
  max-width: 200px;
}
.sidebar-label-enter-from,
.sidebar-label-leave-to {
  opacity: 0;
  max-width: 0;
}
</style>
