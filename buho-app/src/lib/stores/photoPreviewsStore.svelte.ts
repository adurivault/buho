import {
    forgetLibraries,
    libraryCount,
    onLibrariesChange,
    previewUrl,
    type PreviewSize,
} from '#lib/data/sources/applePhotos/previews.ts';

/**
 * Whether the pictures themselves can be shown: only when a Photos library was
 * dropped whole this session, not its database alone. Held in memory, like the
 * library it points at — see `previews.ts`.
 */
let count = $state(libraryCount());
onLibrariesChange(() => {
    count = libraryCount();
});

export const photoPreviews = {
    get available(): boolean {
        return count > 0;
    },
    url(uuid: string, size: PreviewSize = 'small'): Promise<string | null> {
        return previewUrl(uuid, size);
    },
    forget(): void {
        forgetLibraries();
    },
};
