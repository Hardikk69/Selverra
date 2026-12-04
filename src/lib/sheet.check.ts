// Run: node --experimental-strip-types src/lib/sheet.check.ts
import assert from 'node:assert/strict'
import { parseCSV, readXLSX, toCSV, toXLSX } from './sheet.ts'

const rows = [
  ['Name', 'Phone', 'Note'],
  ['Preeti, "P"', '+919326983114', 'line one\nline two'],
  ['🇮🇳 दुलीचंद', '', '=HYPERLINK("x")'],
  ['A & <B>', '9876543210', 'ok'],
]

// CSV: quotes, commas, newlines and unicode survive; a formula is neutralised in the file, a phone is not,
// and reading our own file back gives the original cells.
assert.ok(toCSV(rows).includes(`"'=HYPERLINK(""x"")"`) && toCSV(rows).includes(',+919326983114,'))
assert.ok(toCSV([['@handle']]).endsWith(`'@handle`))
assert.deepEqual(parseCSV(toCSV(rows)), rows)
assert.deepEqual(parseCSV('a,b\r\n1,2\r\n\r\n'), [['a', 'b'], ['1', '2']])

// XLSX: what we write reads back unchanged, including the 27th column (AA).
const wide = [Array.from({ length: 28 }, (_, i) => `c${i}`)]
const bytes = toXLSX([...rows, ...wide])
assert.deepEqual(await readXLSX(bytes.buffer as ArrayBuffer), [...rows, ...wide])

console.log('sheet.check ok')
