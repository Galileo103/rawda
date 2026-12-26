import { useState } from 'react'
import type { FindAllItem } from '../../../content/schemas'
import { Icon } from '../../../design/Icon'
import { Visual, visualText } from '../../../design/Visual'
import { audio } from '../../../services/audio/AudioService'
import s from '../activities.module.css'
import type { TemplateProps } from './types'

/**
 * "Circle every one" (the school sheets: every ب among many letters, every red picture).
 * Each right tap is ringed; the task is solved when all are found. A wrong tap is a gentle
 * "try again", never a penalty. Hints: the ones still to find glow.
 */
export function FindAllTemplate({ item, lang, hintLevel, locked, onCorrect, onWrong }: TemplateProps<FindAllItem>) {
  const [found, setFound] = useState<ReadonlySet<number>>(new Set())
  const [tried, setTried] = useState<ReadonlySet<number>>(new Set())
  const total = item.things.filter((t) => t.yes).length
  const solved = found.size === total
  const small = item.things.length > 9

  const tap = (i: number) => {
    const thing = item.things[i]
    if (!thing || locked || solved || found.has(i) || tried.has(i)) return
    audio.sfx('tap')
    if (!thing.yes) {
      setTried(new Set(tried).add(i))
      return onWrong()
    }
    const next = new Set(found).add(i)
    setFound(next)
    if (next.size === total) onCorrect()
    else audio.sfx('correct')
  }

  return (
    <div className={s.stage}>
      {item.show && (
        <div className={[s.prompt, s.findPrompt].join(' ')}>
          <Visual v={item.show} lang={lang} size={96} />
        </div>
      )}
      <div className={[s.findGrid, small ? s.findSmall : ''].join(' ')} role="group" data-testid="findall">
        {item.things.map((t, i) => {
          const isFound = found.has(i)
          const cls = [s.findCell, isFound ? s.found : '', tried.has(i) ? s.wrong : '', !isFound && t.yes && hintLevel >= 2 ? s.demo : ''].join(' ')
          return (
            <button key={i} type="button" className={cls} onClick={() => tap(i)} aria-label={visualText(t.v, lang) || undefined} aria-pressed={isFound} data-testid={t.yes ? 'find-yes' : 'find-no'}>
              <Visual v={t.v} lang={lang} size={small ? 56 : 84} />
              {isFound && (
                <span className={s.checkBadge}>
                  <Icon name="check" size={22} />
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
