import test from 'node:test'
import assert from 'node:assert/strict'
import { outdatedReasons, sentences } from '../src/api/utils/blogFacts.js'
const today = new Date('2026-12-24')
test('finds prices, "aktuell" and old dates, leaves timeless facts alone', () => {
  assert.deepEqual(outdatedReasons('Winterreifen gibt es ab 42,76 € im Shop.', today), ['price'])
  assert.deepEqual(outdatedReasons('Stand: September 2026.', today), ['says it is current', 'date is 3 months old'])
  assert.deepEqual(outdatedReasons('Die Regel gilt seit Dezember 2026.', today), [])
  assert.deepEqual(outdatedReasons('205/55 R16 ist 205 Millimeter breit.', today), [])
})
test('reads text and lists, without HTML, sentence by sentence', () => {
  assert.deepEqual(sentences([[{ type: 'paragraph', text: '<b>Eins</b> gilt. Zwei gilt z. B. auch.' }], [{ type: 'list', items: ['Drei'] }]]), ['Eins gilt.', 'Zwei gilt z.', 'B. auch.', 'Drei'])
})
