// Server-side AI Co-Pilot: summarizes a lead's chat/form answers, extracts showroom intent
// (collection, occasion, budget, visit intent), and drafts 3 brand-toned reply suggestions.

export type CopilotInput = {
  id: string
  name: string
  collection: string
  source: string
  campaign: string
  answers: [string, string][]
  thread: { me: boolean; text: string; at: string }[]
}

export type CopilotResult = {
  summary: string[]
  extracted: {
    collection: string
    occasion: string
    budget: string
    visitIntent: string
  }
  replies: { tone: string; text: string }[]
  source: 'openai' | 'local'
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'extracted', 'replies'],
  properties: {
    summary: { type: 'array', items: { type: 'string' } },
    extracted: {
      type: 'object',
      additionalProperties: false,
      required: ['collection', 'occasion', 'budget', 'visitIntent'],
      properties: {
        collection: { type: 'string' },
        occasion: { type: 'string' },
        budget: { type: 'string' },
        visitIntent: { type: 'string' },
      },
    },
    replies: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['tone', 'text'],
        properties: {
          tone: { type: 'string' },
          text: { type: 'string' },
        },
      },
    },
  },
}

const PROMPT = `You are a helpful sales co-pilot for Selverra, a fine jewellery showroom in India.
Given a lead's form answers and chat/comment messages:
1. "summary": 2-3 concise bullet points covering what the customer asked, their preferences, and current status.
2. "extracted": extract "collection" (e.g. Bridal, Solitaire, Polki, Diamond, Everyday, or ""), "occasion" (e.g. Bridal, Engagement, Anniversary, Festive, Gifting, Daily wear, or ""), "budget" (e.g. "₹1.5L–₹3L" or ""), and "visitIntent" (e.g. "Asked for showroom address", "Wants video call", "Browsing prices", or "").
3. "replies": 3 short, warm, ready-to-send WhatsApp/DM reply drafts in plain English (tones: "Consultative", "Invite to showroom", "Catalogue & pricing"). Keep each under 55 words, personalise with their first name if known.`

export function localCopilot(lead: CopilotInput): CopilotResult {
  const first = lead.name.split(/\s+/)[0] || 'there'
  const text = [
    lead.collection,
    lead.campaign,
    ...lead.answers.map(([q, a]) => `${q} ${a}`),
    ...lead.thread.filter((m) => !m.me).map((m) => m.text),
  ]
    .join(' ')
    .toLowerCase()

  const occasion = /bridal|wedding|shaadi|dulhan|bride/.test(text)
    ? 'Bridal'
    : /engage|ring|proposal/.test(text)
      ? 'Engagement'
      : /anniversary/.test(text)
        ? 'Anniversary'
        : /diwali|festive|akshaya|dhanteras/.test(text)
          ? 'Festive'
          : /gift/.test(text)
            ? 'Gifting'
            : ''

  const budgetMatch = text.match(/(?:rs\.?|₹|inr)?\s*(\d+(?:\.\d+)?\s*(?:l|lac|lakh|k|cr))/i)
  const budget = budgetMatch ? `₹${budgetMatch[1].toUpperCase()}` : ''
  const visitIntent = /visit|store|showroom|location|address|appointment|timing/.test(text)
    ? 'Interested in visiting showroom'
    : /price|cost|rate|how much|budget/.test(text)
      ? 'Asked about pricing'
      : lead.thread.length > 0
        ? 'Active conversation'
        : 'Submitted enquiry form'

  const customerMsgs = lead.thread.filter((m) => !m.me)
  const lastMsg = customerMsgs[customerMsgs.length - 1]?.text
  const summary = [
    `Enquired via ${lead.source}${lead.collection !== '—' ? ` about ${lead.collection}` : ''}.`,
    lastMsg
      ? `Latest message: "${lastMsg.slice(0, 90)}${lastMsg.length > 90 ? '…' : ''}"`
      : lead.answers.length
        ? `Submitted ${lead.answers.length} form field${lead.answers.length === 1 ? '' : 's'}.`
        : 'No chat messages yet.',
    occasion || budget
      ? `Detected ${[occasion && `occasion: ${occasion}`, budget && `budget: ${budget}`].filter(Boolean).join(' · ')}.`
      : 'Good candidate for a quick consultative call or WhatsApp lookbook.',
  ]

  const col = lead.collection !== '—' ? lead.collection : 'our latest'
  return {
    summary,
    extracted: {
      collection: lead.collection !== '—' ? lead.collection : '',
      occasion,
      budget,
      visitIntent,
    },
    replies: [
      {
        tone: 'Consultative',
        text: `Hi ${first}, thank you for reaching out to Selverra! We'd love to help you explore ${col} pieces${occasion ? ` for your ${occasion.toLowerCase()}` : ''}. Could you share a preferred budget or style so I can send tailored options?`,
      },
      {
        tone: 'Invite to showroom',
        text: `Hi ${first}, we have fresh ${col} designs available for private viewing at the Selverra showroom. Would you like me to reserve a quiet slot for you this week?`,
      },
      {
        tone: 'Catalogue & pricing',
        text: `Hi ${first}, sharing a curated lookbook from our ${col} collection shortly! Let me know if you'd prefer a quick video showcase or an in-store appointment.`,
      },
    ],
    source: 'local',
  }
}

export async function runCopilot(
  rawBody: string,
  key?: string,
  model = 'gpt-5-mini',
): Promise<{ status: number; body: CopilotResult | { error: string } }> {
  let lead: CopilotInput
  try {
    lead = JSON.parse(rawBody) as CopilotInput
    if (!lead?.id) return { status: 400, body: { error: 'Missing lead payload' } }
  } catch {
    return { status: 400, body: { error: 'Invalid JSON' } }
  }

  if (!key) return { status: 200, body: localCopilot(lead) }

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: PROMPT },
          {
            role: 'user',
            content: JSON.stringify({
              name: lead.name,
              collection: lead.collection,
              source: lead.source,
              campaign: lead.campaign,
              answers: lead.answers.slice(0, 12),
              messages: lead.thread.slice(-30).map((m) => ({
                from: m.me ? 'business' : 'customer',
                text: m.text.slice(0, 400),
              })),
            }),
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'lead_copilot', strict: true, schema: SCHEMA },
        },
      }),
    })
    const body = await res.json()
    const msg = body?.choices?.[0]?.message
    if (!res.ok || body?.error || !msg?.content) {
      return { status: 200, body: localCopilot(lead) }
    }
    const parsed = JSON.parse(msg.content) as Omit<CopilotResult, 'source'>
    return { status: 200, body: { ...parsed, source: 'openai' } }
  } catch {
    return { status: 200, body: localCopilot(lead) }
  }
}
