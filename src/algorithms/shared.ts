import {
  runAssignmentAlgorithm,
  runAssignmentAlgorithmWithProgress,
  type AssignmentContext,
} from '../algorithm'
import { assignSelectorRoundsWithProgress } from '../lib/selectorRounds'
import type { ModuleAlgorithm, ModuleAlgorithmConfig } from './types'

/**
 * Builds one module's algorithm runner from its own config. The config is
 * frozen into the runner, so modules cannot leak settings into each other.
 */
export function createModuleAlgorithm(
  config: ModuleAlgorithmConfig,
): ModuleAlgorithm {
  const frozen = Object.freeze({ ...config })

  const withConfig = (ctx?: AssignmentContext): AssignmentContext => ({
    date: ctx?.date ?? '9999-12-31',
    shiftType: ctx?.shiftType ?? 'morning',
    ...ctx,
    objective: ctx?.objective ?? frozen.objective,
    ...(frozen.lookbackDays != null && ctx?.lookbackDays == null
      ? { lookbackDays: frozen.lookbackDays }
      : {}),
  })

  return {
    config: frozen,
    runSingle: (activeLanes, presentWorkers, history, allLanes, ctx) =>
      runAssignmentAlgorithm(
        activeLanes,
        presentWorkers,
        history,
        allLanes,
        withConfig(ctx),
      ),
    runSingleWithProgress: (
      activeLanes,
      presentWorkers,
      history,
      allLanes,
      ctx,
      options,
    ) =>
      runAssignmentAlgorithmWithProgress(
        activeLanes,
        presentWorkers,
        history,
        allLanes,
        withConfig(ctx),
        {
          ...options,
          searchStarts: options?.searchStarts ?? frozen.searchStarts,
        },
      ),
    runRoundsWithProgress: (args, options) =>
      assignSelectorRoundsWithProgress(args, {
        ...options,
        searchStarts: options?.searchStarts ?? frozen.searchStarts,
      }),
  }
}
