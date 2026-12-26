import { act, fireEvent, render, screen, within } from '@testing-library/react'

import { GroupLibrary } from '../components/GroupLibrary'
import { SettingsPanel } from '../components/SettingsPanel'
import { TagEditor } from '../components/TagEditor'
import { Settings } from '../types'
import { documentFromPrompt } from '../utils/prompt'

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`
  })
}))

const settings: Settings = {
  schema_version: 1,
  language: 'en',
  translate_provider: 'myMemory_free',
  source_language: 'zh_CN',
  target_language: 'en_US',
  preserve_translation_case: false,
  auto_translate_on_add: true,
  auto_remove_space: true,
  trailing_comma: false,
  separator: ', ',
  blacklist: [],
  group_tags_translate: true,
  group_tag_colors: {},
  active_group: {},
  hotkeys: {
    click: 'edit',
    double_click: 'disable',
    right_click: 'extend',
    hover: 'extend'
  }
}

function renderEditor(
  overrides: Partial<Parameters<typeof TagEditor>[0]> = {}
) {
  const document = overrides.document ?? documentFromPrompt('first, second')
  const props: Parameters<typeof TagEditor>[0] = {
    document,
    settings,
    models: { checkpoints: [], loras: [], embeddings: [] },
    busy: false,
    rawExpanded: false,
    onRawExpandedChange: jest.fn(),
    onChange: jest.fn(),
    onCommit: jest.fn(),
    onCopy: jest.fn().mockResolvedValue(undefined),
    onTranslate: jest.fn().mockResolvedValue(undefined),
    onFavorite: jest.fn().mockResolvedValue(undefined),
    ...overrides
  }
  return { ...render(<TagEditor {...props} />), props, document }
}

describe('TagEditor', () => {
  it('copies selection with line breaks without enabling disabled tags', () => {
    const document = documentFromPrompt('first\nsecond, third')
    document.tags[2].enabled = false
    const { props } = renderEditor({ document })
    const checkboxes = screen.getAllByLabelText('common.select')
    fireEvent.click(checkboxes[0])
    fireEvent.click(checkboxes[2])
    fireEvent.click(
      within(screen.getByLabelText('editor.batchTools')).getByLabelText(
        'common.copy'
      )
    )
    expect(props.onCopy).toHaveBeenCalledWith('first\nthird')
    expect(document.tags[2].enabled).toBe(false)
  })

  it('toggles individual checkboxes and extends the selection with Shift', () => {
    renderEditor({ document: documentFromPrompt('first, second, third') })
    const [first, second, third] = screen.getAllByLabelText('common.select')
    fireEvent.click(first)
    fireEvent.click(second)
    expect(first).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(second)
    expect(second).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(third, { shiftKey: true })
    expect(screen.getByText('editor.selectedCount:3')).toBeVisible()
    fireEvent.keyDown(third, { key: 'Escape' })
    expect(screen.getByText('common.selectAll')).toBeVisible()
  })

  it('does not submit Chinese IME candidates or apply a cancelled inline edit', () => {
    const { props } = renderEditor()
    const add = screen.getByPlaceholderText('editor.addPlaceholder')
    fireEvent.change(add, { target: { value: '女孩' } })
    fireEvent.keyDown(add, { key: 'Enter', isComposing: true })
    expect(props.onTranslate).not.toHaveBeenCalled()
    fireEvent.contextMenu(screen.getByText('first'), {
      clientX: 80,
      clientY: 80
    })
    fireEvent.click(within(screen.getByRole('menu')).getByText('common.edit'))
    const input = screen.getByDisplayValue('first')
    fireEvent.change(input, { target: { value: '新' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(input).toHaveFocus()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByText('first')).toBeVisible()
    expect(props.onChange).not.toHaveBeenCalled()
    expect(props.onCommit).not.toHaveBeenCalled()
  })

  it('opens a menu from the permanent button and dismisses it using Escape', () => {
    renderEditor()
    fireEvent.click(screen.getAllByLabelText('common.more')[0])
    const menu = screen.getByRole('menu')
    expect(menu).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(menu).not.toBeInTheDocument()
  })

  it('applies a batch disable operation to selected tags', () => {
    const document = documentFromPrompt('masterpiece, <lora:Cinematic:0.8>')
    const onChange = jest.fn()
    renderEditor({
      document,
      onChange,
      models: {
        checkpoints: [],
        loras: ['Cinematic.safetensors'],
        embeddings: []
      }
    })

    fireEvent.click(screen.getAllByRole('button', { name: 'common.select' })[0])
    const toolbar = screen.getByLabelText('editor.batchTools')
    fireEvent.click(
      within(toolbar).getByRole('button', { name: 'common.disable' })
    )

    const changedDocument =
      onChange.mock.calls[onChange.mock.calls.length - 1]?.[0]
    expect(changedDocument.tags[0].enabled).toBe(false)
    expect(screen.getByText('models.found')).toBeInTheDocument()
  })

  it('translates all tags without changing the current selection', () => {
    const { document, props } = renderEditor()
    const [first, second] = screen.getAllByLabelText('common.select')
    fireEvent.click(second)
    fireEvent.click(screen.getByRole('button', { name: 'editor.translateAll' }))

    expect(props.onTranslate).toHaveBeenCalledTimes(1)
    expect(props.onTranslate).toHaveBeenCalledWith(
      document.tags.map((tag) => tag.id)
    )
    expect(first).toHaveAttribute('aria-pressed', 'false')
    expect(second).toHaveAttribute('aria-pressed', 'true')
  })

  it('disables translate all when empty or translating', () => {
    const { rerender, props } = renderEditor({ busy: true })
    expect(screen.getByLabelText('editor.translateAll')).toBeDisabled()
    rerender(
      <TagEditor {...props} busy={false} document={documentFromPrompt('')} />
    )
    expect(screen.getByLabelText('editor.translateAll')).toBeDisabled()
  })

  it('translates exactly the selected tags', () => {
    const document = documentFromPrompt('first, second')
    const onTranslate = jest.fn().mockResolvedValue(undefined)
    renderEditor({ document, onTranslate })

    fireEvent.click(screen.getAllByRole('button', { name: 'common.select' })[1])
    const toolbar = screen.getByLabelText('editor.batchTools')
    fireEvent.click(
      within(toolbar).getByRole('button', { name: 'common.translate' })
    )

    expect(onTranslate).toHaveBeenCalledWith([document.tags[1].id])
  })

  it('restores and clears the original text shown below a translated tag', () => {
    const document = documentFromPrompt('test')
    document.tags[0].translation = '测试'
    const onChange = jest.fn()
    renderEditor({ document, onChange })

    fireEvent.click(screen.getByRole('button', { name: '测试' }))

    const changedDocument = onChange.mock.calls[0]?.[0]
    expect(changedDocument.tags[0].text).toBe('测试')
    expect(changedDocument.tags[0].translation).toBeUndefined()
  })

  it('shows an existing library translation below a matching tag', () => {
    const onChange = jest.fn()
    renderEditor({
      document: documentFromPrompt('1boy, suit, girl'),
      tagTranslations: { suit: '西装' },
      onChange
    })

    expect(screen.getByText('西装')).toHaveClass('paio-library-translation')
    expect(
      screen.queryByRole('button', { name: '西装' })
    ).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('uses library translations for known English tags in mixed additions', () => {
    const onChange = jest.fn()
    const onTranslate = jest.fn().mockResolvedValue(undefined)
    renderEditor({ onChange, onTranslate, tagTranslations: { suit: '西装' } })

    fireEvent.change(screen.getByPlaceholderText('editor.addPlaceholder'), {
      target: { value: '女孩, suit, 男孩' }
    })
    fireEvent.click(screen.getByRole('button', { name: /common.add/ }))

    const changedDocument = onChange.mock.calls[0][0]
    expect(
      changedDocument.tags.slice(-3).map((tag: { text: string }) => tag.text)
    ).toEqual(['女孩', 'suit', '男孩'])
    expect(onTranslate).toHaveBeenCalledWith([
      changedDocument.tags.at(-3).id,
      changedDocument.tags.at(-1).id
    ])
  })

  it('does not automatically translate numbers or model references', () => {
    const { props } = renderEditor()
    fireEvent.change(screen.getByPlaceholderText('editor.addPlaceholder'), {
      target: {
        value: '123, <lora:style:1>, embedding:sample, checkpoint:base'
      }
    })
    fireEvent.click(screen.getByRole('button', { name: /common.add/ }))
    expect(props.onTranslate).not.toHaveBeenCalled()
  })

  it('does not translate newly added tags when auto translation is disabled', () => {
    const onTranslate = jest.fn().mockResolvedValue(undefined)
    renderEditor({
      settings: { ...settings, auto_translate_on_add: false },
      onTranslate
    })

    fireEvent.change(screen.getByPlaceholderText('editor.addPlaceholder'), {
      target: { value: '女孩, Sunlit Courtyard' }
    })
    fireEvent.click(screen.getByRole('button', { name: /common.add/ }))

    expect(onTranslate).not.toHaveBeenCalled()
  })

  it('uses the configured click and double-click gestures', () => {
    jest.useFakeTimers()
    const document = documentFromPrompt('first')
    const onChange = jest.fn()
    renderEditor({ document, onChange })
    const tag = screen.getByRole('button', { name: /first/ })

    fireEvent.click(tag)
    act(() => jest.advanceTimersByTime(230))
    expect(screen.getByDisplayValue('first')).toBeInTheDocument()

    fireEvent.blur(screen.getByDisplayValue('first'))
    fireEvent.doubleClick(screen.getByRole('button', { name: /first/ }))
    expect(
      onChange.mock.calls[onChange.mock.calls.length - 1]?.[0].tags[0].enabled
    ).toBe(false)
    jest.useRealTimers()
  })

  it('opens the raw prompt without changing the document', () => {
    const onRawExpandedChange = jest.fn()
    renderEditor({ onRawExpandedChange })

    fireEvent.click(screen.getByRole('button', { name: 'editor.rawPrompt' }))

    expect(onRawExpandedChange).toHaveBeenCalledWith(true)
  })

  it('keeps commas, spaces, and line breaks in a raw prompt draft', () => {
    const onChange = jest.fn()
    const onCommit = jest.fn()
    renderEditor({ rawExpanded: true, onChange, onCommit })
    const textarea = screen.getByPlaceholderText('editor.placeholder')

    fireEvent.change(textarea, { target: { value: '1boy, ' } })
    expect(textarea).toHaveValue('1boy, ')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(textarea, {
      target: { value: '1boy,  red hair\nsmile' }
    })
    expect(textarea).toHaveValue('1boy,  red hair\nsmile')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.blur(textarea)

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(textarea).toHaveValue('1boy, red hair\nsmile')
    const changedDocument = onChange.mock.calls[0][0]
    expect(
      changedDocument.tags.map((tag: { text: string }) => tag.text)
    ).toEqual(['1boy', 'red hair', 'smile'])
    expect(changedDocument.tags[2].lineBreakBefore).toBe(true)
    expect(
      changedDocument.tags.some((tag: { text: string }) => tag.text === 'BREAK')
    ).toBe(false)
  })

  it('commits a raw prompt once with Ctrl+Enter outside IME composition', () => {
    const onChange = jest.fn()
    const onCommit = jest.fn()
    renderEditor({ rawExpanded: true, onChange, onCommit })
    const textarea = screen.getByPlaceholderText('editor.placeholder')

    fireEvent.change(textarea, { target: { value: 'first\nsecond' } })
    fireEvent.keyDown(textarea, {
      key: 'Enter',
      ctrlKey: true,
      isComposing: true
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true })

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0].tags[1].lineBreakBefore).toBe(true)
  })

  it('keeps a line break when deleting the first tag on that line', () => {
    const document = documentFromPrompt('first\nsecond, third')
    const onChange = jest.fn()
    renderEditor({ document, onChange })

    fireEvent.click(screen.getAllByRole('button', { name: 'common.select' })[1])
    fireEvent.click(
      within(screen.getByLabelText('editor.batchTools')).getByRole('button', {
        name: 'common.delete'
      })
    )

    const changedDocument = onChange.mock.calls[0][0]
    expect(
      changedDocument.tags.map((tag: { text: string }) => tag.text)
    ).toEqual(['first', 'third'])
    expect(changedDocument.tags[1].lineBreakBefore).toBe(true)
  })
})

describe('GroupLibrary', () => {
  it('finds words outside the active group and clears search without changing the category', () => {
    render(
      <GroupLibrary
        categories={[
          { name: '人物', groups: [{ name: '对象', tags: { girl: '女孩' } }] },
          {
            name: '服饰',
            groups: [{ name: '上衣', tags: { red_dress: '红裙子' } }]
          }
        ]}
        colors={{}}
        activeGroup={{ categoryIndex: 100 }}
        selectedTexts={new Set()}
        onToggle={jest.fn()}
        onActiveChange={jest.fn()}
      />
    )
    const input = screen.getByPlaceholderText('library.search')
    expect(screen.getByText('girl')).toBeVisible()
    fireEvent.change(input, { target: { value: 'red dress' } })
    expect(screen.getByText('红裙子')).toBeVisible()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.getByText('girl')).toBeVisible()
  })

  it('skips wrap entries and falls back to the first selectable group', () => {
    const onActiveChange = jest.fn()
    render(
      <GroupLibrary
        categories={[
          {
            name: '汉服',
            groups: [
              { type: 'wrap' },
              {
                name: '唐风',
                tags: { 'tang style': '唐风' }
              }
            ]
          }
        ]}
        colors={{}}
        activeGroup={{ categoryIndex: 0, groupIndex: 0 }}
        selectedTexts={new Set()}
        onToggle={jest.fn()}
        onActiveChange={onActiveChange}
      />
    )

    expect(screen.getByRole('button', { name: /tang style/ })).toBeVisible()
    expect(screen.getByRole('button', { name: '唐风' })).toHaveClass('active')

    fireEvent.click(screen.getByRole('button', { name: '汉服' }))
    expect(onActiveChange).toHaveBeenCalledWith(0, 1)
  })

  it('filters bilingual entries and toggles the English prompt word', () => {
    const onToggle = jest.fn()
    render(
      <GroupLibrary
        categories={[
          {
            name: '人物',
            groups: [
              {
                name: '对象',
                tags: { '1girl': '1女孩', '1boy': '1男孩' }
              }
            ]
          }
        ]}
        colors={{ '人物||对象': 'rgba(255, 0, 0, 0.2)' }}
        activeGroup={{}}
        selectedTexts={new Set(['1girl'])}
        onToggle={onToggle}
        onActiveChange={jest.fn()}
      />
    )

    fireEvent.change(screen.getByPlaceholderText('library.search'), {
      target: { value: '女孩' }
    })
    const word = screen.getByRole('button', { name: /1girl/ })
    fireEvent.click(word)

    expect(word).toHaveAttribute('aria-pressed', 'true')
    expect(onToggle).toHaveBeenCalledWith('1girl')
    expect(
      screen.queryByRole('button', { name: /1boy/ })
    ).not.toBeInTheDocument()
  })
})

describe('SettingsPanel', () => {
  it('saves the automatic translation preference', () => {
    const onSaveSettings = jest.fn().mockResolvedValue(undefined)
    render(
      <SettingsPanel
        settings={settings}
        providers={[]}
        credentials={{}}
        busy={false}
        onSaveSettings={onSaveSettings}
        onSaveCredentials={jest.fn().mockResolvedValue(undefined)}
      />
    )

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'settings.autoTranslateOnAdd' })
    )

    expect(onSaveSettings).toHaveBeenCalledWith({
      auto_translate_on_add: false
    })
  })

  it('saves the translation casing preference', () => {
    const onSaveSettings = jest.fn().mockResolvedValue(undefined)
    render(
      <SettingsPanel
        settings={settings}
        providers={[
          {
            key: 'myMemory_free',
            name: 'MyMemory',
            group: 'Free',
            free: true,
            config: [],
            languages: ['zh_CN', 'en_US']
          }
        ]}
        credentials={{}}
        busy={false}
        onSaveSettings={onSaveSettings}
        onSaveCredentials={jest.fn().mockResolvedValue(undefined)}
      />
    )

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'settings.preserveTranslationCase'
      })
    )

    expect(onSaveSettings).toHaveBeenCalledWith({
      preserve_translation_case: true
    })
  })
})
