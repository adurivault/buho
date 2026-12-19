import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import GuideValue from './GuideValue.svelte';

describe('GuideValue', () => {
    it('sets a figure in the value face', () => {
        const { container } = render(GuideValue, { value: '1,204' });
        const value = container.querySelector('.guide-value');
        expect(value).toHaveTextContent('1,204');
        expect(value).not.toHaveClass('placeholder');
    });

    it('holds the place of a figure there is none of yet', () => {
        const { container } = render(GuideValue, { value: null });
        const value = container.querySelector('.guide-value');
        expect(value).toHaveClass('placeholder');
        expect(value).toHaveAttribute('title', 'Filled in from your export');
    });
});
