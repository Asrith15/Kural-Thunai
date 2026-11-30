import { capture, captureFormat } from './recorder.js'
import { applyAction, dateLabel, emptyContext, emptyState, interpret, itemLabel, locale, money, spokenMoney, subtotal, validState } from './engine.js'
import { copy } from './copy.js'

const key = 'voice-basket.v1'
const find = id => document.getElementById(id)
const recognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition
const speech = window.speechSynthesis
let state = emptyState()
let context = emptyContext()
let storageError = false
let recognition
let browserMicReady = false
let browserMicFinishing = false
let utterance
let audioContext
let resumeTimer
let lastReply = ''
let statusKey = ''
let speaking = false
let busy = false
let recording
let sarvamEnabled = false
let playback
let playbackRequest
let configReady = false
const debug = { transcript: '', duration: '', failure: '' }
const turns = []
let geminiEnabled = false
let micSession = false
let queuedAlarms = []

fetch('/api/config', { signal: AbortSignal.timeout(5000) }).then(response => response.json()).then(config => {
  geminiEnabled = config.gemini === true
  sarvamEnabled = config.sarvam === true
}).catch(() => {}).finally(() => {
  configReady = true
  renderStatus()
})

function load(raw) {
  const value = raw === null ? emptyState() : JSON.parse(raw)
  if (!validState(value)) throw new Error('Invalid saved data')
  return value
}
try {
  state = load(localStorage.getItem(key))
} catch {
  storageError = true
}

const words = () => copy[state.language]
const itemName = item => itemLabel(item.name, state.language)
const reminderName = reminder => reminder.label || words()[reminder.kind]
const reminderStatus = reminder => reminder.status === 'due' && Date.now() - reminder.time > 60000 ? 'overdue' : reminder.status
const missingPrices = () => state.items.filter(item => item.price === null).map(itemName).join(', ')

function totalReply() {
  const missing = missingPrices()
  const amount = spokenMoney(subtotal(state.items), state.language)
  if (!missing) return words().total(amount)
  return state.items.some(item => item.price !== null) ? words().partial(amount, missing) : words().onlyMissing(missing)
}

function node(tag, value, className) {
  const element = document.createElement(tag)
  if (value) element.textContent = value
  if (className) element.className = className
  return element
}

function renderStatus() {
  const active = Boolean((browserMicReady && !browserMicFinishing) || recording?.stop)
  const serverMic = sarvamEnabled && captureFormat() && navigator.mediaDevices?.getUserMedia
  find('mic').disabled = !configReady || busy || speaking || browserMicFinishing
  find('mic-label').textContent = words()[active ? 'stopMic' : browserMicFinishing ? 'thinking' : recording || recognition ? 'opening' : speaking ? 'speaking' : busy ? 'thinking' : statusKey ? 'retry' : 'tap']
  find('voice-mode').textContent = [words()[serverMic ? 'sarvamMode' : recognitionClass ? 'browserMode' : 'textMode'],
    words()[geminiEnabled ? 'geminiMode' : 'localMode']].join(' · ')
  find('mic-meter').hidden = !recording?.stop
  for (const field of Object.keys(debug)) find('debug-' + field).textContent = debug[field] || '—'
  find('mic').setAttribute('aria-pressed', String(active))
  find('status').textContent = active ? words().listening : busy || browserMicFinishing ? words().thinking : statusKey ? words()[statusKey] : lastReply
  find('repeat').hidden = (!speech && !sarvamEnabled) || !lastReply
}

