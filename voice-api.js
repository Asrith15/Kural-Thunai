const formats = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }
const locales = { en: 'en-IN', ta: 'ta-IN' }
const key = process.env.SARVAM_API_KEY?.trim()
export const sarvamEnabled = Boolean(key)

async function sarvam(path, body, headers = {}) {
  const response = await fetch(`https://api.sarvam.ai/${path}`, {
    method: 'POST', body, headers: { ...headers, 'api-subscription-key': key },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('Sarvam request failed')
  return response.json()
}

export async function voiceRequest(route, request, body, json, response) {
  const langHeader = request.headers['x-voice-language']
  const language = Object.hasOwn(locales, langHeader) ? locales[langHeader] : undefined
  if (route === '/api/transcribe') {
    const mime = request.headers['content-type']?.split(';')[0].toLowerCase()
    if (!language || !Object.hasOwn(formats, mime) || !body.length) return json(response, 400, { error: 'Invalid language or format' })
    try {
      const form = new FormData()
      form.set('file', new Blob([body], { type: mime }), `recording.${formats[mime]}`)
      form.set('language_code', language)
      form.set('model', 'saaras:v4')
      form.set('mode', 'transcribe')
      const data = await sarvam('speech-to-text', form)
      return json(response, 200, { transcript: typeof data.transcript === 'string' ? data.transcript.trim().slice(0, 400) : '' })
    } catch (error) {
      console.error('Transcription error for language:', language, error)
      return json(response, 502, { error: 'Transcription failed' })
    }
  }
  const { text, language: lang } = JSON.parse(body.toString())
  if (!Object.hasOwn(locales, lang) || typeof text !== 'string' || !text.trim() || text.length > 2500) return json(response, 400, {})
  const data = await sarvam('text-to-speech', JSON.stringify({
    text, language_code: locales[lang], model: 'bulbul:v3', speaker: 'shubh', output_audio_codec: 'wav',
  }), { 'Content-Type': 'application/json' })
  if (typeof data.audios?.[0] !== 'string') throw new Error('Missing audio')
  const wav = Buffer.from(data.audios[0], 'base64')
  if (wav.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Invalid audio')
  response.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' })
  response.end(wav)
}
