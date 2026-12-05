import { NextResponse } from 'next/server'
import { userIdForApiKey } from '@/lib/api-keys'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { sendTextMessage, sendTemplateMessage, sendMediaMessage } from '@/lib/whatsapp/meta-api'
import { sanitizePhoneForMeta, isValidE164, phonesMatch } from '@/lib/whatsapp/phone-utils'

/**
 * Send one WhatsApp message on behalf of the API key's owner.
 *
 *   POST /api/v1/messages
 *   Authorization: Bearer wsp_…
 *   { "to": "919876543210", "name": "Guest name",
 *     "type": "text",     "text": "…" }
 *   | "type": "template", "template": { "name": "…", "language": "en", "params": ["…"], "image": "https://…" }
 *   | "type": "image",    "image": { "link": "https://…", "caption": "…" }   (or "type": "video", "video": {…})
 *
 * template.language defaults to the language of the synced template with that name.
 * template.vars ({ "name": "Priya", … }) fills the body variables the synced template uses,
 * named ({{name}}) or numbered ({{1}}); extra keys are ignored, missing ones are a 400.
 * template.image fills an IMAGE header; it is required when the synced template has
 * one and ignored when it doesn't. The response says which: { header_image: true|false }.
 *
 * The contact and conversation are found or created like an inbound
 * message would be, so replies land in the same inbox thread and
 * delivery receipts update the stored message.
 */
type Body = {
  to?: string
  name?: string
  type?: 'text' | 'template' | 'image' | 'video'
  text?: string
  template?: { name?: string; language?: string; params?: string[]; vars?: Record<string, string | number>; image?: string }
  image?: Media
  video?: Media
}
type Media = { link?: string; caption?: string }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function POST(request: Request) {
  const userId = await userIdForApiKey(request.headers.get('authorization'))
  if (!userId) return bad('Invalid or missing API key', 401)

  const body = (await request.json().catch(() => null)) as Body | null
  if (!body) return bad('Body must be JSON')
  const to = sanitizePhoneForMeta(body.to ?? '')
  if (!isValidE164(to)) return bad('`to` must be a phone number with country code, e.g. 919876543210')
  const { type } = body
  if (type === 'text' && !body.text) return bad('`text` is required')
  if (type === 'template' && !body.template?.name) return bad('`template.name` is required')
  if (type !== 'text' && type !== 'template' && type !== 'image' && type !== 'video') return bad('`type` must be text, template, image or video')
  const media = type === 'image' || type === 'video' ? body[type] : undefined
  if (media && !media.link?.startsWith('https://')) return bad(`\`${type}.link\` must be an https URL`)

  const db = supabaseAdmin()
  const { data: config } = await db.from('whatsapp_config').select('*').eq('user_id', userId).single()
  if (!config) return bad('WhatsApp is not connected for this account', 409)
  const auth = { phoneNumberId: config.phone_number_id, accessToken: decrypt(config.access_token), to }

  let language = body.template?.language
  let headerImageLink: string | undefined
  let params = body.template?.params
  let namedParams: Record<string, string> | undefined
  if (type === 'template') {
    const { data: t } = await db.from('message_templates').select('language, header_type, body_text').eq('user_id', userId).eq('name', body.template!.name!).maybeSingle()
    language ??= t?.language ?? 'en_US'
    const vars = body.template!.vars
    const names = [...new Set([...String(t?.body_text ?? '').matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]))]
    if (vars && names.length) {
      const missing = names.filter((n) => vars[n] == null || String(vars[n]).trim() === '')
      if (missing.length) return bad(`Template ${body.template!.name} needs template.vars: ${missing.join(', ')}`)
      if (names.every((n) => /^\d+$/.test(n))) params = names.sort((a, b) => Number(a) - Number(b)).map((n) => String(vars[n]))
      else namedParams = Object.fromEntries(names.map((n) => [n, String(vars[n])]))
    }
    if (t?.header_type === 'image') {
      headerImageLink = body.template!.image
      if (!headerImageLink?.startsWith('https://')) return bad(`Template ${body.template!.name} has an image header: send template.image as an https URL`)
    }
  }

  let waMessageId: string
  try {
    waMessageId = (
      type === 'template'
        ? await sendTemplateMessage({ ...auth, templateName: body.template!.name!, language, params, namedParams, headerImageLink })
        : media
          ? await sendMediaMessage({ ...auth, kind: type as 'image' | 'video', link: media.link!, caption: media.caption })
          : await sendTextMessage({ ...auth, text: body.text! })
    ).messageId
  } catch (err) {
    return bad(`WhatsApp: ${err instanceof Error ? err.message : 'send failed'}`, 502)
  }

  // Record it in the inbox. The message already reached Meta, so a failure
  // here is logged but still reported as sent.
  const preview = type === 'text' ? body.text! : media ? media.caption || `[${type}]` : `[template: ${body.template!.name}]`
  try {
    const { data: contacts } = await db.from('contacts').select('*').eq('user_id', userId)
    let contact = contacts?.find((c: { phone: string }) => phonesMatch(c.phone, to))
    if (!contact) contact = (await db.from('contacts').insert({ user_id: userId, phone: to, name: body.name || to }).select().single()).data
    let { data: conversation } = await db.from('conversations').select('*').eq('user_id', userId).eq('contact_id', contact.id).single()
    if (!conversation) conversation = (await db.from('conversations').insert({ user_id: userId, contact_id: contact.id }).select().single()).data
    await db.from('messages').insert({
      conversation_id: conversation.id,
      sender_type: 'agent',
      content_type: type,
      content_text: type === 'text' ? body.text : media?.caption ?? null,
      media_url: media?.link ?? headerImageLink ?? null,
      template_name: type === 'template' ? body.template!.name : null,
      message_id: waMessageId,
      status: 'sent',
    })
    const now = new Date().toISOString()
    await db.from('conversations').update({ last_message_text: preview, last_message_at: now, updated_at: now }).eq('id', conversation.id)
  } catch (err) {
    console.error('[api/v1/messages] sent but not recorded:', err)
  }

  return NextResponse.json({ ok: true, whatsapp_message_id: waMessageId, header_image: Boolean(headerImageLink) })
}
