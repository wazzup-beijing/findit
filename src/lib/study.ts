export interface StudyTrial {
  id: string
  participant: string
  audience: 'student' | 'young-professional'
  condition: 'A' | 'B'
  task: 'meeting' | 'consultation'
  order: 1 | 2
  seconds: number
  preparationSeconds: number
  success: boolean
  notes: string
  recordedAt: string
}

export const STUDY_KEY = 'findit-hw3-rag-study-v2'
export const STUDY_CRITERION = 0.25

export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function validateTrial(trial: StudyTrial, existing: StudyTrial[]): string | null {
  if (!/^P\d{2,3}$/.test(trial.participant)) return 'Используйте код P01, P02 и т.д., без имени.'
  if (!(trial.seconds > 0 && trial.seconds <= 120)) return 'Время: больше 0 и не больше 120 секунд.'
  if (!(trial.preparationSeconds >= 0 && Number.isFinite(trial.preparationSeconds))) return 'Укажите время первичного поиска и подготовки.'
  if (!trial.success && trial.seconds !== 120) return 'Для неуспеха фиксируем 120 секунд по плану.'
  const other = existing.filter(t => t.participant === trial.participant)
  if (other.some(t => t.condition === trial.condition)) return 'Это условие участника уже записано. Удалите ошибочную строку перед заменой.'
  if (other.some(t => t.order === trial.order || t.task === trial.task)) return 'Условия участника должны иметь разный порядок и разные задачи.'
  if (other.some(t => t.audience !== trial.audience)) return 'Аудитория участника должна совпадать в двух прогонах.'
  return null
}

export function summarizeStudy(trials: StudyTrial[]) {
  const participants = [...new Set(trials.map(t => t.participant))]
  const pairs = participants.flatMap(participant => {
    const rows = trials.filter(t => t.participant === participant)
    const a = rows.find(t => t.condition === 'A')
    const b = rows.find(t => t.condition === 'B')
    if (rows.length !== 2 || !a || !b || a.order === b.order || a.task === b.task || a.audience !== b.audience) return []
    return [{ participant, a: a.seconds, b: b.seconds, aSuccess: a.success, bSuccess: b.success, reduction: (a.seconds - b.seconds) / a.seconds }]
  })
  const reduction = median(pairs.map(p => p.reduction))
  const successA = pairs.filter(p => p.aSuccess).length
  const successB = pairs.filter(p => p.bSuccess).length
  const accuracyA = pairs.length ? successA / pairs.length : null
  const accuracyB = pairs.length ? successB / pairs.length : null
  const accuracyGain = pairs.length ? (successB - successA) / pairs.length : null
  const reached = accuracyGain !== null && accuracyGain >= STUDY_CRITERION && (accuracyB ?? 0) >= 0.75
  return {
    participants: participants.length, completePairs: pairs.length,
    incompleteParticipants: participants.length - pairs.length,
    medianA: median(pairs.map(p => p.a)), medianB: median(pairs.map(p => p.b)),
    medianIndividualReduction: reduction, successA, successB,
    accuracyA, accuracyB, accuracyGain,
    criterionReached: pairs.length ? reached : null,
    conclusion: !pairs.length ? 'Гипотеза не проверена: нет полных парных замеров.'
      : pairs.length < 4 ? 'Предварительные данные: меньше запланированных 4 участников.'
      : reached ? 'Критерий достигнут в этой выборке.' : 'Критерий не достигнут в этой выборке.',
    pairs,
  }
}

export function trialsCsv(trials: StudyTrial[]): string {
  const columns: (keyof StudyTrial)[] = ['participant', 'audience', 'condition', 'task', 'order', 'seconds', 'preparationSeconds', 'success', 'notes', 'recordedAt', 'id']
  const cell = (value: unknown) => {
    let text = String(value)
    if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
  }
  return '\uFEFF' + [columns.join(','), ...trials.map(t => columns.map(c => cell(t[c])).join(','))].join('\r\n')
}
