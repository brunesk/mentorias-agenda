// Aviso de "agendamento confirmado" (e-mail + WhatsApp), disparado pelo webhook
// quando o pagamento da mentoria e aprovado.
//
// - So envia UMA vez por pagamento: antes de enviar, grava slots/{id}/avisoPagamento
//   com escrita condicional do Firebase (ETag). Se o webhook chegar duas vezes
//   (ou ao mesmo tempo), so quem conseguir gravar primeiro envia.
// - O contato (nome, WhatsApp, e-mail) vem do metadata do pagamento no Mercado
//   Pago, gravado pelo reservar.js. Nada disso vai para slots/ (que e publico).
//
// Configuracao (variaveis de ambiente na Vercel, projeto mentorias-agenda):
//   E-mail (Resend):  RESEND_API_KEY  [EMAIL_FROM] [EMAIL_REPLY_TO]
//   WhatsApp, um dos dois:
//     Z-API:          ZAPI_INSTANCE  ZAPI_TOKEN  ZAPI_CLIENT_TOKEN
//     API oficial:    WHATSAPP_TOKEN  WHATSAPP_PHONE_ID  [WHATSAPP_TEMPLATE] [WHATSAPP_LANG]
// Sem a configuracao de um canal, ele so e pulado (a reserva segue normal).
// Hoje (15/12/2026) o WhatsApp automatico esta DESLIGADO por escolha do Bruno (sem
// custo): o e-mail e a tela de sucesso tem o botao "Confirmar no WhatsApp".

const DB = 'https://mentorias-bruno-default-rtdb.firebaseio.com'
const REMETENTE = process.env.EMAIL_FROM || 'Bruno Ferracini · Acelera Shopee <mentoria@meuacelera.com.br>'
const INSTAGRAM = 'obrunoferracini'
// WhatsApp do Bruno (o mesmo do site da bio) para o botao "Confirmar no WhatsApp" do e-mail
const WHATS_BRUNO = (process.env.WHATSAPP_BRUNO || '5513996273325').replace(/\D/g, '')
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const primeiroNome = n => String(n || '').trim().split(/\s+/)[0] || ''

// "2026-10-24" -> { dia: "sábado, 24/10/2026" }
function dataBR(iso) {
  const [a, m, d] = String(iso).split('-').map(Number)
  if (!a || !m || !d) return String(iso)
  const sem = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]
  return `${sem}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}`
}

// So digitos, com o 55 do Brasil na frente: (11) 99999-9999 -> 5511999999999
function telBR(tel) {
  let t = String(tel || '').replace(/\D/g, '')
  if (t.startsWith('0')) t = t.replace(/^0+/, '')
  if (t.length === 10 || t.length === 11) t = '55' + t
  return t.length >= 12 && t.length <= 13 ? t : ''
}

function textoWhatsApp({ nome, dia, hora }) {
  const oi = primeiroNome(nome) ? `Oi, ${primeiroNome(nome)}!` : 'Oi!'
  return `${oi} ✅ *Agendamento confirmado*\n\n` +
    `Sua mentoria com o Bruno Ferracini (Acelera Shopee) está marcada para:\n\n` +
    `📅 *${dia}*\n🕐 *${hora}* (horário de Brasília)\n\n` +
    `O pagamento foi aprovado. Antes do horário o Bruno chama você por aqui para combinar a chamada. Até lá!`
}

// Link que abre o WhatsApp do cliente com uma mensagem pronta para o Bruno (gratis,
// sem API: quem envia e o proprio cliente).
function linkConfirmarWhats({ nome, dia, hora }) {
  const quem = String(nome || '').trim()
  const texto = `Oi, Bruno! ${quem ? 'Aqui é ' + quem + '. ' : ''}Acabei de agendar e pagar a mentoria para ${dia}, às ${hora}. Pode confirmar?`
  return `https://wa.me/${WHATS_BRUNO}?text=${encodeURIComponent(texto)}`
}