function render() {
  const t = words()
  document.documentElement.lang = locale[state.language]
  document.title = t.name
  for (const element of document.querySelectorAll('[data-copy]')) element.textContent = t[element.dataset.copy]
  for (const element of document.querySelectorAll('[data-label]')) element.setAttribute('aria-label', t[element.dataset.label])
  for (const element of document.querySelectorAll('[data-placeholder]')) element.placeholder = t[element.dataset.placeholder]
  for (const button of document.querySelectorAll('[data-language]')) button.setAttribute('aria-pressed', String(button.dataset.language === state.language))
  const itemCards = state.items.map(item => {
    const card = node('li', '', 'card')
    const name = node('strong', `${itemName(item)} × ${item.quantity}`)
    const unit = node('p', item.price === null ? t.unpriced : `${money(item.price, state.language)} ${t.each}`, 'muted')
    card.append(name, unit)
    if (item.price !== null) card.append(node('span', `${t.lineTotal} ${money(item.price * item.quantity, state.language)}`, 'line-total'))
    return card
  })
  find('items').replaceChildren(...(itemCards.length ? itemCards : [node('li', t.shoppingEmpty, 'empty')]))
  const missing = missingPrices()
  find('total').textContent = money(subtotal(state.items), state.language)
  find('missing').textContent = missing ? t.missing(missing) : ''
  document.querySelector('[data-copy="subtotal"]').textContent = missing ? t.subtotal : t.totalLabel

  const reminderCards = [...state.reminders].sort((a, b) => a.time - b.time).map(reminder => {
    const card = node('li', '', 'card')
    const time = node('time', dateLabel(reminder.time, state.language))
    time.dateTime = new Date(reminder.time).toISOString()
    const label = node('strong', reminderName(reminder))
    card.append(label, node('span', t[reminderStatus(reminder)], 'reminder-status'), time)
    if (['pending', 'due'].includes(reminder.status)) {
      const action = node('button', reminder.status === 'due' ? t.acknowledge : t.cancel, 'secondary')
      action.type = 'button'
      action.addEventListener('click', () => {
        unlockAudio()
        const due = reminder.status === 'due'
        finish({
          message: due ? 'alarmStopped' : 'reminderCancelled', values: { reminder }, context: emptyContext(),
          state: { ...state, reminders: state.reminders.map(entry => entry.id === reminder.id
            ? { ...entry, status: due ? 'acknowledged' : 'cancelled' } : entry) },
        })
      })
      card.append(action)
    }
    return card
  })
  find('reminder-list').replaceChildren(...(reminderCards.length ? reminderCards : [node('li', t.remindersEmpty, 'empty')]))
  const due = state.reminders.filter(reminder => reminder.status === 'due')
  find('alarm').hidden = due.length === 0
  find('alarm-message').textContent = due.map(reminderName).join(', ')
  document.body.classList.toggle('alarm-visible', due.length > 0)
  renderStatus()
}

function save(next) {
  try {
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    storageError = true
    return false
  }
  storageError = false
  state = next
  render()
  return true
}

function stopListening() {
  clearTimeout(resumeTimer)
  if (recording) {
    const active = recording
    recording = undefined
    active.controller.abort()
  }
  if (!recognition) return
  const active = recognition
  recognition = undefined
  browserMicReady = false
  browserMicFinishing = false
  active.abort()
}

