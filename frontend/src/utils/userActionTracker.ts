export type UserActionPayload = Record<string, unknown>

interface TrackedEvent {
  action: string
  payload: UserActionPayload
  ts: string
}

/**
 * Lightweight frontend interaction tracker for debugging UX flows.
 * Emits to console and a window event bus for optional future collectors.
 */
function dispatchTrackedEvent(entry: TrackedEvent, consoleTag: string) {
  console.info(consoleTag, entry)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app:user-action', { detail: entry }))
  }
}

export function trackUserAction(action: string, payload: UserActionPayload = {}) {
  const entry: TrackedEvent = {
    action,
    payload,
    ts: new Date().toISOString(),
  }
  // Keep logs structured and easy to filter in devtools.
  dispatchTrackedEvent(entry, '[user-action]')
}

export function trackSystemLog(message: string, level: string = 'info', payload: UserActionPayload = {}) {
  const entry: TrackedEvent = {
    action: 'system_log',
    payload: {
      source: 'frontend',
      level,
      message,
      ...payload,
    },
    ts: new Date().toISOString(),
  }
  dispatchTrackedEvent(entry, '[system-log]')
}
