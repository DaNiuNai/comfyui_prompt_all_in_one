import { Check, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupTagCategory } from '../types'
import { isGroupTagGroup } from '../utils/groupTags'

interface Props {
  categories: GroupTagCategory[]
  colors: Record<string, string>
  activeGroup: Record<string, unknown>
  selectedTexts: ReadonlySet<string>
  onToggle: (english: string) => void
  onActiveChange: (categoryIndex: number, groupIndex: number) => void
}

export function GroupLibrary({
  categories,
  colors,
  activeGroup,
  selectedTexts,
  onToggle,
  onActiveChange
}: Props) {
  const { t } = useTranslation()
  const [categoryIndex, setCategoryIndex] = useState(
    typeof activeGroup.categoryIndex === 'number'
      ? activeGroup.categoryIndex
      : 0
  )
  const [groupIndex, setGroupIndex] = useState(
    typeof activeGroup.groupIndex === 'number' ? activeGroup.groupIndex : 0
  )
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase().replace(/_/g, ' ')
  const active = categories[categoryIndex] ? categoryIndex : 0
  const category = categories[active]
  const groups = useMemo(
    () =>
      (category?.groups ?? []).flatMap((group, index) =>
        isGroupTagGroup(group) ? [{ group, index }] : []
      ),
    [category]
  )
  const selectedGroup =
    groups.find((entry) => entry.index === groupIndex) ?? groups[0]
  const chooseCategory = (index: number) => {
    const next = Math.max(
      0,
      categories[index].groups.findIndex(isGroupTagGroup)
    )
    setCategoryIndex(index)
    setGroupIndex(next)
    onActiveChange(index, next)
  }
  const chooseGroup = (index: number) => {
    setGroupIndex(index)
    onActiveChange(active, index)
  }

  const tags = useMemo(() => {
    const result = new Map<string, { local: string | null; color?: string }>()
    const sources = query ? categories : category ? [category] : []
    for (const source of sources) {
      for (const group of source.groups) {
        if (
          !isGroupTagGroup(group) ||
          (!query && group !== selectedGroup?.group)
        )
          continue
        const color = colors[`${source.name}||${group.name}`] || group.color
        for (const [english, local] of Object.entries(group.tags)) {
          if (
            query &&
            !`${english} ${local ?? ''}`
              .toLowerCase()
              .replace(/_/g, ' ')
              .includes(query)
          )
            continue
          if (!result.has(english)) result.set(english, { local, color })
        }
      }
    }
    return [...result]
  }, [categories, category, selectedGroup, colors, query])
  return (
    <section className="paio-library">
      <div className="paio-search">
        <Search />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing)
              setSearch('')
          }}
          placeholder={t('library.search')}
        />
        {search && (
          <button aria-label={t('common.clear')} onClick={() => setSearch('')}>
            <X />
          </button>
        )}
      </div>
      {!query && (
        <>
          <div className="paio-compact-groups">
            <select
              aria-label={t('library.category')}
              value={active}
              onChange={(event) => chooseCategory(Number(event.target.value))}
            >
              {categories.map((item, index) => (
                <option key={index} value={index}>
                  {item.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t('library.group')}
              value={selectedGroup?.index}
              onChange={(event) => chooseGroup(Number(event.target.value))}
            >
              {groups.map(({ group, index }) => (
                <option key={index} value={index}>
                  {group.name}
                </option>
              ))}
            </select>
          </div>
          <div className="paio-categories" aria-label={t('library.category')}>
            {categories.map((item, index) => (
              <button
                key={index}
                className={index === active ? 'active' : ''}
                aria-pressed={index === active}
                onClick={() => chooseCategory(index)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <div
            className="paio-groups"
            key={active}
            aria-label={t('library.group')}
          >
            {groups.map(({ group, index }) => (
              <button
                key={index}
                className={index === selectedGroup?.index ? 'active' : ''}
                aria-pressed={index === selectedGroup?.index}
                onClick={() => chooseGroup(index)}
              >
                {group.name}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="paio-word-grid" key={`${active}:${groupIndex}:${query}`}>
        {tags.map(([english, { local, color }]) => {
          const selected = selectedTexts.has(english)
          return (
            <button
              key={english}
              aria-pressed={selected}
              title={local ? `${english} · ${local}` : english}
              style={{ '--paio-word-color': color } as React.CSSProperties}
              onClick={() => onToggle(english)}
            >
              {selected && <Check />}
              <span>{english}</span>
              {local && <small>{local}</small>}
            </button>
          )
        })}
        {!tags.length && <div className="paio-empty">{t('library.empty')}</div>}
      </div>
    </section>
  )
}
