/**
 * Data normalization and sanitization extracted from data.js:
 * workers, lanes, shift models, window presets, brokers, seed data.
 */
import {
  randomUUID,
} from "node:crypto";
import {
  getDb,
  getMetaCollection,
} from "./db.js";
import {
  openWorkerPii,
} from "./piiCrypto.js";


export function publicModules(modules) {
  return {
    selectors: Boolean(modules?.selectors),
    inspectors: Boolean(modules?.inspectors),
    security: Boolean(modules?.security),
    rostering: Boolean(modules?.rostering),
  };
}

export function normalizePhone(phone) {
  return String(phone || "").replace(/\D/g, "");
}

export function normalizeEmail(email) {
  return String(email || "")
    .trim()
    .toLowerCase();
}

export function isValidEmail(email) {
  const e = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

/** ShiftSchedule fields a client may legitimately send (see src/types.ts). */
export const SHIFT_SCHEDULE_FIELDS = new Set([
  "id",
  "date",
  "shiftType",
  "audience",
  "assignmentMode",
  "activeLaneIds",
  "presentWorkerIds",
  "guestWorkerIds",
  "guestWorkers",
  "gateManagerWorkerId",
  "trainingPairs",
  "manualPlacements",
  "assignments",
  "rounds",
  "staffingOverrides",
  "peakHoursOverrides",
  "headcountStandard",
  "workerWindows",
  "workerWindowPresets",
  "windowAdjustments",
  "defaultLateMinutes",
  "staggerRounds",
  "assignmentQuality",
  "explanations",
  "signOff",
  "isSelfHealed",
  "seatSegments",
  "seatSpan",
  "frozenLaneIds",
  "frozenLanes",
  "laneReopenedAt",
  "shiftEvents",
  "shiftOperationEvents",
  "earlyLeaveAt",
  "shiftDrops",
  "editCount",
  "createdAt",
  "updatedAt",
  "historyLite",
]);

export function isDangerousKey(key) {
  return (
    key.includes(".") ||
    key.startsWith("$") ||
    key === "__proto__" ||
    key === "constructor" ||
    key === "prototype"
  );
}

/**
 * Deep-copy a client value dropping keys Mongo would read as update paths
 * or operators ("signOff.signedAt", "$set", "__proto__", ...) at any depth.
 */
export function stripDangerousKeys(value) {
  if (Array.isArray(value)) return value.map(stripDangerousKeys);
  if (!value || typeof value !== "object") return value;
  const next = {};
  for (const [key, item] of Object.entries(value)) {
    if (isDangerousKey(key)) continue;
    next[key] = stripDangerousKeys(item);
  }
  return next;
}

/**
 * Allowlist a client-supplied shift. Unknown fields and dotted/operator
 * keys are dropped, so a save cannot smuggle nested paths (e.g. a forged
 * signOff.signedAt) into the Mongo $set. Exported for unit tests.
 */
export function sanitizeShiftSchedule(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const next = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!SHIFT_SCHEDULE_FIELDS.has(key) || value === undefined) continue;
    next[key] = stripDangerousKeys(value);
  }
  return next;
}

export const DEFAULT_WORKER_WINDOW_PRESETS = [
  { id: '0445-1500', label: 'בוקר מוקדם', name: 'בוקר מוקדם', start: 4 * 60 + 45, end: 15 * 60 },
  { id: '0445-1645', label: 'בוקר מוקדם ארוך', name: 'בוקר מוקדם ארוך', start: 4 * 60 + 45, end: 16 * 60 + 45 },
  { id: '0445-1730', label: 'בוקר-צהריים מוקדם', name: 'בוקר-צהריים מוקדם', start: 4 * 60 + 45, end: 17 * 60 + 30 },
  { id: '0445-1830', label: 'משמרת ארוכה מוקדמת', name: 'משמרת ארוכה מוקדמת', start: 4 * 60 + 45, end: 18 * 60 + 30 },
  { id: '0600-1500', label: 'בוקר', name: 'בוקר', start: 6 * 60, end: 15 * 60 },
  { id: '0600-1645', label: 'בוקר-צהריים', name: 'בוקר-צהריים', start: 6 * 60, end: 16 * 60 + 45 },
  { id: '0600-1730', label: 'בוקר-צהריים ארוך', name: 'בוקר-צהריים ארוך', start: 6 * 60, end: 17 * 60 + 30 },
  { id: '0600-1830', label: 'משמרת ארוכה', name: 'משמרת ארוכה', start: 6 * 60, end: 18 * 60 + 30 },
  { id: '1430-2130', label: 'צהריים', name: 'צהריים', start: 14 * 60 + 30, end: 21 * 60 + 30 },
  { id: '1800-0630', label: 'לילה', name: 'לילה', start: 18 * 60, end: 6 * 60 + 30 },
];

