import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  ChevronDown,
  TriangleAlert,
  Layers3,
  PackageCheck,
  MessageSquareText,
  MapPin,
  Printer,
  QrCode,
  ScanLine,
  Sparkles,
  SlidersHorizontal,
  History,
  ClipboardCheck,
  ShoppingBag,
} from 'lucide-react'
import { stage, latest, changes, sku, sizes, suggest } from './domain.ts'
import type { Action, Order, Spec, Proposal, Size } from './domain.ts'
import * as client from './client.ts'

export type Dispatch = (action: Action, msg: string) => Promise<boolean>
export const rev = (n: number) => String(n).padStart(2, '0')
export const time = (at: string) =>
  new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
export function Status({ o }: { o: Order }) {
  return (
    <span className={'pill ' + stage(o).replace(' ', '')}>
      <i />
      {stage(o)}
    </span>
  )
}
export function Difference({ a, b }: { a: Spec; b: Spec }) {
  return (
    <div className="diff">
      {changes(a, b).map(([field, x, y]) => (
        <div key={field}>
          <span>{field}</span>
          <div className="values">
            <del>{x}</del>
            <ArrowRight size={16} />
            <b>{y}</b>
          </div>
        </div>
      ))}
    </div>
  )
}
export function SizeSelect({ size, onChange }: { size: Size; onChange: (s: Size) => void }) {
  return (
    <div className="sizes">
      {sizes.map((s) => (
        <button type="button" aria-pressed={s === size} key={s} onClick={() => onChange(s)}>
          {s}
        </button>
      ))}
    </div>
  )
}
export function Timeline({ orders, choose }: { orders: Order[]; choose?: (id: string) => void }) {
  const logs = orders
    .flatMap((o) => o.log.map((l) => ({ ...l, id: o.id })))
    .sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="timeline">
      {logs.map((l, i) => (
        <div key={i}>
          <i />
          <div>
            <div className="row">
              <strong>{l.title}</strong>
              <small title={new Date(l.at).toLocaleString()}>{time(l.at)}</small>
            </div>
            <p>
              {choose && (
                <button className="link" onClick={() => choose(l.id)}>
                  #{l.id} ·{' '}
                </button>
              )}{' '}
              {l.detail}
            </p>
          </div>
        </div>
      ))}
    </div>
  )
}
function Review({
  o,
  ai,
  run,
  error,
  openMsg,
}: {
  o: Order
  ai: boolean
  run: Dispatch
  error: (e: string) => void
  openMsg: () => void
}) {
  const [p, setP] = useState<Proposal>(() => suggest(o)),
    [spec, setSpec] = useState(p.spec),
    [edit, setEdit] = useState(false)
  const [dismiss, setDismiss] = useState(false),
    [reason, setReason] = useState(''),
    [loading, setLoading] = useState(false),
    [showAI, setAI] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const analyze = async () => {
    setLoading(true)
    try {
      const next = await client.ask(o)
      setP(next)
      setSpec(next.spec)
      setEdit(false)
      setConfirm(false)
      setAI(false)
    } catch (e) {
      error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  const received = o.log.filter(event => event.title.startsWith('Change received')).reverse()
  const delta = changes(latest(o), spec)
  return (
    <section className="card review">
      <div className="row heading">
        <h3>
          <MessageSquareText />
          Change request
        </h3>
      </div>
      {o.messages.map((msg, n) => (
        <div className="bubble" key={n}>
          <div className="row">
            <b>{o.name}</b>
            <small>{time(received.at(n - o.messages.length)?.at || o.log[0].at)}</small>
          </div>
          <p>{msg}</p>
        </div>
      ))}
      <div className="row proposal">
        <h4>Proposed changes</h4>
        <small className="method">
          <Layers3 size={13} />
          {edit ? 'Manual review' : p.source}
        </small>
      </div>
      {p.uncertain && (
        <p className="warn">
          <TriangleAlert size={17} />
          {p.reason}
        </p>
      )}
      {!edit && <Difference a={latest(o)} b={spec} />}
      {edit && (
        <div className="stack editor">
          <label>
            Size
            <SizeSelect size={spec.size} onChange={(size) => setSpec({ ...spec, size })} />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={spec.wrap}
              onChange={(e) => setSpec({ ...spec, wrap: e.target.checked })}
            />
            Add gift wrap
          </label>
          <label>
            Gift note
            <input
              maxLength={100}
              placeholder="Leave empty for no note"
              value={spec.note}
              onChange={(e) => setSpec({ ...spec, note: e.target.value })}
            />
          </label>
          <Difference a={latest(o)} b={spec} />
        </div>
      )}
      <div className="row actions">
        <button
          className="link muted"
          onClick={() => {
            setEdit(!edit)
            setSpec(edit ? p.spec : spec)
            setConfirm(false)
            setDismiss(false)
          }}
        >
          <SlidersHorizontal size={14} />
          {edit ? 'Undo edits' : 'Edit changes'}
        </button>
        {ai && (
          <button
            className="link"
            onClick={() => {
              setAI(!showAI)
              setConfirm(false)
              setDismiss(false)
            }}
          >
            <Sparkles size={14} />
            AI review
          </button>
        )}
        {p.quotes.length > 0 && !edit && (
          <details>
            <summary>View source</summary>
            <div>
              {p.quotes.map((q, i) => (
                <q key={i}>{q}</q>
              ))}
            </div>
          </details>
        )}
      </div>
      {showAI && (
        <div className="notice">
          <p>
            Send the message text and current packing options to OpenAI for a suggestion. Remove any
            personal details before sending.
          </p>
          <button disabled={loading} className="border" onClick={analyze}>
            {loading ? 'Reading request…' : 'Request AI suggestion'}
          </button>
        </div>
      )}
      {confirm ? (
        <div className="notice">
          <b>Replace slip {rev(o.slips.length)}?</b>
          <p>
            Confirm the buyer’s intent and stock availability. The old QR code will stop working for
            handover.
          </p>
          <div className="buttons">
            <button
              className="primary"
              onClick={() =>
                run(
                  { type: 'approve', spec, reviewed: true },
                  'New slip issued. The previous QR is now void.',
                )
              }
            >
              Confirm change
            </button>
            <button className="border" onClick={() => setConfirm(false)}>
              Back
            </button>
          </div>
        </div>
      ) : dismiss ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            if (reason.trim())
              void run({ type: 'dismiss', reason }, 'Request dismissed. The current slip remains valid.')
          }}
        >
          <label>
            Why is no change needed?
            <input
              required
              maxLength={70}
              placeholder="e.g. Buyer confirmed original size"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="buttons">
            <button className="primary" disabled={!reason.trim()}>
              Record reason
            </button>
            <button type="button" className="border" onClick={() => setDismiss(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="buttons">
          <button
            className="primary fill"
            onClick={() => {
              setConfirm(true)
              setAI(false)
            }}
            disabled={!delta.length || loading}
          >
            Approve & replace slip <ArrowRight size={17} />
          </button>
          <button
            className="border"
            disabled={loading}
            onClick={() => {
              setDismiss(true)
              setAI(false)
            }}
          >
            Dismiss
          </button>
        </div>
      )}
    </section>
  )
}
function Pack({
  o,
  run,
  scan,
  openMsg,
}: {
  o: Order
  run: Dispatch
  scan: (c: string) => void
  openMsg: () => void
}) {
  const s = latest(o),
    [entered, set] = useState('')
  const done = stage(o) === 'Ready' || o.released
  return (
    <section className="card pack">
      <div className="row heading">
        <h3>
          <ClipboardCheck />
          Packing checks
        </h3>
      </div>
      {o.slips.length > 1 && (
        <div className="prior">
          <h4>What changed</h4>
          <Difference a={o.slips[o.slips.length - 2]} b={s} />
        </div>
      )}
      <div className="checks">
        {o.checked.includes('sku') ? (
          <div className="done">
            <Check />
            {sku(o)} verified
          </div>
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await run({ type: 'verify', part: 'sku', value: entered }, 'Item matched.')) set('')
            }}
          >
            <label>
              Scan or type the garment SKU
              <input
                required
                autoComplete="off"
                value={entered}
                onChange={(e) => set(e.target.value)}
                maxLength={45}
                placeholder="SKU on the garment"
              />
            </label>
            <button className="border" disabled={!entered.trim()}>
              <ScanLine />
              Verify item
            </button>
          </form>
        )}
        {s.wrap &&
          (o.checked.includes('wrap') ? (
            <div className="done">
              <Check />
              Gift wrapped
            </div>
          ) : (
            <button
              className="confirm"
              onClick={() =>
                run({ type: 'verify', part: 'wrap', value: 'wrapped' }, 'Gift wrap confirmed.')
              }
            >
              <i />I added the gift wrap
            </button>
          ))}
        {s.note &&
          (o.checked.includes('note') ? (
            <div className="done">
              <Check />
              Note included
            </div>
          ) : (
            <button
              className="confirm"
              onClick={() =>
                run({ type: 'verify', part: 'note', value: s.note }, 'Gift note confirmed.')
              }
            >
              <i />I included the note “{s.note}”
            </button>
          ))}
      </div>
      {o.released ? (
        <p className="notice">
          <PackageCheck />
          Handover recorded. This order is closed.
        </p>
      ) : done ? (
        <button className="primary full" onClick={() => scan('')}>
          <ScanLine />
          Check handover code
        </button>
      ) : (
        <p className="hint">Complete all checks to enable handover.</p>
      )}
    </section>
  )
}
function Paper({ o, scan }: { o: Order; scan: (c: string) => void }) {
  const [n, setN] = useState(o.slips.length - 1),
    s = o.slips[n],
    old = n !== o.slips.length - 1
  return (
    <section className="paperArea">
      <div className="row heading">
        <h3>
          <QrCode />
          Packing slip
        </h3>
        <button
          className="icon"
          aria-label="Print slip"
          title="Print slip"
          onClick={() => window.print()}
        >
          <Printer size={17} />
        </button>
      </div>
      <article className={'paper ' + (old ? 'old' : '')}>
        <div className="paperTop">
          <span>
            <Layers3 size={19} /> SLIPSIGNAL
          </span>
          <b>REV {rev(n + 1)}</b>
        </div>
        <div className="sheet">
          <small>ORDER #{o.id}</small>
          <h3>{o.item}</h3>
          <div className="itemStats">
            <div>
              <small>SIZE</small>
              <b>{s.size}</b>
            </div>
            <div>
              <small>QTY</small>
              <b>01</b>
            </div>
            <div>
              <small>BIN</small>
              <b>{o.bin}</b>
            </div>
          </div>
          <div className="sku">{sku(o, s)}</div>
          {s.wrap && <strong className="extra">+ Gift wrap</strong>}
          {s.note && <strong className="extra">+ Note “{s.note}”</strong>}
        </div>
        <p className="dispatchNote">
          {old ? 'VOID · Do not dispatch' : o.released ? 'SENT · Do not resend' :
            stage(o) === 'On hold' ? 'HOLD · Set aside and check messages' :
              stage(o) === 'Packing' ? 'PACKING · Finish checks before pickup' :
                'Scan again at pickup. One handover only.'}
        </p>
        <div className="stub">
          <QRCodeSVG
            size={104}
            value={s.code}
            level="M"
            fgColor="#142332"
            title="Slip verification code"
          />
          <div>
            <small>HANDOVER CODE</small>
            <strong>{s.code}</strong>
            <p>Check at dispatch</p>
          </div>
        </div>
        {(old || o.released) && <div className="stamp">{old ? 'VOID' : 'SENT'}</div>}
      </article>
      {o.slips.length > 1 && (
        <label className="select">
          View slip
          <select value={n} onChange={(e) => setN(Number(e.target.value))}>
            {o.slips.map((v, i) => (
              <option key={v.code} value={i}>
                Rev {rev(i + 1)} · {i === o.slips.length - 1 ? 'Current' : 'Voided'}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
      )}
      <button className="border full" onClick={() => scan(s.code)}>
        <ScanLine />
        Check this slip
      </button>
      {o.slips.length > 1 && !old && (
        <button className="link oldLink" onClick={() => scan(o.slips.at(-2)!.code)}>
          Test previous QR <ChevronRight size={14} />
        </button>
      )}
    </section>
  )
}
export function Details({
  o,
  run,
  scan,
  ai,
  error,
  openMsg,
}: {
  o: Order
  run: Dispatch
  scan: (s: string) => void
  ai: boolean
  error: (s: string) => void
  openMsg: () => void
}) {
  const held = !!o.messages.length
  const [reason, setReason] = useState('')
  return (
    <div className="detail">
      <div className="row title">
        <div>
          <h2>
            Order #{o.id} <Status o={o} />
          </h2>
          <div className="meta">
            <span>{o.name}</span>
            <span>
              <MapPin size={14} /> Bin {o.bin}
            </span>
            <span>
              <ShoppingBag size={14} /> 1 item
            </span>
          </div>
        </div>
        {!o.released && (
          <button className="border message" onClick={openMsg}>
            <MessageSquareText />
            {o.enteringMessage ? 'Resume entry' : 'New message'}
          </button>
        )}
      </div>
      <div className="columns">
        <div className="ops">
          {o.enteringMessage ? (
            <section className="card stack entryHold" key={o.version}>
              <h3><MessageSquareText /> Message not saved</h3>
              <p>Keep this parcel aside. The hold stays active even if you close the message box.</p>
              <button className="primary" onClick={openMsg}>Finish recording message</button>
              <details>
                <summary>Opened by mistake?</summary>
                <form className="stack" onSubmit={async (e) => {
                  e.preventDefault()
                  if (reason.trim()) await run({ type: 'cancelEntry', reason }, 'Entry cancelled with a reason.')
                }}>
                  <label>Why is there no new request?
                    <input maxLength={70} required value={reason} onChange={e => setReason(e.target.value)} />
                  </label>
                  <button className="border" disabled={!reason.trim()}>Cancel entry and log reason</button>
                </form>
              </details>
            </section>
          ) : held ? (
            <Review key={o.version} {...{ o, run, ai, error, openMsg }} />
          ) : (
            <Pack {...{ o, run, scan, openMsg }} />
          )}
          <section className="card">
            <div className="heading row">
              <h3>
                <History />
                Order history
              </h3>
              <small>{o.log.length} events</small>
            </div>
            <Timeline orders={[o]} />
          </section>
        </div>
        <Paper key={latest(o).code} {...{ o, scan }} />
      </div>
    </div>
  )
}
