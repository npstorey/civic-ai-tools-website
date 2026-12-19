'use client';

/**
 * Serves the sources map a server component hands it to the modules that run in the browser (F-B3, S6 B3; the seat's
 * ruling 5). In the browser no loaded router is served, so a shared reader (`sourceMap()`, `displayNameForSource`)
 * reads the static router's map unless something serves the loaded one; on a page that makes no picker request (the
 * record page), this is what serves it. Rendered first, so every client component after it reads the served map on its
 * first render, as the server rendered it.
 *
 * On the server it does nothing: the loaded router is already served there, and `serveSourceMap` leaves it in place.
 * The call is idempotent, so a second render serves the same map again.
 */
import { serveSourceMap, type ServedSourceMap } from '@/lib/mcp/served-sources';

export default function ServeSourceMap({ map }: { map: ServedSourceMap }): null {
  serveSourceMap(map);
  return null;
}
