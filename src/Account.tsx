import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Eye, EyeOff, Layers3, ArrowUpRight, ChevronRight, Check, LoaderCircle, LogOut } from 'lucide-react'
import { auth, bind, portable } from './client.ts'
import './account.css'

export type Profile = { shop: string; email: string; desk: string }
type Mode = 'signup' | 'login'

function Brand(){
  return <div className="gateBrand"><span><Layers3 size={23}/></span> SlipSignal</div>
}
function Login({expired,success}:{expired:boolean;success:(u:Profile)=>void}){
  const [view,mode]=useState<Mode>('signup'), [visible,reveal]=useState(false)
  const [busy,wait]=useState(false), [problem,warn]=useState('')
  const [email,setEmail]=useState(''),[shop,setShop]=useState('')
  const form=useRef<HTMLFormElement>(null)
  const joining=view==='signup'
  const toggle=()=>{
    form.current?.reset()
    mode(joining?'login':'signup')
    reveal(false)
    warn('')
  }
  return <main className="welcome">
    <section className="story" aria-label="SlipSignal">
      <Brand/>
      <div className="storyMid">
        <h1>Pack the order<br/>they <em>actually</em> want.</h1>
        <p>When a buyer changes their mind, stop the old slip before it reaches the courier.</p>
        <div className="packingScene" aria-hidden="true">
          <div className="ticket faded">
            <span>ORDER #1048 <b>01</b></span>
            <h3>Sage tee · M</h3>
            <div className="sampleBarcode"/>
            <strong>VOID</strong>
          </div>
          <div className="ticket fresh">
            <span>ORDER #1048 <b>02</b></span>
            <h3>Sage tee · L</h3>
            <p>+ Gift wrap</p>
            <div className="sampleBarcode"/>
          </div>
          <div className="freshSeal"><Check size={30} strokeWidth={2.6}/></div>
        </div>
      </div>
      <a href="/SlipSignal.html" className="storyLink">Try the sample shop <ArrowUpRight size={16}/></a>
    </section>
    <section className="entry">
      <div className="entryInner">
        <div className="shortBrand"><Brand/></div>
        <h2>{joining?'Create your account':'Welcome back'}</h2>
        <p>{joining?'Start with an empty order desk for your shop.':'Sign in to your shop’s dispatch desk.'}</p>
        <form ref={form} key={view} onSubmit={async e=>{
          e.preventDefault()
          if(busy) return
          const data=new FormData(e.currentTarget)
          const password=String(data.get('password'))
          if(joining&&password.trim().length<15){warn('Choose a password with at least 15 characters.');return}
          wait(true);warn('')
          try{
            const r=await auth(view,{email,password,...(joining?{shop}:{})})
            if(!r.user)throw Error('No session was established.')
            success(r.user)
          }catch(err){
            warn((err as Error).message)
          } finally {wait(false)}
        }}>
          {joining&&<label>Shop name<input placeholder="e.g. Studio Willow" autoComplete="organization" name="shop" maxLength={70} value={shop} onChange={e=>setShop(e.target.value)} required/></label>}
          <label>Email address<input type="email" placeholder="you@yourshop.com" autoComplete="username" name="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} required/></label>
          <label>Password<span className="passwordSlot"><input type={visible?'text':'password'} placeholder={joining?'At least 15 characters':'Enter your password'} name="password" autoComplete={joining?'new-password':'current-password'} minLength={joining?15:1} maxLength={128} required/>
            <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>reveal(!visible)}>{visible?<EyeOff size={19}/>:<Eye size={19}/>}</button></span>
          </label>
          {(problem||expired)&&<p className="signinError" role="alert">{problem||'Your session changed or expired. Please sign in again.'}</p>}
          <button disabled={busy} className="entryButton">{busy?<><LoaderCircle className="rotateGate" size={19}/> Please wait…</>:<>{joining?'Create account':'Sign in'}<ArrowRight size={17}/></>}</button>
        </form>
        <div className="entrySwap">{joining?'Already have an account?':'New to SlipSignal?'} <button disabled={busy} onClick={toggle}>{joining?'Sign in':'Create account'}</button></div>
        <a href="/SlipSignal.html" className="smallDemo">Try the sample shop <ChevronRight size={16}/></a>
      </div>
    </section>
  </main>
}
export function SignOut({user,done}:{user:Profile;done:()=>void}){
  const [pending,setPending]=useState(false),[error,setError]=useState(false)
  return <div className="userSlot">
    <button className="leaveDesk" disabled={pending} title={'Sign out of '+user.shop} aria-label="Sign out" onClick={async()=>{
      setPending(true);setError(false)
      try {await auth('logout',{});done();if(typeof BroadcastChannel==='function'){const bus=new BroadcastChannel('slip-signout');bus.postMessage('locked');bus.close()}}
      catch {setPending(false);setError(true)}
    }}><LogOut size={17}/><span>Sign out</span></button>
    {error && <div className="failedExit" role="alert">Not signed out. Reconnect and retry.</div>}
  </div>
}
export function AccountRoot({render}:{render:(user:Profile|null,leave:()=>void)=>React.ReactNode}){
  const [user,setUser]=useState<Profile|null>(null)
  const [state,setState]=useState<'guest'|'active'|'checking'|'offline'|'pilot'>(portable?'pilot':'checking')
  const [expired,setExpired]=useState(false)
  const leave=useCallback(()=>{bind('');setUser(null);setExpired(false);setState('guest')},[])
  const activate=useCallback((u:Profile)=>{bind(u.desk);setUser(u);setExpired(false);setState('active')},[])
  useEffect(()=>{
    if(state!=='checking')return
    let pending=true
    auth('session').then(r=>{
      if(!pending)return
      if(r.pilot)setState('pilot')
      else if(r.user) activate(r.user)
      else {setState('guest')}
    }).catch(()=>{if(pending)setState('offline')})
    return()=>{pending=false}
  },[state,activate])
  useEffect(()=>{
    if(state!=='active')return
    const changed=()=>{leave();setExpired(true)}
    const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('slip-signout'):null
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()}
    if(channel)channel.onmessage=changed
    window.addEventListener('slip-locked',changed)
    window.addEventListener('pageshow',restore)
    return()=>{channel?.close();window.removeEventListener('slip-locked',changed);window.removeEventListener('pageshow',restore)}
  },[leave,state])
  if(state==='checking'||state==='offline')return <main className="gateOpening">
    <Brand/>
    {state==='checking'?<p role="status">Opening your desk…</p>:<>
      <p role="alert">We couldn’t reach the account service. Your orders haven’t been replaced with samples.</p>
      <button className="primary" onClick={()=>setState('checking')}>Retry</button>
      <a href="/SlipSignal.html">Try the sample shop</a>
    </>}
  </main>
  if(state==='guest')return <Login expired={expired} success={activate}/>
  return render(user,leave)
}
