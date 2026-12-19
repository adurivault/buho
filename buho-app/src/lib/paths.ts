import { resolve } from '$app/paths';
import type { Path } from '$app/types';

/**
 * `resolve`, for a page held in a variable: a module's address, a nav entry,
 * a link from the FAQ.
 *
 * `resolve` types its argument against every route at once, and a `Path`
 * variable could be any page, so TypeScript has to relate one union to the
 * other. It stops doing that past 25 members: once the app had a 26th page,
 * every call resolving a page from data stopped type-checking, though nothing
 * about the call had changed. Taken one path at a time, it is the same call.
 * A literal path still goes to `resolve` itself, which checks it.
 */
export const resolvePage = resolve as (path: Path) => string;
