// POST /api/reservar { slotId, nome, tel, email, holdToken? } -> { url, holdToken, holdExpira }
//
// Trava o horario (disponivel:false, pendente:true) por HOLD_MINUTES e cria a
// preferencia de pagamento no Mercado Pago. O horario so vira reserva de
// verdade quando o webhook confirmar o pagamento aprovado -- ate la fica
// "pendente" e ninguem mais consegue escolhe-lo. Se o pagamento nao chegar
// a ser aprovado (ou o hold expirar), o proprio agendar.html libera o
// horario de volta sozinho.
//
// Retomar a propria reserva: quem trava o horario recebe um holdToken secreto
// (o navegador guarda). Se a pessoa sair e voltar dentro dos 15 min, manda o
// token de novo e pode continuar no mesmo horario. Em slots/ (publico) fica so
// o hash do token, que nao serve para retomar.

const DB = 'https://mentorias-bruno-default-rtdb.firebaseio.com'
const SITE_URL = 'https://mentoria.obrunoferracini.com.br'
const HOLD_MINUTES = 15
const crypto = require('crypto')
const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' })

  const slotId = String(req.body?.slotId || '').trim()
  const nome   = String(req.body?.nome ?? '').trim()
  const tel    = String(req.body?.tel ?? '').trim()
  const email  = String(req.body?.email ?? '').trim().toLowerCase()
  const metodo = req.body?.metodo === 'card' ? 'card' : 'pix'
  if (!slotId || !nome || !tel) {
    return res.status(400).json({ error: 'Preencha nome, WhatsApp e escolha um horário.' })
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Confira o seu e-mail.' })
  }

  // Confere se o horario ainda esta livre (nao confia no que o navegador mandou)
  const slotRes = await fetch(`${DB}/slots/${slotId}.json`)
  const slot = await slotRes.json()
  const holdToken = String(req.body?.holdToken || '')
  const retomando = !!slot && slot.disponivel !== true && slot.pendente === true &&
    !slot.mpPaymentId && slot.holdExpira > Date.now() &&
    !!holdToken && !!slot.holdHash && hashToken(holdToken) === slot.holdHash
  if (!slot || (slot.disponivel !== true && !retomando)) {
    return res.status(409).json({ error: 'Esse horário acabou de ser reservado por outra pessoa. Escolha outro.' })
  }

  const configRes = await fetch(`${DB}/config.json`)
  const config = (await configRes.json()) || {}
  const precoPix = parseFloat(config.preco)
  if (!precoPix || precoPix <= 0) {
    return res.status(500).json({ error: 'Preço da mentoria não configurado.' })
  }
  const taxa = parseFloat(config.taxa) || 0
  // Cartao cobre a taxa do Mercado Pago, pra sempre render o valor liquido
  // do Pix independente da forma de pagamento escolhida.
  const precoCard = taxa ? Math.round((precoPix / (1 - taxa / 100)) * 100) / 100 : precoPix
  const preco = metodo === 'card' ? precoCard : precoPix
  const excludedTypes = metodo === 'card'
    ? ['bank_transfer', 'ticket', 'prepaid_card']
    : ['credit_card', 'debit_card', 'ticket', 'prepaid_card']

  // Trava o horario (hold temporario) antes de mandar pro pagamento, pra
  // ninguem mais conseguir escolher o mesmo enquanto essa pessoa paga.
  const holdExpira = Date.now() + HOLD_MINUTES * 60 * 1000
  const novoToken = crypto.randomBytes(18).toString('hex')
  await fetch(`${DB}/slots/${slotId}.json`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      disponivel: false, pendente: true,
      holdExpira, holdHash: hashToken(novoToken), agendadoEm: null, mpPaymentId: null,
    }),
  })
  // Nome e WhatsApp ficam em clientes/ -- leitura so do admin, slots/ e publico.
  // A regra so deixa criar (nao sobrescrever), entao limpa sobra antiga antes.
  await fetch(`${DB}/clientes/${slotId}.json`, { method: 'DELETE' })
  await fetch(`${DB}/clientes/${slotId}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clienteNome: nome, clienteTel: tel, ...(email ? { clienteEmail: email } : {}) }),
  })

  try {
    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        items: [{ id: 'mentoria', title: 'Mentoria — Acelera Shopee', quantity: 1, unit_price: preco, currency_id: 'BRL' }],
        payer: { name: nome },
        external_reference: slotId,
        // Contato para o aviso de confirmacao (webhook). Fica no Mercado Pago,
        // so legivel com o token -- nunca em slots/, que e publico.
        metadata: { slot_id: slotId, nome, tel, email },
        back_urls: {
          success: `${SITE_URL}/agendar.html?aguardando=1&slot=${slotId}`,
          pending: `${SITE_URL}/agendar.html?aguardando=1&slot=${slotId}`,
          failure: `${SITE_URL}/agendar.html?erro=1`,
        },
        auto_return: 'approved',
        notification_url: `https://${req.headers.host}/api/webhook`,
        statement_descriptor: 'MENTORIA SHOPEE',
        payment_methods: { excluded_payment_types: excludedTypes.map(id => ({ id })) },
      }),
    })
    const pref = await prefRes.json()
    if (!prefRes.ok || !pref.init_point) {
      throw new Error(pref?.message || 'Falha ao criar preferência de pagamento')
    }
    return res.status(200).json({ url: pref.init_point, holdToken: novoToken, holdExpira })
  } catch (e) {
    // Nao conseguiu gerar o pagamento -- libera o horario de volta
    await fetch(`${DB}/slots/${slotId}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disponivel: true, pendente: false, holdExpira: null, holdHash: null }),
    })
    await fetch(`${DB}/clientes/${slotId}.json`, { method: 'DELETE' })
    console.error('reservar:', e)
    return res.status(502).json({ error: 'Não foi possível gerar o pagamento. Tente novamente.' })
  }
}