function reply(text, listenAfter = false, errorKey = '') {
  stopListening()
  playbackRequest?.abort()
  playback?.stop()
  playback = undefined
  playbackRequest = undefined
  const previous = utterance
  utterance = undefined
  if (previous) speech.cancel()
  lastReply = text
  statusKey = errorKey
  speaking = true
  const resume = () => {
    speaking = false
    renderStatus()
    if (listenAfter && micSession) resumeTimer = setTimeout(listen, 250)
    else micSession = false
    announceQueued()
  }
  function browserSpeech() {
    if (!speech || typeof SpeechSynthesisUtterance === 'undefined') return resume()
    const current = new SpeechSynthesisUtterance(text)
    utterance = current
    current.lang = locale[state.language]
    current.rate = 0.9
    const voices = speech.getVoices()
    const voice = voices.find(candidate => candidate.lang.toLowerCase() === current.lang.toLowerCase()) ??
      voices.find(candidate => candidate.lang.toLowerCase().startsWith(state.language + '-'))
    if (voice) current.voice = voice
    current.onend = current.onerror = () => {
      if (utterance !== current) return
      utterance = undefined
      resume()
    }
    speech.speak(current)
    renderStatus()
  }
  renderStatus()
  if (!sarvamEnabled || audioContext?.state !== 'running') {
    browserSpeech()
    return
  }
  const controller = new AbortController()
  playbackRequest = controller
  fetch('/api/speak', {
    signal: controller.signal, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 2500), language: state.language }),
  }).then(async response => {
    if (!response.ok) throw new Error('TTS failed')
    const audio = await audioContext.decodeAudioData(await response.arrayBuffer())
    if (controller.signal.aborted) return
    const source = audioContext.createBufferSource()
    source.buffer = audio
    source.connect(audioContext.destination)
    source.onended = () => {
      if (playback !== source) return
      playback = undefined
      playbackRequest = undefined
      resume()
    }
    playback = source
    source.start()
  }).catch(() => {
    if (controller.signal.aborted) return
    debug.failure = 'tts'
    browserSpeech()
  })
}

function voiceError(key, stage) {
  debug.failure = stage
  micSession = false
  reply(words()[key], false, key)
}

function record(format) {
  const active = { controller: new AbortController(), language: state.language }
  recording = active
  renderStatus()
  capture({
    context: audioContext, format, signal: active.controller.signal,
    level: value => { find('mic-meter').value = value },
    started: stop => {
      active.stop = stop
      renderStatus()
    },
    failed: () => voiceError('recordError', 'recording'),
    complete: async (audio, duration) => {
      if (recording !== active) return
      recording = undefined
      debug.duration = (duration / 1000).toFixed(1) + ' s'
      if (!audio.size) return voiceError('emptyAudio', 'recording')
      busy = true
      renderStatus()
      let transcript
      try {
        const response = await fetch('/api/transcribe', {
          method: 'POST', body: audio, headers: { 'X-Voice-Language': active.language },
          signal: AbortSignal.timeout(20000),
        })
        if (!response.ok) throw new Error('STT failed')
        transcript = (await response.json()).transcript
      } catch {
        busy = false
        voiceError('transcribeError', 'transcription')
        return
      }
      busy = false
      if (!transcript) return voiceError('emptyTranscript', 'transcription')
      handle(transcript)
    },
  }).catch(error => {
    if (recording !== active) return
    const key = {
      NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'noDevice', DevicesNotFoundError: 'noDevice',
      NotReadableError: 'deviceBusy', AbortError: 'deviceBusy',
    }[error.name] || 'micError'
    voiceError(key, 'microphone')
  })
}

function listen() {
  if (speaking || busy || recognition || recording) return
  if (!window.isSecureContext) return voiceError('secureMic', 'secure-context')
  debug.failure = ''
  statusKey = ''
  const format = captureFormat()
  // For Tamil, prefer Sarvam API over browser speech recognition
  // Browser's native speech recognition has very limited Tamil support
  if ((sarvamEnabled && format && navigator.mediaDevices?.getUserMedia) ||
      (state.language === 'ta' && format && navigator.mediaDevices?.getUserMedia)) {
    record(format)
    return
  }
  if (!recognitionClass) {
    return voiceError('unavailable', 'microphone')
  }
  const began = performance.now()
  const active = new recognitionClass()
  active.lang = locale[state.language]
  active.interimResults = false
  active.continuous = false
  active.onstart = () => {
    if (recognition !== active) return
    browserMicReady = true
    renderStatus()
  }
  active.onresult = event => {
    if (recognition !== active) return
    stopListening()
    debug.duration = ((performance.now() - began) / 1000).toFixed(1) + ' s'
    handle(event.results[0][0].transcript)
  }
  active.onend = () => {
    if (recognition !== active) return
    voiceError('emptyTranscript', 'browser-recognition')
  }
  active.onerror = event => {
    if (recognition !== active || event.error === 'aborted') return
    const key = { 'no-speech': 'emptyTranscript', 'not-allowed': 'denied', 'service-not-allowed': 'denied',
      'audio-capture': 'noDevice', network: 'browserNetworkError' }[event.error] || 'micError'
    voiceError(key, 'browser-recognition')
  }
  recognition = active
  statusKey = ''
  try {
    active.start()
  } catch {
    voiceError('micError', 'browser-recognition')
  }
  renderStatus()
}

