import test from 'node:test'
import assert from 'node:assert/strict'
import { isFreeLicense, toCandidate, validPhoto } from '../src/api/wheels/carPhotos.js'

test('only commercially usable free licences pass', () => {
  for (const l of ['CC BY-SA 4.0', 'CC BY 2.0', 'CC BY-SA 3.0 de', 'CC0', 'Public domain', 'PD-self']) assert.ok(isFreeLicense(l), l)
  for (const l of ['CC BY-NC-SA 4.0', 'CC BY-ND 2.0', 'Fair use', '', 'Copyrighted', 'All rights reserved']) assert.ok(!isFreeLicense(l), l)
})

const page = (o = {}) => ({
  title: o.title || 'File:VW Golf VII side view.jpg',
  imageinfo: [{ url: 'https://upload.wikimedia.org/a.jpg', thumburl: 'https://upload.wikimedia.org/thumb/a.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:a.jpg', width: o.w ?? 4000, height: o.h ?? 2600, thumbwidth: 1280, thumbheight: 832, mime: o.mime || 'image/jpeg',
    extmetadata: { LicenseShortName: { value: o.lic ?? 'CC BY-SA 4.0' }, Artist: { value: '<a href="//x">Vauxford</a>' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' } } }],
})

test('toCandidate keeps free landscape photos, strips HTML credit, flags side views', () => {
  const c = toCandidate(page())
  assert.equal(c.artist, 'Vauxford'); assert.equal(c.width, 1280); assert.equal(c.side, true)
  assert.equal(toCandidate(page({ title: 'File:VW Golf VII rear side.jpg' })).side, false)
  assert.equal(toCandidate(page({ lic: 'CC BY-NC 2.0' })), null)
  assert.equal(toCandidate(page({ w: 600 })), null)
  assert.equal(toCandidate(page({ w: 1000, h: 1400 })), null)
})

test('validPhoto requires Commons URLs, free licence and sane wheel marks', () => {
  const ok = { make: 'VW', model: 'Golf 7', url: 'https://upload.wikimedia.org/x.jpg', pageUrl: 'https://commons.wikimedia.org/wiki/File:x.jpg', license: 'CC BY-SA 4.0', front: { x: 0.2, y: 0.7 }, rear: { x: 0.8, y: 0.7 }, r: 0.08, squash: 1 }
  assert.ok(validPhoto(ok))
  assert.ok(!validPhoto({ ...ok, url: 'https://example.com/x.jpg' }))
  assert.ok(!validPhoto({ ...ok, license: 'CC BY-NC 4.0' }))
  assert.ok(!validPhoto({ ...ok, r: 0.5 }))
  assert.ok(!validPhoto({ ...ok, rear: { x: 1.4, y: 0.7 } }))
  assert.ok(validPhoto({ ...ok, rimR: 0.05, rimInch: 18, body: 'suv' }))
  assert.ok(!validPhoto({ ...ok, rimR: 0.09 }), 'rim larger than tyre')
  assert.ok(!validPhoto({ ...ok, body: 'truck' }))
})
