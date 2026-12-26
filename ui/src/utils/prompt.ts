import { PromptDocument, PromptTag, Settings } from '../types'

const NORMALIZED_SEPARATORS = /[，。、；．]/g
const BRACKETS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '<': '>'
}

let nextTagId = 0

const CHINESE_CHARACTER_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u

export function containsChineseText(text: string): boolean {
  return CHINESE_CHARACTER_PATTERN.test(text)
}

export function shouldTranslateToChinese(
  text: string,
  settings: Settings
): boolean {
  return (
    settings.source_language.startsWith('zh_') &&
    settings.target_language.startsWith('en_') &&
    !containsChineseText(text) &&
    /[a-z]/i.test(text)
  )
}

interface PromptPart {
  text: string
  lineBreakBefore: boolean
}

export function createTag(text: string, lineBreakBefore = false): PromptTag {
  nextTagId += 1
  const tag: PromptTag = {
    id: `tag-${Date.now()}-${nextTagId}`,
    text: text.trim(),
    enabled: true
  }
  if (lineBreakBefore) tag.lineBreakBefore = true
  return tag
}

function promptParts(input: string, separator = ''): PromptPart[] {
  const source = input
    .replace(NORMALIZED_SEPARATORS, ',')
    .replace(/\t|\r/g, '\n')
    .replace(/\n+/g, '\n')
  const result: PromptPart[] = []
  const stack: string[] = []
  let buffer = ''
  let escaped = false
  let lineBreakBeforeNext = false

  const flush = () => {
    const value = buffer.trim()
    if (value) {
      result.push({
        text: value,
        lineBreakBefore: result.length > 0 && lineBreakBeforeNext
      })
      lineBreakBeforeNext = false
    }
    buffer = ''
  }

  const delimiter = separator.trim().replace(NORMALIZED_SEPARATORS, ',')
  for (let i = 0; i < source.length; i++) {
    const character = source[i]
    if (escaped) {
      buffer += character
      escaped = false
      continue
    }
    if (character === '\\') {
      buffer += character
      escaped = true
      continue
    }
    if (delimiter && !stack.length && source.startsWith(delimiter, i)) {
      flush()
      i += delimiter.length - 1
      continue
    }
    if (BRACKETS[character]) {
      stack.push(BRACKETS[character])
      buffer += character
      continue
    }
    if (stack[stack.length - 1] === character) {
      stack.pop()
      buffer += character
      continue
    }
    if ((character === ',' || character === '\n') && stack.length === 0) {
      flush()
      if (character === '\n' && result.length > 0) lineBreakBeforeNext = true
      continue
    }
    buffer += character
  }
  flush()
  return result
}

export function splitPrompt(input: string): string[] {
  return promptParts(input).map((part) => part.text)
}

export function documentFromPrompt(
  prompt: string,
  separator = ''
): PromptDocument {
  return {
    version: 1,
    tags: promptParts(prompt, separator).map((part) =>
      createTag(part.text, part.lineBreakBefore)
    )
  }
}

export function isPromptDocument(value: unknown): value is PromptDocument {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<PromptDocument>
  if (candidate.version !== 1 || !Array.isArray(candidate.tags)) return false
  const ids = new Set<string>()
  for (const tag of candidate.tags) {
    if (
      !tag ||
      typeof tag.id !== 'string' ||
      !tag.id ||
      ids.has(tag.id) ||
      typeof tag.text !== 'string' ||
      typeof tag.enabled !== 'boolean' ||
      (tag.translation !== undefined && typeof tag.translation !== 'string') ||
      (tag.localTranslation !== undefined &&
        typeof tag.localTranslation !== 'string') ||
      (tag.lineBreakBefore !== undefined &&
        typeof tag.lineBreakBefore !== 'boolean')
    )
      return false
    ids.add(tag.id)
  }
  return true
}

function blacklistFor(settings: Settings) {
  return new Set(settings.blacklist.map((item) => item.trim().toLowerCase()))
}

export function serializeDocument(
  document: PromptDocument,
  settings: Settings
): string {
  const blacklist = blacklistFor(settings)
  const separator = settings.auto_remove_space
    ? settings.separator.trimEnd() + ' '
    : settings.separator
  let prompt = ''
  let pendingLineBreak = false

  document.tags.forEach((tag) => {
    if (tag.lineBreakBefore) pendingLineBreak = true
    const value = tag.text.trim()
    if (
      !tag.enabled ||
      !value ||
      blacklist.has(unwrapWeight(value).toLowerCase())
    )
      return
    if (prompt) prompt += pendingLineBreak ? '\n' : separator
    prompt += value
    pendingLineBreak = false
  })

  return prompt && settings.trailing_comma ? `${prompt.trimEnd()},` : prompt
}

export function serializeSelection(
  document: PromptDocument,
  ids: ReadonlySet<string>,
  settings: Settings
) {
  const tags = filterTagsPreservingLineBreaks(document.tags, (tag) =>
    ids.has(tag.id)
  )
  for (const tag of tags) tag.enabled = true
  return serializeDocument(
    { version: 1, tags },
    { ...settings, blacklist: [], trailing_comma: false }
  )
}

