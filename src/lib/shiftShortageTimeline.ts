import type {
  Lane,
  ShiftModel,
  ShiftSchedule,
  WorkerWindowPreset,
} from '../types'
import { MAIN_SHIFT_BOUNDS } from './shiftCatalog'
import { isGateManagerLane } from './gateManager'
import { laneOccupancyRowsForShift } from './laneOccupancy'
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

export type ShiftShortageTimeline = {
  headcount: ShortageStage[]
  stations: ShortageStage[]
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

function stagesFromSamples(
  startMinutes: number,
  endMinutes: number,
  points: number[],
  sample: (minute: number) => { present: number; standard: number; deficit: number },
): ShortageStage[] {
  const times = [...new Set([startMinutes, endMinutes, ...points])]
    .filter((minute) => minute >= startMinutes && minute <= endMinutes)
    .sort((left, right) => left - right)
  const stages: ShortageStage[] = []
  for (let index = 0; index < times.length - 1; index += 1) {
    const fromMinutes = times[index]!
    const toMinutes = times[index + 1]!
    if (toMinutes <= fromMinutes) continue
    const current = sample(fromMinutes)
    const previous = stages[stages.length - 1]
    if (previous && previous.deficit === current.deficit) {
      previous.toMinutes = toMinutes
      previous.present = current.present
      continue
    }
    stages.push({
      fromMinutes,
      toMinutes,
      present: current.present,
      standard: current.standard,
      deficit: current.deficit,
    })
  }
  return stages
}

function headcountStages(
  shift: ShiftSchedule,
  models: ShiftModel[],
  presets: WorkerWindowPreset[],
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
  return stagesFromSamples(
    bounds.startMinutes,
    bounds.endMinutes,
    points,
    (minute) => {
      const present = windows.filter(
        (window) =>
          window.startMinutes <= minute && minute < window.endMinutes,
      ).length
      return {
        present,
        standard,
        deficit: headcountDeficit(present, standard),
      }
    },
  )
}

function stationStages(
  shift: ShiftSchedule,
  lanes: Lane[],
  models: ShiftModel[],
  presets: WorkerWindowPreset[],
): ShortageStage[] {
  const bounds = shiftBounds(shift, models)
  const lanesById = new Map(lanes.map((lane) => [lane.id, lane]))
  const rows = laneOccupancyRowsForShift(
    shift,
    lanesById,
    models,
    presets,
  ).filter((row) => {
    if (!shift.activeLaneIds.includes(row.laneId)) return false
    const lane = lanesById.get(row.laneId)
    return !lane || !isGateManagerLane(lane)
  })
  if (rows.length === 0) return []
  const points = rows.flatMap((row) =>
    row.occupants.flatMap((occupant) => [
      occupant.fromMinutes,
      occupant.toMinutes,
    ]),
  )
  const standard = rows.reduce(
    (sum, row) => sum + Math.max(0, row.staffingStandard ?? 0),
    0,
  )
  return stagesFromSamples(
    bounds.startMinutes,
    bounds.endMinutes,
    points,
    (minute) => {
      let present = 0
      let deficit = 0
      for (const row of rows) {
        const required = Math.max(0, row.staffingStandard ?? 0)
        const occupied = new Set(
          row.occupants
            .filter(
              (occupant) =>
                occupant.fromMinutes <= minute && minute < occupant.toMinutes,
            )
            .map((occupant) => occupant.workerId),
        ).size
        present += occupied
        deficit += Math.max(0, required - occupied)
      }
      return { present, standard, deficit }
    },
  )
}

/** Shortage stages for a saved shift, split whenever the missing count changed. */
export function shiftShortageTimeline(
  shift: ShiftSchedule,
  lanes: Lane[],
  models: ShiftModel[] = [],
  presets: WorkerWindowPreset[] = [],
): ShiftShortageTimeline {
  return {
    headcount: headcountStages(shift, models, presets),
    stations: stationStages(shift, lanes, models, presets),
  }
}
