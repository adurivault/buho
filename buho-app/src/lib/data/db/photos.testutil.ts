import type { PhotoFace, PhotoRow } from '#lib/types/photos.ts';

/** An invented picture, holding only what a test says about it. Test-only. */
export function photo(uuid: string, timestamp: string, extra: Partial<PhotoRow> = {}): PhotoRow {
    return {
        source: 'apple-photos',
        uuid,
        timestamp,
        date: timestamp.slice(0, 10),
        utcOffsetMinutes: 60,
        kind: 'photo',
        subtype: null,
        filename: `${uuid}.HEIC`,
        width: 4032,
        height: 3024,
        lat: null,
        lon: null,
        favorite: false,
        selfie: false,
        portrait: false,
        burst: false,
        burstFrames: null,
        orientation: 1,
        edited: false,
        durationSeconds: null,
        cameraMake: null,
        cameraModel: null,
        lens: null,
        importedByApp: null,
        importedByName: null,
        importedBy: null,
        views: null,
        plays: null,
        shares: null,
        faces: 0,
        people: [],
        scores: {},
        ...extra,
    };
}

/** An invented face in the picture `asset`. Test-only. */
export function face(uuid: string, asset: string, extra: Partial<PhotoFace> = {}): PhotoFace {
    return {
        source: 'apple-photos',
        uuid,
        asset,
        personKey: null,
        person: null,
        keyFace: false,
        centerX: 0.5,
        centerY: 0.5,
        size: 0.1,
        roll: null,
        yaw: null,
        quality: null,
        blur: null,
        print: null,
        attributes: {},
        ...extra,
    };
}
