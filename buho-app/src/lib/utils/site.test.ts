import { describe, expect, it } from 'vitest';
import { siteOf, subdomainOf } from './site.ts';

describe('siteOf', () => {
    it('keeps a bare domain', () => {
        expect(siteOf('example.org')).toBe('example.org');
    });

    it('drops the subdomains in front of the registrable domain', () => {
        expect(siteOf('fr.example.org')).toBe('example.org');
        expect(siteOf('docs.api.example.com')).toBe('example.com');
    });

    it('keeps the name a country registry hands out under its second level', () => {
        expect(siteOf('news.example.co.uk')).toBe('example.co.uk');
        expect(siteOf('example.com.au')).toBe('example.com.au');
        expect(siteOf('www2.example.gouv.fr')).toBe('example.gouv.fr');
    });

    it('groups a platform-hosted page under the platform', () => {
        expect(siteOf('someone.github.io')).toBe('github.io');
    });

    it('leaves IP addresses, a lone label and empty input alone', () => {
        expect(siteOf('192.0.2.10')).toBe('192.0.2.10');
        expect(siteOf('localhost')).toBe('localhost');
        expect(siteOf('')).toBe('');
    });
});

describe('subdomainOf', () => {
    it('returns what the host adds in front of its site', () => {
        expect(subdomainOf('fr.example.org', 'example.org')).toBe('fr');
        expect(subdomainOf('docs.api.example.com', 'example.com')).toBe('docs.api');
    });

    it('is empty for the bare site and for a host of another site', () => {
        expect(subdomainOf('example.org', 'example.org')).toBe('');
        expect(subdomainOf('badexample.org', 'example.org')).toBe('');
    });
});
