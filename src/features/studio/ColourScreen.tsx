import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../../app/AppState'
import { content } from '../../content/loader'
import { COLOR_KEYS, type ColorKey } from '../../content/schemas'
import { Icon } from '../../design/Icon'
import { Dialog, IconButton, Screen } from '../../design/ui'
import { COLOR_HEX } from '../../design/Visual'
import { dict, fmt } from '../../i18n'
import { audio } from '../../services/audio/AudioService'
import { getDrawing, saveDrawing } from '../../services/repos/drawings'
import { grantEarnedRewards } from '../../services/repos/progress'
import { randomLine, voice } from '../common'
import { useLearnedPools } from '../games/useLearned'
import { hexToRgba, loadImage } from './canvasTools'
import { type LoadedPicture, libraryPageId, loadPicture } from './library'
import { ASK_DONE, isAskColor, pickAsk, regionShare } from './listen'
import { History, PICTURE_SIZE as SIZE, fillRegion, regionAt, regionMask } from './regions'
import s from './studio.module.css'

type Tool = 'fill' | 'brush' | 'eraser'
const BRUSH_PX = 36
const ERASER_PX = 56

/**
 * Colour a library picture: tap an area to fill it, or use a finger brush that stays inside
 * the area it started in (a grown-up can turn that off). Nothing is right or wrong here.
 * Her work is saved whenever she leaves, and "done" puts it in her gallery.
 */
export function ColourScreen() {
  const { pictureId = '' } = useParams()
  const [params] = useSearchParams()
  // A new picture or a new request starts on clean paper.
  return <ColourBoard key={`${pictureId}:${params.get('ask') ?? ''}`} pictureId={pictureId} />
}

