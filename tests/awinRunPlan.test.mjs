import test from 'node:test'
import assert from 'node:assert/strict'
import { planSteps, resultOf } from '../src/api/utils/awinRunPlan.js'

test('import, prices, tracking in this order', () => {
  assert.deepEqual(planSteps().map((s) => s.id), ['import', 'prices', 'tracking'])
  assert.deepEqual(planSteps(['--skip-prices']).map((s) => s.id), ['import', 'tracking'])
})
test('check-only never writes, even together with --scrape', () => {
  const [imp, prices] = planSteps(['--check-only', '--scrape'])
  assert.deepEqual(imp.args, ['--check-only'])
  assert.deepEqual(prices.args, ['--dry-run'])
})
test('a typo is refused instead of starting a real import', () => {
  assert.throws(() => planSteps(['--chek-only']), /Unknown option/)
})
test('exit codes', () => {
  assert.equal(resultOf({ id: 'prices' }, 3).ok, true)
  assert.equal(resultOf({ id: 'import' }, 3).ok, false)
  assert.equal(resultOf({ id: 'import' }, null).ok, false)
})
