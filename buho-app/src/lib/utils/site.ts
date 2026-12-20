/**
 * Labels that country-code domains register names under — co.uk, com.au,
 * gouv.fr — where the site sits one label further left than usual.
 *
 * A short list rather than the Public Suffix List: it covers the common
 * country registries, and what it misses is a platform's own suffix
 * (alice.github.io), which then groups under the platform — a fair reading of
 * where the page lives.
 */
const COUNTRY_SECOND_LEVELS = new Set([
    'ac',
    'asso',
    'biz',
    'co',
    'com',
    'edu',
    'go',
    'gob',
    'gouv',
    'gov',
    'govt',
    'info',
    'ltd',
    'mil',
    'ne',
    'net',
    'nic',
    'nom',
    'or',
    'org',
    'plc',
    'sch',
]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * The site a host belongs to: its registrable domain, so fr.example.org and
 * en.example.org both read example.org. A bare domain, an IP address and ''
 * come back unchanged.
 */
export function siteOf(host: string): string {
    if (!host || host.includes(':') || IPV4.test(host)) return host;
    const labels = host.split('.');
    if (labels.length <= 2) return host;
    const tld = labels[labels.length - 1];
    const second = labels[labels.length - 2];
    const keep = tld.length === 2 && COUNTRY_SECOND_LEVELS.has(second) ? 3 : 2;
    return labels.slice(-keep).join('.');
}

/** What `host` adds in front of `site` ("fr" for fr.example.org), or ''. */
export function subdomainOf(host: string, site: string): string {
    return host.length > site.length && host.endsWith(`.${site}`)
        ? host.slice(0, -(site.length + 1))
        : '';
}
