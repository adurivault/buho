import { afterEach, expect, it, vi } from 'vitest';
import {
    forgetLibraries,
    forgetSampleLibrary,
    libraryCount,
    previewFile,
    rememberLibrary,
} from '#lib/data/sources/applePhotos/previews.ts';
import type { Scene } from './photos';
import { sampleLibrary } from './pictures';

const ID = 'A1B2C3D4-0000-4000-8000-00000000BEEF';
const SCENE: Scene = {
    kind: 'sea',
    hour: 15,
    seed: 1,
    width: 4032,
    height: 3024,
    faces: [],
    blur: 0,
};

afterEach(() => {
    forgetLibraries();
    vi.restoreAllMocks();
});

/** jsdom draws nothing: a context that takes any call, and a picture that says its size. */
function fakeCanvas() {
    const context: unknown = new Proxy(
        {},
        { get: () => () => ({ addColorStop: () => {} }), set: () => true }
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
        this: HTMLCanvasElement,
        done
    ) {
        done(new Blob(['x'.repeat(this.width)]));
    });
}

it('is found by the code that reads a real library, small and large', async () => {
    fakeCanvas();
    rememberLibrary(sampleLibrary(new Map([[ID, SCENE]])), true);

    expect((await previewFile(ID, 'small'))?.size).toBe(256);
    expect((await previewFile(ID, 'large'))?.size).toBe(1024);
    expect(await previewFile(ID.replace('A1', 'B1'), 'small')).toBeNull();
});

it('goes with the sample, and leaves a dropped library where it is', () => {
    rememberLibrary({ ...sampleLibrary(new Map()), fullPath: '/Mine.photoslibrary' });
    rememberLibrary(sampleLibrary(new Map()), true);
    forgetSampleLibrary();
    expect(libraryCount()).toBe(1);
});
