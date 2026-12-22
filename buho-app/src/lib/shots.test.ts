import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_MODULES } from '#lib/data/modules.ts';
import {
    CALENDAR_SHOTS,
    MAPPED_SHOTS,
    MODULE_SHOTS,
    moduleShots,
    REPLAY_SHOTS,
    shotSrc,
    TIMELAPSE_SHOTS,
    type Shot,
} from './shots';

const STATIC = join(__dirname, '../../static');

const every: Shot[] = [
    ...Object.values(MODULE_SHOTS).flatMap(({ page, main, side }) => [page, main, side]),
    ...[CALENDAR_SHOTS, TIMELAPSE_SHOTS, REPLAY_SHOTS, MAPPED_SHOTS].flatMap(({ main, side }) => [
        main,
        side,
    ]),
];

describe('the explorer captures', () => {
    /** They are committed files: `npm run shots` writes each in both themes. */
    it('exist for every capture a page shows, in both themes', () => {
        for (const shot of every) {
            for (const theme of ['light', 'dark'] as const) {
                const file = join(STATIC, 'shots', `${shot.file}-${theme}.webp`);
                expect(existsSync(file), `${shot.file}-${theme}.webp`).toBe(true);
            }
        }
    });

    /** Two of a kind would undo the point of showing two. */
    it('give every module a pair of different charts', () => {
        for (const module of DATA_MODULES) {
            const shots = moduleShots(module.id);
            if (!shots) continue;
            expect(shots.main.file).not.toBe(shots.side.file);
        }
    });

    it('serves each theme from its own file', () => {
        const shot = MODULE_SHOTS.positions.side;
        expect(shotSrc(shot, 'light')).toMatch(/shots\/positions-map-light\.webp$/);
        expect(shotSrc(shot, 'dark')).toMatch(/shots\/positions-map-dark\.webp$/);
        expect(shot.credit?.full).toMatch(/OpenFreeMap © OpenMapTiles.*OpenStreetMap contributors/);
    });
});
