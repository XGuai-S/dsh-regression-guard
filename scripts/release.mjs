// Add the current package version to market.json.
// Usage: commit the version bump first, then run
//   node scripts/release.mjs            (reads HEAD commit via git)
//   node scripts/release.mjs <sha> <unixSeconds>
// then commit market.json and push.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const pkgUrl = new URL('../package.json', import.meta.url)
const marketUrl = new URL('../market.json', import.meta.url)
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'))
const market = JSON.parse(readFileSync(marketUrl, 'utf8'))

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const [shaArg, timeArg] = process.argv.slice(2)
const commit = shaArg ?? git('rev-parse', 'HEAD')
const publishTimestamp = Number(timeArg ?? git('log', '-1', '--format=%ct', commit))

if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a full commit SHA: ${commit}`)
if (!Number.isInteger(publishTimestamp)) throw new Error(`bad timestamp: ${timeArg}`)

const entry = market.plugins.find((p) => p.name === pkg.name)
if (!entry) throw new Error(`${pkg.name} is not listed in market.json`)
if (entry.versions.some((v) => v.version === pkg.version)) {
  throw new Error(`version ${pkg.version} is already in market.json`)
}

entry.versions.unshift({
  version: pkg.version,
  publishTimestamp,
  source: { type: 'git', url: entry.homepage ?? pkg.homepage, commit },
})
writeFileSync(marketUrl, `${JSON.stringify(market, null, 2)}\n`)
console.log(`market.json: added ${pkg.version} @ ${commit}`)
