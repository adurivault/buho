/**
 * Turns a crash position reported to Umami back into a line of our source.
 *
 *   npm run symbolicate -- <build> <frames>
 *   npm run symbolicate -- --maps <dir> <frames>
 *
 * <build>   the event's `build` property: the commit the deploy was built from
 * <frames>  the event's `frames` ("a.js:1:2 < b.js:3:4"), or its `file` and `at`
 *           joined ("a.js:1:2"). Quote it, or pass the frames one by one.
 *
 * The maps come from the `sourcemaps-<build>` artifact the deploy workflow keeps
 * (scripts/extract-sourcemaps.mjs), downloaded once with the GitHub CLI into
 * `.sourcemaps/<build>/`. `--maps` points at a directory of maps instead — the
 * `sourcemaps/` of a local build, say.
 *
 * Nothing here ever sees user data: a frame is a place in our bundle, and the
 * maps are our own code.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import { basename, join } from 'node:path';

const APP = new URL('../', import.meta.url).pathname;

function usage(message) {
    if (message) console.error(`${message}\n`);
    console.error('Usage: npm run symbolicate -- <build> "<chunk.js:line:col> < …"');
    console.error('       npm run symbolicate -- --maps <dir> "<chunk.js:line:col> < …"');
    process.exit(1);
}

const args = process.argv.slice(2);
let dir;
if (args[0] === '--maps') {
    dir = args[1];
    args.splice(0, 2);
} else {
    const build = args.shift();
    if (!build) usage();
    dir = join(APP, '.sourcemaps', build);
    if (!existsSync(dir)) download(build, dir);
}

const frames = args
    .join(' ')
    .split(/[\s<]+/)
    .filter(Boolean)
    .map((token) => {
        const match = /^(.+):(\d+):(\d+)$/.exec(token);
        if (!match) usage(`Not a frame: ${token}`);
        return { file: match[1], line: Number(match[2]), column: Number(match[3]) };
    });
if (!frames.length) usage('No frame given.');

const maps = await indexMaps(dir);
for (const frame of frames) console.log(resolveFrame(frame, maps));

/** Fetches the build's maps from the deploy run that kept them. */
function download(build, into) {
    console.error(`Downloading the source maps of build ${build}…`);
    try {
        execFileSync('gh', ['run', 'download', '--name', `sourcemaps-${build}`, '--dir', into], {
            cwd: APP,
            stdio: ['ignore', 'ignore', 'inherit'],
        });
    } catch {
        // Whatever a failed download left would pass for the maps next time.
        rmSync(into, { recursive: true, force: true });
        console.error(
            [
                '',
                `No artifact sourcemaps-${build}. Artifacts expire after 90 days; past that,`,
                'rebuild that commit and point --maps at what it leaves:',
                '',
                `  git worktree add /tmp/buho-${build} ${build}`,
                `  (cd /tmp/buho-${build}/buho-app && npm ci && npm run build && node scripts/extract-sourcemaps.mjs)`,
                `  npm run symbolicate -- --maps /tmp/buho-${build}/buho-app/sourcemaps "<frames>"`,
            ].join('\n')
        );
        process.exit(1);
    }
}

/** Every map under `dir`, by the name of the chunk it maps. */
async function indexMaps(root) {
    const found = new Map();
    for (const file of await readdir(root, { recursive: true })) {
        if (file.endsWith('.map')) found.set(basename(file, '.map'), join(root, file));
    }
    return found;
}

function resolveFrame({ file, line, column }, maps) {
    const where = `${file}:${line}:${column}`;
    const path = maps.get(file);
    if (!path) return `${where}  →  no map for this chunk (another build?)`;

    const payload = JSON.parse(readFileSync(path, 'utf8'));
    const origin = new SourceMap(payload).findOrigin(line, column);
    if (!origin.fileName) return `${where}  →  no mapping at this position`;

    // Sources are written relative to the chunk, so every one starts by
    // climbing out of `_app/immutable/…`.
    const source = origin.fileName.replace(/^(\.\.\/)+/, '');
    const name = origin.name ? ` (${origin.name})` : '';
    const lines = [`${where}  →  ${source}:${origin.lineNumber}:${origin.columnNumber}${name}`];

    const index = payload.sources.indexOf(origin.fileName);
    const code = payload.sourcesContent?.[index]?.split('\n')[origin.lineNumber - 1];
    if (code !== undefined) lines.push(`    ${code.trim()}`);
    return lines.join('\n');
}
