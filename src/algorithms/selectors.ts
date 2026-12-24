import { createModuleAlgorithm } from './shared'
import type { ModuleAlgorithmConfig } from './types'

/**
 * Selectors (סלקטורים) algorithm.
 *
 * Rotating rounds by default: selectors rotate between lanes every round
 * (two hours unless the organization configures otherwise), with rotation
 * history, load balance and hard-lane experience driving placement.
 * Tune selectors-only behavior here; it does not affect inspectors/security.
 */
export const SELECTORS_ALGORITHM_CONFIG: ModuleAlgorithmConfig = {
  module: 'selectors',
  defaultMode: 'rounds',
  objective: 'standard',
}

export const selectorsAlgorithm = createModuleAlgorithm(
  SELECTORS_ALGORITHM_CONFIG,
)
