import { createModuleAlgorithm } from './shared'
import type { ModuleAlgorithmConfig } from './types'

/**
 * Inspectors (בודקים) algorithm.
 *
 * One board per shift, no rotation rounds by default: a gate inspector keeps
 * the same lane for the whole shift, bounded by their personal hours preset.
 * Tune inspectors-only behavior here; it does not affect selectors/security.
 */
export const INSPECTORS_ALGORITHM_CONFIG: ModuleAlgorithmConfig = {
  module: 'inspectors',
  defaultMode: 'single',
  objective: 'standard',
}

export const inspectorsAlgorithm = createModuleAlgorithm(
  INSPECTORS_ALGORITHM_CONFIG,
)
