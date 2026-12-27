export function normalizePathSegments(path: string) {
  return path.split('/').filter(Boolean)
}

function stripWrappingQuotes(path: string) {
  return path.replace(/^[`"'“”]+|[`"'“”]+$/g, '')
}

export function normalizeFrontendFileReference(path: string) {
  const raw = stripWrappingQuotes(String(path || '').trim()).replace(/\\/g, '/')
  if (!raw) return ''

  const normalized = raw.replace(/^\.\//, '').trim()
  if (!normalized) return ''

  const versionPrefixed = normalized.match(/^v\d+(?:\.\d+)?\s+(.+\.[A-Za-z0-9]+)$/i)
  if (versionPrefixed) {
    return versionPrefixed[1].trim()
  }

  const trailingFile = normalized.match(/([A-Za-z0-9_./ -]+\.[A-Za-z0-9]+)$/)
  if (trailingFile) {
    return trailingFile[1].replace(/^\.\//, '').trim()
  }

  return normalized
}

export function isHiddenFromFrontend(path: string) {
  void path
  return false
}

export function filterFrontendVisiblePaths<T extends string>(paths: T[]) {
  const seen = new Set<string>()
  const normalized: string[] = []

  for (const path of paths) {
    const candidate = normalizeFrontendFileReference(path)
    if (!candidate || seen.has(candidate) || isHiddenFromFrontend(candidate)) continue
    seen.add(candidate)
    normalized.push(candidate)
  }

  return normalized as T[]
}
