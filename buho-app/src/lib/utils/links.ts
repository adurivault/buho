/** Opening a record where it lives — a track on Spotify, a page — with ⌘/Ctrl+click. */

/** The modifier key as hints name it: "⌘" on a Mac or an iPad, "Ctrl" elsewhere. */
export const MODIFIER_LABEL =
    typeof navigator !== 'undefined' &&
    /Macintosh|Mac OS X|iPhone|iPad|iPod/.test(navigator.userAgent)
        ? '⌘'
        : 'Ctrl';

/** Whether a click carries that key. */
export function hasOpenModifier(event: { metaKey: boolean; ctrlKey: boolean }): boolean {
    return event.metaKey || event.ctrlKey;
}

/** Open a link in a new tab; false when there is none to open. */
export function openLink(url: string | null | undefined): boolean {
    if (!url) return false;
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
}