function emailHtml({ nome, dia, hora }) {
  const oi = primeiroNome(nome) ? `Oi, ${esc(primeiroNome(nome))}!` : 'Oi!'
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agendamento confirmado</title></head>
<body style="margin:0;padding:0;background:#F5F1EA">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EA"><tr><td align="center" style="padding:28px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
    <tr><td style="background:#17120E;padding:24px 28px;font:700 20px Georgia,serif;color:#ffffff">
      Acelera <span style="color:#EE4D2D;font-style:italic">Shopee</span><br><span style="font:600 11px Arial,sans-serif;letter-spacing:2px;color:#D8CFC4">MENTORIA INDIVIDUAL</span>
    </td></tr>
    <tr><td style="padding:30px 28px 8px">
      <h1 style="margin:0 0 10px;font:700 26px/1.2 Georgia,serif;color:#17120E">Agendamento confirmado ✅</h1>
      <p style="margin:0 0 22px;font:16px/1.55 Arial,sans-serif;color:#4A4037">${oi} O seu pagamento foi aprovado e a sua mentoria com o Bruno Ferracini está marcada.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F1EA;border-radius:14px">
        <tr><td style="padding:18px 20px;font:15px/1.6 Arial,sans-serif;color:#4A4037">
          <span style="font:700 11px Arial,sans-serif;letter-spacing:1px;color:#7A6F62">DATA</span><br>
          <b style="color:#17120E;font-size:18px">${esc(dia)}</b><br><br>
          <span style="font:700 11px Arial,sans-serif;letter-spacing:1px;color:#7A6F62">HORÁRIO</span><br>
          <b style="color:#17120E;font-size:18px">${esc(hora)}</b> <span style="font-size:13px">(horário de Brasília)</span>
        </td></tr>
      </table>
      <p style="margin:22px 0 14px;font:15px/1.55 Arial,sans-serif;color:#4A4037">Toque no botão abaixo para avisar o Bruno no WhatsApp. Por lá vocês combinam a chamada. Guarde este e-mail.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 26px"><tr>
        <td style="background:#22C55E;border-radius:12px"><a href="${esc(linkConfirmarWhats({ nome, dia, hora }))}" style="display:inline-block;padding:15px 28px;font:700 16px Arial,sans-serif;color:#04210f;text-decoration:none">Confirmar no WhatsApp →</a></td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:8px 28px 28px;font:14px/1.55 Arial,sans-serif;color:#7A6F62">
      Dúvidas? Fale com a gente no Instagram <a href="https://instagram.com/${INSTAGRAM}" style="color:#EE4D2D;font-weight:700;text-decoration:none">@${INSTAGRAM}</a>.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`
}

async function enviarEmail({ email, nome, dia, hora }) {
  if (!process.env.RESEND_API_KEY) return { ok: false, motivo: 'sem RESEND_API_KEY' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) return { ok: false, motivo: 'sem e-mail' }
  const body = {
    from: REMETENTE,
    to: [email],
    subject: `Mentoria confirmada: ${dia} às ${hora}`,
    html: emailHtml({ nome, dia, hora }),
    text: `Agendamento confirmado: ${dia}, às ${hora} (horário de Brasília).\n\n` +
      `Avise o Bruno no WhatsApp: ${linkConfirmarWhats({ nome, dia, hora })}`,
  }
  if (process.env.EMAIL_REPLY_TO) body.reply_to = process.env.EMAIL_REPLY_TO
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  return r.ok ? { ok: true, id: j.id } : { ok: false, motivo: `Resend ${r.status} ${j.message || ''}`.trim() }
}

async function enviarWhatsApp({ tel, nome, dia, hora }) {
  const phone = telBR(tel)
  if (!phone) return { ok: false, motivo: 'sem WhatsApp válido' }
  const env = process.env

  if (env.ZAPI_INSTANCE && env.ZAPI_TOKEN) {
    const r = await fetch(`https://api.z-api.io/instances/${env.ZAPI_INSTANCE}/token/${env.ZAPI_TOKEN}/send-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(env.ZAPI_CLIENT_TOKEN ? { 'Client-Token': env.ZAPI_CLIENT_TOKEN } : {}) },
      body: JSON.stringify({ phone, message: textoWhatsApp({ nome, dia, hora }) }),
    })
    const j = await r.json().catch(() => ({}))
    return r.ok && !j.error ? { ok: true, id: j.messageId || j.zaapId } : { ok: false, motivo: `Z-API ${r.status} ${j.error || j.message || ''}`.trim() }
  }

  if (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID) {
    // API oficial: fora de uma conversa aberta, so aceita modelo aprovado pela Meta.
    // Modelo esperado (categoria Utilidade), com 3 variaveis: {{1}} nome, {{2}} data, {{3}} horario.
    const r = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'template',
        template: {
          name: env.WHATSAPP_TEMPLATE || 'mentoria_confirmada',
          language: { code: env.WHATSAPP_LANG || 'pt_BR' },
          components: [{ type: 'body', parameters: [primeiroNome(nome) || 'tudo bem', dia, hora].map(text => ({ type: 'text', text })) }],
        },
      }),
    })
    const j = await r.json().catch(() => ({}))
    return r.ok ? { ok: true, id: j.messages?.[0]?.id } : { ok: false, motivo: `WhatsApp ${r.status} ${j.error?.message || ''}`.trim() }
  }

  return { ok: false, motivo: 'WhatsApp não configurado' }
}

// Marca o pagamento como "aviso ja enviado". Devolve true so para quem marcou primeiro.
async function reservarEnvio(slotId, payId) {
  const url = `${DB}/slots/${slotId}/avisoPagamento.json`
  const r = await fetch(url, { headers: { 'X-Firebase-ETag': 'true' } })
  const etag = r.headers.get('etag')
  const atual = await r.json()
  if (atual === payId || !etag) return false
  const w = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'if-match': etag },
    body: JSON.stringify(payId),
  })
  return w.ok // 412 = outro webhook marcou antes
}

async function avisarConfirmacao({ slotId, slot, pay }) {
  const payId = String(pay.id)
  if (!slot?.data || !slot?.hora) return { pulado: 'horário sem data/hora' }
  if (!(await reservarEnvio(slotId, payId))) return { pulado: 'aviso já enviado' }

  const md = pay.metadata || {}
  const contato = {
    nome: md.nome || pay.payer?.first_name || '',
    email: md.email || pay.payer?.email || '',
    tel: md.tel || '',
    dia: dataBR(slot.data),
    hora: slot.hora,
  }
  const [email, whatsapp] = await Promise.all([
    enviarEmail(contato).catch(e => ({ ok: false, motivo: e.message })),
    enviarWhatsApp(contato).catch(e => ({ ok: false, motivo: e.message })),
  ])
  return { email, whatsapp }
}

module.exports = { avisarConfirmacao, dataBR, telBR, textoWhatsApp, linkConfirmarWhats }
