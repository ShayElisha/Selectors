import type {
  ShiftModel,
  ShiftSchedule,
  WorkerWindowPreset,
} from '../types'
import { MAIN_SHIFT_BOUNDS } from './shiftCatalog'
import { shiftModelAbsoluteEnd } from './shiftModels'
import {
  headcountDeficit,
  normalizeHeadcountStandard,
} from './shiftStaffing'
import { workerShiftWindowMinutes } from './workerShiftStatus'

export type ShortageStage = {
  fromMinutes: number
  toMinutes: number
  present: number
  standard: number
  deficit: number
}

function shiftBounds(
  shift: Pick<ShiftSchedule, 'shiftType' | 'seatSpan'>,
  models: ShiftModel[],
): { startMinutes: number; endMinutes: number } {
  if (shift.seatSpan) return shift.seatSpan
  const model = models.find((item) => item.id === shift.shiftType)
  if (model) {
    return {
      startMinutes: model.startMinutes,
      endMinutes: shiftModelAbsoluteEnd(model),
    }
  }
  const fallback = MAIN_SHIFT_BOUNDS[shift.shiftType]
  return {
    startMinutes: fallback?.start ?? 0,
    endMinutes: fallback?.end ?? 24 * 60,
  }
}

/** Headcount shortage stages for a saved shift, split whenever the missing count changed. */
export function shiftShortageTimeline(
  shift: ShiftSchedule,
  models: ShiftModel[] = [],
  presets: WorkerWindowPreset[] = [],
): ShortageStage[] {
  const standard = normalizeHeadcountStandard(shift.headcountStandard)
  if (standard == null) return []
  const bounds = shiftBounds(shift, models)
  const windows = (shift.presentWorkerIds ?? [])
    .filter(Boolean)
    .map((workerId) =>
      workerShiftWindowMinutes(shift, workerId, models, presets),
    )
    .filter((window): window is { startMinutes: number; endMinutes: number } =>
      Boolean(window),
    )
  const points = windows.flatMap((window) => [
    window.startMinutes,
    window.endMinutes,
  ])
  const startMinutes = bounds.startMinutes
  const endMinutes = bounds.endMinutes
  const times = [...new Set([startMinutes, endMinutes, ...points])]
    .filter((minute) => minute >= startMinutes && minute <= endMinutes)
    .sort((left, right) => left - right)
  const stages: ShortageStage[] = []
  for (let index = 0; index < times.length - 1; index += 1) {
    const fromMinutes = times[index]!
    const toMinutes = times[index + 1]!
    if (toMinutes <= fromMinutes) continue
    const present = windows.filter(
      (window) =>
        window.startMinutes <= fromMinutes && fromMinutes < window.endMinutes,
    ).length
    const deficit = headcountDeficit(present, standard)
    const previous = stages[stages.length - 1]
    if (previous && previous.deficit === deficit) {
      previous.toMinutes = toMinutes
      previous.present = present
      continue
    }
    stages.push({
      fromMinutes,
      toMinutes,
      present,
      standard,
      deficit,
    })
  }
  return stages
}
