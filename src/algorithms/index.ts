import type { AppModule } from '../auth'
import { inspectorsAlgorithm } from './inspectors'
import { selectorsAlgorithm } from './selectors'
import { securityAlgorithm } from './security'
import type { ModuleAlgorithm } from './types'

export type { ModuleAlgorithm, ModuleAlgorithmConfig } from './types'
export { inspectorsAlgorithm, INSPECTORS_ALGORITHM_CONFIG } from './inspectors'
export { selectorsAlgorithm, SELECTORS_ALGORITHM_CONFIG } from './selectors'
export { securityAlgorithm, SECURITY_ALGORITHM_CONFIG } from './security'

/**
 * The assignment algorithm for a module. Inspectors, selectors and security
 * each run their own configured algorithm; rostering has no auto-assign
 * board and falls back to the inspectors (single-board) runner if reached.
 */
export function algorithmForModule(module: AppModule): ModuleAlgorithm {
  switch (module) {
    case 'inspectors':
      return inspectorsAlgorithm
    case 'security':
      return securityAlgorithm
    case 'selectors':
      return selectorsAlgorithm
    default:
      return inspectorsAlgorithm
  }
}