function unlockAudio() {
  try {
    audioContext ??= new AudioContext()
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {})
  } catch {
    // Speech and the visible alert remain available.
  }
}

function beep() {
  if (audioContext?.state !== 'running') return
  const oscillator = audioContext.createOscillator()
  const volume = audioContext.createGain()
  const now = audioContext.currentTime
  oscillator.frequency.value = 650
  volume.gain.setValueAtTime(0.08, now)
  volume.gain.exponentialRampToValueAtTime(0.001, now + 0.32)
  oscillator.connect(volume).connect(audioContext.destination)
  oscillator.start(now)
  oscillator.stop(now + 0.32)
}

function finish(response) {
  if (response.state && !save(response.state)) {
    reply(words().saveError)
    return
  }
  context = response.context ?? context
  if (response.section) find(response.section).scrollIntoView({ block: 'start' })
  const t = words()
  const { item, reminder } = response.values ?? {}
  let text = t[response.message]
  switch (response.message) {
    case 'askPrice': text = t.askPrice(itemName(item), item.quantity); break
    case 'itemSaved': text = `${t.itemSaved(itemName(item), item.quantity)} ${totalReply()}`; break
    case 'itemRemoved': text = `${t.itemRemoved(itemName(item))} ${totalReply()}`; break
    case 'total': text = totalReply(); break
    case 'shopping': text = state.items.length
      ? `${state.items.map(item => `${itemName(item)}, ${item.quantity}`).join('. ')}. ${totalReply()}` : t.shoppingEmpty; break
    case 'reminderSaved':
      text = `${t.reminderSaved(reminderName(reminder), dateLabel(reminder.time, state.language))}`
      break
    case 'reminderCancelled': text = t.reminderCancelled(reminderName(reminder)); break
    case 'listReminders': text = state.reminders.filter(entry => ['pending', 'due'].includes(entry.status))
      .sort((a, b) => a.time - b.time)
      .map(entry => t.reminderLine(reminderName(entry), dateLabel(entry.time, state.language), t[reminderStatus(entry)])).join(' ') || t.noOpen; break
  }
  turns.push({ speaker: 'assistant', text: text.slice(0, 300) })
  if (turns.length > 6) turns.splice(0, turns.length - 6)
  reply(text, response.follow || response.message === 'languageChanged')
}

async function handle(text) {
  if (busy || !text.trim()) return
  text = text.trim().slice(0, 400)
  debug.transcript = text
  let response = interpret(text, state, context)
  let answer
  if (geminiEnabled && !['languageChanged', 'alarmStopped'].includes(response.message)) {
    const requestState = state
    const requestContext = context
    busy = true
    renderStatus()
    try {
      const request = await fetch('/api/intent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text, language: state.language, turns, pending: {
            item: state.items.find(item => item.id === context.itemId)?.name, missingPrice: context.missingPrice,
            reminder: state.reminders.find(item => item.id === context.reminderId)?.label,
            reminderDraft: context.pendingReminder, reminderAction: context.pendingReminderAction,
          },
          items: state.items.slice(-25).map(({ name, quantity, price }) => ({ name, quantity, price })),
          reminders: state.reminders.filter(item => item.status === 'pending').slice(-20)
            .map(({ kind, label, time }) => ({ kind, label, time: new Date(time).toISOString() })),
        }),
      })
      if (!request.ok) throw new Error('Gemini unavailable')
      const data = await request.json()
      if (state === requestState && context === requestContext && response.message === 'unclear') {
        if (data.action) response = applyAction(data.action, state, context)
        else if (typeof data.answer === 'string' && data.answer.trim()) answer = data.answer
      }
    } catch {
      debug.failure = 'gemini'
    } finally {
      busy = false
    }
    if (requestState !== state || requestContext !== context) response = interpret(text, state, context)
  }
  turns.push({ speaker: 'user', text })
  if (turns.length > 5) turns.splice(0, turns.length - 5)
  if (answer) {
    turns.push({ speaker: 'assistant', text: answer.slice(0, 300) })
    reply(answer, true)
  } else if (response.message === 'unclear' && debug.failure === 'gemini') {
    voiceError('conversationError', 'gemini')
  } else finish(response)
}

