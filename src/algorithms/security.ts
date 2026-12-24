import { createModuleAlgorithm } from './shared'
import type { ModuleAlgorithmConfig } from './types'

/**
 * Security (מאבטחים) algorithm.
 *
 * Rotating rounds by default, like selectors, but configured independently:
 * guard posts, round length and staffing come from the security module's own
 * lanes/models, and tuning here never changes selectors or inspectors.
 */
export const SECURITY_ALGORITHM_CONFIG: ModuleAlgorithmConfig = {
  module: 'security',
  defaultMode: 'rounds',
  objective: 'standard',
}

export const securityAlgorithm = createModuleAlgorithm(
  SECURITY_ALGORITHM_CONFIG,
)
