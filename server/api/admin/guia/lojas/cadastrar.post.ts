import { requireSuperAdmin, getServiceClient } from '~~/server/utils/requireSuperAdmin'
import { guiaDb, falhaGuia, textoGuia } from '~~/server/utils/guia'

/**
 * POST /api/admin/guia/lojas/cadastrar (aba Lojas › "Cadastrar empresa")
 *
 * O admin cadastra a empresa no guia no lugar dela. Faz o mesmo que o cadastro
 * aberto do guia (server/api/auth/cadastro.post.ts no repo do guia, wsfilms):
 *  1. conta de login no Supabase Auth, já confirmada e SEM senha: a pessoa cria
 *     a senha pela página "Crie a sua senha" do guia, que manda o e-mail de
 *     redefinição (o painel devolve o link dessa página para mandar no WhatsApp);
 *  2. linha de public.usuarios (o gatilho handle_new_user cria; aqui só completa
 *     nome e papel, como o cadastro da Agzap);
 *  3. empresa com origem 'guia', guia ligado e app Agzap desligado;
 *  4. loja no guia com o tipo de negócio e a cidade (já entra no ar).
 * Se algo falhar, desfaz o que foi criado nesta chamada, na ordem inversa.
 * Nunca mexe em conta que já existe: e-mail já cadastrado volta como erro.
 */
const CIDADES = ['Itu', 'Salto', 'Indaiatuba', 'Sorocaba']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const JA_EXISTE = 'Este e-mail já tem conta na Agzap. Se a empresa já é cliente, ligue o "Guia comercial" dela em Clientes › Módulos: a loja é criada na hora.'

export default defineEventHandler(async (event) => {
  await requireSuperAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)

  const nome = textoGuia(body?.nome).slice(0, 120)
  const empresa = textoGuia(body?.empresa).slice(0, 120)
  const email = textoGuia(body?.email).toLowerCase()
  const documento = textoGuia(body?.documento).replace(/\D/g, '')
  let whatsapp = textoGuia(body?.whatsapp).replace(/\D/g, '')
  if (whatsapp.length >= 12 && whatsapp.startsWith('55')) whatsapp = whatsapp.slice(2)
  const cidade = CIDADES.find(c => c === textoGuia(body?.cidade))
  const segmento = textoGuia(body?.segmento)

  if (nome.length < 2) return { success: false, error: 'Informe o nome do responsável.' }
  if (empresa.length < 2) return { success: false, error: 'Informe o nome da empresa.' }
  if (!EMAIL_RE.test(email) || email.length > 200) return { success: false, error: 'Informe um e-mail válido.' }
  if (whatsapp.length < 10 || whatsapp.length > 11) return { success: false, error: 'Informe o WhatsApp com DDD.' }
  if (documento && documento.length !== 11 && documento.length !== 14) return { success: false, error: 'CPF com 11 dígitos ou CNPJ com 14 (ou deixe em branco).' }
  if (!cidade) return { success: false, error: 'Escolha a cidade.' }
  if (!segmento) return { success: false, error: 'Escolha o tipo de negócio.' }

  const db = guiaDb()
  const publico = getServiceClient()

  // Antes de criar qualquer coisa: o tipo de negócio existe e o e-mail está livre
  const { data: seg, error: segErro } = await db.from('marketplace_segments').select('id').eq('id', segmento).eq('active', true).maybeSingle()
  if (segErro) return falhaGuia(segErro, 'lojas:cadastrar', 'Não foi possível conferir o tipo de negócio.')
  if (!seg) return { success: false, error: 'Escolha um tipo de negócio da lista.' }

  const { data: jaExiste, error: jaExisteErro } = await publico.from('usuarios').select('id').eq('email', email).limit(1).maybeSingle()
  if (jaExisteErro) return falhaGuia(jaExisteErro, 'lojas:cadastrar:email', 'Não foi possível conferir o e-mail.')
  if (jaExiste) return { success: false, error: JA_EXISTE }

  // 1. Conta de login (confirmada, sem senha)
  const whatsappCompleto = `55${whatsapp}`
  const { data: criado, error: authErro } = await publico.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { name: nome, companyName: empresa, whatsapp: whatsappCompleto },
  })
  if (authErro || !criado?.user) {
    console.error('[api:admin/guia/lojas:cadastrar] auth', authErro?.status, authErro?.code)
    if (authErro?.code === 'email_exists' || /already/i.test(authErro?.message ?? '')) return { success: false, error: JA_EXISTE }
    return { success: false, error: 'Não foi possível criar a conta de acesso. Tente de novo.' }
  }
  const userId = criado.user.id

  let empresaId: string | null = null
  const desfazer = async () => {
    try {
      if (empresaId) {
        await db.from('marketplace_stores').delete().eq('organization_id', empresaId)
        // A empresa leva junto (em cascata) o vínculo de proprietário criado pelos gatilhos
        await publico.from('empresas').delete().eq('id', empresaId)
      }
      await publico.from('usuarios').delete().eq('auth_user_id', userId)
      await publico.auth.admin.deleteUser(userId)
    } catch (e) {
      console.error('[api:admin/guia/lojas:cadastrar] falha ao desfazer', e)
    }
  }

  // 2. Linha de usuarios (o gatilho já criou; completa nome e papel)
  const { error: usuarioErro } = await publico
    .from('usuarios')
    .upsert({ nome, email, role: 'user', auth_user_id: userId }, { onConflict: 'auth_user_id' })
  if (usuarioErro) {
    console.error('[api:admin/guia/lojas:cadastrar] usuarios', usuarioErro.code, usuarioErro.message)
    await desfazer()
    return { success: false, error: 'Não foi possível criar a conta. Tente de novo.' }
  }

  // 3. Empresa (mesmos campos do cadastro do guia)
  const isCnpj = documento.length === 14
  const { data: novaEmpresa, error: empresaErro } = await publico
    .from('empresas')
    .insert({
      nome: empresa,
      nome_cliente: nome,
      cpf: documento.length === 11 ? documento : null,
      cnpj: isCnpj ? documento.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : null,
      ativo: true,
      subscription_status: 'trial',
      subscription_plan: 'free',
      subscription_period: 'trial',
      trial_ends_at: null,
      whatsapp: whatsappCompleto,
      email,
      auth_user_id: userId,
      token_openai: null,
      subscription_price: 297,
      subscription_price_anual: 2499,
      indicado_por_empresa_id: null,
      cidade,
      estado: 'SP',
      origem_cadastro: 'guia',
      guia_habilitado: true,
      app_agzap_habilitado: false,
    })
    .select('id')
    .single()
  if (empresaErro || !novaEmpresa) {
    console.error('[api:admin/guia/lojas:cadastrar] empresas', empresaErro?.code, empresaErro?.message)
    await desfazer()
    return { success: false, error: 'Não foi possível criar a empresa. Tente de novo.' }
  }
  empresaId = novaEmpresa.id as string

  // 4. Loja no guia (endereço da página gerado pelo gatilho a partir do nome)
  const { error: lojaErro } = await db.from('marketplace_stores').insert({
    organization_id: empresaId,
    name: empresa,
    slug: '',
    business_type: seg.id,
    city: cidade,
    state: 'SP',
  })
  if (lojaErro) {
    await desfazer()
    return falhaGuia(lojaErro, 'lojas:cadastrar:loja', 'Não foi possível criar a loja no guia. Nada foi salvo; tente de novo.')
  }

  return { success: true, data: { organization_id: empresaId, email } }
})
