export const locale = { en: 'en-IN', ta: 'ta-IN' }
export const money = (paise, lang) => new Intl.NumberFormat(locale[lang], {
  style: 'currency', currency: 'INR', minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2,
}).format(paise / 100)
export const spokenMoney = (paise, lang) => lang === 'ta'
  ? `${Math.floor(paise / 100)} ரூபாய்${paise % 100 ? ` ${paise % 100} பைசா` : ''}`
  : `${Math.floor(paise / 100)} rupees${paise % 100 ? ` and ${paise % 100} paise` : ''}`
export const dateLabel = (time, lang) => new Intl.DateTimeFormat(locale[lang], {
  weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(time)
export const subtotal = items => items.reduce((total, item) => total + (item.price === null ? 0 : item.quantity * item.price), 0)

const enNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const taNumbers = [
  'பூஜ்ஜியம்', 'ஒரு|ஒன்று|ஒண்ணு', 'இரண்டு|ரெண்டு|இரு', 'மூன்று|மூணு', 'நான்கு|நாலு', 'ஐந்து|அஞ்சு',
  'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது', 'பத்து', 'பதினொன்று', 'பன்னிரண்டு',
]
const taTens = ['இருபது', 'முப்பது', 'நாற்பது', 'ஐம்பது', 'அறுபது', 'எழுபது', 'எண்பது', 'தொண்ணூறு']
const numberWords = new Map([
  ...enNumbers.map((word, value) => [word, value]), ...tens.map((word, index) => [word, (index + 2) * 10]),
  ...taNumbers.flatMap((names, value) => names.split('|').map(word => [word, value])),
  ...taTens.map((word, index) => [word, (index + 2) * 10]),
  ['a', 1], ['an', 1], ['hundred', 100], ['நூறு', 100],
])
const numberPattern = `(?:[0-9௦-௯]+(?:[.:][0-9௦-௯]+)?|(?:${[...numberWords.keys()].sort((a, b) => b.length - a.length).join('|')})(?=$|[\\s,.-]))(?:[ -]+(?:one|two|three|four|five|six|seven|eight|nine)\\b)?`
const numberStart = new RegExp('^(' + numberPattern + ')(?=\\s|$)', 'iu')
const numberAnywhere = new RegExp('(?:^|\\s|₹)(' + numberPattern + ')', 'iu')
export function numberValue(value) {
  const normalized = value.trim().toLowerCase().replace(/[௦-௯]/g, char => '௦௧௨௩௪௫௬௭௮௯'.indexOf(char))
  if (/^\d+(?:\.\d+)?$/.test(normalized)) return Number(normalized)
  if (numberWords.has(normalized)) return numberWords.get(normalized)
  const words = normalized.split(/[ -]+/)
  if (words.length === 2 && tens.includes(words[0]) && enNumbers.indexOf(words[1]) > 0 && enNumbers.indexOf(words[1]) < 10) {
    return numberWords.get(words[0]) + numberWords.get(words[1])
  }
}
const firstNumber = text => numberValue(text.match(numberAnywhere)?.[1] ?? '')
const inputMoney = text => {
  const number = text.match(numberAnywhere)?.[1]
  const value = number && numberValue(number)
  if (typeof value !== 'number' || /\.\d{3,}$/.test(number)) return
  return Math.round(value * 100)
}

function clean(text) {
  return text.normalize('NFC').toLowerCase().trim().replace(/[!?।]+$/u, '').replace(/\.$/, '').replace(/\s+/g, ' ')
}

export function parseTime(text, now) {
  const value = clean(text)
  const relative = value.match(new RegExp('(?:in\\s+)?(' + numberPattern + ')\\s*(minutes?|mins?|hours?|நிமிடம்|நிமிடங்கள்|மணி நேரம்)(?:\\s*(later|from now|கழித்து|பிறகு))?', 'iu'))
  if (relative) {
    if (!(/\bin\s/.test(value) || relative[3])) return
    const count = numberValue(relative[1])
    const unit = /hour|மணி நேரம்/i.test(relative[2]) ? 3600000 : 60000
    return Number.isInteger(count) && count > 0 && count * unit <= 7 * 86400000 ? now + count * unit : undefined
  }
  const day = /tomorrow|நாளை/.test(value) ? 1 : /today|இன்று/.test(value) ? 0 : undefined
  const morning = /\ba\.?\s*m\.?\b|morning|காலை/.test(value)
  const evening = /\bp\.?\s*m\.?\b|evening|afternoon|night|மாலை|பிற்பகல்|இரவு/.test(value)
  const clock = value.match(/(?:^|\s)([0-9௦-௯]{1,2})(?::([0-9௦-௯]{2}))?\s*(?=a\.?\s*m|p\.?\s*m|மணி|\s|$)/iu)
  const hours = clock ? numberValue(clock[1]) : firstNumber(value)
  const minutes = clock?.[2] ? numberValue(clock[2]) : 0
  if (hours === undefined || minutes > 59 || hours > 23 || (morning && evening)) return
  if (hours <= 12 && hours > 0 && !morning && !evening) return
  if ((morning || evening) && (!hours || hours > 12)) return
  const target = new Date(now)
  target.setDate(target.getDate() + (day ?? 0))
  target.setHours(morning || evening ? hours % 12 + (evening ? 12 : 0) : hours, minutes, 0, 0)
  return target.getTime() > now ? target.getTime() : undefined
}

const knownItems = [
  ['milk', 'பால்'], ['rice', 'அரிசி'], ['eggs', 'முட்டை'], ['bread', 'ரொட்டி'], ['water', 'தண்ணீர்'],
]
export function itemLabel(name, lang) {
  const match = knownItems.find(pair => pair.includes(clean(name)))
  return match ? match[lang === 'ta' ? 1 : 0] : name
}
const itemKey = name => itemLabel(clean(name), 'en')
function named(records, text, label) {
  return records.filter(record => {
    const name = label(record)
    return [name, itemLabel(name, 'en'), itemLabel(name, 'ta')].some(word => {
      const needle = clean(word).replace(/[.*+?^$${}()|[\]\\]/g, '\\$&')
      return needle && new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${needle}(?=$|[^\\p{L}\\p{M}\\p{N}]|க்கு|ஐ)`, 'u').test(text)
    })
  })
}

export const emptyState = () => ({ language: 'en', items: [], reminders: [] })
export const emptyContext = () => ({})
const result = (section, message, values = {}, state, context, follow = false) =>
  ({ section, message, values, state, context, follow })

export function validState(value) {
  if (!value || !['en', 'ta'].includes(value.language) || !Array.isArray(value.items) || !Array.isArray(value.reminders)) return false
  return value.items.every(x => x && typeof x.id === 'string' && typeof x.name === 'string' && x.name.length <= 90 &&
    Number.isInteger(x.quantity) && x.quantity >= 1 && x.quantity <= 999 &&
    (x.price === null || (Number.isInteger(x.price) && x.price >= 0 && x.price <= 10000000))) &&
    value.reminders.every(x => x && typeof x.id === 'string' && typeof x.label === 'string' && x.label.length <= 90 &&
      ['water', 'medicine', 'custom'].includes(x.kind) && Number.isFinite(x.time) && Math.abs(x.time) <= 8640000000000000 &&
      ['pending', 'due', 'acknowledged', 'cancelled'].includes(x.status))
}

export function applyAction(action, state, context, now = Date.now(), id = () => globalThis.crypto.randomUUID()) {
  if (!action || typeof action !== 'object') return result(undefined, 'unclear', {}, undefined, context)
  const shopping = 'shopping'
  const reminders = 'reminders'
  const { type } = action
  if (type === 'language' && ['en', 'ta'].includes(action.language)) return result(undefined, 'languageChanged', {}, { ...state, language: action.language }, context)
  if (type === 'total') return result(shopping, 'total', {}, undefined, { ...context, section: shopping })
  if (type === 'listReminders') return result(reminders, 'listReminders', {}, undefined, { ...context, section: reminders })
  if (type === 'showShopping') return result(shopping, 'shopping', {}, undefined, { ...context, section: shopping })
  if (type === 'stop') {
    const due = state.reminders.filter(item => item.status === 'due')
    return due.length ? result(reminders, 'alarmStopped', {}, { ...state, reminders: state.reminders.map(item =>
      item.status === 'due' ? { ...item, status: 'acknowledged' } : item) }, context)
      : result(reminders, 'noAlarm', {}, undefined, context)
  }

  if (type === 'add') {
    const name = typeof action.name === 'string' ? action.name.trim() : ''
    const quantity = action.quantity ?? 1
    const price = action.price ?? null
    if (!name || name.length > 90 || !Number.isInteger(quantity) || quantity < 1 || quantity > 999 ||
        (price !== null && (!Number.isInteger(price) || price < 0 || price > 10000000))) {
      return result(shopping, 'invalidItem', {}, undefined, context, true)
    }
    const item = { id: id(), name, quantity, price }
    return result(shopping, price === null ? 'askPrice' : 'itemSaved', { item },
      { ...state, items: [...state.items, item] }, { section: shopping, itemId: item.id, missingPrice: price === null }, price === null)
  }

  if (['quantity', 'price', 'remove'].includes(type)) {
    const explicit = typeof action.target === 'string' && action.target.trim()
    const matches = explicit ? named(state.items, clean(action.target), x => x.name) : state.items.filter(x => x.id === context.itemId)
    if (matches.length !== 1) return result(shopping, 'whichItem', {}, undefined, { ...context, pendingItemAction: action, section: shopping }, true)
    const old = matches[0]
    if (type === 'remove') return result(shopping, 'itemRemoved', { item: old },
      { ...state, items: state.items.filter(x => x !== old) }, { section: shopping })
    const value = action.value
    if (!Number.isInteger(value) || value < (type === 'price' ? 0 : 1) || value > (type === 'price' ? 10000000 : 999)) {
      return result(shopping, type === 'price' ? 'invalidPrice' : 'invalidQuantity', {}, undefined, context, true)
    }
    const item = { ...old, [type]: value }
    return result(shopping, 'itemSaved', { item }, { ...state, items: state.items.map(x => x === old ? item : x) },
      { section: shopping, itemId: item.id, missingPrice: item.price === null })
  }

  if (['createReminder', 'moveReminder', 'cancelReminder'].includes(type)) {
    const open = state.reminders.filter(item => ['pending', 'due'].includes(item.status))
    const explicit = typeof action.target === 'string' && action.target.trim()
    const matches = explicit ? named(open, clean(action.target), x => x.label).concat(
      open.filter(x => x.kind === action.target || (x.kind === 'water' && /water|தண்ணீர்/.test(action.target)))) :
      open.filter(x => x.id === context.reminderId)
    const candidates = [...new Set(matches)]
    const old = type === 'createReminder' ? undefined : explicit ? candidates.length === 1 ? candidates[0] : undefined : candidates[0] ?? (open.length === 1 ? open[0] : undefined)
    if (type !== 'createReminder' && !old) return result(reminders, 'whichReminder', {}, undefined, { ...context, section: reminders, pendingReminderAction: action }, true)
    if (type === 'cancelReminder') return result(reminders, 'reminderCancelled', { reminder: old },
      { ...state, reminders: state.reminders.map(x => x === old ? { ...x, status: 'cancelled' } : x) }, { section: reminders })
    const kind = old?.kind ?? action.kind
    const label = old?.label ?? (typeof action.label === 'string' ? action.label.trim() : '')
    if (!['water', 'medicine', 'custom'].includes(kind) || label.length > 90) return result(reminders, 'unclear', {}, undefined, context)
    const time = typeof action.timeText === 'string' ? parseTime(action.timeText, now) : undefined
    if (kind !== 'water' && !label) return result(reminders, 'askLabel', {}, undefined, { section: reminders, pendingReminder: action }, true)
    if (!time) return result(reminders, action.timeText ? 'ambiguousTime' : 'askTime', {}, undefined,
      { section: reminders, reminderId: old?.id, pendingReminder: { type, kind, label, target: action.target } }, true)
    const reminder = { id: old?.id ?? id(), kind, label, time, status: 'pending' }
    return result(reminders, 'reminderSaved', { reminder },
      { ...state, reminders: old ? state.reminders.map(x => x === old ? reminder : x) : [...state.reminders, reminder] },
      { section: reminders, reminderId: reminder.id })
  }
  return result(undefined, 'unclear', {}, undefined, context)
}

const reminderWords = /remind|alarm|நினைவூட்|அலாரம்/u
const timingWords = /\bin\s|\bat\s|today|tomorrow|p\.?m|a\.?m|later|கழித்து|பிறகு|மணி|நாளை|இன்று/u
function timePart(text) {
  const index = text.search(/\bin\s+|\btoday\b|\btomorrow\b|\bat\s+|நாளை|இன்று/u)
  if (index >= 0) return text.slice(index)
  if (/கழித்து|பிறகு|மணிக்கு/.test(text)) {
    return text.match(new RegExp(numberPattern + '\\s*(?:நிமிடம்|நிமிடங்கள்|மணி).*?(?:கழித்து|பிறகு|மணிக்கு)', 'u'))?.[0] ?? text
  }
}

function targetItem(text, state) {
  return named(state.items, text, item => item.name).length
    ? text
    : /\b(it|that|this)\b|அதை|இதை|^எண்ணிக்கையை/u.test(text) ? undefined
      : text.replace(/^(?:change|set|make|remove|delete|take off)\s+(?:the\s+)?/u, '')
        .replace(/\s+(?:price|quantity|cost)\b.*$/u, '').replace(/\s+to\s+.*$/u, '').trim() || undefined
}
export function parseCommand(utterance, state, context) {
  const text = clean(utterance)
  if (!text) return
  if (/^(?:switch (?:back )?to |speak (?:in )?|use |change language to )?(?:tamil|தமிழ்|தமிழில்(?: பேசு(?:ங்கள்)?)?)$|தமிழில் பேச/u.test(text)) return { type: 'language', language: 'ta' }
  if (/^(?:switch (?:back )?to |speak (?:in )?|use |change language to )?(?:english|ஆங்கிலம்|ஆங்கிலத்தில்(?: பேசு(?:ங்கள்)?)?)$|ஆங்கிலத்தில் பேச/u.test(text)) return { type: 'language', language: 'en' }
  if (/^(?:stop(?: the)?(?: alarm)?|அலாரத்தை நிறுத்து(?:ங்கள்)?|அலாரம் நிறுத்து|நிறுத்து(?:ங்கள்)?)$/u.test(text)) return { type: 'stop' }
  if (/how much altogether|what(?:'s| is) the total|^total$|read the total|மொத்தம்|மொத்தத் தொகை/u.test(text)) return { type: 'total' }
  if (/^(?:show |open )?(?:shopping|shopping list|பொருள் பட்டியல்|கொள்முதல்)$/u.test(text)) return { type: 'showShopping' }
  if (/^(?:list |show(?: me)? |read |what are my )?(?:my )?(?:reminders|நினைவூட்டல்கள்)$|நினைவூட்டல்களை (?:சொல்|காட்டு)/u.test(text)) return { type: 'listReminders' }
  if (/\bcancel\b|ரத்து/u.test(text) && (reminderWords.test(text) || context.section === 'reminders')) {
    const target = /water|தண்ணீர்/u.test(text) ? 'water' : /medicine|மருந்து/u.test(text) ? 'medicine' :
      text.replace(/^(cancel|ரத்து செய்)\s*/u, '').replace(/\b(?:the|my|that|this|reminder)\b/g, '').trim()
    return { type: 'cancelReminder', target }
  }
  if (/\b(?:move|reschedule)\b|நேரத்தை மாற்று|மாற்றிவை/u.test(text) && (reminderWords.test(text) || timingWords.test(text) || context.section === 'reminders')) {
    const target = /water|தண்ணீர்/u.test(text) ? 'water' : named(state.reminders, text, x => x.label).length ? text : /medicine|மருந்து/u.test(text) ? 'medicine' :
      text.replace(/^(?:move|reschedule)\s+/u, '').replace(/\s+(?:to|in|for)\s+.*$/u, '')
        .replace(/\b(?:my|the|it|this|that|reminder)\b/g, '').trim() || undefined
    return { type: 'moveReminder', timeText: timePart(text), target }
  }
  if (reminderWords.test(text)) {
    const kind = /water|தண்ணீர்|நீர்/u.test(text) ? 'water' : /medicine|tablet|மருந்து|மாத்திரை/u.test(text) ? 'medicine' : 'custom'
    const timeText = timePart(text)
    const afterTime = timeText?.match(/(?:minutes?|hours?)\s+to\s+(.+)$/u)?.[1]
    let label = (afterTime ?? (timeText ? text.replace(timeText, '') : text))
      .replace(/^(?:set (?:a |an )?|please )?(?:remind me(?: to| about)?|(?:a )?reminder(?: for| to)?|alarm(?: for)?)\s*/u, '')
      .replace(/நினைவூட்டு(?:ங்கள்)?|நினைவூட்டல்/u, '').trim()
    if (kind === 'water') label = ''
    if (/^(?:medicine|my medicine|take (?:my )?medicine|மருந்து|மருந்து எடுக்க|மருந்து சாப்பிட)$/u.test(label)) label = ''
    return { type: 'createReminder', kind, label, timeText }
  }

  if (/^(?:add|put)\s|சேர்(?:க்கவும்|க்க|ங்கள்)?$/u.test(text)) {
    const body = text.replace(/^(?:add|put)\s+/u, '').replace(/\s*(?:சேர்(?:க்கவும்|க்க|ங்கள்)?|to (?:my |the )?list)$/u, '')
    const priceMatch = body.match(/\s+(?:at|for)\s+(.+)$/u) ?? body.match(new RegExp('(?:₹\\s*)?(' + numberPattern + ')\\s*(?:rupees?|ரூபாய்|ரூ)', 'iu'))
    const priceIndex = priceMatch?.index
    const itemPart = (priceIndex === undefined ? body : body.slice(0, priceIndex)).trim().replace(/\s+ஒன்றுக்கு$/u, '')
    const quantity = itemPart.match(numberStart)
    const name = (quantity ? itemPart.slice(quantity[0].length) : itemPart).trim()
      .replace(/^(?:packets?|bottles?|bags?|boxes?|litres?|kilos?)\s+(?:of\s+)?/u, '')
      .replace(/^(?:பாக்கெட்|பொட்டலம்|லிட்டர்|கிலோ)\s+/u, '')
      .replace(/\s+(?:பாக்கெட்|பொட்டலம்|லிட்டர்|கிலோ)$/u, '')
    return { type: 'add', name, quantity: quantity ? numberValue(quantity[1]) : 1, price: priceMatch ? inputMoney(priceMatch[1]) ?? -1 : null }
  }
  if (/^(?:remove|delete|take off)\s|நீக்கு(?:ங்கள்)?$/u.test(text)) {
    const target = text.replace(/\s*நீக்கு(?:ங்கள்)?$/u, '')
    return { type: 'remove', target: targetItem(target, state) }
  }
  if (/price|each|rupees?|₹|விலை|ரூபாய்|ஒன்றுக்கு/u.test(text) && !context.pendingReminder) {
    const value = inputMoney(text)
    const matches = named(state.items, text, x => x.name)
    return { type: 'price', value, target: matches.length ? text : context.missingPrice ? undefined :
      /change|set|விலை/u.test(text) && !/\bit\b|அதை/u.test(text) ? targetItem(text, state) : undefined }
  }
  if (/பாக்கெட்டாக மாற்று(?:ங்கள்)?$/u.test(text)) {
    const value = text.match(numberAnywhere)
    const target = value ? text.slice(0, value.index).trim() : undefined
    return { type: 'quantity', value: firstNumber(text), target: target || undefined }
  }
  if (/^(?:make|change|set)\b|எண்ணிக்கை|ஆக்கு(?:ங்கள்)?$/u.test(text) && !context.pendingReminder) {
    return { type: 'quantity', value: firstNumber(text), target: targetItem(text.replace(/\s+ஆக்கு(?:ங்கள்)?$/u, ''), state) }
  }
  if (context.pendingReminderAction) return { ...context.pendingReminderAction, target: text }
  if (context.pendingReminder) {
    const draft = context.pendingReminder
    return !draft.label && draft.kind !== 'water' && !timingWords.test(text) ? { ...draft, label: text } : { ...draft, timeText: text }
  }
  if (context.pendingItemAction) return { ...context.pendingItemAction, target: text }
  if (context.missingPrice && /^(?:skip|unknown|i don.?t know|தெரியாது|வேண்டாம்)$/u.test(text)) return { type: 'skipPrice' }
  if (context.missingPrice && firstNumber(text) !== undefined) return { type: 'price', value: inputMoney(text) }
}

export function interpret(utterance, state, context, now, id) {
  const action = parseCommand(utterance, state, context)
  if (action?.type === 'skipPrice') return result('shopping', 'keptUnpriced', {}, undefined, { ...context, missingPrice: false })
  return applyAction(action, state, context, now, id)
}
