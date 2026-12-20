import type { Site } from './types';

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// Turns user input such as "https://www.Reddit.com/r/all" into "reddit.com".
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0] ?? '';
  s = s.replace(/^.*@/, '').replace(/:\d+$/, '').replace(/\.$/, '').replace(/^www\./, '');
  return HOSTNAME.test(s) ? s : null;
}

export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return h === domain || h.endsWith('.' + domain);
}

// The most specific site whose domain covers the host.
export function siteForHost(sites: Site[], host: string): Site | null {
  let best: Site | null = null;
  for (const site of sites) {
    if (hostMatches(host, site.domain) && (!best || site.domain.length > best.domain.length)) best = site;
  }
  return best;
}

export function urlOnSite(url: string, domain: string): boolean {
  try {
    return hostMatches(new URL(url).hostname, domain);
  } catch {
    return false;
  }
}

// Match patterns for the domain and all of its subdomains.
export function originPatterns(domain: string): string[] {
  return ['*://*.' + domain + '/*'];
}
