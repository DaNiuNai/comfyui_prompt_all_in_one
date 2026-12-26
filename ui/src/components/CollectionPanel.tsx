import { Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CollectionKind, PromptRecord } from '../types'

interface Props {
  kind: CollectionKind
  records: PromptRecord[]
  onUse: (record: PromptRecord) => void
  onDelete: (record: PromptRecord) => Promise<void>
}

export function CollectionPanel({ kind, records, onUse, onDelete }: Props) {
  const { t } = useTranslation()
  return (
    <section className="paio-collection" aria-label={t(`collections.${kind}`)}>
      {records.length ? (
        [...records].reverse().map((record) => (
          <article key={record.id}>
            <button className="paio-record-body" onClick={() => onUse(record)}>
              {record.name && <strong>{record.name}</strong>}
              <span title={record.prompt}>{record.prompt}</span>
              <small>{new Date(record.created_at).toLocaleString()}</small>
            </button>
            <button
              className="danger"
              title={t('common.delete')}
              onClick={() => void onDelete(record)}
            >
              <Trash2 />
            </button>
          </article>
        ))
      ) : (
        <div className="paio-empty">{t('collections.empty')}</div>
      )}
    </section>
  )
}
