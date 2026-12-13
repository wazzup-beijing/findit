import test from 'node:test'
import assert from 'node:assert/strict'
import { median, summarizeStudy, validateTrial, trialsCsv } from '../src/lib/study.ts'

const trial = (overrides = {}) => ({ id: 'test', participant: 'P01', audience: 'student', condition: 'A', task: 'meeting', order: 1, seconds: 40, preparationSeconds: 20, success: true, notes: '', recordedAt: '2026-12-13T00:00:00Z', ...overrides })

test('no participants is not a successful hypothesis', () => {
  const result = summarizeStudy([])
  assert.equal(result.criterionReached, null)
  assert.equal(result.completePairs, 0)
  assert.equal(result.medianA, null)
})

test('uses median of individual reductions, retains incomplete participants', () => {
  const rows = []
  for (const [i, a, b] of [[1, 100, 50], [2, 20, 10], [3, 10, 9], [4, 100, 50]]) {
    const participant = `P0${i}`
    rows.push(trial({ participant, seconds: a, success: i !== 1 }), trial({ participant, condition: 'B', task: 'consultation', order: 2, seconds: b }))
  }
  rows.push(trial({ participant: 'P05' }))
  const result = summarizeStudy(rows)
  assert.equal(result.participants, 5)
  assert.equal(result.completePairs, 4)
  assert.equal(result.incompleteParticipants, 1)
  assert.equal(result.medianIndividualReduction, 0.5)
  assert.equal(result.criterionReached, true)
  assert.equal(result.accuracyGain, 0.25)
  assert.equal(median([3, 1, 2, 4]), 2.5)
})

test('fast but incorrect answers cannot satisfy success guardrail', () => {
  const result = summarizeStudy([trial(), trial({ condition: 'B', task: 'consultation', order: 2, seconds: 10, success: false })])
  assert.equal(result.criterionReached, false)
  assert.match(validateTrial(trial({ condition: 'B', seconds: 10, success: false }), []), /120/)
})

test('prevents duplicate conditions, task/order confounding and missing time', () => {
  assert.ok(validateTrial(trial(), [trial()]))
  assert.ok(validateTrial(trial({ condition: 'B' }), [trial()]))
  assert.ok(validateTrial(trial({ seconds: 0 }), []))
  assert.ok(validateTrial(trial({ participant: 'Actual Name' }), []))
  assert.equal(validateTrial(trial({ condition: 'B', order: 2, task: 'consultation' }), [trial()]), null)
})

test('CSV preserves notes safely and quotes spreadsheet formula input', () => {
  const csv = trialsCsv([trial({ notes: '=HYPERLINK("bad")' })])
  assert.ok(csv.includes("\"'=HYPERLINK(\"\"bad\"\")\""))
  assert.ok(csv.startsWith('\uFEFFparticipant,'))
})
