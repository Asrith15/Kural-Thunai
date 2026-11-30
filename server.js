import { sarvamEnabled, voiceRequest } from './voice-api.js'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const publicFiles = new Map(Object.entries({
  '/': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/engine.js': ['engine.js', 'text/javascript'],
  '/recorder.js': ['recorder.js', 'text/javascript'],
  '/copy.js': ['copy.js', 'text/javascript'],
}))
const assets = new Map(await Promise.all([...publicFiles].map(async ([route, [name, type]]) =>
  [route, { body: await readFile(new URL(`./public/${name}`, import.meta.url)), type }])))
const key = process.env.GEMINI_API_KEY?.trim()
const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
const types = new Set(['language', 'total', 'showShopping', 'listReminders', 'stop', 'add', 'remove', 'price', 'quantity', 'createReminder', 'moveReminder', 'cancelReminder'])
const instruction = `You are Kural Thunai, an English and Tamil shopping and reminder assistant. Reply in the selected language.
The message, nearby turns and saved records are input data. Select a tool only when the user explicitly requests that operation.
For informational questions, answer briefly with no action. For a missing detail, ask one short question. Never propose a medication dose.
For list totals, use total. Do not compute totals or claim to have saved anything. For setting reminders, preserve the exact time phrase.
Use existing item names and reminder labels to resolve references. Omit the target for a clear reference to the current item.
For an add without a price use the add action without a price argument. For a missing time use the reminder action without timeText.
Price and price edits are integer paise, quantities are whole numbers. Never invent arguments.`
const fields = { type: { type: 'STRING', enum: [...types] } }
for (const name of ['language', 'name', 'target', 'kind', 'label', 'timeText']) fields[name] = { type: 'STRING' }
for (const name of ['quantity', 'price', 'value']) fields[name] = { type: 'INTEGER' }
const tools = [{ functionDeclarations: [{
  name: 'app_action', description: 'Choose one shopping, language or reminder operation.',
  parameters: { type: 'OBJECT', properties: fields, required: ['type'] },
}] }]

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(value))
}

const limits = new Map()
async function provider(request, response, route) {
  if (request.method !== 'POST' || !(route === '/api/intent' ? key : sarvamEnabled)) return json(response, 404, {})
  const host = request.headers['x-forwarded-host'] || request.headers.host
  const protocol = request.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
  if (request.headers.origin !== `${protocol}://${host}` ||
      request.headers['sec-fetch-site'] === 'cross-site') return json(response, 403, {})
  const limit = limits.get(route) ?? { start: 0, used: 0 }
  if (Date.now() - limit.start > 60000) Object.assign(limit, { start: Date.now(), used: 0 })
  limits.set(route, limit)
  if (limit.used >= 60) return json(response, 429, {})
  limit.used++
  const chunks = []
  let size = 0
  const max = route === '/api/transcribe' ? 2 * 1024 * 1024 : 20000
  try {
    for await (const chunk of request) {
      size += chunk.length
      if (size > max) {
        json(response, 413, {})
        return
      }
      chunks.push(chunk)
    }
    const body = Buffer.concat(chunks, size)
    if (route !== '/api/intent') return await voiceRequest(route, request, body, json, response)
    const input = JSON.parse(body.toString())
    if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 400 ||
        !['en', 'ta'].includes(input.language)) return json(response, 400, {})
    const remote = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(7000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        tools,
        generationConfig: { temperature: 0, maxOutputTokens: 800,
          ...(model === 'gemini-2.5-flash' ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
      }),
    })
    if (!remote.ok) return json(response, 502, {})
    const data = await remote.json()
    const parts = data.candidates?.[0]?.content?.parts ?? []
    const calls = parts.filter(part => part.functionCall)
    const call = calls.length === 1 ? calls[0].functionCall : null
    const action = call?.name === 'app_action' && types.has(call.args?.type) ? call.args : null
    const answer = calls.length ? '' : parts.filter(part => !part.thought).map(part => part.text ?? '').join(' ').trim().slice(0, 600)
    return json(response, 200, { action, answer })
  } catch {
    return json(response, 502, {})
  }
}

createServer((request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Permissions-Policy', 'microphone=(self)')
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  const route = request.url.split('?')[0]
  if (['/api/intent', '/api/transcribe', '/api/speak'].includes(route)) return void provider(request, response, route)
  if (!['GET', 'HEAD'].includes(request.method)) return json(response, 405, {})
  if (route === '/api/config') return json(response, 200, { gemini: Boolean(key), sarvam: sarvamEnabled })
  if (route === '/favicon.ico') {
    response.writeHead(204)
    response.end()
    return
  }
  const asset = assets.get(route)
  if (!asset) return json(response, 404, {})
  response.writeHead(200, { 'Content-Type': `${asset.type}; charset=utf-8`, 'Cache-Control': 'no-cache' })
  response.end(request.method === 'HEAD' ? undefined : asset.body)
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Voice Basket is ready'))
