// Path plus query. The hash is ignored.
export function pageIdentity(url: { pathname: string; search: string }): string {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  return path + url.search;
}
