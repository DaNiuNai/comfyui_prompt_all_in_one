import {
  DndContext,
  DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  ClipboardCopy,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  Heart,
  Languages,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { HotkeyAction, PromptDocument, PromptTag, Settings } from '../types'
import {
  adjustWeight,
  containsChineseText,
  documentFromPrompt,
  filterTagsPreservingLineBreaks,
  formatDocument,
  modelReferenceState,
  reconcilePromptDocument,
  serializeDocument,
  serializeSelection,
  shouldTranslateToChinese,
  unwrapWeight,
  wrapTag
} from '../utils/prompt'
import { rectanglesIntersect, reorderTags } from '../utils/tagInteraction'

interface Props {
  document: PromptDocument
  settings: Settings
  models: Record<'checkpoints' | 'loras' | 'embeddings', string[]>
  tagColors?: Record<string, string>
  tagTranslations?: Record<string, string>
  busy: boolean
  rawExpanded: boolean
  onRawExpandedChange: (expanded: boolean) => void
  onChange: (document: PromptDocument) => void
  onCommit: () => void
  onTranslate: (ids: string[]) => Promise<void>
  onFavorite: (ids?: string[]) => Promise<void>
  onCopy: (text: string) => Promise<void>
}

interface ContextMenuState {
  id: string
  x: number
  y: number
}

interface SelectionStart {
  x: number
  y: number
  pointerId: number
  base: Set<string>
}

interface SelectionRectangle {
  left: number
  top: number
  width: number
  height: number
}

type TagAction =
  | 'weight-down'
  | 'weight-up'
  | '()'
  | '[]'
  | '{}'
  | 'translate'
  | 'copy'
  | 'favorite'
  | 'toggle'
  | 'delete'

interface SortableTagProps {
  tag: PromptTag
  selected: boolean
  groupDragging: boolean
  modelState: 'found' | 'missing' | null
  color?: string
  libraryTranslation?: string
  settings: Settings
  editing: boolean
  onFinish: (value?: string) => void
  shouldSuppressClick: () => boolean
  onSelect: (range: boolean) => void
  onGesture: (action: HotkeyAction, event: React.MouseEvent) => void
  onUpdate: (updates: Partial<PromptTag>) => void
  onAction: (action: TagAction) => void
}

function SortableTag({
  tag,
  selected,
  groupDragging,
  modelState,
  color,
  libraryTranslation,
  settings,
  editing,
  onFinish,
  shouldSuppressClick,
  onSelect,
  onGesture,
  onUpdate,
  onAction
}: SortableTagProps) {
  const { t } = useTranslation()
  const clickTimer = useRef<number | undefined>(undefined)
  const gesture = useRef(onGesture)
  gesture.current = onGesture
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: tag.id, disabled: editing })

  const cancelClick = () => window.clearTimeout(clickTimer.current)
  useEffect(() => {
    if (isDragging || editing) cancelClick()
    return cancelClick
  }, [isDragging, editing])

  const classes = [
    'paio-tag',
    selected ? 'selected' : '',
    !tag.enabled ? 'disabled' : '',
    modelState ?? '',
    isDragging ? 'dragging' : '',
    groupDragging ? 'group-dragging' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article
      ref={setNodeRef}
      data-tag-id={tag.id}
      className={classes}
      style={
        {
          transform: CSS.Transform.toString(transform),
          transition,
          '--paio-tag-color': color
        } as React.CSSProperties
      }
    >
      <button
        type="button"
        className="paio-tag-select"
        aria-label={t('common.select')}
        aria-pressed={selected}
        onClick={(event) => onSelect(event.shiftKey)}
      >
        {selected ? <Check /> : !tag.enabled ? <EyeOff /> : null}
      </button>
      <div className="paio-tag-main">
        {editing ? (
          <input
            className="paio-tag-input"
            defaultValue={tag.text}
            autoFocus
            onFocus={(event) => event.target.select()}
            onBlur={(event) => onFinish(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.blur()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                onFinish()
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="paio-tag-value"
            title={tag.text}
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            onClick={(event) => {
              cancelClick()
              if (shouldSuppressClick()) return
              if (event.ctrlKey || event.metaKey || event.shiftKey) {
                onSelect(event.shiftKey)
                return
              }
              if (settings.hotkeys.click === 'none') return
              clickTimer.current = window.setTimeout(() => {
                if (!shouldSuppressClick())
                  gesture.current(settings.hotkeys.click, event)
              }, 220)
            }}
            onDoubleClick={(event) => {
              cancelClick()
              if (
                !event.shiftKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !shouldSuppressClick()
              )
                onGesture(settings.hotkeys.double_click, event)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              cancelClick()
              onGesture(settings.hotkeys.right_click, event)
            }}
          >
            <span>{tag.text}</span>
            {!tag.translation && libraryTranslation && (
              <small className="paio-library-translation">
                {libraryTranslation}
              </small>
            )}
          </button>
        )}
        {tag.translation && !editing && (
          <button
            type="button"
            className="paio-translation"
            title={t('editor.restoreOriginal')}
            onClick={() =>
              onUpdate({ text: tag.translation, translation: undefined })
            }
          >
            {tag.translation}
          </button>
        )}
        {modelState && (
          <small className={`model-${modelState}`}>
            {t(`models.${modelState}`)}
          </small>
        )}
      </div>
      <button
        className="paio-tag-more"
        aria-label={t('common.more')}
        title={t('common.more')}
        aria-haspopup="menu"
        onClick={(event) => {
          cancelClick()
          onGesture('extend', event)
        }}
      >
        <Ellipsis />
      </button>
      {settings.hotkeys.hover === 'extend' && !editing && !isDragging && (
        <div className="paio-quick">
          <button
            title={t('editor.weightDown')}
            aria-label={t('editor.weightDown')}
            onClick={() => onAction('weight-down')}
          >
            <Minus />
          </button>
          <button
            title={t('editor.weightUp')}
            aria-label={t('editor.weightUp')}
            onClick={() => onAction('weight-up')}
          >
            <Plus />
          </button>
        </div>
      )}
    </article>
  )
}

export function TagEditor({
  document,
  settings,
  models,
  tagColors = {},
  tagTranslations = {},
  busy,
  rawExpanded,
  onRawExpandedChange,
  onChange,
  onCommit,
  onTranslate,
  onFavorite,
  onCopy
}: Props) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [lastSelected, setLastSelected] = useState<string | null>(null)
  const [newTag, setNewTag] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [selectionRectangle, setSelectionRectangle] =
    useState<SelectionRectangle | null>(null)
  const selectionStart = useRef<SelectionStart | null>(null)
  const suppressClicksUntil = useRef(0)
  const tagAreaRef = useRef<HTMLDivElement | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const previousTags = useRef(document.tags)
  useLayoutEffect(() => {
    const area = tagAreaRef.current
    const previous = previousTags.current
    const tags = document.tags
    if (
      area &&
      tags.length > previous.length &&
      tags[0]?.id === previous[0]?.id
    )
      area.scrollTop = area.scrollHeight
    previousTags.current = tags
  }, [document.tags])

  const tagIds = useMemo(
    () => document.tags.map((tag) => tag.id),
    [document.tags]
  )
  const prompt = useMemo(
    () => serializeDocument(document, settings),
    [document, settings]
  )
  const [draft, setDraft] = useState<string | null>(null)
  const rawPrompt = draft ?? prompt
  const menuRef = useRef<HTMLDivElement>(null)
  const menuTag = document.tags.find((tag) => tag.id === contextMenu?.id)

  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!contextMenu || !menu) return
    const x = Math.max(
      6,
      Math.min(contextMenu.x, window.innerWidth - menu.offsetWidth - 6)
    )
    const y = Math.max(
      6,
      Math.min(contextMenu.y, window.innerHeight - menu.offsetHeight - 6)
    )
    menu.style.left = x + 'px'
    menu.style.top = y + 'px'
    menu.focus({ preventScroll: true })
  }, [contextMenu])

  useEffect(() => {
    const ids = new Set(tagIds)
    setSelected((current) =>
      [...current].some((id) => !ids.has(id))
        ? new Set([...current].filter((id) => ids.has(id)))
        : current
    )
    if (lastSelected && !ids.has(lastSelected)) setLastSelected(null)
    if (contextMenu && !ids.has(contextMenu.id)) setContextMenu(null)
    if (editingId && !ids.has(editingId)) setEditingId(null)
  }, [tagIds, editingId, lastSelected, contextMenu])

  useEffect(() => {
    if (!contextMenu) return
    const close = (event: Event) => {
      if (
        event.target instanceof Node &&
        menuRef.current?.contains(event.target)
      )
        return
      setContextMenu(null)
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('focusin', close)
    window.addEventListener('pointerdown', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('focusin', close)
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('blur', close)
    }
  }, [contextMenu])

  const changeTags = (tags: PromptTag[]) => onChange({ version: 1, tags })

  const commitRawPrompt = () => {
    if (rawPrompt !== prompt) {
      const next = reconcilePromptDocument(document, rawPrompt, settings, true)
      setDraft(serializeDocument(next, settings))
      onChange(next)
    }
    onCommit()
  }

  useEffect(() => {
    if (prompt === draft) setDraft(null)
  }, [prompt, draft])

  const updateTag = (id: string, updates: Partial<PromptTag>) =>
    changeTags(
      document.tags.map((tag) => (tag.id === id ? { ...tag, ...updates } : tag))
    )

  const updateSelected = (updates: Partial<PromptTag>) =>
    changeTags(
      document.tags.map((tag) =>
        selected.has(tag.id) ? { ...tag, ...updates } : tag
      )
    )

  const addTag = () => {
    const additions = documentFromPrompt(newTag, settings.separator).tags
    if (!additions.length) return
    changeTags([...document.tags, ...additions])
    setNewTag('')
    if (settings.auto_translate_on_add) {
      const ids = additions
        .filter(({ text }) => {
          if (modelReferenceState(text, models)) return false
          return (
            containsChineseText(text) ||
            (shouldTranslateToChinese(text, settings) &&
              !tagTranslations[unwrapWeight(text)])
          )
        })
        .map((tag) => tag.id)
      if (ids.length) void onTranslate(ids)
    }
  }

  const removeIds = (ids: ReadonlySet<string>) => {
    if (!ids.size) return
    changeTags(
      filterTagsPreservingLineBreaks(document.tags, (tag) => !ids.has(tag.id))
    )
    setSelected((current) => new Set([...current].filter((id) => !ids.has(id))))
  }

  const toggleSelected = (id: string, range: boolean) => {
    setSelected((current) => {
      if (range && lastSelected) {
        const from = document.tags.findIndex((tag) => tag.id === lastSelected)
        const to = document.tags.findIndex((tag) => tag.id === id)
        if (from >= 0 && to >= 0) {
          const next = new Set(current)
          document.tags
            .slice(Math.min(from, to), Math.max(from, to) + 1)
            .forEach((tag) => next.add(tag.id))
          return next
        }
      }
      const next = new Set(current)
      if (current.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    if (!range || !lastSelected) setLastSelected(id)
  }

  const copyTags = (ids: ReadonlySet<string>) => {
    const value = serializeSelection(document, ids, settings)
    if (value) void onCopy(value)
  }

  const performTagAction = (id: string, action: TagAction) => {
    const tag = document.tags.find((item) => item.id === id)
    if (!tag) return
    if (
      action === 'weight-down' ||
      action === 'weight-up' ||
      action === '()' ||
      action === '[]' ||
      action === '{}'
    ) {
      const transform = (text: string) =>
        action === 'weight-up' || action === 'weight-down'
          ? adjustWeight(text, action === 'weight-up' ? 0.1 : -0.1)
          : wrapTag(text, action)
      updateTag(id, {
        text: transform(tag.text),
        translation: tag.translation && transform(tag.translation)
      })
    }
    if (action === 'translate') void onTranslate([id])
    if (action === 'copy') copyTags(new Set([id]))
    if (action === 'favorite') void onFavorite([id])
    if (action === 'toggle') updateTag(id, { enabled: !tag.enabled })
    if (action === 'delete') removeIds(new Set([id]))
  }

  const runGesture = (
    action: HotkeyAction,
    id: string,
    event: React.MouseEvent
  ) => {
    if (action === 'edit') setEditingId(id)
    if (action === 'disable') performTagAction(id, 'toggle')
    if (action === 'extend') {
      const target = event.currentTarget || (event.target as HTMLElement)
      const rect = target.getBoundingClientRect()
      setContextMenu({
        id,
        x: event.clientX || rect.left,
        y: event.clientY || rect.bottom
      })
    }
  }

  const handleDragEnd = (event: DragEndEvent) => {
    suppressClicksUntil.current = Date.now() + 200
    setDraggingId(null)
    const activeId = String(event.active.id)
    const overId = event.over ? String(event.over.id) : null
    if (!overId) return
    const tags = reorderTags(document.tags, activeId, overId, selected)
    if (tags !== document.tags) changeTags(tags)
  }

  const handleEditorKey = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    if (isInput || event.nativeEvent.isComposing || draggingId) return
    if (event.ctrlKey && event.key === 'Enter') {
      event.preventDefault()
      onCommit()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      setSelected(new Set(tagIds))
    }
    if (event.key === 'Escape') {
      if (contextMenu) setContextMenu(null)
      else {
        setSelected(new Set())
        setLastSelected(null)
      }
    }
    if (event.key === 'Delete' && selected.size) {
      event.preventDefault()
      removeIds(selected)
    }
  }

  const beginMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType === 'touch') return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (event.clientX - bounds.left > event.currentTarget.clientWidth) return
    const target = event.target as HTMLElement
    if (target.closest('[data-tag-id], button, input, textarea')) return
    setLastSelected(null)
    const base =
      event.ctrlKey || event.metaKey ? new Set(selected) : new Set<string>()
    if (!event.ctrlKey && !event.metaKey) setSelected(new Set())
    selectionStart.current = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      base
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.focus({ preventScroll: true })
  }

  const moveMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = selectionStart.current
    const container = tagAreaRef.current
    if (!start || !container || start.pointerId !== event.pointerId) return
    if (
      !selectionRectangle &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4
    )
      return

    const selection = {
      left: Math.min(start.x, event.clientX),
      top: Math.min(start.y, event.clientY),
      right: Math.max(start.x, event.clientX),
      bottom: Math.max(start.y, event.clientY)
    }
    const containerRect = container.getBoundingClientRect()
    setSelectionRectangle({
      left: selection.left - containerRect.left + container.scrollLeft,
      top: selection.top - containerRect.top + container.scrollTop,
      width: selection.right - selection.left,
      height: selection.bottom - selection.top
    })
    const next = new Set(start.base)
    container
      .querySelectorAll<HTMLElement>('[data-tag-id]')
      .forEach((element) => {
        const rect = element.getBoundingClientRect()
        if (rectanglesIntersect(selection, rect)) {
          const id = element.dataset.tagId
          if (id) next.add(id)
        }
      })
    setSelected(next)
  }

  const endMarquee = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = selectionStart.current
    if (!start || start.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    selectionStart.current = null
    setSelectionRectangle(null)
  }

  const allSelected =
    selected.size === document.tags.length && selected.size > 0
  const defaultGestures =
    settings.hotkeys.double_click === 'edit' &&
    settings.hotkeys.right_click === 'disable'

  const menuAction = (action: TagAction) => {
    if (menuTag) performTagAction(menuTag.id, action)
    setContextMenu(null)
  }

  return (
    <section className="paio-editor" onKeyDown={handleEditorKey}>
      <div className="paio-editor-head">
        <strong>
          {t('editor.tags')} <span>{document.tags.length}</span>
        </strong>
        <div className="paio-tools">
          <button
            aria-label={t('editor.rawPrompt')}
            aria-expanded={rawExpanded}
            title={t('editor.rawPrompt')}
            onClick={() => onRawExpandedChange(!rawExpanded)}
          >
            <FileText />
            <span>{t('editor.rawPrompt')}</span>
          </button>
          <button
            title={t('editor.translateAll')}
            aria-label={t('editor.translateAll')}
            disabled={busy || (!tagIds.length && !rawPrompt.trim())}
            onClick={() => void onTranslate(tagIds)}
          >
            <Languages />
          </button>
          <button
            title={t('common.format')}
            aria-label={t('common.format')}
            disabled={!document.tags.length}
            onClick={() => onChange(formatDocument(document))}
          >
            <Sparkles />
          </button>
          <button
            title={t('common.copy')}
            aria-label={t('common.copy')}
            disabled={!prompt}
            onClick={() => void onCopy(prompt)}
          >
            <ClipboardCopy />
          </button>
          <button
            title={t('editor.favoritePrompt')}
            aria-label={t('editor.favoritePrompt')}
            disabled={!prompt}
            onClick={() => void onFavorite()}
          >
            <Heart />
          </button>
        </div>
      </div>
      {rawExpanded && (
        <textarea
          className="paio-raw-prompt"
          value={rawPrompt}
          rows={4}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commitRawPrompt}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Escape') {
              event.preventDefault()
              setDraft(null)
            }
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              commitRawPrompt()
            }
          }}
          placeholder={t('editor.placeholder')}
        />
      )}
      <div
        className="paio-selection-toolbar"
        aria-label={t('editor.batchTools')}
      >
        <button
          className="paio-all"
          aria-pressed={allSelected}
          disabled={!document.tags.length}
          onClick={() => {
            setSelected(allSelected ? new Set() : new Set(tagIds))
            setLastSelected(null)
          }}
        >
          <span>{allSelected && <Check />}</span>
          {selected.size
            ? t('editor.selectedCount', { count: selected.size })
            : t('common.selectAll')}
        </button>
        {selected.size > 0 ? (
          <div className="paio-tools">
            <button
              title={t('common.copy')}
              aria-label={t('common.copy')}
              onClick={() => copyTags(selected)}
            >
              <ClipboardCopy />
            </button>
            <button
              title={t('common.translate')}
              aria-label={t('common.translate')}
              disabled={busy}
              onClick={() => void onTranslate([...selected])}
            >
              <Languages />
            </button>
            <button
              title={t('common.favorite')}
              aria-label={t('common.favorite')}
              onClick={() => void onFavorite([...selected])}
            >
              <Heart />
            </button>
            <button
              title={t('common.disable')}
              aria-label={t('common.disable')}
              onClick={() => updateSelected({ enabled: false })}
            >
              <EyeOff />
            </button>
            <button
              title={t('common.enable')}
              aria-label={t('common.enable')}
              onClick={() => updateSelected({ enabled: true })}
            >
              <Eye />
            </button>
            <button
              title={t('common.delete')}
              aria-label={t('common.delete')}
              className="danger"
              onClick={() => removeIds(selected)}
            >
              <Trash2 />
            </button>
            <button
              aria-label={t('common.clearSelection')}
              title={t('common.clearSelection')}
              onClick={() => {
                setSelected(new Set())
                setLastSelected(null)
              }}
            >
              <X />
            </button>
          </div>
        ) : (
          <small>{t('editor.characters', { count: rawPrompt.length })}</small>
        )}
      </div>

      <div
        ref={tagAreaRef}
        className={`paio-tag-area ${selectionRectangle ? 'selecting' : ''}`}
        tabIndex={0}
        onPointerDown={beginMarquee}
        onPointerMove={moveMarquee}
        onPointerUp={endMarquee}
        onPointerCancel={endMarquee}
        onLostPointerCapture={endMarquee}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={(event) => setDraggingId(String(event.active.id))}
          onDragCancel={() => {
            suppressClicksUntil.current = Date.now() + 200
            setDraggingId(null)
          }}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={tagIds} strategy={rectSortingStrategy}>
            <div className="paio-tag-list">
              {document.tags.length ? (
                document.tags.map((tag) => (
                  <SortableTag
                    key={tag.id}
                    tag={tag}
                    selected={selected.has(tag.id)}
                    groupDragging={
                      !!draggingId &&
                      selected.has(draggingId) &&
                      selected.has(tag.id)
                    }
                    modelState={modelReferenceState(tag.text, models)}
                    color={tagColors[unwrapWeight(tag.text)]}
                    libraryTranslation={
                      tag.localTranslation ??
                      tagTranslations[unwrapWeight(tag.text)]
                    }
                    settings={settings}
                    editing={editingId === tag.id}
                    onFinish={(value) => {
                      setEditingId(null)
                      if (value === undefined) return
                      const text = value.trim()
                      if (!text) removeIds(new Set([tag.id]))
                      else if (text !== tag.text)
                        updateTag(tag.id, {
                          text,
                          translation: undefined,
                          localTranslation: undefined
                        })
                      onCommit()
                    }}
                    shouldSuppressClick={() =>
                      Date.now() < suppressClicksUntil.current
                    }
                    onSelect={(range) => toggleSelected(tag.id, range)}
                    onGesture={(action, event) =>
                      runGesture(action, tag.id, event)
                    }
                    onUpdate={(updates) => updateTag(tag.id, updates)}
                    onAction={(action) => performTagAction(tag.id, action)}
                  />
                ))
              ) : (
                <div className="paio-empty">{t('editor.empty')}</div>
              )}
            </div>
          </SortableContext>
        </DndContext>
        {selectionRectangle && (
          <div
            className="paio-marquee"
            style={selectionRectangle}
            aria-hidden="true"
          />
        )}
      </div>

      {contextMenu &&
        menuTag &&
        createPortal(
          <div
            className="paio-context-menu"
            role="menu"
            tabIndex={-1}
            ref={menuRef}
            aria-label={t('editor.tagTools')}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setContextMenu(null)
              event.stopPropagation()
            }}
          >
            <div className="paio-tools">
              <button
                title={t('editor.weightDown')}
                aria-label={t('editor.weightDown')}
                onClick={() => menuAction('weight-down')}
              >
                <Minus />
              </button>
              <button
                title={t('editor.weightUp')}
                aria-label={t('editor.weightUp')}
                onClick={() => menuAction('weight-up')}
              >
                <Plus />
              </button>
              {(['()', '[]', '{}'] as const).map((pair) => (
                <button
                  key={pair}
                  title={t('editor.wrap', { wrapper: pair })}
                  onClick={() => menuAction(pair)}
                >
                  {pair}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                setEditingId(menuTag.id)
                setContextMenu(null)
              }}
            >
              <Pencil />
              {t('common.edit')}
            </button>
            <button onClick={() => menuAction('toggle')}>
              {menuTag.enabled ? <EyeOff /> : <Eye />}
              {t(menuTag.enabled ? 'common.disable' : 'common.enable')}
            </button>
            <button disabled={busy} onClick={() => menuAction('translate')}>
              <Languages />
              {t('common.translate')}
            </button>
            <button onClick={() => menuAction('copy')}>
              <ClipboardCopy />
              {t('common.copy')}
            </button>
            <button onClick={() => menuAction('favorite')}>
              <Heart />
              {t('common.favorite')}
            </button>
            <button className="danger" onClick={() => menuAction('delete')}>
              <Trash2 />
              {t('common.delete')}
            </button>
          </div>,
          window.document.getElementById('prompt-all-in-one-root') ??
            window.document.body
        )}
      <div className="paio-add-row">
        <textarea
          rows={1}
          value={newTag}
          onChange={(event) => setNewTag(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              addTag()
            }
          }}
          placeholder={t('editor.addPlaceholder')}
        />
        <button
          className="paio-primary"
          disabled={!newTag.trim()}
          onClick={addTag}
        >
          <Plus />
          {t('common.add')}
        </button>
      </div>
      <footer>
        {busy
          ? t('common.working')
          : rawExpanded
            ? t('editor.rawHint')
            : t(defaultGestures ? 'editor.hint' : 'editor.drag')}
      </footer>
    </section>
  )
}
