import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findRoute, ZONES } from '../shared/map.ts'
test('every place can be reached from every other place', () => { for (const a of ZONES) for (const b of ZONES) { const r = findRoute(a.id, b.id)!; assert.ok(r.steps.length); assert.equal(r.steps.at(-1)!.icon, 'arrive'); if (a.floor !== b.floor) assert.ok(r.steps.some(s => s.icon === 'lift')) } })
test('left and right follow the direction of walking', () => {
  const t = (a: string, b: string) => findRoute(a, b)!.steps.map(s => s.icon + (s.text.match(/your (\w+)/)?.[1] ?? ''))
  assert.deepEqual(t('RECEPTION', 'EMERGENCY'), ['start', 'right', 'arriveleft'])
  assert.deepEqual(t('OPD', 'LAB'), ['start', 'right', 'arriveright'])
})
test('readers are unique', () => assert.equal(new Set(ZONES.map(z => z.reader)).size, ZONES.length))