function announceQueued() {
  if (busy || speaking || !queuedAlarms.length) return
  const due = state.reminders.filter(item => item.status === 'due' && queuedAlarms.includes(item.id))
  queuedAlarms = []
  if (!due.length) return
  micSession = true
  beep()
  reply(words().announcement(due.map(reminderName).join(', ')), true)
}

function checkReminders(announce = true) {
  const now = Date.now()
  const active = state.reminders.filter(item => item.status === 'pending' && item.time <= now)
  if (!active.length || storageError) return
  const ids = new Set(active.map(item => item.id))
  if (!save({ ...state, reminders: state.reminders.map(item => ids.has(item.id) ? { ...item, status: 'due' } : item) })) {
    reply(words().saveError)
    return
  }
  if (announce) queuedAlarms.push(...active.map(item => item.id))
  announceQueued()
}

find('mic').addEventListener('click', () => {
  unlockAudio()
  if (recording?.stop) {
    recording.stop()
    return
  }
  if (recognition && browserMicReady) {
    browserMicFinishing = true
    try {
      recognition.stop()
      renderStatus()
    } catch {
      voiceError('micError', 'browser-recognition')
    }
    return
  }
  if (recording || recognition) {
    stopListening()
    micSession = false
    renderStatus()
    return
  }
  if (speaking || busy) return
  micSession = true
  listen()
})
find('repeat').addEventListener('click', () => {
  unlockAudio()
  reply(lastReply, micSession)
})
find('text-form').addEventListener('submit', event => {
  event.preventDefault()
  unlockAudio()
  if (busy) return
  micSession = false
  stopListening()
  debug.failure = ''
  const input = find('command')
  handle(input.value)
  input.value = ''
})
for (const button of document.querySelectorAll('[data-language]')) button.addEventListener('click', () => {
  unlockAudio()
  finish(applyAction({ type: 'language', language: button.dataset.language }, state, context))
})

for (const [id, action] of Object.entries({
  'read-total': { type: 'total' }, 'read-reminders': { type: 'listReminders' },
  'demo-reminder': { type: 'createReminder', kind: 'water', timeText: 'in one minute' }, 'stop-alarm': { type: 'stop' },
})) find(id).addEventListener('click', () => {
  unlockAudio()
  finish(applyAction(action, state, context))
})

window.addEventListener('storage', event => {
  if (event.key !== key && event.key !== null) return
  try {
    state = load(event.newValue)
    storageError = false
    context = emptyContext()
    render()
    checkReminders(false)
  } catch {
    statusKey = 'saveError'
    renderStatus()
  }
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    checkReminders()
    if (state.reminders.some(item => item.status === 'due')) render()
  }
})
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    const mic = find('mic')
    const floating = !entry.isIntersecting && entry.boundingClientRect.bottom < 0
    if (floating && !mic.classList.contains('floating')) find('mic-anchor').style.minHeight = `${mic.offsetHeight}px`
    mic.classList.toggle('floating', floating)
  }).observe(find('mic-anchor'))
}

if (storageError) statusKey = 'saveError'
render()
checkReminders(false)
setInterval(checkReminders, 1000)
