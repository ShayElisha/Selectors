import { describe, expect, it } from 'vitest'
import type { Lane, Worker } from '../types'
import { DEFAULT_ASSIGNMENT_MODES } from '../lib/assignmentMode'
import {
  algorithmForModule,
  inspectorsAlgorithm,
  securityAlgorithm,
  selectorsAlgorithm,
} from './index'

function lane(id: string): Lane {
  return {
    id,
    name: id,
    intensity: 'medium',
    staffingStandard: 1,
    requiredCertifications: [],
  } as Lane
}

function worker(id: string): Worker {
  return {
    id,
    fullName: id,
    phone: '',
    certifications: [],
    status: 'active',
    isInspector: true,
    isManager: false,
  } as Worker
}

describe('per-module assignment algorithms', () => {
  it('dispatches each module to its own algorithm', () => {
    expect(algorithmForModule('inspectors')).toBe(inspectorsAlgorithm)
    expect(algorithmForModule('selectors')).toBe(selectorsAlgorithm)
    expect(algorithmForModule('security')).toBe(securityAlgorithm)
    expect(inspectorsAlgorithm).not.toBe(selectorsAlgorithm)
    expect(selectorsAlgorithm).not.toBe(securityAlgorithm)
  })

  it('keeps module configs independent and matching the mode defaults', () => {
    expect(inspectorsAlgorithm.config.module).toBe('inspectors')
    expect(selectorsAlgorithm.config.module).toBe('selectors')
    expect(securityAlgorithm.config.module).toBe('security')
    expect(inspectorsAlgorithm.config.defaultMode).toBe(
      DEFAULT_ASSIGNMENT_MODES.inspectors,
    )
    expect(selectorsAlgorithm.config.defaultMode).toBe(
      DEFAULT_ASSIGNMENT_MODES.selectors,
    )
    expect(securityAlgorithm.config.defaultMode).toBe(
      DEFAULT_ASSIGNMENT_MODES.security,
    )
    expect(Object.isFrozen(inspectorsAlgorithm.config)).toBe(true)
    expect(Object.isFrozen(selectorsAlgorithm.config)).toBe(true)
    expect(Object.isFrozen(securityAlgorithm.config)).toBe(true)
  })

  it('runs a single board through each module algorithm', () => {
    const lanes = [lane('lane-a'), lane('lane-b')]
    const workers = [worker('w1'), worker('w2')]
    for (const algorithm of [
      inspectorsAlgorithm,
      selectorsAlgorithm,
      securityAlgorithm,
    ]) {
      const result = algorithm.runSingle(lanes, workers, [], lanes, {
        date: '2026-12-24',
        shiftType: 'morning',
      })
      const placed = result.assignments.flatMap((row) => row.workerIds)
      expect(placed.sort()).toEqual(['w1', 'w2'])
    }
  })

  it('runs rounds through selectors and security algorithms', async () => {
    const lanes = [lane('lane-a')]
    const workers = [worker('w1'), worker('w2')]
    for (const algorithm of [selectorsAlgorithm, securityAlgorithm]) {
      const result = await algorithm.runRoundsWithProgress(
        {
          shiftType: 'morning',
          lanes,
          activeLaneIds: ['lane-a'],
          workers,
          history: [],
          date: '2026-12-24',
        },
        { searchStarts: 1 },
      )
      expect(result.rounds.length).toBeGreaterThan(0)
      const placed = result.rounds.flatMap((round) =>
        round.assignments.flatMap((row) => row.workerIds),
      )
      expect(placed).toContain('w1')
    }
  })
})
