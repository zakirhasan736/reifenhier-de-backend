import test from 'node:test'
import assert from 'node:assert/strict'
import { lastBerlinDays, berlinDate } from '../src/api/ops/awinCompare.js'

test('Berlin dates: last n days, oldest first, today last', () => {
  const now = new Date('2026-12-22T23:30:00Z') // already 23 Dec in Berlin
  assert.equal(berlinDate(now), '2026-12-23')
  assert.deepEqual(lastBerlinDays(3, now), ['2026-12-21', '2026-12-22', '2026-12-23'])
})
