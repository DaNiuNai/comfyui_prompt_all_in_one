import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  HotkeyAction,
  HotkeySettings,
  Provider,
  Settings,
  SettingsUpdate
} from '../types'

interface Props {
  settings: Settings
  providers: Provider[]
  credentials: Record<
    string,
    { configured: boolean; values: Record<string, string> }
  >
  busy: boolean
  onSaveSettings: (settings: SettingsUpdate) => Promise<void>
  onSaveCredentials: (
    provider: string,
    config: Record<string, string>
  ) => Promise<boolean>
}

export function SettingsPanel({
  settings,
  providers,
  credentials,
  busy,
  onSaveSettings,
  onSaveCredentials
}: Props) {
  const { t } = useTranslation()
  const providerKey = settings.translate_provider
  const provider = providers.find((item) => item.key === providerKey)
  const [serviceValues, setServiceValues] = useState<Record<string, string>>({})
  const [blacklist, setBlacklist] = useState(settings.blacklist.join('\n'))

  const configured = credentials[providerKey]?.configured
  const providerDefaults = useMemo(
    () =>
      Object.fromEntries(
        (provider?.config ?? []).map((field) => [
          field.key,
          field.privacy
            ? ''
            : credentials[providerKey]?.values[field.key] ||
              String(field.default || '')
        ])
      ),
    [credentials, provider, providerKey]
  )

  const chooseProvider = async (value: string) => {
    const nextProvider = providers.find((item) => item.key === value)
    const languages = nextProvider?.languages ?? []
    setServiceValues({})
    await onSaveSettings({
      translate_provider: value,
      source_language: languages.includes(settings.source_language)
        ? settings.source_language
        : languages.includes('zh_CN')
          ? 'zh_CN'
          : languages[0],
      target_language: languages.includes(settings.target_language)
        ? settings.target_language
        : languages.includes('en_US')
          ? 'en_US'
          : languages[0]
    })
  }

  const fieldValue = (key: string) =>
    serviceValues[key] ?? providerDefaults[key] ?? ''

  const saveHotkey = (key: keyof HotkeySettings, value: HotkeyAction) =>
    onSaveSettings({
      hotkeys: { [key]: value }
    })

  const gestureOptions: HotkeyAction[] = ['none', 'edit', 'disable', 'extend']

  return (
    <section className="paio-settings">
      <h3>{t('settings.interface')}</h3>
      <label className="paio-field">
        <span>{t('settings.interfaceLanguage')}</span>
        <select
          value={settings.language}
          onChange={(event) =>
            void onSaveSettings({ language: event.target.value as 'zh' | 'en' })
          }
        >
          <option value="zh">简体中文</option>
          <option value="en">English</option>
        </select>
      </label>

      <h3>{t('settings.prompt')}</h3>
      <label className="paio-field">
        <span>{t('settings.separator')}</span>
        <input
          defaultValue={settings.separator}
          onBlur={(event) => {
            const separator = event.target.value || ', '
            event.target.value = separator
            if (separator !== settings.separator)
              void onSaveSettings({ separator })
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing)
              event.currentTarget.blur()
          }}
        />
      </label>
      <div className="paio-check-row">
        <label>
          <input
            type="checkbox"
            checked={settings.auto_remove_space}
            onChange={(event) =>
              void onSaveSettings({ auto_remove_space: event.target.checked })
            }
          />
          {t('settings.normalizeSpaces')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.trailing_comma}
            onChange={(event) =>
              void onSaveSettings({ trailing_comma: event.target.checked })
            }
          />
          {t('settings.trailingComma')}
        </label>
      </div>
      <label className="paio-field">
        <span>{t('settings.blacklist')}</span>
        <textarea
          rows={4}
          value={blacklist}
          onChange={(event) => setBlacklist(event.target.value)}
          onBlur={() => {
            const items = blacklist
              .split(/[\n,，]/)
              .map((item) => item.trim())
              .filter(Boolean)
            if (items.join('\n') !== settings.blacklist.join('\n'))
              void onSaveSettings({ blacklist: items })
          }}
        />
      </label>

      <h3>{t('settings.gestures')}</h3>
      <div className="paio-gesture-grid">
        {(
          [
            ['click', 'click'],
            ['double_click', 'doubleClick'],
            ['right_click', 'rightClick'],
            ['hover', 'hover']
          ] as const
        ).map(([key, label]) => (
          <label className="paio-field" key={key}>
            <span>{t(`settings.gesture.${label}`)}</span>
            <select
              value={settings.hotkeys[key]}
              onChange={(event) =>
                void saveHotkey(key, event.target.value as HotkeyAction)
              }
            >
              {gestureOptions
                .filter(
                  (action) =>
                    key !== 'hover' || action === 'none' || action === 'extend'
                )
                .map((action) => (
                  <option key={action} value={action}>
                    {t(
                      key === 'hover' && action === 'extend'
                        ? 'settings.gesture.quick'
                        : `settings.gesture.action.${action}`
                    )}
                  </option>
                ))}
            </select>
          </label>
        ))}
      </div>

      <h3>{t('settings.translation')}</h3>
      <label className="paio-field">
        <span>{t('settings.provider')}</span>
        <select
          disabled={busy}
          value={provider?.key ?? ''}
          onChange={(event) => void chooseProvider(event.target.value)}
        >
          {!provider && (
            <option value="" disabled>
              {t('settings.chooseProvider')}
            </option>
          )}
          {providers.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="paio-two-columns">
        <label className="paio-field">
          <span>{t('settings.sourceLanguage')}</span>
          <select
            value={settings.source_language}
            onChange={(event) =>
              void onSaveSettings({ source_language: event.target.value })
            }
          >
            {provider?.languages.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="paio-field">
          <span>{t('settings.targetLanguage')}</span>
          <select
            value={settings.target_language}
            onChange={(event) =>
              void onSaveSettings({ target_language: event.target.value })
            }
          >
            {provider?.languages.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="paio-check-row">
        <label>
          <input
            type="checkbox"
            checked={settings.auto_translate_on_add}
            onChange={(event) =>
              void onSaveSettings({
                auto_translate_on_add: event.target.checked
              })
            }
          />
          {t('settings.autoTranslateOnAdd')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.preserve_translation_case}
            onChange={(event) =>
              void onSaveSettings({
                preserve_translation_case: event.target.checked
              })
            }
          />
          {t('settings.preserveTranslationCase')}
        </label>
      </div>
      {provider?.config.map((field) => (
        <label className="paio-field" key={field.key}>
          <span>{field.name}</span>
          {field.type === 'select' && field.options.length ? (
            <select
              value={fieldValue(field.key)}
              onChange={(event) =>
                setServiceValues({
                  ...serviceValues,
                  [field.key]: event.target.value
                })
              }
            >
              {field.options.map((option) =>
                typeof option === 'string' ? (
                  <option key={option}>{option}</option>
                ) : (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                )
              )}
            </select>
          ) : (
            <input
              type={field.privacy ? 'password' : 'text'}
              value={fieldValue(field.key)}
              placeholder={
                field.privacy && configured
                  ? t('settings.secretConfigured')
                  : ''
              }
              onChange={(event) =>
                setServiceValues((current) => ({
                  ...current,
                  [field.key]: event.target.value
                }))
              }
            />
          )}
        </label>
      ))}
      {!!provider?.config.length && (
        <button
          disabled={busy}
          onClick={() =>
            void onSaveCredentials(providerKey, {
              ...providerDefaults,
              ...serviceValues
            }).then((saved) => {
              if (saved) setServiceValues({})
            })
          }
        >
          {t('settings.saveService')}
        </button>
      )}
    </section>
  )
}
