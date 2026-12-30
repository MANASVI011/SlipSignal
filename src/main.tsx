import { AccountRoot, SignOut } from './Account.tsx'
import type { Profile } from './Account.tsx'
import { Progress } from './Progress.tsx'
import { GitBranch, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Camera as Cam,
  History,
  Layers3,
  LayoutDashboard,
  LockKeyhole,
  PackageOpen,
  MapPin,
  Package,
  Plus,
  ScanLine,
  Search,
  ShieldAlert,
  X,
  Download,
} from 'lucide-react'
import { stage, latest, sku, inspect, createSchema } from './domain.ts'
import type { Order, Action, Size } from './domain.ts'
import { Details, Status, SizeSelect, Timeline, Difference, rev } from './desk.tsx'
import { Tray } from './Tray.tsx'
import { Camera } from './Camera.tsx'
import * as db from './client.ts'
import './style.css'

const tabs = ['Orders', 'Check slip', 'Pickup', 'Activity'] as const
type Tab = (typeof tabs)[number]
type Modal = 'Build progress' | 'New order' | 'Customer message' | 'How it works' | 'Reset demo' | null
function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    return () => ref.current?.close()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <div className="row heading">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
const orderFields = [
  ['id', 'Order number', '1050', 18],
  ['name', 'Customer alias', 'Sam', 70],
  ['item', 'Item and colour', 'Classic tee · Moss', 70],
  ['base', 'SKU without size', 'TEE-MS', 25],
  ['bin', 'Storage bin', 'B-07', 18],
] as const
function NewOrder({ save }: { save: (data: Record<string, string>) => void }) {
  const [size, set] = useState<Size>('M')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        save({ ...(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>), size })
      }}
    >
      <p>One garment per order. Use an alias and leave out contact details.</p>
      {orderFields.map(([name, label, placeholder, max]) => (
        <label key={name}>
          {label}
          <input
            required
            name={name}
            placeholder={placeholder}
            maxLength={max}
            pattern={name === 'id' || name === 'base' ? '[A-Za-z0-9\\-]+' : undefined}
          />
        </label>
      ))}
      <label>
        Size
        <SizeSelect size={size} onChange={set} />
      </label>
      <button className="primary">Create order & issue slip</button>
    </form>
  )
}
function Message({ o, save }: { o: Order; save: (s: string) => void }) {
  const [s, set] = useState('')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (s.trim()) save(s)
      }}
    >
      <p>
        Order #{o.id} · {o.name} · {sku(o)}
      </p>
      <label>
        Paste a request from chat
        <textarea
          value={s}
          required
          maxLength={1200}
          rows={5}
          placeholder="Please change the size to XL and gift wrap it."
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="samples">
        <small>Try a sample</small>
        {[
          'Size ' + (latest(o).size === 'XL' ? 'M' : 'XL') + ' beku, gift wrap maadi.',
          'Add a note: “Happy birthday, Tara!”',
          'Maybe M or L? I’ll check.',
        ].map((t) => (
          <button type="button" className="border" key={t} onClick={() => set(t)}>
            {t}
          </button>
        ))}
      </div>
      <p>Handover is on hold. Closing this box keeps it paused. Remove personal details before saving.</p>
      <button className="primary" disabled={!s.trim()}>
        Save & hold parcel
      </button>
    </form>
  )
}
function Scanner({
  orders,
  code,
  start,
  select,
  release,
  busy,
  unavailable,
  stageSlip,
  staged,
  preview,
}: {
  stageSlip: (s: string) => void
  staged: boolean
  preview: boolean
  orders: Order[]
  code: string
  start: (s: string) => void
  select: (id: string) => void
  release: (o: Order, s: string) => void
  busy: boolean
  unavailable: boolean
}) {
  const [value, set] = useState(preview ? '' : code),
    [camera, cam] = useState(false)
  const hit = code ? inspect(orders, code) : null,
    o = hit?.order
  const submit = (s: string) => {
    cam(false)
    set(s)
    start(s.trim().toUpperCase())
  }
  return (
    <div className="scanner">
      <div className="scanHead">
        <span className="scanMark">
          <ScanLine size={30} />
        </span>
        <h1>Check a slip</h1>
        <p>Scan the printed QR or enter its handover code.</p>
      </div>
      <section className="card stack">
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault()
            submit(value)
          }}
        >
          <input
            aria-label="Handover code"
            placeholder="SS-…"
            value={value}
            onChange={(e) => {
              set(e.target.value)
              start('')
            }}
            maxLength={60}
          />
          <button className="primary" disabled={!value.trim()}>
            Check
          </button>
        </form>
        <button
          className="border"
          onClick={() => {
            cam(!camera)
            start('')
          }}
        >
          <Cam /> {camera ? 'Close camera' : 'Use camera'}
        </button>
        {camera && <Camera onCode={submit} />}
        {unavailable ? (
          <p className="warn">Connection lost. Reconnect to check this parcel.</p>
        ) : (
          hit && (
            <div className={'verdict ' + (hit.ok ? 'pass' : 'stop')}>
              <div className="heading row">
                <h3>
                  {hit.ok ? <CheckCircle2 /> : <ShieldAlert />}
                  {hit.headline}
                </h3>
              </div>
              {o && (
                <div className="scanMeta">
                  #{o.id} · Bin {o.bin} · Slip {rev(hit.index! + 1)}
                </div>
              )}
              <p>{hit.reason}</p>
              {o && hit.index !== o.slips.length - 1 && (
                <Difference a={o.slips[hit.index!]} b={latest(o)} />
              )}
              {o && hit.ok && preview && (
                <p>Enter or scan the code on the physical slip to record handover.</p>
              )}
              {o && hit.ok && !preview && (
                <button className="primary full" disabled={busy} onClick={() => release(o, code)}>
                  Confirm handover <ArrowRight size={16} />
                </button>
              )}
              {o && !o.released && (
                <button className="border full" onClick={() => stageSlip(code)}>
                  <PackageOpen />
                  {staged ? 'Open pickup tray' : 'Add to pickup tray'}
                </button>
              )}
              {o && (
                <button className="border full" onClick={() => select(o.id)}>
                  View order #{o.id} <ChevronRight size={15} />
                </button>
              )}
            </div>
          )
        )}
      </section>
      <p className="foot">Handover records a local dispatch. No courier is booked.</p>
    </div>
  )
}
function Guide({ reset, ai }: { reset: () => void; ai: boolean }) {
  return (
    <div className="stack">
      <p>SlipSignal checks whether the paper on a parcel still matches what the customer asked for.</p>
      <ol>
        <li>
          <b>Check the original.</b> Open #1048 in the sample store. Select “Check this slip” to see the
          hold. Return to the order.
        </li>
        <li>
          <b>Review the request.</b> Confirm stock and intent, then approve the change. Try “Test
          previous QR” to see why the old paper is unsafe.
        </li>
        <li>
          <b>Repack.</b> Enter the SKU from the replacement slip and confirm the wrap. In a store, read
          the SKU from the actual garment.
        </li>
        <li>
          <b>Check the new slip.</b> At pickup, scan the printed QR or type its code. Confirm the
          handover only once.
        </li>
      </ol>
      <p>
        {db.portable
          ? 'This is a single-browser demo with sample data. It uses local rules and saves in this browser when available.'
          : ai
            ? 'AI suggestions are opt-in. Only a human can approve a change.'
            : 'Staff review changes locally. No customer message is sent to an AI provider.'}{' '}
        Customer messages must be entered manually. No carrier or shop is connected.
      </p>
      {db.portable && (
        <button className="border" onClick={reset}>
          Reset sample store
        </button>
      )}
    </div>
  )
}
function App({user,leave}:{user:Profile|null;leave:()=>void}) {
  const [tray, setTray] = useState<string[]>([]),
    [preview, setPreview] = useState(false)
  const [editing, setEditing] = useState<Order | null>(null)
  const [orders, setOrders] = useState<Order[]>([]),
    [id, setID] = useState(''),
    [tab, setTab] = useState<Tab>('Orders'),
    [modal, show] = useState<Modal>(null)
  const [filter, setFilter] = useState('Open'),
    [search, setSearch] = useState(''),
    [code, setCode] = useState(''),
    [compact, setCompact] = useState(false)
  const [notice, tell] = useState(''),
    [bad, warn] = useState(''),
    [loaded, load] = useState(false),
    [locked, lock] = useState(false),
    [busy, setBusy] = useState(false),
    [lost, setLost] = useState(false),
    [ai, setAI] = useState(false)
  const seq = useRef(0),
    working = useRef(false)
  const current = orders.find((x) => x.id === id) || orders[0]
  const visible = orders.filter(
    (o) =>
      (filter === 'Open' ? !o.released : filter === 'All' || stage(o) === filter) &&
      [o.id, o.name, o.bin, sku(o), o.item]
        .join(' ')
        .toLowerCase()
        .includes(search.replace(/^#/, '').trim().toLowerCase()),
  )
  const example = db.portable ? orders.find(o => o.id === '1048') : undefined
  const chosen = visible.find((x) => x.id === current?.id) || visible[0]
  const jump = (id: string) => {
    setTab('Orders')
    setFilter(orders.find((o) => o.id === id)?.released ? 'All' : 'Open')
    setSearch('')
    setID(id)
    setCompact(true)
    window.scrollTo(0, 0)
  }
  const refresh = async () => {
    if (working.current) return
    const ticket = ++seq.current
    try {
      const d = await db.getAll()
      if (ticket !== seq.current) return
      setOrders(d.orders)
      setAI(d.ai)
      setLost(false)
      lock(false)
      load(true)
    } catch (e) {
      if (ticket !== seq.current) return
      if (e instanceof db.AuthError) {
        lock(true)
        return
      }
      setLost(true)
      load(true)
    }
  }
  useEffect(() => {
    void refresh()
    const t = window.setInterval(() => {
      if (!document.hidden && !working.current && !db.portable) void refresh()
    }, 4000)
    const sync = () => {
      void refresh()
    }
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      clearInterval(t)
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [])
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => tell(''), 4100)
      return () => clearTimeout(t)
    }
  }, [notice])
  const perform = async (fn: () => Promise<Order[]>, msg: string) => {
    if (working.current) return false
    working.current = true
    setBusy(true)
    seq.current++
    warn('')
    try {
      const result = await fn()
      setOrders(result)
      show(null)
      tell(msg)
      setLost(false)
      return true
    } catch (e) {
      warn((e as Error).message)
      working.current = false
      void refresh()
      return false
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const run = async (action: Action, msg: string) => perform(() => db.send(chosen, action), msg)
  const startEntry = async () => {
    const target = chosen
    if (!target || target.released || working.current) return
    let snapshot = target
    if (!target.enteringMessage) {
      const saved = await perform(async () => {
        const rows = await db.send(target, { type: 'beginEntry' })
        const held = rows.find(o => o.id === target.id && o.enteringMessage)
        if (!held) throw Error('No saved hold.')
        snapshot = held
        return rows
      }, '')
      if (!saved) {
        warn('Hold not confirmed. Physically set parcel #' + target.id + ' aside and notify pickup staff. Reconnect and retry.')
        return
      }
    }
    warn('')
    setEditing(snapshot)
    show('Customer message')
  }
  const scan = (s: string) => {
    setPreview(Boolean(s) && !db.portable)
    setCode(s)
    setTab('Check slip')
    window.scrollTo(0, 0)
    void refresh()
  }
  const changeTab = (t: Tab) => {
    setPreview(false)
    warn('')
    setTab(t)
    setCompact(false)
    setCode('')
    if (t === 'Check slip' || t === 'Pickup') void refresh()
  }
  const close = () => {
    show(null)
    setEditing(null)
    warn('')
  }
  function exportLog() {
    const entries = orders
      .flatMap((o) => o.log.map((l) => ({ order: o.id, time: l.at, event: l.title })))
      .sort((a, b) => b.time.localeCompare(a.time))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' }),
    )
    link.download = 'slipsignal-activity.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  useEffect(() => {
    if (modal === 'Customer message') show(null)
  }, [chosen?.id])
  if (locked)
    return (
      <main className="scanner">
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault()
            db.unlock(String(new FormData(e.currentTarget).get('key')))
            warn('Check the access code if the desk stays locked.')
            void refresh()
          }}
        >
          <h2>
            <LockKeyhole /> SlipSignal
          </h2>
          <label>
            Store access code
            <input name="key" type="password" required />
          </label>
          {bad && <p>{bad}</p>}
          <button className="primary">Unlock desk</button>
        </form>
      </main>
    )
  const error = bad && (
    <div role="alert" className="error row">
      <span>{bad}</span>
      <button className="icon" aria-label="Clear error" onClick={() => warn('')}>
        <X size={16} />
      </button>
    </div>
  )
  return (
    <>
      <header>
        <div className="nav">
          <button className="brand" onClick={() => changeTab('Orders')}>
            <span>
              <Layers3 />
            </span>
            SlipSignal
          </button>
          <nav>
            {tabs.map((t, i) => {
              const Icon = [LayoutDashboard, ScanLine, PackageOpen, History][i]
              return (
                <button key={t} aria-pressed={tab === t} onClick={() => changeTab(t)}>
                  <Icon />
                  {t}
                  {t === 'Pickup' && tray.length > 0 && (
                    <b
                      className={
                        lost || tray.some((c) => !inspect(orders, c).ok) ? 'count flagged' : 'count'
                      }
                    >
                      {tray.length}
                    </b>
                  )}
                </button>
              )
            })}
          </nav>
          <div className="right">
            <button className="buildLink" aria-label="Build progress" title="Build progress" onClick={() => show('Build progress')}>
              <GitBranch size={16}/> <span>Progress</span>
            </button>
            {user && <span className="env shopPill" title={user.shop}>{user.shop}</span>}
            <span className="env">
              <i />
              {db.portable ? 'Browser demo' : lost ? 'Disconnected' : 'Connected'}
            </span>
            {user && <SignOut user={user} done={leave}/>}
            <button
              className="help"
              title="How it works"
              aria-label="How it works"
              onClick={() => show('How it works')}
            >
              <CircleHelp />
            </button>
          </div>
        </div>
      </header>
      {lost && (
        <div className="error row">
          Cannot reach the desk. Dispatch paused.<button onClick={refresh}>Retry</button>
        </div>
      )}
      {db.volatile && (
        <div className="warn">Storage unavailable. Demo changes last until you close this page.</div>
      )}
      {loaded ? (
        <main aria-busy={busy}>
          {example && tab === 'Orders' && (
            <section className="rehearsal" aria-label="Slip rehearsal">
              <div>
                <strong>Will the first slip still work?</strong>
                <p>Test order #1048 after a buyer changes the size. Sample data stays in this browser.</p>
              </div>
              <button className="primary" onClick={() => scan(example.slips[0].code)}>
                <Play size={16} fill="currentColor" /> Run demo
              </button>
            </section>
          )}
          {user && !orders.length && !lost && tab==='Orders' && (
            <section className="firstOrder">
              <span><Package size={27}/></span>
              <h2>{user.shop} is ready</h2>
              <p>Create your first packing slip. Your orders stay separate from the sample shop.</p>
              <button className="primary" onClick={()=>show('New order')}><Plus size={17}/> New order</button>
            </section>
          )}
          {tab === 'Orders' && (!user || orders.length>0) && (
            <div className={'layout ' + (compact ? 'mobileDetail' : '')}>
              <aside>
                <div className="row listHead">
                  <h1>
                    Orders <span>{visible.length}</span>
                  </h1>
                  <button className="primary new" onClick={() => show('New order')}>
                    <Plus />
                    New order
                  </button>
                </div>
                <div className="search">
                  <Search size={17} />
                  <input
                    placeholder="Search orders, bins or SKUs"
                    aria-label="Search orders"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="filters">
                  {['Open', 'On hold', 'Sent', 'All'].map((t) => (
                    <button key={t} aria-pressed={filter === t} onClick={() => setFilter(t)}>
                      {t}
                      {t === 'On hold' && <b>{orders.filter((x) => stage(x) === 'On hold').length}</b>}
                    </button>
                  ))}
                </div>
                <div className="queue">
                  {visible.map((o) => (
                    <button
                      className="order"
                      key={o.id}
                      aria-pressed={chosen?.id === o.id}
                      onClick={() => {
                        setID(o.id)
                        setCompact(true)
                        warn('')
                        window.scrollTo(0, 0)
                      }}
                    >
                      <div className="row">
                        <strong>#{o.id}</strong>
                        <Status o={o} />
                      </div>
                      <span>{o.name}</span>
                      <div className="row sub">
                        <span>
                          <MapPin size={13} />
                          {o.bin}
                        </span>
                        <small>{sku(o)}</small>
                      </div>
                    </button>
                  ))}
                  {!visible.length && <p className="empty">No orders in this view.</p>}
                </div>
              </aside>
              <div className="mainOrder">
                <button className="back" onClick={() => setCompact(false)}>
                  <ArrowLeft size={16} />
                  All orders
                </button>
                {chosen ? (
                  <Details
                    key={latest(chosen).code}
                    o={chosen}
                    ai={ai}
                    error={warn}
                    run={run}
                    scan={scan}
                    openMsg={startEntry}
                  />
                ) : (
                  <div className="empty">
                    <Package />
                    <h3>No matching orders</h3>
                    <p>Check your filters or add a new order.</p>
                  </div>
                )}
              </div>
            </div>
          )}
          {tab === 'Check slip' && (
            <Scanner
              orders={orders}
              code={code}
              start={(s) => {
                setPreview(false)
                setCode(s)
              }}
              preview={preview}
              staged={tray.includes(code)}
              stageSlip={(s) => {
                setTray([...new Set([...tray, s])])
                changeTab('Pickup')
              }}
              select={jump}
              busy={busy}
              unavailable={lost}
              release={async (o, s) => {
                if (
                  await perform(
                    () => db.send(o, { type: 'release', code: s }),
                    'Handover recorded for #' + o.id,
                  )
                ) {
                  setTray((t) => t.filter((c) => c !== s))
                  setFilter('All')
                  setSearch('')
                  setID(o.id)
                  setCompact(true)
                  setTab('Orders')
                }
              }}
            />
          )}
          {tab === 'Pickup' && (
            <Tray
              orders={orders}
              codes={tray}
              change={setTray}
              select={jump}
              scan={scan}
              lost={lost}
              demo={db.portable}
            />
          )}
          {tab === 'Activity' && (
            <div className="activity">
              <div className="row heading">
                <h1>Activity</h1>
                <button className="border" onClick={exportLog}>
                  <Download />
                  Export log
                </button>
              </div>
              <section className="card">
                <Timeline orders={orders} choose={jump} />
              </section>
            </div>
          )}
        </main>
      ) : (
        <div className="empty">
          <Clock3 />
          Opening desk…
        </div>
      )}
      {modal && (
        <Dialog title={modal} close={close}>
          {modal === 'Build progress' && <Progress orders={orders} portable={db.portable} />}
          {modal === 'New order' && (
            <NewOrder
              save={async (data) => {
                const parsed = createSchema.safeParse(data)
                if (!parsed.success) {
                  warn(
                    'Use letters, numbers and hyphens for the ID and SKU. Order numbers need at least two characters.',
                  )
                  return
                }
                if (await perform(() => db.add(parsed.data), 'New slip issued.')) jump(parsed.data.id)
              }}
            />
          )}
          {modal === 'Customer message' && editing && chosen?.id === editing.id && (
            <Message
              o={editing}
              save={(text) => {
                void perform(
                  () => db.send(editing, { type: 'message', text }),
                  'Handover paused. Review the customer request.',
                )
              }}
            />
          )}
          {modal === 'How it works' && <Guide reset={() => show('Reset demo')} ai={ai} />}
          {modal === 'Reset demo' && (
            <div className="stack">
              <p>
                This removes all orders and changes in this browser demo and restores the five samples.
                Previously printed codes will expire.
              </p>
              <button
                className="primary"
                onClick={() => {
                  setTray([])
                  setOrders(db.reset())
                  changeTab('Orders')
                  setFilter('Open')
                  setID('1048')
                  setSearch('')
                  close()
                }}
              >
                Reset sample store
              </button>
            </div>
          )}
          {error}
        </Dialog>
      )}
      {!modal && bad && <div className="floating">{error}</div>}
      {notice && !bad && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {notice}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<AccountRoot render={(user,leave)=><App key={user?.desk||'sample'} user={user} leave={leave}/>}/>)
