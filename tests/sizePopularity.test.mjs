import test from 'node:test'
import assert from 'node:assert/strict'
import { Vehicle } from '../src/api/fitment/data.js'
import { sizePopularity } from '../src/api/fitment/routes.js'

test('sizePopularity returns counts only, sorted, and caches', async () => {
  const orig = Vehicle.aggregate
  let calls = 0
  let pipeline
  Vehicle.aggregate = async p => {
    calls++
    pipeline = p
    return [{ _id: '205/55 R16', models: 120 }, { _id: '225/45 R17', models: 80 }, { _id: '', models: 3 }, { _id: null, models: 1 }]
  }
  try {
    const a = await sizePopularity()
    const b = await sizePopularity()
    assert.deepEqual(a.sizes, [{ size: '205/55 R16', models: 120 }, { size: '225/45 R17', models: 80 }])
    assert.equal(b, a)
    assert.equal(calls, 1)
    // counts each model once per size even if it lists the size on several variants
    assert.ok(JSON.stringify(pipeline).includes('$setUnion'))
    assert.ok(!JSON.stringify(a).match(/make|model"|year/i))
  } finally {
    Vehicle.aggregate = orig
  }
})
