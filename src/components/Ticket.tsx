// Raise a ticket: subject, what happened, and an optional screenshot. For the owner and managers.
// Not sent anywhere yet: SEND below is where the Google Form submission goes.
import { useEffect, useState, type FormEvent } from 'react'
import { ImagePlus, LifeBuoy, X } from 'lucide-react'
import { Modal } from './LeadIO'

const INPUT = 'min-h-10 w-full rounded-[10px] border border-[#DCD5D1] bg-surface px-2.5 text-[13px] text-ink'
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-ink-mute'
const MAX_MB = 5

// ponytail: no backend yet; replace with the Google Form POST when its link is ready.
const SEND = async (_t: { subject: string; body: string; image?: File }) => {}

export function TicketButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Raise a ticket"
        title="Raise a ticket"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-rail-mute hover:bg-white/10 hover:text-white"
      >
        <LifeBuoy size={15} />
      </button>
      {open ? <TicketDialog onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function TicketDialog({ onClose }: { onClose: () => void }) {
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [image, setImage] = useState<File | undefined>()
  const [preview, setPreview] = useState('')
  const [err, setErr] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  useEffect(() => {
    if (!image) return setPreview('')
    const url = URL.createObjectURL(image)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  const pick = (f?: File) => {
    setErr('')
    if (!f) return setImage(undefined)
    if (!f.type.startsWith('image/')) return setErr('Pick an image file (PNG, JPG or similar).')
    if (f.size > MAX_MB * 1024 * 1024) return setErr(`The image is over ${MAX_MB} MB. Pick a smaller one.`)
    setImage(f)
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !body.trim()) return setErr('Fill in the subject and what happened.')
    setState('sending')
    try {
      await SEND({ subject: subject.trim(), body: body.trim(), image })
      setState('sent')
    } catch {
      setState('idle')
      setErr('Could not send the ticket. Try again.')
    }
  }

  if (state === 'sent')
    return (
      <Modal title="Ticket raised" onClose={onClose}>
        <p className="m-0 text-sm text-ink-soft">Thanks. We have your ticket “{subject.trim()}” and will get back to you.</p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-ink px-4 text-[13px] font-semibold text-white">
            Done
          </button>
        </div>
      </Modal>
    )

  return (
    <Modal title="Raise a ticket" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-ink-mute">Something broken or missing? Tell us what happened. A screenshot helps.</p>
        <label className={LABEL}>
          Subject
          <input className={INPUT} required maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Leads page does not load" />
        </label>
        <label className={LABEL}>
          What happened
          <textarea
            className={`${INPUT} py-2`}
            required
            rows={5}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="What you did, what you expected, and what you saw instead."
          />
        </label>
        <div className={LABEL}>
          Image (optional)
          {preview ? (
            <div className="relative w-fit">
              <img src={preview} alt="Attached screenshot" className="max-h-48 rounded-lg border border-line object-contain" />
              <button
                type="button"
                onClick={() => pick()}
                aria-label="Remove image"
                className="absolute top-1.5 right-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-black/60 text-white"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <label className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line text-[13px] font-medium text-ink-soft hover:bg-well">
              <ImagePlus size={18} aria-hidden="true" />
              Add a screenshot · up to {MAX_MB} MB
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
          )}
        </div>
        {err ? (
          <p role="alert" className="m-0 text-[13px] text-bad">
            {err}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-10 cursor-pointer rounded-[10px] border border-line bg-surface px-4 text-[13px] font-semibold text-ink">
            Cancel
          </button>
          <button
            type="submit"
            disabled={state === 'sending'}
            className="min-h-10 cursor-pointer rounded-[10px] border-0 bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-60"
          >
            {state === 'sending' ? 'Sending…' : 'Raise ticket'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