export function createSeedData() {
  return {
    workers: [],
    lanes: [],
    history: [],
    certificationsCatalog: [],
    briefingSections: [],
    questionBank: [],
    customsBrokers: [],
    incidents: [],
    shiftModels: [],
    workerWindowPresets: DEFAULT_WORKER_WINDOW_PRESETS.map((w, order) => ({ ...w, order })),
  };
}

export function uniqueLabels(values) {
  const seen = new Set();
  const out = [];
  for (const value of values || []) {
    const label = String(value || "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}

export function normalizeWorker(w, fallbackKind = "selector") {
  const opened = openWorkerPii(w) || w;
  const isManager = Boolean(opened.isManager);
  const hasInspectorFlag = Object.prototype.hasOwnProperty.call(
    opened,
    "isInspector",
  );
  let isInspector = hasInspectorFlag ? Boolean(opened.isInspector) : !isManager;
  if (!isInspector && !isManager) isInspector = true;
  const staffKind =
    opened.staffKind === "inspector" ||
    opened.staffKind === "selector" ||
    opened.staffKind === "security" ||
    opened.staffKind === "roster"
      ? opened.staffKind
      : fallbackKind;
  const isOrgManager = Boolean(opened.isOrgManager);
  const canLogin = Boolean(opened.canLogin) || isManager || isOrgManager;
  const worker = {
    id: opened.id,
    fullName: opened.fullName || "",
    phone: opened.phone || "",
    email: normalizeEmail(opened.email),
    certifications: uniqueLabels(opened.certifications),
    status:
      opened.status === "inactive" || opened.status === "archived"
        ? opened.status
        : "active",
    isInspector,
    isManager: isManager || isOrgManager,
    staffKind,
    isOrgManager,
    canLogin,
    managerNotes: String(opened.managerNotes || "").trim().slice(0, 2000),
    city: String(opened.city || "").trim().slice(0, 80),
    address: String(opened.address || "").trim().slice(0, 160),
    apartment: String(opened.apartment || "").trim().slice(0, 40),
  };
  if (!worker.city) delete worker.city;
  if (!worker.address) delete worker.address;
  if (!worker.apartment) delete worker.apartment;
  if (opened.trainingRole === "trainee" || opened.trainingRole === "mentor") {
    worker.trainingRole = opened.trainingRole;
  } else {
    delete worker.trainingRole;
  }
  // Never accept passwordHash / mustChangePassword from the client.
  return worker;
}

export function clockDigits(minutes) {
  const day = 24 * 60;
  const m = ((minutes % day) + day) % day;
  const h = Math.floor(m / 60);
  const min = m % 60;
  return `${String(h).padStart(2, "0")}${String(min).padStart(2, "0")}`;
}

export function workerWindowIdFromTimes(start, end) {
  return `${clockDigits(start)}-${clockDigits(end)}`;
}

export function normalizeWorkerWindowPresets(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const start = Number(item.start);
    const end = Number(item.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return;
    const startMinutes = Math.max(0, Math.round(start));
    const endMinutes = Math.max(0, Math.round(end));
    const id = String(item.id || "").trim() || workerWindowIdFromTimes(startMinutes, endMinutes);
    if (!id || seen.has(id)) return;
    seen.add(id);
    const customName = String(item.name || "").trim() || undefined;
    const label = String(item.label || "").trim() || customName || id;
    const preset = {
      id,
      label,
      start: startMinutes,
      end: endMinutes,
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
    };
    if (customName) preset.name = customName;
    out.push(preset);
  });
  return out.sort(
    (a, b) =>
      (a.order ?? 0) - (b.order ?? 0) ||
      a.start - b.start ||
      a.end - b.end ||
      String(a.label).localeCompare(String(b.label), "he"),
  );
}

export function normalizeShiftModels(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, index) => {
      if (!item || typeof item !== "object") return null;
      const id = String(item.id || "").trim();
      const name = String(item.name || "").trim();
      const startMinutes = Number(item.startMinutes);
      const endMinutes = Number(item.endMinutes);
      if (!id || !name) return null;
      if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes))
        return null;
      return {
        id,
        name,
        startMinutes: Math.max(0, Math.round(startMinutes)),
        endMinutes: Math.max(0, Math.round(endMinutes)),
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
        ...(item.isSpecial ? { isSpecial: true } : {}),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
}

export function normalizeLane(l) {
  const std = Number(l?.staffingStandard);
  const staffingStandard =
    Number.isInteger(std) && std >= 1 && std <= 5 ? std : 1;
  return {
    id: l.id,
    name: l.name || "",
    staffingStandard,
    requiredCertifications: uniqueLabels(l.requiredCertifications),
    intensity:
      l.intensity === "easy" ||
      l.intensity === "hard" ||
      l.intensity === "medium"
        ? l.intensity
        : "medium",
    afternoonHandoff: Boolean(l.afternoonHandoff),
    roundsDisabled: Boolean(l.roundsDisabled),
    ...(Array.isArray(l.activeHours) && l.activeHours.length > 0
      ? {
          activeHours: l.activeHours
            .map((h) => ({
              start: Math.trunc(Number(h?.start)),
              end: Math.trunc(Number(h?.end)),
            }))
            .filter(
              (h) =>
                Number.isFinite(h.start) &&
                Number.isFinite(h.end) &&
                h.start >= 0 &&
                h.end <= 36 * 60 &&
                h.end > h.start,
            ),
        }
      : {}),
  };
}

export function normalizeCustomsBrokerContact(c, brokerId) {
  if (!c || typeof c !== "object") return null;
  let digits = String(c.phoneDigits || c.phone || "").replace(/\D/g, "");
  if (digits.length === 9 && digits.startsWith("5")) digits = `0${digits}`;
  if (digits.length === 8 && /^[23489]/.test(digits)) digits = `0${digits}`;
  if (digits.length < 9 || digits.length > 10 || !digits.startsWith("0")) {
    return null;
  }
  const id = String(c.id || "").trim() || `${brokerId}-${digits}`;
  let phone = String(c.phone || "").trim();
  if (!phone) {
    phone =
      digits.length === 10
        ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
        : `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  return {
    id,
    name: String(c.name || "").trim(),
    phone,
    phoneDigits: digits,
  };
}

export function normalizeCustomsBrokersList(list) {
  const raw = Array.isArray(list) ? list : [];
  if (raw.length === 0) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id || "").trim();
    const name = String(item.name || "").trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const contacts = [];
    const phoneSeen = new Set();
    for (const c of Array.isArray(item.contacts) ? item.contacts : []) {
      const n = normalizeCustomsBrokerContact(c, id);
      if (!n || phoneSeen.has(n.phoneDigits)) continue;
      phoneSeen.add(n.phoneDigits);
      contacts.push(n);
    }
    out.push({ id, name, contacts });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return out;
}

export function normalizeData(raw, fallbackKind = "selector") {
  const kind =
    fallbackKind === "inspector" ||
    fallbackKind === "security" ||
    fallbackKind === "roster"
      ? fallbackKind
      : "selector";
  const briefingSections = Array.isArray(raw?.briefingSections)
    ? raw.briefingSections
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const id = String(s.id || "").trim();
          const title = String(s.title || "").trim();
          if (!id || !title) return null;
          const order = Number(s.order);
          return {
            id,
            title,
            body: String(s.body || "").trim(),
            order: Number.isFinite(order) ? order : 0,
            updatedAt: String(s.updatedAt || new Date().toISOString()),
            ...(typeof s.updatedBy === "string" && s.updatedBy.trim()
              ? { updatedBy: s.updatedBy.trim() }
              : {}),
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.order - b.order)
    : [];

  const questionBank = Array.isArray(raw?.questionBank)
    ? raw.questionBank
        .map((q) => {
          if (!q || typeof q !== "object") return null;
          const id = String(q.id || "").trim();
          const prompt = String(q.prompt || "").trim();
          let answer = String(q.answer || "").trim();
          if (!answer) {
            const options = Array.isArray(q.options)
              ? q.options.map((x) => String(x ?? "").trim()).filter(Boolean)
              : [];
            if (options.length > 0) {
              let correctIndex = Math.trunc(Number(q.correctIndex));
              if (!Number.isFinite(correctIndex) || correctIndex < 0) {
                correctIndex = 0;
              }
              if (correctIndex >= options.length) correctIndex = 0;
              const picked = options[correctIndex] || "";
              const explanation = String(q.explanation || "").trim();
              answer = explanation ? `${picked} — ${explanation}` : picked;
            } else {
              answer = String(q.explanation || "").trim();
            }
          }
          if (!id || !prompt || !answer) return null;
          const order = Number(q.order);
          return {
            id,
            prompt,
            answer,
            order: Number.isFinite(order) ? order : 0,
            updatedAt: String(q.updatedAt || new Date().toISOString()),
            ...(typeof q.updatedBy === "string" && q.updatedBy.trim()
              ? { updatedBy: q.updatedBy.trim() }
              : {}),
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.order - b.order)
    : [];

  const validIncidentSeverities = new Set(['low', 'medium', 'high', 'critical']);
  const validIncidentStatuses = new Set([
    'pending_approval',
    'rejected',
    'open',
    'in_progress',
    'resolved',
  ]);
  const incidents = Array.isArray(raw?.incidents)
    ? raw.incidents
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const id = String(item.id || '').trim();
          const title = String(item.title || '').trim();
          const description = String(item.description || '').trim();
          if (!id || !title || !description) return null;
          const now = new Date().toISOString();
          return {
            id,
            kind:
              item.kind === 'fault' || item.kind === 'event'
                ? item.kind
                : /תקלה|תקלת|תקלות|כשל|כישלון|לא עובד|אינו עובד|לא פועל|אינו פועל|לא נפתח|לא נסגר|נשבר|שבור|קלקול|פגום|דליפה|נזילה|תקוע|תקיעה|קצר חשמלי|אין מתח|ציוד תקול/.test(
                    `${title} ${description}`,
                  )
                  ? 'fault'
                  : 'event',
            title,
            description,
            severity: validIncidentSeverities.has(item.severity)
              ? item.severity
              : 'medium',
            status: validIncidentStatuses.has(item.status)
              ? item.status
              : 'open',
            ...(typeof item.laneId === 'string' && item.laneId.trim()
              ? { laneId: item.laneId.trim() }
              : {}),
            ...(typeof item.shiftDate === 'string' && item.shiftDate.trim()
              ? { shiftDate: item.shiftDate.trim() }
              : {}),
            ...(typeof item.shiftType === 'string'
              ? { shiftType: item.shiftType }
              : {}),
            ...(typeof item.handlingNotes === 'string' && item.handlingNotes.trim()
              ? { handlingNotes: item.handlingNotes.trim() }
              : {}),
            ...(typeof item.reportedByWorkerId === 'string' &&
            item.reportedByWorkerId.trim()
              ? { reportedByWorkerId: item.reportedByWorkerId.trim() }
              : {}),
            ...(typeof item.reportedByName === 'string' && item.reportedByName.trim()
              ? { reportedByName: item.reportedByName.trim() }
              : {}),
            ...(typeof item.approvedBy === 'string' && item.approvedBy.trim()
              ? { approvedBy: item.approvedBy.trim() }
              : {}),
            ...(typeof item.approvedAt === 'string' && item.approvedAt.trim()
              ? { approvedAt: item.approvedAt.trim() }
              : {}),
            ...(typeof item.rejectedBy === 'string' && item.rejectedBy.trim()
              ? { rejectedBy: item.rejectedBy.trim() }
              : {}),
            ...(typeof item.rejectedAt === 'string' && item.rejectedAt.trim()
              ? { rejectedAt: item.rejectedAt.trim() }
              : {}),
            ...(typeof item.rejectionReason === 'string' &&
            item.rejectionReason.trim()
              ? { rejectionReason: item.rejectionReason.trim() }
              : {}),
            createdAt: String(item.createdAt || now),
            createdBy: String(item.createdBy || 'מנהל'),
            updatedAt: String(item.updatedAt || item.createdAt || now),
            updatedBy: String(item.updatedBy || item.createdBy || 'מנהל'),
          };
        })
        .filter(Boolean)
    : [];

  const lanes = Array.isArray(raw?.lanes) ? raw.lanes.map(normalizeLane) : [];
  const gateIdx = lanes.findIndex(
    (l) => String(l.name || "").trim() === "מנהל שער",
  );
  if (gateIdx < 0) {
    lanes.push({
      id: randomUUID(),
      name: "מנהל שער",
      staffingStandard: 1,
      requiredCertifications: [],
      intensity: "medium",
      afternoonHandoff: false,
    });
  } else {
    const gate = lanes[gateIdx];
    lanes[gateIdx] = {
      ...gate,
      name: "מנהל שער",
      staffingStandard: 1,
      intensity: "medium",
    };
  }

  return {
    workers: Array.isArray(raw?.workers)
      ? raw.workers.map((worker) => normalizeWorker(worker, kind))
      : [],
    lanes,
    history: Array.isArray(raw?.history)
      ? raw.history.map(sanitizeShiftSchedule).filter(Boolean)
      : [],
    certificationsCatalog: Array.isArray(raw?.certificationsCatalog)
      ? uniqueLabels(raw.certificationsCatalog)
      : [],
    briefingSections,
    questionBank,
    incidents,
    customsBrokers: normalizeCustomsBrokersList(raw?.customsBrokers),
    shiftModels: normalizeShiftModels(raw?.shiftModels),
    workerWindowPresets: normalizeWorkerWindowPresets(raw?.workerWindowPresets),
    revision: Number.isFinite(Number(raw?.revision)) ? Number(raw.revision) : 0,
  };
}

