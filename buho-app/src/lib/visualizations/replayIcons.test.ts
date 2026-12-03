import { describe, expect, test } from 'vitest';
import {
    ATLAS_HEIGHT,
    ATLAS_WIDTH,
    ICON_DEF_SIZE,
    iconDef,
    REPLAY_ICON_MAPPING,
    REPLAY_ICONS,
} from './replayIcons';

describe('replay icon atlas', () => {
    test('lays every pictogram out inside the atlas, none overlapping', () => {
        const frames = REPLAY_ICONS.map((icon) => REPLAY_ICON_MAPPING[icon]);
        for (const frame of frames) {
            expect(frame.x + frame.width).toBeLessThanOrEqual(ATLAS_WIDTH);
            expect(frame.y + frame.height).toBeLessThanOrEqual(ATLAS_HEIGHT);
            expect(frame.mask).toBe(true);
        }
        for (let i = 1; i < frames.length; i++) {
            expect(frames[i].x).toBeGreaterThan(frames[i - 1].x + frames[i - 1].width);
        }
    });

    test('writes the icon attribute the layer reads: centred, framed, masked', () => {
        const { x, y, width, height } = REPLAY_ICON_MAPPING.maps;
        const def = iconDef('maps');
        expect(def).toHaveLength(ICON_DEF_SIZE);
        expect(Array.from(def)).toEqual([0, 0, x, y, width, height, 1]);
    });
});
