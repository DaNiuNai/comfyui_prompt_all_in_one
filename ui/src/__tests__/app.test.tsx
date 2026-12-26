import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'

import App from '../App'
import { BootstrapData, PromptNode } from '../types'
import { promptApi } from '../utils/api'
import { documentFromPrompt } from '../utils/prompt'

jest.mock(
  '@comfyui/app',
  () => ({
    app: { graph: {}, extensionManager: { toast: { add: jest.fn() } } }
  }),
  { virtual: true }
)
jest.mock('../utils/i18n', () => ({ changeLanguage: jest.fn() }))
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))
jest.mock('../utils/api', () => ({
  promptApi: {
    bootstrap: jest.fn(),
    addRecord: jest.fn(),
    translate: jest.fn(),
    saveSettings: jest.fn()
  }
}))

const api = jest.mocked(promptApi)
const bootstrap: BootstrapData = {
  settings: {
    schema_version: 1,
    language: 'zh',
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
      click: 'none',
      double_click: 'edit',
      right_click: 'disable',
      hover: 'extend'
    }
  },
  credentials: {},
  providers: [
    {
      key: 'myMemory_free',
      name: 'MyMemory',
      group: 'Free',
      free: true,
      config: [],
      languages: ['zh_CN', 'en_US']
    }
  ],
  models: { checkpoints: [], loras: [], embeddings: [] },
  group_tags: [{ name: 'A', groups: [{ name: 'B', tags: { dress: '裙子' } }] }],
  collections: {
    history: { positive: [], negative: [] },
    favorites: { positive: [], negative: [] }
  }
}
function makeNode(text: string, side = 'Positive') {
  return {
    id: 1,
    title: side,
    type: 'PromptAllInOne_' + side,
    widgets: [{ name: 'prompt', value: text }],
    properties: {}
  }
}
function emit(node: PromptNode, type = 'open-node') {
  act(() => {
    window.dispatchEvent(new CustomEvent('paio:' + type, { detail: node }))
  })
}
async function open(node: PromptNode) {
  render(<App />)
  emit(node)
  return screen.findByPlaceholderText('editor.addPlaceholder')
}

beforeEach(() => {
  localStorage.clear()
  jest.resetAllMocks()
  api.bootstrap.mockResolvedValue(bootstrap)
  api.addRecord.mockImplementation(async (kind, polarity, prompt, tags) => ({
    id: kind + prompt,
    polarity,
    prompt,
    tags,
    name: '',
    created_at: 1234,
    source: 'test'
  }))
})

