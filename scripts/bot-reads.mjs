#!/usr/bin/env node
// Which card fields rusty-bidding-bot's rules read, for the fields page
// (web/src/fields/bot-reads.json). The bot reports it itself: `rbb bid
// skills --json` lists each rule module's `card` lines and `param`s, and
// every field the rule set reads, counting the indirect ones the way `rbb
// card coverage` does (a convention read through one of its treatments, a
// field feeding a derived one). This script runs that over the pack's rule
// files and turns the pack addresses the rules use into card paths.
//
//     node scripts/bot-reads.mjs [--bot ../rusty-bidding-bot] [--pack ../bridge-common-conventions]
//
// Re-run it after the bot's rules change, and commit the result.

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { field } from '../js/spec.js'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return resolve(i > 0 ? process.argv[i + 1] : fallback)
}
const bot = arg('--bot', join(repo, '../rusty-bidding-bot'))
const pack = arg('--pack', join(repo, '../bridge-common-conventions'))

// The pack keeps its rule files in two places (rules/ and each
// convention's folder); `bid skills` reads one directory, so gather them.
const rules = mkdtempSync(join(tmpdir(), 'bot-rules-'))
const gather = dir => {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === 'target') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) gather(p)
    else if (name.endsWith('.bid')) cpSync(p, join(rules, `${readdirSync(rules).length}-${name}`))
  }
}
gather(pack)
const files = readdirSync(rules).length

const build = existsSync(join(bot, 'dev-build.sh')) ? ['./dev-build.sh', 'run'] : ['cargo', 'run']
const out = execFileSync(build[0], [...build.slice(1), '-q', '-p', 'rbb-cli', '--', 'bid', 'skills', '--json', '--rules', rules], {
  cwd: bot, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'inherit'],
})
rmSync(rules, { recursive: true })
const inventory = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))

const commit = dir => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()
const pathOf = p => field(p)?.path

// { path: [modules naming it] }; [] for a field read only indirectly
const fields = {}
const unknown = new Set()
for (const p of inventory.fields_read) {
  const path = pathOf(p)
  if (path) fields[path] ??= []
  else unknown.add(p)
}
for (const m of inventory.modules) {
  for (const p of m.reads) {
    const path = pathOf(p)
    if (!path) continue
    fields[path] ??= []
    if (!fields[path].includes(m.name)) fields[path].push(m.name)
  }
}

const sorted = Object.fromEntries(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)))
const doc = {
  bot: commit(bot), pack: commit(pack), modules: inventory.modules.length,
  fields: sorted,
}
writeFileSync(join(repo, 'web/src/fields/bot-reads.json'), JSON.stringify(doc, null, 1) + '\n')
console.log(`${inventory.modules.length} modules (${files} rule files) read ${Object.keys(sorted).length} card fields`)
if (unknown.size) console.log(`not card fields: ${[...unknown].join(' ')}`)
