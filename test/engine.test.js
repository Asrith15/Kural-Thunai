import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAction, emptyContext, emptyState, interpret, money, parseTime, subtotal } from '../public/engine.js'

const now = new Date(2026, 10, 30, 10).getTime()
function conversation() {
  let state = emptyState()
  let context = emptyContext()
  let lastId = 0
  return {
    get state() { return state },
    say(text) {
      const reply = interpret(text, state, context, now, () => String(++lastId))
      state = reply.state ?? state
      context = reply.context
      return reply.message
    },
  }
}

test('Tamil follow-ups save paise and update the quantity of the previous item', () => {
  const chat = conversation()
  assert.equal(chat.say('தமிழில் பேசு'), 'languageChanged')
  assert.equal(chat.state.language, 'ta')
  assert.equal(chat.say('இரண்டு பாக்கெட் பால் சேர்'), 'askPrice')
  assert.equal(chat.state.items[0].price, null)
  assert.equal(chat.say('முப்பது ரூபாய்'), 'itemSaved')
  assert.equal(money(subtotal(chat.state.items), 'ta'), '₹60')
  assert.equal(chat.say('make it three'), 'itemSaved')
  assert.equal(money(subtotal(chat.state.items), 'ta'), '₹90')
  assert.equal(chat.say('மொத்தம் எவ்வளவு?'), 'total')
  assert.equal(chat.say('Change the milk price to 35 each'), 'itemSaved')
  assert.equal(subtotal(chat.state.items), 10500)
})

test('unpriced items stay null, incorrect explicit targets do not affect the current item', () => {
  const chat = conversation()
  assert.equal(chat.say('Add two packets of milk at 30.25 rupees each'), 'itemSaved')
  assert.equal(chat.say('add rice'), 'askPrice')
  assert.equal(chat.say('skip'), 'keptUnpriced')
  assert.equal(chat.say('make bread three'), 'whichItem')
  assert.equal(chat.state.items[1].quantity, 1)
  assert.equal(chat.state.items[1].price, null)
  assert.equal(subtotal(chat.state.items), 6050)
  assert.equal(chat.say('remove rice'), 'itemRemoved')
  assert.equal(chat.state.items.length, 1)
})

test('relative and explicit times are resolved locally and ambiguous times require clarification', () => {
  assert.equal(parseTime('in ten minutes', now), now + 600000)
  assert.equal(parseTime('today at 7 p.m.', now), new Date(2026, 10, 30, 19).getTime())
  assert.equal(parseTime('tomorrow at 8 a.m.', now), new Date(2026, 11, 1, 8).getTime())
  assert.equal(parseTime('at 7', now), undefined)
  assert.equal(parseTime('in 13.5 minutes', now), undefined)
  assert.equal(parseTime('today at 8 a.m.', now), undefined)
})

test('Tamil water reminder, custom medicine label, rescheduling and acknowledgement', () => {
  const chat = conversation()
  assert.equal(chat.say('தண்ணீர் குடிக்க நினைவூட்டு'), 'askTime')
  assert.equal(chat.say('ஒரு நிமிடம் கழித்து'), 'reminderSaved')
  assert.equal(chat.state.reminders[0].time, now + 60000)
  assert.equal(chat.say('Remind me to take my evening medicine tomorrow at 8 p.m.'), 'reminderSaved')
  assert.equal(chat.state.reminders.length, 2)
  assert.equal(chat.state.reminders[1].label, 'take my evening medicine')
  assert.equal(chat.say('move it to tomorrow morning'), 'ambiguousTime')
  assert.equal(chat.say('tomorrow at 8 a.m.'), 'reminderSaved')
  assert.equal(chat.say('cancel the water reminder'), 'reminderCancelled')
  const saved = chat.state.reminders
  const due = { ...chat.state, reminders: [saved[0], { ...saved[1], status: 'due' }] }
  const result = applyAction({ type: 'stop' }, due, emptyContext(), now)
  assert.deepEqual(result.state.reminders.map(item => item.status), ['cancelled', 'acknowledged'])
})

test('structured actions cannot save invalid prices or trigger unsupported operations', () => {
  assert.equal(applyAction({ type: 'add', name: 'milk', price: -1 }, emptyState(), emptyContext()).state, undefined)
  assert.equal(applyAction({ type: 'arbitrary' }, emptyState(), emptyContext()).state, undefined)
})

test('Tamil spoken packet quantity changes the latest shopping item', () => {
  const chat = conversation()
  assert.equal(chat.say('இரண்டு பால் பாக்கெட் சேர்க்கவும்'), 'askPrice')
  assert.equal(chat.say('முப்பது ரூபாய்'), 'itemSaved')
  assert.equal(chat.say('மூன்று பாக்கெட்டாக மாற்று'), 'itemSaved')
  assert.equal(chat.state.items.length, 1)
  assert.equal(subtotal(chat.state.items), 9000)
})
