import { Resend } from 'resend'

const key = process.env.RESEND_API_KEY
const from = process.env.MAIL_FROM ?? 'StudiePad <onboarding@resend.dev>'

const resend = key ? new Resend(key) : null

export function mailIsConfigured(): boolean {
  return resend !== null
}

export function appUrl(path = ''): string {
  const base =
    process.env.APP_URL ??
    (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null) ??
    'http://localhost:3000'
  return `${base.replace(/\/$/, '')}${path}`
}

type SendArgs = { to: string | string[]; subject: string; html: string; text: string }

export async function sendMail({ to, subject, html, text }: SendArgs): Promise<boolean> {
  if (!resend) {
    console.warn(`[mail] RESEND_API_KEY ontbreekt, "${subject}" is niet verstuurd.`)
    return false
  }
  const { error } = await resend.emails.send({ from, to, subject, html, text })
  if (error) {
    console.error('[mail] versturen mislukt:', error)
    return false
  }
  return true
}

/* ----------------------------------------------------------- templates --- */

const SHELL = (title: string, body: string) => `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body style="margin:0;background:#08090a;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;color:#e8e6e3">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#0f1214;border:1px solid rgba(255,255,255,0.1)">
    <tr><td style="padding:28px 32px;border-bottom:1px solid rgba(255,255,255,0.08)">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:16px;height:16px;background:#e0a458;font-size:0">&nbsp;</td>
        <td style="padding-left:12px;font-size:14px;font-weight:600;letter-spacing:-0.01em">StudiePad</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:32px">${body}</td></tr>
    <tr><td style="padding:20px 32px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#6f7276">
      Deze mail komt van je eigen StudiePad. Wil je hem niet meer? Zet de bewaking uit bij Bronnen.
    </td></tr>
  </table>
</body></html>`

const BUTTON = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;padding:12px 22px;background:#e0a458;color:#0a0b0c;font-size:14px;font-weight:600;text-decoration:none">${esc(label)}</a>`

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function sendInviteMail(opts: {
  to: string
  inviterName: string
  householdName: string
  token: string
}): Promise<boolean> {
  const link = appUrl(`/uitnodiging/${opts.token}`)
  const body = `
    <p style="margin:0 0 18px;font-size:20px;font-weight:600;letter-spacing:-0.02em">${esc(opts.inviterName)} wil je toevoegen aan ${esc(opts.householdName)}</p>
    <p style="margin:0 0 24px;font-size:14px;color:#9a9ea3;line-height:1.6">
      Je krijgt toegang tot dezelfde doelen, eisen en cursussen. Cursussen die op jouw naam staan, kun je zelf bijwerken.
    </p>
    ${BUTTON(link, 'Account aanmaken')}
    <p style="margin:24px 0 0;font-size:12px;color:#6f7276">De link werkt zeven dagen. Daarna vraag je om een nieuwe.</p>`
  return sendMail({
    to: opts.to,
    subject: `${opts.inviterName} nodigt je uit voor ${opts.householdName}`,
    html: SHELL('Uitnodiging', body),
    text: `${opts.inviterName} nodigt je uit voor ${opts.householdName} op StudiePad.\n\nMaak je account aan: ${link}\n\nDe link werkt zeven dagen.`,
  })
}

export type AlertMailItem = {
  title: string
  body: string | null
  severity: 'info' | 'attention' | 'alert'
  courseUrl?: string | null
}

export async function sendAlertMail(opts: {
  to: string | string[]
  items: AlertMailItem[]
}): Promise<boolean> {
  const dot = { info: '#8b8f94', attention: '#e0a458', alert: '#d4614a' }
  const rows = opts.items
    .map(
      (a) => `
      <tr><td style="padding:14px 0;border-bottom:1px solid rgba(255,255,255,0.07)">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
          <td width="10" valign="top" style="padding-top:6px"><div style="width:8px;height:8px;background:${dot[a.severity]};font-size:0">&nbsp;</div></td>
          <td style="padding-left:12px">
            <div style="font-size:14px;font-weight:600">${esc(a.title)}</div>
            ${a.body ? `<div style="font-size:13px;color:#9a9ea3;margin-top:4px;line-height:1.5">${esc(a.body)}</div>` : ''}
            ${a.courseUrl ? `<div style="margin-top:6px"><a href="${esc(a.courseUrl)}" style="font-size:12px;color:#e0a458;text-decoration:none">Bekijk de cursuspagina</a></div>` : ''}
          </td>
        </tr></table>
      </td></tr>`,
    )
    .join('')

  const heading =
    opts.items.length === 1
      ? 'Er is iets veranderd aan een cursus'
      : `Er zijn ${opts.items.length} wijzigingen gevonden`

  const body = `
    <p style="margin:0 0 20px;font-size:20px;font-weight:600;letter-spacing:-0.02em">${heading}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table>
    <p style="margin:26px 0 0">${BUTTON(appUrl('/bronnen'), 'Open Bronnen')}</p>`

  const text = opts.items
    .map((a) => `- ${a.title}${a.body ? `\n  ${a.body}` : ''}${a.courseUrl ? `\n  ${a.courseUrl}` : ''}`)
    .join('\n')

  return sendMail({
    to: opts.to,
    subject: heading,
    html: SHELL('Meldingen', body),
    text: `${heading}\n\n${text}\n\n${appUrl('/bronnen')}`,
  })
}
