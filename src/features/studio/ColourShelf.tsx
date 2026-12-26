import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import { Icon } from '../../design/Icon'
import { Screen, TopBar } from '../../design/ui'
import { audio } from '../../services/audio/AudioService'
import { useSpeakOnMount, voice } from '../common'
import { useLearnedPools } from '../games/useLearned'
import { guideUrl } from './guides'
import { libraryUrl } from './library'
import { pickAsk } from './listen'
import s from './studio.module.css'

/**
 * The colouring shelf: pick a theme by its picture (it says its name), then a picture to colour.
 * Everything is chosen by sight and by ear; the written names are for the grown-up beside her.
 */
export function ColourShelf() {
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const lang = settings.practiceLang
  const { themes, library, guides } = content.studio
  // The last shelf holds the step-by-step drawings instead of pictures to colour.
  const DRAW = 'draw'
  const [themeId, setThemeId] = useState<string | undefined>(themes[0]?.id)
  useSpeakOnMount(voice(lang).colourPick, lang)
  const pools = useLearnedPools()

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
        {guides.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={themeId === DRAW}
            className={`${s.shelfTheme} ${s.shelfDraw}`}
            data-testid="theme-draw"
            onClick={() => {
              void audio.speak(voice(lang).drawPick, lang)
              setThemeId(DRAW)
            }}
          >
            <Icon name="brush" size={48} />
            <span lang={settings.uiLang}>{t.colouring.draw}</span>
          </button>
        )}
      </div>
      <div className={s.shelfGrid}>
        {themeId === DRAW &&
          guides.map((g) => (
            <button
              key={g.id}
              type="button"
              className={s.shelfPicture}
              aria-label={g.title[settings.uiLang]}
              data-testid={`guide-${g.id}`}
              onClick={() => {
                audio.sfx('tap')
                navigate(`/draw/${g.id}`)
              }}
            >
              <img src={guideUrl(g.id)} alt="" draggable={false} />
              <span className={s.shelfLevel} aria-hidden="true">
                {'●'.repeat(g.steps.length)}
              </span>
            </button>
          ))}
        {themeId !== DRAW && (
          <button
            type="button"
            className={`${s.shelfPicture} ${s.shelfListen}`}
            aria-label={t.colouring.listen}
            data-testid="picture-listen"
            onClick={() => {
              const pick = pickAsk(library, pools, undefined)
              if (!pick) return
              void audio.speak(voice(lang).colourListen, lang)
              navigate(`/colour/${pick.picture.id}?ask=${pick.color}`)
            }}
          >
            <Icon name="speaker" size={64} />
          </button>
        )}
        {library
          .filter((p) => p.theme === themeId)
          .sort((a, b) => a.level - b.level)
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
              <span className={s.shelfLevel} aria-hidden="true">
                {'●'.repeat(p.level)}
              </span>
            </button>
          ))}
        <button type="button" className={`${s.shelfPicture} ${s.shelfBlank}`} aria-label={t.studio.blank} data-testid="picture-blank" onClick={() => navigate('/studio')}>
          <Icon name="brush" size={64} />
        </button>
      </div>
    </Screen>
  )
}
