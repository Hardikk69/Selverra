import { useState, type FormEvent, type ReactNode } from 'react'
import emblem from '../assets/emblem.png'
import wordmark from '../assets/wordmark.png'
import { Tinted } from '../components/Shell'
import { changePassword, login, logout, SESSION } from '../data/auth'

const INPUT = 'min-h-11 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-3 text-sm text-ink'
const LABEL = 'flex flex-col gap-1.5 text-xs font-medium text-ink-mute'

/** The centred card both screens share, with the logo in the theme's plum. */
function Frame({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ground p-5">
      <div className="flex w-full max-w-[380px] flex-col gap-6">
        <div className="flex flex-col items-center gap-3">
          <Tinted src={emblem} className="h-14 w-7 bg-plum" />
          <Tinted src={wordmark} label="Selverra" className="h-[18px] w-[130px] bg-plum" />
        </div>
        <div className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div>
            <h1 className="m-0 text-xl font-bold">{title}</h1>
            <p className="mt-1 mb-0 text-[13px] text-ink-mute">{sub}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

function Password({ label, value, onChange, auto }: { label: string; value: string; onChange: (v: string) => void; auto: string }) {
  const [show, setShow] = useState(false)
  return (
    <label className={LABEL}>
      {label}
      <span className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={auto}
          required
          className={`${INPUT} pr-16`}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute top-1/2 right-2 min-h-8 -translate-y-1/2 cursor-pointer rounded-md border-0 bg-transparent px-2 text-xs font-semibold text-ink-soft"
        >
          {show ? 'Hide' : 'Show'}
        </button>
      </span>
    </label>
  )
}

const ErrorText = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="m-0 rounded-lg bg-[#FDE8E6] px-3 py-2 text-[13px] text-[#9A2A1C]">
      {text}
    </p>
  ) : null

const Submit = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <button
    type="submit"
    disabled={busy}
    className="min-h-11 cursor-pointer rounded-[10px] border-0 bg-rail text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60"
  >
    {busy ? 'Please wait…' : children}
  </button>
)

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(email.trim(), password)
      // The app loads its data only after sign-in, so start it fresh.
      location.reload()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Frame title="Sign in" sub="Use the email and password the owner gave you.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className={LABEL}>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required autoFocus className={INPUT} />
        </label>
        <Password label="Password" value={password} onChange={setPassword} auto="current-password" />
        <ErrorText text={error} />
        <Submit busy={busy}>Sign in</Submit>
      </form>
    </Frame>
  )
}

/** Shown instead of the app while the account still has the temporary password the owner set. */
export function SetPassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (next.length < 8) return setError('Use at least 8 characters.')
    if (next !== again) return setError('The two new passwords do not match.')
    if (next === current) return setError('Pick a password different from the temporary one.')
    setBusy(true)
    setError('')
    try {
      await changePassword(current, next)
      location.reload()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Frame title={`Welcome, ${SESSION.user?.name.split(' ')[0] ?? ''}`} sub="Choose your own password before you start. Only you will know it.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Password label="Temporary password" value={current} onChange={setCurrent} auto="current-password" />
        <Password label="New password (8+ characters)" value={next} onChange={setNext} auto="new-password" />
        <Password label="New password again" value={again} onChange={setAgain} auto="new-password" />
        <ErrorText text={error} />
        <Submit busy={busy}>Save and continue</Submit>
        <button type="button" onClick={() => logout()} className="cursor-pointer border-0 bg-transparent text-[13px] font-semibold text-ink-soft underline">
          Sign out
        </button>
      </form>
    </Frame>
  )
}
