let open = $state(false);

/**
 * How many modals are up. Counted rather than flagged so one closing can't clear
 * the state of one that has just opened, and deliberately **not** reactive: the
 * component announcing itself does so from an `$effect`, and a counter it had to
 * read to increment would make itself a dependency of that effect — which then
 * reruns, increments again, and loops.
 */
let count = 0;

/**
 * Whether a dialog is up. What reads it is the window-wide drop overlay, which
 * stands down meanwhile: a full-screen panel painting over the modal you just
 * opened is the app talking over itself. The modal takes drops itself for as
 * long as it is open.
 */
export const modals = {
    get open() {
        return open;
    },
};

export function openModal() {
    count += 1;
    open = true;
}

export function closeModal() {
    count = Math.max(0, count - 1);
    open = count > 0;
}
