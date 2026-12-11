/**
 * The picture opened on the scores page, so a photo picked in the explorer
 * opens there. In memory only — never in the URL, which analytics can see.
 */
class PhotoSelectionStore {
    uuid = $state<string | null>(null);

    select(uuid: string | null) {
        this.uuid = uuid;
    }
}

export const photoSelection = new PhotoSelectionStore();
