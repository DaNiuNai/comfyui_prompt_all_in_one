import { app } from '@comfyui/app'
import {
  BookOpenText,
  Clock3,
  Heart,
  Layers3,
  Library,
  PanelRight,
  Settings as SettingsIcon,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import './App.css'
import { CollectionPanel } from './components/CollectionPanel'
import { FloatingPanel } from './components/FloatingPanel'
import { GroupLibrary } from './components/GroupLibrary'
import { SettingsPanel } from './components/SettingsPanel'
import { TagEditor } from './components/TagEditor'
import './index.css'
import {
  BootstrapData,
  CollectionKind,
  Polarity,
  PromptDocument,
  PromptNode,
  PromptRecord,
  PromptTag,
  Settings,
  SettingsUpdate
} from './types'
import { promptApi } from './utils/api'
import { isGroupTagGroup } from './utils/groupTags'
import i18n from './utils/i18n'
import { PanelState, loadPanelState, savePanelState } from './utils/panelState'
import {
  containsChineseText,
  createTag,
  documentFromPrompt,
  filterTagsPreservingLineBreaks,
  reconcilePromptDocument,
  replaceTranslatedTags,
  serializeDocument,
  serializeSelection,
  shouldTranslateToChinese,
  unwrapWeight
} from './utils/prompt'

function polarityForNode(node: PromptNode | null): Polarity | null {
  if (node?.type === 'PromptAllInOne_Positive') return 'positive'
  if (node?.type === 'PromptAllInOne_Negative') return 'negative'
  return null
}

function documentForNode(node: PromptNode, settings: Settings) {
  const widget = node.widgets?.find((item) => item.name === 'prompt')
  return reconcilePromptDocument(
    node.properties?.promptAllInOneDocument,
    typeof widget?.value === 'string' ? widget.value : '',
    settings
  )
}

function App({ onReady }: { onReady?: () => void }) {
  const { t } = useTranslation()
  const [data, setData] = useState<BootstrapData | null>(null)
  const [node, setNode] = useState<PromptNode | null>(null)
  const [document, setDocument] = useState(() => documentFromPrompt(''))
  const [panel, setPanel] = useState<PanelState>(() =>
    loadPanelState(window.innerWidth, window.innerHeight)
  )
  const [translating, setTranslating] = useState(false)
  const [savingCredentials, setSavingCredentials] = useState(false)
  const [note, setNote] = useState('')
  const noteTimer = useRef<number>()
  const lastHistory = useRef<Partial<Record<Polarity, string>>>({})
  const [error, setError] = useState('')
  const [binding, setBinding] = useState(0)
  const documentRef = useRef(document)
  const nodeRef = useRef(node)
  const settingsRef = useRef<Settings>()
  const panelRef = useRef(panel)
  const saves = useRef(Promise.resolve())
  const history = useRef(Promise.resolve())
  const translationRequests = useRef(new Map<string, symbol>())
  const polarity = polarityForNode(node)

  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  useEffect(() => {
    const timeout = window.setTimeout(() => savePanelState(panel), 120)
    return () => window.clearTimeout(timeout)
  }, [panel])

  const updatePanel = useCallback((next: PanelState) => {
    panelRef.current = next
    setPanel(next)
  }, [])

  const patchPanel = useCallback(
    (updates: Partial<PanelState>) => {
      updatePanel({ ...panelRef.current, ...updates })
    },
    [updatePanel]
  )

  const notify = useCallback(
    (severity: 'success' | 'error', detail: string) => {
      if (severity === 'success') {
        setNote(detail)
        window.clearTimeout(noteTimer.current)
        noteTimer.current = window.setTimeout(() => setNote(''), 2000)
        return
      }
      app.extensionManager.toast.add({
        severity,
        summary: t('app.title'),
        detail,
        life: 6000
      })
    },
    [t]
  )

  const reportError = useCallback(
    (reason: unknown) =>
      notify(
        'error',
        reason instanceof Error ? reason.message : String(reason)
      ),
    [notify]
  )

  const showDocument = useCallback((next: PromptDocument) => {
    documentRef.current = next
    setDocument(next)
  }, [])

  const reload = useCallback(async () => {
    setError('')
    try {
      const bootstrap = await promptApi.bootstrap()
      await i18n.changeLanguage(bootstrap.settings.language)
      settingsRef.current = bootstrap.settings
      setData(bootstrap)
      if (nodeRef.current)
        showDocument(documentForNode(nodeRef.current, bootstrap.settings))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [showDocument])

  useEffect(() => {
    void reload()
  }, [reload])

  const commitCurrent = useCallback(() => {
    const settings = settingsRef.current
    const side = polarityForNode(nodeRef.current)
    if (!settings || !side) return
    const current = documentRef.current
    const prompt = serializeDocument(current, settings)
    if (!prompt || lastHistory.current[side] === prompt) return
    lastHistory.current[side] = prompt
    history.current = history.current
      .then(async () => {
        const record = await promptApi.addRecord(
          'history',
          side,
          prompt,
          current.tags.map((tag) => tag.text)
        )
        setData((prev) => {
          if (!prev) return prev
          const records = prev.collections.history
          if (records[side].some((item) => item.id === record.id)) return prev
          return {
            ...prev,
            collections: {
              ...prev.collections,
              history: {
                ...records,
                [side]: [...records[side], record].slice(-100)
              }
            }
          }
        })
      })
      .catch((reason) => {
        if (lastHistory.current[side] === prompt)
          delete lastHistory.current[side]
        reportError(reason)
      })
  }, [reportError])

  const finishEditing = useCallback(() => {
    const active = window.document.activeElement
    if (active instanceof HTMLElement && active.closest('.paio-editor'))
      active.blur()
    commitCurrent()
    setNote('')
    translationRequests.current.clear()
    setTranslating(false)
  }, [commitCurrent])

  const close = useCallback(() => {
    finishEditing()
    nodeRef.current = null
    setNode(null)
    patchPanel({ visible: false })
  }, [finishEditing, patchPanel])

  useEffect(() => {
    const openNode = (event: Event) => {
      const next = (event as CustomEvent<PromptNode>).detail
      if (!next) return
      if (nodeRef.current === next && panelRef.current.visible) {
        close()
        return
      }
      if (nodeRef.current) finishEditing()
      setBinding((value) => value + 1)
      setNode(next)
      nodeRef.current = next
      const settings = settingsRef.current
      if (settings) showDocument(documentForNode(next, settings))
      patchPanel({ visible: true })
    }
    const updateNode = (event: Event) => {
      const next = (event as CustomEvent<PromptNode>).detail
      const settings = settingsRef.current
      if (!next || next !== nodeRef.current || !settings) return
      const nextDocument = documentForNode(next, settings)
      if (nextDocument === documentRef.current) return
      next.properties = {
        ...next.properties,
        promptAllInOneDocument: nextDocument
      }
      showDocument(nextDocument)
    }
    const removeNode = (event: Event) => {
      if ((event as CustomEvent<PromptNode>).detail === nodeRef.current) close()
    }
    window.addEventListener('paio:open-node', openNode)
    window.addEventListener('paio:node-updated', updateNode)
    window.addEventListener('paio:node-removed', removeNode)
    onReady?.()
    return () => {
      window.removeEventListener('paio:open-node', openNode)
      window.removeEventListener('paio:node-updated', updateNode)
      window.removeEventListener('paio:node-removed', removeNode)
    }
  }, [close, finishEditing, patchPanel, showDocument, onReady])

  const updateDocument = useCallback(
    (next: PromptDocument, writePrompt = true) => {
      const settings = settingsRef.current
      if (!node || node !== nodeRef.current || !settings) return
      const graph = app.graph as typeof app.graph & {
        beforeChange?: () => void
        afterChange?: () => void
      }
      graph.beforeChange?.()
      showDocument(next)
      node.properties = { ...node.properties, promptAllInOneDocument: next }
      const widget = node.widgets?.find((item) => item.name === 'prompt')
      if (widget && writePrompt)
        widget.value = serializeDocument(next, settings)
      node.setDirtyCanvas?.(true, true)
      graph.afterChange?.()
    },
    [node, showDocument]
  )

  const translateTags = async (ids: string[]) => {
    if (!data || !ids.length) return
    if (
      !data.providers.some(
        (provider) => provider.key === data.settings.translate_provider
      )
    ) {
      notify('error', t('settings.chooseProvider'))
      return
    }
    const wanted = new Set(ids)
    const tags = documentRef.current.tags.filter((tag) => wanted.has(tag.id))
    if (!tags.length) return
    const { settings } = data
    const { source_language: source, target_language: target } = settings
    const forward: PromptTag[] = []
    const reverse: PromptTag[] = []
    for (const tag of tags) {
      if (shouldTranslateToChinese(tag.text, settings)) {
        if (
          containsChineseText(tag.translation ?? '') ||
          library.translations[unwrapWeight(tag.text)]
        )
          continue
        reverse.push({ ...tag, text: unwrapWeight(tag.text) })
      } else forward.push(tag)
    }
    if (!forward.length && !reverse.length) return
    const token = Symbol()
    const requests = translationRequests.current
    for (const tag of tags) requests.set(tag.id, token)
    setTranslating(true)
    try {
      const translated = new Map<string, string>()
      for (const [group, from, to] of [
        [forward, source, target],
        [reverse, target, source]
      ] as const) {
        for (let i = 0; i < group.length; i += 100) {
          const batch = group.slice(i, i + 100)
          const response = await promptApi.translate(
            batch.map((tag) => tag.text),
            settings.translate_provider,
            from,
            to
          )
          if (nodeRef.current !== node) return
          if (
            response.texts.length !== batch.length ||
            response.texts.some((text) => !text.trim())
          )
            throw new Error(t('messages.invalidTranslation'))
          batch.forEach((tag, index) =>
            translated.set(tag.id, response.texts[index])
          )
        }
      }
      const current = documentRef.current
      const values = new Map(current.tags.map((tag) => [tag.id, tag.text]))
      for (const tag of tags) {
        if (requests.get(tag.id) !== token || values.get(tag.id) !== tag.text)
          translated.delete(tag.id)
      }
      if (!translated.size) return
      updateDocument(
        replaceTranslatedTags(
          current,
          translated,
          settings.preserve_translation_case,
          new Set(reverse.map((tag) => tag.id))
        ),
        forward.some((tag) => translated.has(tag.id))
      )
      notify('success', t('messages.translated'))
    } catch (reason) {
      if (tags.some((tag) => requests.get(tag.id) === token))
        reportError(reason)
    } finally {
      for (const tag of tags)
        if (requests.get(tag.id) === token) requests.delete(tag.id)
      setTranslating(requests.size > 0)
    }
  }

  const favoriteTags = async (ids?: string[]) => {
    if (!data || !polarity) return
    const current = documentRef.current
    const selected = ids && new Set(ids)
    const tags = selected
      ? current.tags.filter((tag) => selected.has(tag.id))
      : current.tags
    const prompt = selected
      ? serializeSelection(current, selected, data.settings)
      : serializeDocument(current, data.settings)
    if (!prompt.trim()) return
    try {
      const record = await promptApi.addRecord(
        'favorites',
        polarity,
        prompt,
        tags.map((tag) => tag.text)
      )
      setData((prev) =>
        prev
          ? {
              ...prev,
              collections: {
                ...prev.collections,
                favorites: {
                  ...prev.collections.favorites,
                  [polarity]: [
                    ...prev.collections.favorites[polarity],
                    record
                  ].slice(-1000)
                }
              }
            }
          : prev
      )
      notify('success', t('messages.favorited'))
    } catch (reason) {
      reportError(reason)
    }
  }

  const deleteRecord = async (kind: CollectionKind, record: PromptRecord) => {
    if (!polarity) return
    try {
      await promptApi.deleteRecord(kind, polarity, record.id)
      setData((prev) =>
        prev
          ? {
              ...prev,
              collections: {
                ...prev.collections,
                [kind]: {
                  ...prev.collections[kind],
                  [polarity]: prev.collections[kind][polarity].filter(
                    (item) => item.id !== record.id
                  )
                }
              }
            }
          : prev
      )
    } catch (reason) {
      reportError(reason)
    }
  }

  const saveSettings = (updates: SettingsUpdate) => {
    saves.current = saves.current
      .then(async () => {
        const settings = await promptApi.saveSettings(updates)
        // ComfyUI can call the widget callback synchronously when its value changes.
        settingsRef.current = settings
        setData((prev) => (prev ? { ...prev, settings } : prev))
        if (updates.language) {
          await i18n.changeLanguage(settings.language)
          const { group_tags } = await promptApi.bootstrap()
          setData((prev) => (prev ? { ...prev, group_tags } : prev))
        }
        if (
          [
            'separator',
            'auto_remove_space',
            'trailing_comma',
            'blacklist'
          ].some((key) => key in updates)
        ) {
          updateDocument(documentRef.current)
        }
      })
      .catch(reportError)
    return saves.current
  }

  const saveCredentials = async (
    provider: string,
    config: Record<string, string>
  ) => {
    setSavingCredentials(true)
    try {
      const result = await promptApi.saveCredentials(provider, config)
      setData((prev) =>
        prev
          ? {
              ...prev,
              credentials: {
                ...prev.credentials,
                [provider]: { configured: true, values: result.values }
              }
            }
          : prev
      )
      notify('success', t('messages.saved'))
      return true
    } catch (reason) {
      reportError(reason)
      return false
    } finally {
      setSavingCredentials(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify('success', t('messages.copied'))
    } catch {
      notify('error', t('messages.copyFailed'))
    }
  }

  const selectedTexts = useMemo(
    () => new Set(document.tags.map((tag) => unwrapWeight(tag.text))),
    [document]
  )

  const library = useMemo(() => {
    const colors: Record<string, string> = Object.create(null)
    const translations: Record<string, string> = Object.create(null)
    data?.group_tags.forEach((category) =>
      category.groups.forEach((group) => {
        if (!isGroupTagGroup(group)) return
        const color =
          data.settings.group_tag_colors[`${category.name}||${group.name}`] ||
          group.color
        for (const [tag, local] of Object.entries(group.tags)) {
          if (color) colors[tag] = color
          if (local?.trim()) translations[tag] = local
        }
      })
    )
    return { colors, translations }
  }, [data?.group_tags, data?.settings.group_tag_colors])

  const drawer = panel.drawer
  const expanded = !!drawer || panel.libraryExpanded
  const tabs = [
    ['words', Library],
    ['history', Clock3],
    ['favorites', Heart],
    ['settings', SettingsIcon]
  ] as const
  return (
    <FloatingPanel
      state={panel}
      title={
        <div className="paio-window-title">
          <Layers3 className="paio-logo" />
          <strong>{t('app.title')}</strong>
          {node && polarity && (
            <span className={polarity} title={node.title}>
              {t(`node.${polarity}`, { id: node.id })}
            </span>
          )}
        </div>
      }
      actions={
        <>
          <span className="paio-note" role="status">
            {note}
          </span>
          {polarity && (
            <button
              aria-expanded={expanded}
              title={t('tabs.togglePanel')}
              aria-label={t('tabs.togglePanel')}
              onClick={() =>
                patchPanel({ libraryExpanded: !expanded, drawer: null })
              }
            >
              <PanelRight />
            </button>
          )}
          <button
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={close}
          >
            <X />
          </button>
        </>
      }
      onStateChange={updatePanel}
    >
      {!data ? (
        <div className="paio-empty">
          {error || t('common.loading')}
          {error && (
            <button onClick={() => void reload()}>{t('common.retry')}</button>
          )}
        </div>
      ) : !polarity ? (
        <div className="paio-empty">
          <BookOpenText />
          {t('node.selectHint')}
        </div>
      ) : (
        <div className={`paio-workspace ${expanded ? 'expanded' : ''}`}>
          <TagEditor
            key={binding}
            document={document}
            settings={data.settings}
            models={data.models}
            tagColors={library.colors}
            tagTranslations={library.translations}
            busy={translating}
            rawExpanded={panel.rawExpanded}
            onRawExpandedChange={(rawExpanded) => patchPanel({ rawExpanded })}
            onChange={updateDocument}
            onCommit={commitCurrent}
            onTranslate={translateTags}
            onFavorite={favoriteTags}
            onCopy={copy}
          />
          {expanded && (
            <aside className="paio-drawer">
              <nav className="paio-tabs">
                {tabs.map(([key, Icon]) => (
                  <button
                    key={key}
                    aria-pressed={(drawer ?? 'words') === key}
                    onClick={() => {
                      if (key === 'history') commitCurrent()
                      patchPanel({
                        drawer: key === 'words' ? null : key,
                        libraryExpanded: true
                      })
                    }}
                  >
                    <Icon />
                    {t(`tabs.${key}`)}
                  </button>
                ))}
              </nav>
              {!drawer && (
                <GroupLibrary
                  categories={data.group_tags}
                  colors={data.settings.group_tag_colors}
                  activeGroup={data.settings.active_group}
                  selectedTexts={selectedTexts}
                  onToggle={(text) => {
                    const tags = documentRef.current.tags
                    updateDocument({
                      version: 1,
                      tags: selectedTexts.has(text)
                        ? filterTagsPreservingLineBreaks(
                            tags,
                            (tag) => unwrapWeight(tag.text) !== text
                          )
                        : [...tags, createTag(text)]
                    })
                  }}
                  onActiveChange={(categoryIndex, groupIndex) =>
                    void saveSettings({
                      active_group: {
                        ...data.settings.active_group,
                        categoryIndex,
                        groupIndex
                      }
                    })
                  }
                />
              )}
              {(drawer === 'history' || drawer === 'favorites') && (
                <CollectionPanel
                  key={drawer}
                  kind={drawer}
                  records={data.collections[drawer][polarity]}
                  onUse={(record) => {
                    commitCurrent()
                    updateDocument(
                      documentFromPrompt(record.prompt, data.settings.separator)
                    )
                    patchPanel({ drawer: null })
                  }}
                  onDelete={(record) => deleteRecord(drawer, record)}
                />
              )}
              {drawer === 'settings' && (
                <SettingsPanel
                  settings={data.settings}
                  providers={data.providers}
                  credentials={data.credentials}
                  busy={savingCredentials}
                  onSaveSettings={saveSettings}
                  onSaveCredentials={saveCredentials}
                />
              )}
            </aside>
          )}
        </div>
      )}
    </FloatingPanel>
  )
}

export default App