it('saves tag-only edits before replacing the prompt with a favorite', async () => {
  const node = makeNode('first')
  const input = await open(node)
  fireEvent.click(screen.getByLabelText('editor.favoritePrompt'))
  fireEvent.click(screen.getByText('tabs.favorites'))
  const drawer = within(screen.getByRole('complementary'))
  const record = await drawer.findByText('first')
  fireEvent.change(input, { target: { value: 'added' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(record)
  expect(node.widgets[0].value).toBe('first')
  await waitFor(() =>
    expect(api.addRecord).toHaveBeenCalledWith(
      'history',
      'positive',
      'first, added',
      ['first', 'added']
    )
  )
})

it('opens the live widget value and re-reads it after closing', async () => {
  const node = makeNode('live')
  node.properties = { promptAllInOneDocument: documentFromPrompt('stale') }
  await open(node)
  expect(screen.getByText('live')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
  node.widgets[0].value = 'manually changed'
  emit(node)
  expect(screen.getByText('manually changed')).toBeVisible()
  expect(screen.queryByText('stale')).not.toBeInTheDocument()
  await waitFor(() => expect(api.addRecord).toHaveBeenCalledTimes(1))
})

it('isolates nodes with the same id and discards an older translation', async () => {
  const first = makeNode('positive')
  const second = makeNode('negative', 'Negative')
  let finish!: (value: { texts: string[] }) => void
  api.translate.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    })
  )
  const input = await open(first)
  fireEvent.change(input, { target: { value: '花' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.change(input, { target: { value: 'draft' } })
  fireEvent.click(screen.getAllByLabelText('common.select')[0])
  emit(second)
  expect(screen.getByPlaceholderText('editor.addPlaceholder')).toHaveValue('')
  expect(screen.getByText('negative')).toBeVisible()
  emit(first, 'node-removed')
  await act(async () => finish({ texts: ['FLOWER'] }))
  expect(first.widgets[0].value).toBe('positive, 花')
  expect(second.widgets[0].value).toBe('negative')
  expect(screen.queryByText('flower')).not.toBeInTheDocument()
  expect(api.addRecord).toHaveBeenCalledWith(
    'history',
    'positive',
    'positive, 花',
    ['positive', '花']
  )
  emit(second, 'node-removed')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(api.addRecord).toHaveBeenCalledTimes(2))
})

it('keeps a later manual edit when translation finishes', async () => {
  const node = makeNode('first')
  const input = await open(node)
  let finish!: (value: { texts: string[] }) => void
  api.translate.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    })
  )
  fireEvent.change(input, { target: { value: '花' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.doubleClick(screen.getByText('花'))
  const editor = screen.getByDisplayValue('花')
  fireEvent.change(editor, { target: { value: 'edited' } })
  fireEvent.blur(editor)
  await act(async () => finish({ texts: ['flower'] }))
  expect(node.widgets[0].value).toBe('first, edited')
})

it('removes weighted duplicates from the library and preserves their line boundary', async () => {
  const node = makeNode('red\n(dress:1.2), dress, blue')
  await open(node)
  const word = within(screen.getByRole('complementary')).getByRole('button', {
    name: /dress 裙子/
  })
  expect(word).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(word)
  expect(node.widgets[0].value).toBe('red\nblue')
  expect(word).toHaveAttribute('aria-pressed', 'false')
})

it('keeps drafts in the original node when switching and commits history once', async () => {
  const first = makeNode('first')
  await open(first)
  fireEvent.click(screen.getByLabelText('editor.rawPrompt'))
  const raw = screen.getByPlaceholderText('editor.placeholder')
  raw.focus()
  fireEvent.change(raw, { target: { value: 'new, text' } })
  const other = makeNode('second')
  emit(other)
  expect(first.widgets[0].value).toBe('new, text')
  expect(screen.getByPlaceholderText('editor.placeholder')).toHaveValue(
    'second'
  )
  await waitFor(() => expect(api.addRecord).toHaveBeenCalledTimes(1))
})

it('splits large selections at the server batch limit and keeps the order', async () => {
  const node = makeNode(
    Array.from({ length: 101 }, (_, i) => 'word' + i).join(', ')
  )
  api.translate.mockImplementation(async (texts) => ({
    texts: texts.map((text) => 'new' + text)
  }))
  await open(node)
  fireEvent.click(screen.getByText('common.selectAll'))
  const toolbar = within(screen.getByLabelText('editor.batchTools'))
  fireEvent.click(toolbar.getByLabelText('common.translate'))
  await waitFor(() =>
    expect(node.widgets[0].value).toMatch(/newword99, newword100$/)
  )
  expect(api.translate.mock.calls.map(([texts]) => texts.length)).toEqual([
    100, 1
  ])
})

it('handles synchronous widget callbacks with the newly saved separator', async () => {
  const node = makeNode('first, second')
  let prompt = node.widgets[0].value
  Object.defineProperty(node.widgets[0], 'value', {
    get() {
      return prompt
    },
    set(value: string) {
      prompt = value
      window.dispatchEvent(
        new CustomEvent('paio:node-updated', { detail: node })
      )
    }
  })
  api.saveSettings.mockImplementation(async (updates) => ({
    ...bootstrap.settings,
    separator: updates.separator ?? ', '
  }))
  await open(node)
  fireEvent.click(screen.getByText('tabs.settings'))
  const input = screen.getByLabelText('settings.separator')
  for (const separator of [' | ', ', ']) {
    fireEvent.change(input, { target: { value: separator } })
    fireEvent.blur(input)
    await waitFor(() => expect(prompt).toBe('first' + separator + 'second'))
    expect(screen.getAllByLabelText('common.select')).toHaveLength(2)
  }
})