function ColourBoard({ pictureId }: { pictureId: string }) {
  const { settings, t } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const pools = useLearnedPools()
  // "Listen and colour": Hala asks for a colour; any other colour is gently asked again, never wrong.
  const askParam = params.get('ask')
  const ask = isAskColor(askParam) ? askParam : undefined
  const lang = settings.practiceLang
  const picture = content.studio.library.find((p) => p.id === pictureId)
  const inside = settings.colourInsideLines !== false

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scratch = useRef<HTMLCanvasElement | null>(null)
  const masks = useRef(new Map<number, HTMLCanvasElement>())
  const loaded = useRef<LoadedPicture | null>(null)
  const history = useRef(new History<ImageData>())
  const stroke = useRef<{ x: number; y: number; region: number | null } | null>(null)
  const dirty = useRef(false)
  const drawingId = useRef<string | undefined>(undefined)

  const [linesUrl, setLinesUrl] = useState<string>()
  const [modelUrl, setModelUrl] = useState<string>()
  const [areas, setAreas] = useState(0)
  const [showModel, setShowModel] = useState(false)
  const [won, setWon] = useState(false)
  const [hint, setHint] = useState(false)
  const [tool, setTool] = useState<Tool>('fill')
  const [color, setColor] = useState<ColorKey>('red')
  const [steps, setSteps] = useState({ undo: false, redo: false })
  const [asking, setAsking] = useState(false)
  const [finished, setFinished] = useState(false)

  const ctx = () => canvasRef.current?.getContext('2d', { willReadFrequently: true }) ?? null
  const syncSteps = () => setSteps({ undo: history.current.canUndo, redo: history.current.canRedo })

  useEffect(() => {
    if (!picture) return
    let cancelled = false
    void audio.speakAll([
      { text: picture.title[lang], lang },
      { text: ask ? voice(lang).colourAsk[ask] : voice(lang).colourHello, lang },
    ])
    void (async () => {
      const pic = await loadPicture(picture.id)
      if (cancelled) return
      loaded.current = pic
      setLinesUrl(pic.linesUrl)
      setModelUrl(pic.modelUrl)
      setAreas(pic.areas)
      // Reopened from the gallery: carry on with what she had coloured.
      const saved = params.get('open') ? await getDrawing(params.get('open') as string) : undefined
      const c = ctx()
      if (cancelled || !saved || !c) return
      drawingId.current = saved.id
      try {
        c.drawImage(await loadImage(saved.layerDataUrl), 0, 0, SIZE, SIZE)
      } catch {
        /* a damaged image: start with clean paper instead of failing */
      }
    })().catch(() => undefined)
    const held = masks.current
    return () => {
      cancelled = true
      held.clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture?.id])

  const remember = () => {
    const c = ctx()
    if (!c) return
    history.current.push(c.getImageData(0, 0, SIZE, SIZE))
    dirty.current = true
  }

  const step = (back: boolean) => {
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

  const maskOf = (region: number): HTMLCanvasElement | undefined => {
    const pic = loaded.current
    if (!pic) return undefined
    let m = masks.current.get(region)
    if (!m) {
      m = document.createElement('canvas')
      m.width = SIZE
      m.height = SIZE
      m.getContext('2d')?.putImageData(new ImageData(regionMask(pic.regions, region), SIZE, SIZE), 0, 0)
      masks.current.set(region, m)
    }
    return m
  }

  /** One piece of a brush or eraser stroke, cut to the area the stroke began in. */
  const segment = (from: { x: number; y: number }, to: { x: number; y: number }, region: number | null) => {
    const c = ctx()
    if (!c) return
    const erase = tool === 'eraser'
    const width = erase ? ERASER_PX : BRUSH_PX
    const line = (g: CanvasRenderingContext2D) => {
      g.strokeStyle = COLOR_HEX[color]
      g.lineWidth = width
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.beginPath()
      g.moveTo(from.x, from.y)
      g.lineTo(to.x, to.y)
      g.stroke()
    }
    c.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    const mask = region === null ? undefined : maskOf(region)
    if (!mask) {
      line(c)
    } else {
      scratch.current ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE })
      const g = scratch.current.getContext('2d')
      if (g) {
        const x = Math.max(0, Math.floor(Math.min(from.x, to.x) - width))
        const y = Math.max(0, Math.floor(Math.min(from.y, to.y) - width))
        const w = Math.min(SIZE - x, Math.ceil(Math.abs(from.x - to.x) + width * 2))
        const h = Math.min(SIZE - y, Math.ceil(Math.abs(from.y - to.y) + width * 2))
        if (w > 0 && h > 0) {
          g.save()
          g.beginPath()
          g.rect(x, y, w, h)
          g.clip()
          g.clearRect(x, y, w, h)
          line(g)
          g.globalCompositeOperation = 'destination-in'
          g.drawImage(mask, 0, 0)
          g.restore()
          c.drawImage(scratch.current, x, y, w, h, x, y, w, h)
        }
      }
    }
    c.globalCompositeOperation = 'source-over'
  }

  /** After each touch in "listen and colour": cheer when the asked colour is there, or ask again kindly. */
  const afterTouch = (region: number | null) => {
    const c = ctx()
    const pic = loaded.current
    if (!ask || won || !c || !pic) return
    if (regionShare(c.getImageData(0, 0, SIZE, SIZE), pic.regions, pic.main, hexToRgba(COLOR_HEX[ask])) >= ASK_DONE) {
      setWon(true)
      setHint(false)
      audio.sfx('correct')
      void audio.speak(randomLine(voice(lang).praise), lang)
    } else if (region === pic.main && color !== ask) {
      setHint(true)
      void audio.speak(voice(lang).colourAsk[ask], lang)
    }
  }

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = ctx()
    const pic = loaded.current
    if (!c || !pic) return
    const p = toCanvas(e)
    const region = regionAt(pic.regions, SIZE, p.x, p.y)
    if (region === undefined) return
    remember()
    if (tool === 'fill') {
      const data = c.getImageData(0, 0, SIZE, SIZE)
      if (fillRegion(data, pic.regions, region, hexToRgba(COLOR_HEX[color]))) {
        c.putImageData(data, 0, 0)
        audio.sfx('pop')
        afterTouch(region)
      } else history.current.drop()
    } else {
      e.currentTarget.setPointerCapture(e.pointerId)
      stroke.current = { ...p, region: inside ? region : null }
      segment(p, { x: p.x + 0.1, y: p.y + 0.1 }, stroke.current.region)
    }
    syncSteps()
  }

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const st = stroke.current
    if (!st) return
    for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
      const p = toCanvas(ev)
      segment(st, p, st.region)
      st.x = p.x
      st.y = p.y
    }
  }

  const onUp = () => {
    const st = stroke.current
    stroke.current = null
    if (st) afterTouch(st.region ?? loaded.current?.main ?? null)
  }

  /** Keeps her picture (the gallery image, and the colour layer so she can carry on later). */
  const save = useCallback(async () => {
    const canvas = canvasRef.current
    const pic = loaded.current
    if (!canvas || !pic || !picture || !dirty.current) return
    const comp = document.createElement('canvas')
    comp.width = SIZE
    comp.height = SIZE
    const o = comp.getContext('2d')
    if (!o) return
    o.fillStyle = '#fff'
    o.fillRect(0, 0, SIZE, SIZE)
    o.drawImage(canvas, 0, 0)
    o.drawImage(pic.lines, 0, 0, SIZE, SIZE)
    const row = await saveDrawing({ id: drawingId.current, pngDataUrl: comp.toDataURL('image/png'), layerDataUrl: canvas.toDataURL('image/png'), pageId: libraryPageId(picture.id) })
    drawingId.current = row.id
    dirty.current = false
  }, [picture])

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

  /** Another request, on another picture. */
  const next = async () => {
    await save().catch(() => undefined)
    const pick = pickAsk(content.studio.library, pools, picture?.id)
    navigate(pick ? `/colour/${pick.picture.id}?ask=${pick.color}` : '/colour', { replace: true })
  }

  const clear = () => {
    remember()
    ctx()?.clearRect(0, 0, SIZE, SIZE)
    syncSteps()
    setAsking(false)
    audio.sfx('pop')
  }

  if (!picture) {
    return (
      <Screen>
        <IconButton icon="back" label={t.common.back} onClick={() => navigate('/colour')} />
      </Screen>
    )
  }

  const toolBtn = (id: Tool, icon: 'fill' | 'brush' | 'eraser', label: string) => (
    <IconButton
      icon={icon}
      label={label}
      size={38}
      className={s.colourTool}
      aria-pressed={tool === id}
      data-testid={`tool-${id}`}
      onClick={() => {
        audio.sfx('tap')
        setTool(id)
      }}
    />
  )

  return (
    <Screen className={s.studio}>
      <div className={s.colourBar}>
        <IconButton icon="back" label={t.common.back} onClick={() => void leave()} data-testid="colour-back" />
        <div className={s.colourBarEnd}>
          <IconButton icon="undo" label={t.studio.undo} onClick={() => step(true)} disabled={!steps.undo} data-testid="colour-undo" />
          <IconButton icon="undo" label={t.colouring.redo} className={s.redo} onClick={() => step(false)} disabled={!steps.redo} data-testid="colour-redo" />
          <IconButton icon="trash" label={t.colouring.clear} onClick={() => setAsking(true)} disabled={!steps.undo} data-testid="colour-clear" />
          <IconButton icon="check" label={t.colouring.done} size={40} className={s.colourDone} onClick={() => void done()} data-testid="colour-done" />
        </div>
      </div>

      <div className={s.layout}>
        <div className={s.tools}>
          {toolBtn('fill', 'fill', t.studio.fill)}
          {toolBtn('brush', 'brush', t.studio.brush)}
          {toolBtn('eraser', 'eraser', t.studio.eraser)}
          {ask ? (
            <IconButton icon="speaker" label={t.colouring.again} onClick={() => void audio.speakAll([{ text: picture.title[lang], lang }, { text: voice(lang).colourAsk[ask], lang }])} data-testid="colour-again" />
          ) : (
            <IconButton
              icon="eye"
              label={t.colouring.model}
              aria-pressed={showModel}
              className={s.colourTool}
              data-testid="colour-model-toggle"
              onClick={() => {
                if (!showModel) void audio.speak(voice(lang).colourModel, lang)
                setShowModel(!showModel)
              }}
            />
          )}
        </div>
        <div className={`${s.board} ${s.colourBoard}`}>
          {showModel && modelUrl && <img className={s.model} src={modelUrl} alt="" draggable={false} data-testid="colour-model" />}
          <div className={`${s.paper} ${s.square}`}>
            <canvas
              ref={canvasRef}
              width={SIZE}
              height={SIZE}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              aria-label={picture.title[settings.uiLang]}
              role="img"
              data-testid="colour-canvas"
              data-ready={linesUrl ? 'true' : 'false'}
              data-areas={areas}
            />
            {linesUrl && <img className={s.overlay} src={linesUrl} alt="" draggable={false} />}
          </div>
        </div>
      </div>

      <div className={s.palette} role="radiogroup" aria-label={t.studio.color.replace('{name}', '')}>
        {COLOR_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            className={`${s.swatch} ${s.bigSwatch} ${hint && k === ask ? s.swatchHint : ''}`}
            style={{ background: COLOR_HEX[k] }}
            aria-pressed={color === k}
            aria-label={fmt(t.studio.color, { name: t.colors[k] })}
            data-testid={`colour-${k}`}
            onClick={() => {
              // The colour says its own name: she chooses by sight and by ear, not by reading.
              void audio.speak(dict(lang).colors[k], lang)
              setColor(k)
              if (k === ask) setHint(false)
              if (tool === 'eraser') setTool('fill')
            }}
          />
        ))}
      </div>

      {asking && (
        <Dialog label={t.colouring.clear} onClose={() => setAsking(false)}>
          <div className={s.clearAsk}>
            <Icon name="trash" size={56} />
          </div>
          <div style={{ display: 'flex', gap: 24, justifyContent: 'center' }}>
            <IconButton icon="close" label={t.common.no} size={44} onClick={() => setAsking(false)} autoFocus data-testid="clear-no" />
            <IconButton icon="check" label={t.common.yes} size={44} onClick={clear} data-testid="clear-yes" />
          </div>
        </Dialog>
      )}

      {won && !finished && (
        <button type="button" className={s.colourNext} aria-label={t.colouring.next} data-testid="colour-next" onClick={() => void next()}>
          <Icon name="star" size={34} />
          <Icon name="next" size={40} />
        </button>
      )}

      {finished && (
        <div className={s.toast} role="status" data-testid="colour-finished">
          <Icon name="star" /> {t.studio.saved}
        </div>
      )}
    </Screen>
  )
}
