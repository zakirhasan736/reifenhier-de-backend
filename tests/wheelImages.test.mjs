import test from 'node:test'
import assert from 'node:assert/strict'
process.env.AWIN_CLOAK_SECRET = 'test-secret-test-secret-test-sec'
const { unwrapProductserve, orderWheelImages, nextTrend } = await import('../src/api/wheels/import.js')

const ps = 'https://images2.productserve.com/?w=200&h=200&bg=white&trim=5&t=letterbox&url=ssl%3Awww.reifen.com%2Fimages%2Ffelgen%2Falutec-grip.jpg&feedId=123&k=abc'

test('AWIN image proxy is unwrapped to the shop URL, which goes first', () => {
  assert.equal(unwrapProductserve(ps), 'https://www.reifen.com/images/felgen/alutec-grip.jpg')
  assert.equal(unwrapProductserve('https://www.reifen24.de/a.jpg'), null)
  const out = orderWheelImages([ps, 'http://shop.example.de/b.jpg', ps])
  assert.deepEqual(out, ['https://www.reifen.com/images/felgen/alutec-grip.jpg', 'https://shop.example.de/b.jpg', ps])
})

test('price trend: one point per day, last 90', () => {
  let t = nextTrend(null, 99.5, '2026-12-01')
  t = nextTrend(t, 97, '2026-12-01')
  assert.deepEqual(t.points, [['2026-12-01', 97]])
  t = nextTrend(t, 95.555, '2026-12-02')
  assert.deepEqual(t.points.at(-1), ['2026-12-02', 95.56])
  let big = { points: Array.from({ length: 95 }, (_, i) => [`2026-0${1 + Math.floor(i / 31)}-${String((i % 28) + 1).padStart(2, '0')}x${i}`, 100]) }
  assert.equal(nextTrend(big, 90, '2026-12-20').points.length, 90)
})
