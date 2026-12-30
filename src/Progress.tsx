import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CircleCheck, GitBranch, RefreshCw } from 'lucide-react'
import { stage } from './domain.ts'
import type { Order } from './domain.ts'

const repo = 'MANASVI011/SlipSignal'
const branch = 'main'
const git = 'https://github.com/' + repo
export const historyURL = git + '/commits/' + branch
const baseline = [
  { name: 'Database connection checks', sha: '5e0848dfcdf9c0b96aa8d36231c0ca95144c32db' },
  { name: 'Phase 01 · Runnable dispatch desk', sha: '76f3f5ee3e2b61f9b52637656db545418197d065' },
  { name: 'Phase 02 · Hold before typing', sha: 'a213162a94cce4dc369a022ca83007f4505f5d51' },
  { name: 'Phase 03 · Run demo and progress', sha: 'cf43adf0702175e0ffbd384cbc864da5dbe968aa' },
  { name: 'Phase 04 · Printed slip checks', sha: 'd8aadfc1ca0cef1e99b1da1e68cf63396f6cd2b3' },
] as const
type Commit = { sha: string; name: string }
const shaFormat = /^[a-f0-9]{40}$/
const embedded = (import.meta as unknown as { env: { VITE_PREVIEW_REV?: string } }).env.VITE_PREVIEW_REV
const shipped = embedded && shaFormat.test(embedded) ? embedded : undefined
const snapshots: Commit[] = [
  ...baseline,
  ...(shipped && !baseline.some(c=>c.sha===shipped) ? [{name: 'Running build',sha:shipped}] : []),
]
type State = 'loading' | 'current' | 'offline'

/** No order IDs, customer fields, account tokens or cookies are sent with this lookup. */
export async function readPublicHistory(signal: AbortSignal): Promise<Commit[]> {
  const response = await fetch('https://api.github.com/repos/' + repo +
    '/commits?per_page=20&sha=' + encodeURIComponent(branch), {
    signal, credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    headers:{Accept:'application/vnd.github+json'}
  })
  if (!response.ok) throw new Error('GitHub unavailable')
  const raw:unknown = await response.json()
  if (!Array.isArray(raw) || !raw.length) throw new Error('No history')
  return raw.slice(0,20).map(row=>{
    if (typeof row?.sha !== 'string' || !shaFormat.test(row.sha) ||
        typeof row.commit?.message !== 'string') throw new Error('Unexpected commit')
    return {sha:row.sha,name:row.commit.message.split('\n')[0].slice(0,100)}
  })
}

export function Progress({orders, portable}:{orders:Order[];portable:boolean}) {
  const [state, setState] = useState<State>('loading')
  const [log, setLog] = useState<Commit[]>([])
  const [time, setTime] = useState('')
  const current = useRef<AbortController | null>(null)
  const refresh = async () => {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setState('loading')
    const clock = window.setTimeout(() => controller.abort(), 6000)
    try {
      const rows = await readPublicHistory(controller.signal)
      if (current.current !== controller) return
      setLog(rows)
      setTime(new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))
      setState('current')
    } catch {
      if (current.current === controller) setState('offline')
    } finally { window.clearTimeout(clock) }
  }
  useEffect(() => {
    void refresh()
    return () => { current.current?.abort();current.current=null }
  }, [])
  const held=orders.filter(o=>stage(o)==='On hold').length
  const shippedCount=orders.filter(o=>o.released).length
  const list=log.length?log:[...snapshots].reverse()
  const head=log[0]?.sha
  return (
    <div className="progressPane">
      <section className="buildCounts" aria-label="Desk totals">
        {[[orders.length,'Orders'],[held,'On hold'],[orders.filter(o=>stage(o)==='Ready').length,'Ready'],[shippedCount,'Sent']].map(([amount,label])=>
          <div key={label}><strong>{amount}</strong><span>{label}</span></div>
        )}
      </section>
      <p>{portable?'Fictional orders in this browser. No live shop is connected.':'Counts reflect this desk’s latest saved orders.'}</p>
      <div className="row">
        <h3><GitBranch size={17}/> GitHub activity</h3>
        <button className="gitReload" onClick={refresh} disabled={state==='loading'}><RefreshCw size={15}/>{state==='loading'?'Checking…':'Refresh'}</button>
      </div>
      <div className="syncStatus" aria-live="polite">
        {state==='current' ? 'Checked at '+time : state==='loading'?'Checking public branch…':(time?'Last checked at '+time:'Saved checkpoints')+' · GitHub unavailable'}
        <br/><code>{branch}</code>{shipped && <> · This build <code>{shipped.slice(0,7)}</code></>}
      </div>
      {shipped && head && shipped!==head && state==='current' && <p>This build differs from GitHub. Check deployment status before reloading.</p>}
      <div className="commitList">
        {list.slice(0,5).map(c=>
          <a key={c.sha} href={git+'/commit/'+c.sha} target="_blank" rel="noreferrer">
            <CircleCheck size={17}/><span>{c.name}</span><code>{c.sha.slice(0,7)}</code>
          </a>
        )}
      </div>
      <a className="repoLink" href={historyURL} target="_blank" rel="noreferrer">View all commits <ArrowUpRight size={16}/></a>
      <div className="gates">
        <h3>What still needs checking</h3>
        <p>11C · The PDF checks passed. Print both slips for #1048 and read the codes with a phone. Check them on this desk: the first must stop and the replacement must work just once after packing.</p>
        <p>12A · Verify the later Mac build against the demo and record the results. The hosted build uses the recovered pilot.</p>
      </div>
    </div>
  )
}
