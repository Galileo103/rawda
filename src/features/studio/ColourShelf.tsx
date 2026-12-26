import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import { Icon } from '../../design/Icon'
import { Screen, TopBar } from '../../design/ui'
import { audio } from '../../services/audio/AudioService'
import { useSpeakOnMount, voice } from '../common'
import { libraryUrl } from './library'
import s from './studio.module.css'

/**
 * The colouring shelf: pick a theme by its picture (it says its name), then a picture to colour.
 * Everything is chosen by sight and by ear; the written names are for the grown-up beside her.
 */
export function ColourShelf() {
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const lang = settings.practiceLang
  const { themes, library } = content.studio
  const [themeId, setThemeId] = useState(themes[0]?.id)
  useSpeakOnMount(voice(lang).colourPick, lang)

  return (
    <Screen>
      <TopBar backTo="/studio" backLabel={t.common.back} title={t.colouring.title} />
      <div className={s.shelfThemes} role="tablist" aria-label={t.colouring.title}>
        {themes.map((th) => (
          <button
            key={th.id}
            type="button"
            role="tab"
            aria-selected={th.id === themeId}
            className={s.shelfTheme}
            data-testid={`theme-${th.id}`}
            onClick={() => {
              void audio.speak(th.title[lang], lang)
              setThemeId(th.id)
            }}
          >
            <img src={libraryUrl(th.picture)} alt="" draggable={false} />
            <span lang={settings.uiLang}>{th.title[settings.uiLang]}</span>
          </button>
        ))}
      </div>
      <div className={s.shelfGrid}>
        {library
          .filter((p) => p.theme === themeId)
          .map((p) => (
            <button
              key={p.id}
              type="button"
              className={s.shelfPicture}
              aria-label={p.title[settings.uiLang]}
              data-testid={`picture-${p.id}`}
              onClick={() => {
                audio.sfx('tap')
                navigate(`/colour/${p.id}`)
              }}
            >
              <img src={libraryUrl(p.id)} alt="" draggable={false} />
            </button>
          ))}
        <button type="button" className={`${s.shelfPicture} ${s.shelfBlank}`} aria-label={t.studio.blank} data-testid="picture-blank" onClick={() => navigate('/studio')}>
          <Icon name="brush" size={64} />
        </button>
      </div>
    </Screen>
  )
}
