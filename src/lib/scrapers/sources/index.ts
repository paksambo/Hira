import type { ScraperAdapter } from "../types";
import { remoteOkScraper } from "./remoteok";
import { remotiveScraper } from "./remotive";
import { weWorkRemotelyScraper } from "./weworkremotely";

export { remoteOkScraper, normalizeRemoteOkItems } from "./remoteok";
export { remotiveScraper, normalizeRemotivePayload } from "./remotive";
export {
  weWorkRemotelyScraper,
  normalizeWeWorkRemotelyRss,
} from "./weworkremotely";

export const DEFAULT_SCRAPERS: readonly ScraperAdapter[] = [
  remoteOkScraper,
  remotiveScraper,
  weWorkRemotelyScraper,
];
