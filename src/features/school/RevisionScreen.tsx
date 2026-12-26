import { type CSSProperties, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import { REVISION_LENGTH, type RevisionMode, type RevisionTask, buildRevision, isRevisionActivity, revisionWords } from '../../content/revision'
import type { Activity, AnyItem } from '../../content/schemas'
import { Mascot } from '../../design/Mascot'
import { Button, Screen, SpeechBubble, TopBar } from '../../design/ui'
import { OpenMoji } from '../../design/Visual'
import { hadithMark } from '../../domain/learned'
import { defaultRng, pickOne } from '../../domain/rng'
import { dict } from '../../i18n'
import { audio } from '../../services/audio/AudioService'
import { Session } from '../activities/ActivityPlayer'
import { useSpeakOnMount } from '../common'
import { useLearnedPools } from '../games/useLearned'
import s from './school.module.css'

const MODE_HEX: Record<RevisionMode, string> = { revision: '1F392', test: '1F31F' }

/** Things to count in number questions: the ones the counting activity already uses. */
function countObjects(): string[] {
  const a = content.activities.find((x) => x.id === 'count-objects')
  return a?.template === 'count' ? [...new Set(a.items.map((i) => i.object))] : ['apple']
}

/**
 * My revision: a short revision and a little test, both in the school's question formats and
 * only about what the child has learned (see domain/learned.ts). No score is ever shown to the
 * child: only stars and encouragement. With nothing learned yet, Hala leads to Discover instead.
 */
export function RevisionScreen() {
  const { mode } = useParams()
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const lang = settings.practiceLang
  const d = dict(lang)
  const pools = useLearnedPools()
  const [run, setRun] = useState(0)
  const lettersOn = !settings.disabledAreas.includes('letters')
  const numbersOn = !settings.disabledAreas.includes('numbers')

  const input = useMemo(
    () =>
      pools && {
        lang,
        d,
        lexicon: content.lexicon,
        letters: lettersOn ? pools.letters : [],
        numbers: numbersOn ? pools.numbers : [],
        words: revisionWords(content.activities, lang, content.lexicon),
        objects: countObjects(),
        rng: defaultRng,
      },
    // `d` follows `lang` and the child's gender; both are stable while this screen is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pools, lang, lettersOn, numbersOn],
  )
  const playing = mode && isRevisionActivity(mode) ? mode : undefined
  // Fixed for one play-through: answering must not reshuffle the questions under her fingers.
  const tasks = useMemo<RevisionTask[] | undefined>(
    () => (input && playing ? buildRevision(input, REVISION_LENGTH[playing]) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [!!input, playing, run],
  )
  const nothing = !!input && input.letters.length + input.numbers.length === 0

  if (playing && tasks && tasks.length > 0) {
    const title = playing === 'test' ? t.school.test : t.school.short
    const activity = {
      id: playing,
      areaId: 'letters',
      template: 'choice',
      langs: lang,
      level: 1,
      order: 0,
      sessionLength: tasks.length,
      title: { [lang]: title },
      intro: { [lang]: d.school.hello },
      icon: { kind: 'img', hex: MODE_HEX[playing] },
      items: tasks.map((x) => x.item as AnyItem),
    } as Activity
    return <Session key={`${playing}-${run}`} activity={activity} fixed={tasks} exitTo="/revision" onAgain={() => setRun((r) => r + 1)} />
  }

  return <Hub nothing={nothing || (!!playing && !!tasks && tasks.length === 0)} loading={!input} onPlay={(m) => navigate(`/revision/${m}`)} />
}

function Hub({ nothing, loading, onPlay }: { nothing: boolean; loading: boolean; onPlay: (m: RevisionMode) => void }) {
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const lang = settings.practiceLang
  const d = dict(lang)
  const line = nothing ? d.school.empty : d.school.hello
  useSpeakOnMount(loading ? undefined : line, lang)

  const learnedHadiths = (content.hadiths?.items ?? []).filter((h) => settings.learnedMarks?.[hadithMark(h.id)])
  const [hadith] = useState(() => (learnedHadiths.length ? pickOne(learnedHadiths) : undefined))
  const [said, setSaid] = useState(false)

  const card = (m: RevisionMode, title: string, color: string) => (
    <button
      type="button"
      className={s.modeCard}
      style={{ '--accent': color } as CSSProperties}
      onClick={() => {
        audio.sfx('tap')
        onPlay(m)
      }}
      data-testid={`revision-${m}`}
    >
      <OpenMoji hex={MODE_HEX[m]} alt="" size={96} />
      <span className={s.modeTitle}>{title}</span>
    </button>
  )

  return (
    <Screen>
      <TopBar title={t.school.title} backTo="/home" backLabel={t.common.home} />
      <div className={s.talk}>
        <Mascot mood={said ? 'cheer' : nothing ? 'think' : 'happy'} size={110} />
        {!loading && <SpeechBubble text={said ? d.school.hadithSaid : line} lang={lang} readAloud={!settings.narration} />}
      </div>
      {!loading && nothing && (
        <div className={s.center} data-testid="revision-empty">
          <Button size="lg" icon="play" onClick={() => navigate(`/discover/${lang}-discover`)}>
            {t.school.discover}
          </Button>
        </div>
      )}
      {!loading && !nothing && (
        <div className={s.modes}>
          {card('revision', t.school.short, '#13897f')}
          {card('test', t.school.test, '#e8a400')}
        </div>
      )}
      {!loading && hadith && content.hadiths && !settings.disabledAreas.includes('islamic') && (
        <section className={s.hadithToday} data-testid="revision-hadith">
          <h2 className={s.hadithTodayTitle}>{t.school.hadithCard}</h2>
          <p className={s.hadithIntro} lang="ar" dir="rtl">
            {content.hadiths.intro}
          </p>
          <p className={s.hadithText} lang="ar" dir="rtl">
            {hadith.text}
          </p>
          <Button
            variant="teal"
            icon="check"
            disabled={said}
            onClick={() => {
              setSaid(true)
              audio.sfx('sparkle')
              void audio.speak(d.school.hadithSaid, lang)
            }}
          >
            {t.school.saidIt}
          </Button>
        </section>
      )}
    </Screen>
  )
}
