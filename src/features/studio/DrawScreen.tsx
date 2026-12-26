import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import { COLOR_KEYS, type ColorKey } from '../../content/schemas'
import { Icon } from '../../design/Icon'
import { IconButton, Screen } from '../../design/ui'
import { COLOR_HEX } from '../../design/Visual'
import { dict, fmt } from '../../i18n'
import { audio } from '../../services/audio/AudioService'
import { saveDrawing } from '../../services/repos/drawings'
import { grantEarnedRewards } from '../../services/repos/progress'
import { randomLine, voice } from '../common'
import { guideAt, guideUrl } from './guides'
import { History, PICTURE_SIZE as SIZE } from './regions'
import s from './studio.module.css'

const BRUSH_PX = 26
const ERASER_PX = 56

/**
 * Draw a picture in a few steps over a faint guide: Hala says each step, the lines for it stand
 * out, and she draws them in her own way. Her lines are never checked or marked. When every
 * step is done the guide goes away and the drawing is hers to colour.
 */
export function DrawScreen() {
  const { guideId = '' } = useParams()
  // Another drawing starts on clean paper, at its first step.
  return <DrawBoard key={guideId} guideId={guideId} />
}

function DrawBoard({ guideId }: { guideId: string }) {
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const lang = settings.practiceLang
  const guide = content.studio.guides.find((g) => g.id === guideId)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const history = useRef(new History<ImageData>())
  const stroke = useRef<{ x: number; y: number } | null>(null)
  const dirty = useRef(false)
  const drawingId = useRef<string | undefined>(undefined)

  const [svg, setSvg] = useState<string>()
  const [step, setStep] = useState(0)
  const [erasing, setErasing] = useState(false)
  const [color, setColor] = useState<ColorKey>('black')
  const [steps, setSteps] = useState({ undo: false, redo: false })
  const [finished, setFinished] = useState(false)

  const count = guide?.steps.length ?? 0
  const ctx = () => canvasRef.current?.getContext('2d', { willReadFrequently: true }) ?? null
  const syncSteps = () => setSteps({ undo: history.current.canUndo, redo: history.current.canRedo })

  useEffect(() => {
    if (!guide) return
    let cancelled = false
    void audio.speakAll([
      { text: guide.title[lang], lang },
      { text: guide.steps[0]?.[lang] ?? '', lang },
    ])
    void fetch(guideUrl(guide.id))
      .then((r) => r.text())
      .then((text) => !cancelled && setSvg(text))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guide?.id])

  const undoRedo = (back: boolean) => {
    const c = ctx()
    if (!c) return
    const now = c.getImageData(0, 0, SIZE, SIZE)
    const other = back ? history.current.undo(now) : history.current.redo(now)
    if (!other) return
    audio.sfx('tap')
    c.putImageData(other, 0, 0)
    dirty.current = true
    syncSteps()
  }

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current?.getBoundingClientRect()
    if (!r) return { x: 0, y: 0 }
    return { x: ((e.clientX - r.left) * SIZE) / r.width, y: ((e.clientY - r.top) * SIZE) / r.height }
  }

  const segment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const c = ctx()
    if (!c) return
    c.globalCompositeOperation = erasing ? 'destination-out' : 'source-over'
    c.strokeStyle = COLOR_HEX[color]
    c.lineWidth = erasing ? ERASER_PX : BRUSH_PX
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.beginPath()
    c.moveTo(from.x, from.y)
    c.lineTo(to.x, to.y)
    c.stroke()
    c.globalCompositeOperation = 'source-over'
  }

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = ctx()
    if (!c) return
    history.current.push(c.getImageData(0, 0, SIZE, SIZE))
    dirty.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toCanvas(e)
    stroke.current = p
    segment(p, { x: p.x + 0.1, y: p.y + 0.1 })
    syncSteps()
  }

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const st = stroke.current
    if (!st) return
    for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
      const p = toCanvas(ev)
      segment(st, p)
      st.x = p.x
      st.y = p.y
    }
  }

  /** Keeps her drawing as a free drawing: from the gallery it opens in the studio, to colour or add stickers. */
  const save = useCallback(async () => {
    const canvas = canvasRef.current
    if (!canvas || !dirty.current) return
    const comp = document.createElement('canvas')
    comp.width = SIZE
    comp.height = SIZE
    const o = comp.getContext('2d')
    if (!o) return
    o.fillStyle = '#fff'
    o.fillRect(0, 0, SIZE, SIZE)
    o.drawImage(canvas, 0, 0)
    const row = await saveDrawing({ id: drawingId.current, pngDataUrl: comp.toDataURL('image/png'), layerDataUrl: canvas.toDataURL('image/png') })
    drawingId.current = row.id
    dirty.current = false
  }, [])

  const leave = async () => {
    await save().catch(() => undefined)
    navigate('/colour')
  }

  const done = async () => {
    await save().catch(() => undefined)
    const fresh = await grantEarnedRewards(content.rewards).catch(() => [])
    audio.sfx('complete')
    setFinished(true)
    void audio.speakAll([{ text: voice(lang).saved, lang }, ...(fresh.length && settings.rewardsEnabled ? [{ text: voice(lang).sticker, lang }] : [])])
    setTimeout(() => navigate('/studio/gallery'), 1800)
  }

  if (!guide) {
    return (
      <Screen>
        <IconButton icon="back" label={t.common.back} onClick={() => navigate('/colour')} />
      </Screen>
    )
  }

  const nextStep = () => {
    const to = step + 1
    setStep(to)
    if (to < count) {
      audio.sfx('pop')
      void audio.speak(guide.steps[to]?.[lang] ?? '', lang)
    } else {
      audio.sfx('correct')
      void audio.speakAll([
        { text: randomLine(voice(lang).praise), lang },
        { text: voice(lang).drawDone, lang },
      ])
    }
  }

  const overlay = svg ? guideAt(svg, step) : undefined

  return (
    <Screen className={s.studio}>
      <div className={s.colourBar}>
        <IconButton icon="back" label={t.common.back} onClick={() => void leave()} data-testid="draw-back" />
        <div className={s.colourBarEnd}>
          <IconButton icon="undo" label={t.studio.undo} onClick={() => undoRedo(true)} disabled={!steps.undo} data-testid="draw-undo" />
          <IconButton icon="undo" label={t.colouring.redo} className={s.redo} onClick={() => undoRedo(false)} disabled={!steps.redo} data-testid="draw-redo" />
          <IconButton icon="check" label={t.colouring.done} size={40} className={s.colourDone} onClick={() => void done()} data-testid="draw-done" />
        </div>
      </div>

      <div className={s.layout}>
        <div className={s.tools}>
          <IconButton icon="brush" label={t.studio.brush} size={38} className={s.colourTool} aria-pressed={!erasing} data-testid="draw-brush" onClick={() => setErasing(false)} />
          <IconButton icon="eraser" label={t.studio.eraser} size={38} className={s.colourTool} aria-pressed={erasing} data-testid="draw-eraser" onClick={() => setErasing(true)} />
          {step < count && <IconButton icon="speaker" label={t.colouring.again} onClick={() => void audio.speak(guide.steps[step]?.[lang] ?? '', lang)} data-testid="draw-again" />}
          {step < count && !finished && (
            <button type="button" className={s.stepNext} aria-label={t.colouring.nextStep} data-testid="draw-next" onClick={nextStep}>
              <Icon name="next" size={40} />
              <span aria-hidden="true">
                {'●'.repeat(step + 1)}
                {'○'.repeat(count - step - 1)}
              </span>
            </button>
          )}
        </div>
        <div className={s.board}>
          <div className={`${s.paper} ${s.square}`}>
            {/* Under the canvas: her own lines cover the guide as she draws. */}
            {overlay && <img className={s.overlay} src={overlay} alt="" draggable={false} data-testid="draw-guide" />}
            <canvas
              ref={canvasRef}
              width={SIZE}
              height={SIZE}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={() => (stroke.current = null)}
              onPointerCancel={() => (stroke.current = null)}
              aria-label={guide.title[settings.uiLang]}
              role="img"
              data-testid="draw-canvas"
              data-ready={svg ? 'true' : 'false'}
              data-step={Math.min(step + 1, count)}
            />
          </div>
        </div>
      </div>

      <div className={s.palette} role="radiogroup" aria-label={t.studio.color.replace('{name}', '')}>
        {COLOR_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            className={`${s.swatch} ${s.bigSwatch}`}
            style={{ background: COLOR_HEX[k] }}
            aria-pressed={color === k}
            aria-label={fmt(t.studio.color, { name: t.colors[k] })}
            data-testid={`draw-${k}`}
            onClick={() => {
              void audio.speak(dict(lang).colors[k], lang)
              setColor(k)
              setErasing(false)
            }}
          />
        ))}
      </div>

      {finished && (
        <div className={s.toast} role="status" data-testid="draw-finished">
          <Icon name="star" /> {t.studio.saved}
        </div>
      )}
    </Screen>
  )
}
