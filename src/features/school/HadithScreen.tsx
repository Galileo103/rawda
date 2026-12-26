import { Navigate } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import type { Hadith } from '../../content/schemas'
import { Icon } from '../../design/Icon'
import { Button, Screen, TopBar } from '../../design/ui'
import { OpenMoji } from '../../design/Visual'
import { hadithMark } from '../../domain/learned'
import { fmt } from '../../i18n'
import type { Dict } from '../../i18n'
import { useRecitation } from '../quran/useRecitation'
import s from './school.module.css'

type Player = ReturnType<typeof useRecitation>

/**
 * One hadith: the value it teaches, the school's line before it, and its text exactly as the
 * school wrote it. The listen / repeat / listen-then-say buttons exist only when the hadith has
 * a recording (openly licensed, human: never a generated voice); without one there is nothing to press.
 */
export function HadithCard({ hadith, intro, learned, t, ui, plain, echo }: { hadith: Hadith; intro: string; learned: boolean; t: Dict; ui: 'ar' | 'en'; plain: Player; echo: Player }) {
  const H = t.school.hadith
  const track = hadith.audio ? [{ key: hadith.id, file: hadith.audio }] : undefined
  const playing = plain.current === hadith.id || echo.current === hadith.id
  const start = (p: Player, repeat: boolean) => {
    if (!track) return
    plain.stop()
    echo.stop()
    p.setRepeat(repeat)
    p.play(track)
  }
  return (
    <article className={[s.hadithCard, playing ? s.playing : ''].join(' ')} data-testid={`hadith-${hadith.id}`}>
      <header className={s.hadithHead}>
        <OpenMoji hex={hadith.icon} alt="" size={56} />
        <span className={s.hadithValue}>
          <span lang={ui}>{fmt(H.teaches, { value: hadith.value[ui] })}</span>
        </span>
        {learned && (
          <span className={s.learnedChip}>
            <Icon name="star" size={18} /> {H.learned}
          </span>
        )}
      </header>
      <p className={s.hadithIntro} lang="ar" dir="rtl">
        {intro}
      </p>
      <p className={s.hadithText} lang="ar" dir="rtl" data-testid="hadith-text">
        {hadith.text}
      </p>
      {track ? (
        <div className={s.hadithActions}>
          <Button icon="play" onClick={() => start(plain, false)}>
            {H.play}
          </Button>
          <Button variant="teal" icon="undo" onClick={() => start(plain, true)}>
            {H.repeat}
          </Button>
          <Button variant="teal" icon="speaker" onClick={() => start(echo, false)}>
            {H.listenSay}
          </Button>
          {playing && (
            <Button
              variant="ghost"
              icon="close"
              onClick={() => {
                plain.stop()
                echo.stop()
              }}
            >
              {t.quran.stop}
            </Button>
          )}
          {echo.waiting === hadith.id && <span className={s.yourTurn}>{H.yourTurn}</span>}
        </div>
      ) : (
        <p className={s.readTogether}>{H.readTogether}</p>
      )}
    </article>
  )
}

/** The school's hadiths. Hidden entirely when a parent switches the Islamic area off. */
export function HadithScreen() {
  const { settings, t } = useApp()
  const plain = useRecitation(settings.narrationVolume)
  const echo = useRecitation(settings.narrationVolume, true)
  const data = content.hadiths
  if (!data || settings.disabledAreas.includes('islamic')) return <Navigate to="/home" replace />
  return (
    <Screen>
      <TopBar backTo="/map/islamic" backLabel={t.common.back} title={t.school.hadith.title} />
      {(plain.error || echo.error) && <p className={s.readTogether}>{t.school.hadith.unavailable}</p>}
      <div className={s.hadithList}>
        {data.items.map((h) => (
          <HadithCard key={h.id} hadith={h} intro={data.intro} learned={!!settings.learnedMarks?.[hadithMark(h.id)]} t={t} ui={settings.uiLang} plain={plain} echo={echo} />
        ))}
      </div>
    </Screen>
  )
}
