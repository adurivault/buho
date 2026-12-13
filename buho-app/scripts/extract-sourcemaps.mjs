/**
 * Moves the build's source maps out of `build/` into `sourcemaps/`, so the
 * deploy ships without them and CI can keep them with the run instead.
 *
 * Vite writes them `hidden` (see `build.sourcemap` in vite.config.ts): beside
 * every chunk, referenced by none. Left in `build/` they would be deployed for
 * nothing, and a stray `.map` in the service worker's precache list would be one
 * more file for its install to fetch. Kept with the run, named after the build,
 * they are what `scripts/symbolicate.mjs` reads to turn a crash position from
 * Umami back into a line of source.
 *
 * Prints the build's name, and hands it to the workflow as the `build` output
 * when run under GitHub Actions, so the artifact is named by the very id the
 * analytics events carry.
 */

import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const BUILD = new URL('../build/', import.meta.url).pathname;
const OUT = new URL('../sourcemaps/', import.meta.url).pathname;

const { version } = JSON.parse(readFileSync(join(BUILD, '_app/version.json'), 'utf8'));

rmSync(OUT, { recursive: true, force: true });
let moved = 0;
for (const file of await readdir(BUILD, { recursive: true })) {
    if (!file.endsWith('.map')) continue;
    mkdirSync(dirname(join(OUT, file)), { recursive: true });
    renameSync(join(BUILD, file), join(OUT, file));
    moved += 1;
}

// No maps means `build.sourcemap` was switched off, and the next crash report
// would lead nowhere. Better to fail the deploy than find out then.
if (moved === 0) {
    console.error('No source maps in build/. Is `build.sourcemap` still set in vite.config.ts?');
    process.exit(1);
}

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `build=${version}\n`);
console.log(`Moved ${moved} source maps of build ${version} to sourcemaps/`);
