import test from 'node:test'
import assert from 'node:assert/strict'
import { frameIntersectsBox } from '../src/frames.js'

test('selection box intersects the rotated text frame in slide coordinates', () => {
  const layer = { x: 30, y: 35, w: 40, h: 10 }
  const nearEnd = { x: 47, y: 6, w: 6, h: 5 }
  const outside = { x: 35, y: 10, w: 5, h: 5 }
  const wide = 16 / 9
  assert.equal(frameIntersectsBox(layer, nearEnd, wide), false)
  assert.equal(frameIntersectsBox({ ...layer, rotation: 90 }, nearEnd, wide), true)
  assert.equal(frameIntersectsBox({ ...layer, rotation: -90 }, nearEnd, wide), true)
  assert.equal(frameIntersectsBox({ ...layer, rotation: 90 }, outside, wide), false)
  assert.equal(frameIntersectsBox({ ...layer, rotation: 90 }, nearEnd, 4 / 3), false)
})
