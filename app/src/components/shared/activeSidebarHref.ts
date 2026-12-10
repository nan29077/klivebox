const roots = new Set(["/admin", "/seller", "/seller/mall", "/brand", "/middle", "/node"]);

export function activeSidebarHref(items: { href: string }[], pathname: string, search: { get(key: string): string | null } | null) {
  let best = "";
  for (const { href } of items) {
    const [path, query] = href.split("?");
    if (pathname !== path && (roots.has(path) || !pathname.startsWith(path + "/"))) continue;
    if (query && !Array.from(new URLSearchParams(query)).every(([key, value]) => search?.get(key) === value)) continue;
    if (href.length > best.length) best = href;
  }
  return best;
}
