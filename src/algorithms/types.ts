import type {
  AssignmentContext,
  AssignmentObjective,
  AssignmentProgressOptions,
  AssignmentResult,
} from '../algorithm'
import type { AppModule } from '../auth'
import type {
  AssignSelectorRoundsArgs,
  AssignSelectorRoundsResult,
} from '../lib/selectorRounds'
import type { AssignmentMode, Lane, ShiftSchedule, Worker } from '../types'

/**
 * Per-module assignment algorithm configuration.
 *
 * Each module (inspectors / selectors / security) owns its own config in its
 * own file, so tuning one module's algorithm never changes another module's
 * behavior. The shared engine in `src/algorithm.ts` (single board) and
 * `src/lib/selectorRounds.ts` (rounds) stays common; what differs per module
 * is declared here and applied by that module's runner.
 */
export interface ModuleAlgorithmConfig {
  module: AppModule
  /** Mode used when the organization has not chosen one for this module. */
  defaultMode: AssignmentMode
  /** Soft goal chased after the hard rules. */
  objective: AssignmentObjective
  /** Calendar days of history considered; undefined keeps the engine default. */
  lookbackDays?: number
  /** Multi-start search budget; undefined keeps the engine default. */
  searchStarts?: number
}

export interface ModuleAlgorithm {
  config: ModuleAlgorithmConfig
  /** One board for the whole shift (inspectors' usual mode). */
  runSingle: (
    activeLanes: Lane[],
    presentWorkers: Worker[],
    history: ShiftSchedule[],
    allLanes: Lane[],
    ctx?: AssignmentContext,
  ) => AssignmentResult
  runSingleWithProgress: (
    activeLanes: Lane[],
    presentWorkers: Worker[],
    history: ShiftSchedule[],
    allLanes: Lane[],
    ctx?: AssignmentContext,
    options?: AssignmentProgressOptions,
  ) => Promise<AssignmentResult>
  /** Rotating rounds board (selectors' and security's usual mode). */
  runRoundsWithProgress: (
    args: AssignSelectorRoundsArgs,
    options?: {
      searchStarts?: number
      onProgress?: AssignmentProgressOptions['onProgress']
      yieldToUi?: () => Promise<void>
    },
  ) => Promise<AssignSelectorRoundsResult>
}
