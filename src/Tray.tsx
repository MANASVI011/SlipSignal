import { ArrowUpRight, CheckCircle2, PackageOpen, ScanLine, Trash2, TriangleAlert } from 'lucide-react'
import { inspect, stage, latest } from './domain.ts'
import type { Order } from './domain.ts'

export function Tray({
  orders,
  codes,
  change,
  select,
  scan,
  lost,
  demo,
}: {
  orders: Order[]
  codes: string[]
  change: (s: string[]) => void
  select: (s: string) => void
  scan: (s: string) => void
  lost: boolean
  demo: boolean
}) {
  const rows = codes
    .map((code) => ({ code, ...inspect(orders, code) }))
    .sort((a, b) => Number(a.ok) - Number(b.ok))
  const blocked = lost ? rows.length : rows.filter((x) => !x.ok).length
  return (
    <div className="activity tray">
      <div className="row heading">
        <h1>Pickup tray</h1>
        <button className="primary" onClick={() => scan('')}>
          <ScanLine />
          Check slip
        </button>
      </div>
      <p>
        Keep this tab open while parcels wait for courier pickup. A changed order moves to the top. Check
        the paper again at handover.
      </p>
      {!rows.length ? (
        <section className="card empty">
          <PackageOpen size={32} />
          <h3>No parcels staged</h3>
          <p>Check a slip, then add it to this tray.</p>
          {demo && orders.some((o) => !o.released) && (
            <button
              className="border"
              onClick={() => change(orders.filter((o) => !o.released).map((o) => o.slips[0].code))}
            >
              Load original demo slips
            </button>
          )}
        </section>
      ) : (
        <>
          <div className={'row summary ' + (blocked ? 'stop' : 'pass')}>
            <h3>
              {blocked ? <TriangleAlert /> : <CheckCircle2 />}
              {lost
                ? 'Disconnected · pause pickup'
                : blocked
                  ? 'Pull ' + blocked + ' of ' + rows.length + ' aside'
                  : rows.length === 1
                    ? '1 parcel ready'
                    : 'All ' + rows.length + ' checks passed'}
            </h3>
            <small>{demo ? 'In this browser' : 'Refreshes every 4 seconds'}</small>
          </div>
          {rows.map((r) => (
            <section key={r.code} className="card trayrow">
              <div className="row">
                <div>
                  <h3>{r.order ? '#' + r.order.id + ' · Bin ' + r.order.bin : 'Unknown code'}</h3>
                  <small>
                    {r.code} {r.order ? ' · Rev ' + (r.index! + 1) : ''}
                  </small>
                </div>
                <button
                  className="icon"
                  aria-label={'Remove ' + r.code + ' from tray'}
                  title="Remove from tray"
                  onClick={() => change(codes.filter((c) => c !== r.code))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <p className={lost || !r.ok ? 'blocked' : 'clear'}>
                {lost
                  ? 'Pause pickup until reconnected'
                  : r.ok
                    ? 'Ready · ' + r.order!.item
                    : r.headline}
              </p>
              <div className="buttons">
                {r.order && (
                  <button className="link" onClick={() => select(r.order!.id)}>
                    Open order <ArrowUpRight size={14} />
                  </button>
                )}
                {r.order && !r.ok && stage(r.order) === 'Ready' && latest(r.order).code !== r.code && (
                  <small>Scan the replacement, then remove this slip.</small>
                )}
                {r.ok && !lost && (
                  <button className="link" onClick={() => scan('')}>
                    Recheck for handover <ScanLine size={14} />
                  </button>
                )}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
