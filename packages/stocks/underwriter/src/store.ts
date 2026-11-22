// Decision log: one JSON line per signed or declined decision (the borrower, the terms and the score).
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

const json = (v: unknown) => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x.toString() : x)

export async function appendDecision(path: string, record: Record<string, unknown>) {
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, json({ ...record, decidedAt: new Date().toISOString() }) + '\n')
}
