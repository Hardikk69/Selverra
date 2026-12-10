// Input checks shared by the server and the browser, so a form and the API agree on what is valid.

/** Indian mobile: 10 digits starting 6-9, with +91, 91 or 0 in front if wanted; spaces, dashes and brackets are fine. */
export const validPhone = (s: string) => /^(?:\+?91|0)?[6-9]\d{9}$/.test(s.replace(/[\s\-()]/g, ''))
export const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim())
/** A real calendar day as YYYY-MM-DD, between 1900 and 2100. */
export const validDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '1900-01-01' && s <= '2100-12-31' && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
export const PHONE_ERROR = 'Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9 (+91 or 0 in front is fine).'
export const EMAIL_ERROR = 'Enter a valid email address, like name@example.com.'
export const DATE_ERROR = 'Enter a valid date.'