export function replaceTranslatedTags(
  document: PromptDocument,
  translations: ReadonlyMap<string, string>,
  preserveCase = false,
  localOnly: ReadonlySet<string> = new Set()
): PromptDocument {
  return {
    version: 1,
    tags: document.tags.map((tag) => {
      const translated = translations.get(tag.id)
      if (translated === undefined || !translated.trim()) return tag
      if (localOnly.has(tag.id)) {
        const localTranslation = translated.trim()
        if (
          localTranslation === tag.text ||
          localTranslation === tag.localTranslation
        )
          return tag
        return { ...tag, localTranslation, translation: undefined }
      }
      const translatedText = preserveCase
        ? translated.trim()
        : translated.trim().toLowerCase()
      if (translatedText === tag.text) return tag
      return {
        ...tag,
        text: translatedText,
        localTranslation: undefined,
        translation: tag.translation ?? tag.text
      }
    })
  }
}

export function reconcilePromptDocument(
  stored: unknown,
  prompt: string,
  settings: Settings,
  preserveHidden = false
): PromptDocument {
  if (!isPromptDocument(stored))
    return documentFromPrompt(prompt, settings.separator)
  if (serializeDocument(stored, settings) === prompt) return stored
  const next = documentFromPrompt(prompt, settings.separator)
  const previous = new Map<string, PromptTag[]>()
  for (const tag of stored.tags) {
    if (!tag.enabled) continue
    const key = tag.text.trim()
    const matches = previous.get(key)
    if (matches) matches.push(tag)
    else previous.set(key, [tag])
  }
  let matched = false
  for (const tag of next.tags) {
    const old = previous.get(tag.text)?.shift()
    if (!old) continue
    matched = true
    tag.id = old.id
    if (old.translation) tag.translation = old.translation
    if (old.localTranslation) tag.localTranslation = old.localTranslation
  }
  if (matched || preserveHidden) {
    const blacklist = blacklistFor(settings)
    stored.tags.forEach((tag, index) => {
      if (
        !tag.enabled ||
        (blacklist.has(unwrapWeight(tag.text).toLowerCase()) &&
          !next.tags.some((item) => item.id === tag.id))
      ) {
        next.tags.splice(index, 0, tag)
      }
    })
  }
  return next
}

export function filterTagsPreservingLineBreaks(
  tags: PromptTag[],
  keep: (tag: PromptTag, index: number) => boolean
): PromptTag[] {
  const result: PromptTag[] = []
  let pendingLineBreak = false

  tags.forEach((tag, index) => {
    if (tag.lineBreakBefore) pendingLineBreak = true
    if (!keep(tag, index)) return

    const next = { ...tag }
    if (result.length > 0 && pendingLineBreak) next.lineBreakBefore = true
    else delete next.lineBreakBefore
    result.push(next)
    pendingLineBreak = false
  })

  return result
}

export function formatDocument(document: PromptDocument): PromptDocument {
  const seen = new Set<string>()
  const formatted = document.tags.map((tag) => ({
    ...tag,
    text: tag.text.trim().replace(/\s+/g, ' ')
  }))
  const enabled = new Set(
    formatted.filter((tag) => tag.enabled).map((tag) => tag.text.toLowerCase())
  )
  return {
    version: 1,
    tags: filterTagsPreservingLineBreaks(formatted, (tag) => {
      const key = tag.text.toLowerCase()
      if (!key || seen.has(key) || (!tag.enabled && enabled.has(key)))
        return false
      seen.add(key)
      return true
    })
  }
}

export function adjustWeight(text: string, delta: number): string {
  const value = text.trim()
  const lora = /^(<lora:[^:>]+)(?::(-?\d*\.?\d+))?>$/i.exec(value)
  const weighted = /^\(([\s\S]*):\s*(-?\d*\.?\d+)\)$/.exec(value)
  const weight = Number(
    (Number(lora?.[2] ?? weighted?.[2] ?? 1) + delta).toFixed(6)
  )
  if (lora) return `${lora[1]}:${weight}>`
  return `(${weighted?.[1] ?? value}:${weight})`
}

export function wrapTag(text: string, wrapper: '()' | '[]' | '{}'): string {
  const [start, end] = wrapper
  return `${start}${text.trim()}${end}`
}

export function unwrapWeight(text: string): string {
  let value = text.trim()
  while (
    value.length > 1 &&
    '([{'.includes(value[0]) &&
    BRACKETS[value[0]] === value[value.length - 1]
  ) {
    value = value
      .slice(1, -1)
      .replace(/:\s*-?\d*\.?\d+$/, '')
      .trim()
  }
  return value
}

function normalizedModelNames(names: string[]): Set<string> {
  return new Set(
    names.flatMap((name) => {
      const normalized = name.replace(/\\/g, '/').toLowerCase()
      const parts = normalized.split('/')
      const basename = parts[parts.length - 1] ?? normalized
      const withoutExtension = basename.replace(
        /\.(safetensors|ckpt|pt|bin)$/i,
        ''
      )
      const pathWithoutExtension = normalized.replace(
        /\.(safetensors|ckpt|pt|bin)$/i,
        ''
      )
      return [normalized, basename, withoutExtension, pathWithoutExtension]
    })
  )
}

export function modelReferenceState(
  text: string,
  models: Record<'checkpoints' | 'loras' | 'embeddings', string[]>
): 'found' | 'missing' | null {
  const tag = unwrapWeight(text)
  const lora = /<lora:([^:>]+)/i.exec(tag)
  const embedding = /^embedding:(.+)$/i.exec(tag)
  const checkpoint = /^checkpoint:(.+)$/i.exec(tag)
  const reference = lora ?? embedding ?? checkpoint
  if (!reference) return null
  const names = lora
    ? models.loras
    : embedding
      ? models.embeddings
      : models.checkpoints
  const name = reference[1].trim().replace(/\\/g, '/').toLowerCase()
  return normalizedModelNames(names).has(name) ? 'found' : 'missing'
}
