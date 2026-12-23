// The record page's Producer Profile label (R10 P5, civic-ai-tools#289, hub
// ADR-0038). A record declaring a subtype this site declares,
// `ai-assisted-analysis/civicaitools-v1` or, since S6 B2-5 (hub ADR-0041),
// `ai-assisted-analysis/civicaitools-v2`, reads "Producer profile: ", the
// subtype's display name linked to its guidance bundle, then the raw value. The bundle's url is the one in verify-core's
// subtype table row, never written here: a later revision of the bundle moves
// the row's pin, and this link follows it. Any other value, and a row with no
// bundle, returns null, and the page prints the value as before.

import { CIVICAITOOLS_V1_PRODUCER_PROFILE, CIVICAITOOLS_V2_PRODUCER_PROFILE } from '@typedstandards/civic-typed-harness';
import { PRODUCER_PROFILE_SUBTYPES } from './profiles.ts';
import { PRODUCER_PROFILE_LABEL } from '../sources/copy.ts';

export interface ProducerProfileLink {
  /** The link's text: the subtype's display name. */
  text: string;
  /** The link's title: what the bundle is. */
  title: string;
  /** The subtype's guidance bundle, from verify-core's table row. */
  href: string;
}

/** The display name of each subtype this site declares. */
const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  [CIVICAITOOLS_V1_PRODUCER_PROFILE]: PRODUCER_PROFILE_LABEL.civicaitoolsV1,
  [CIVICAITOOLS_V2_PRODUCER_PROFILE]: PRODUCER_PROFILE_LABEL.civicaitoolsV2,
};

/** The linked label for `producerProfile`, or null to print the value as before. */
export function producerProfileLink(producerProfile: string): ProducerProfileLink | null {
  if (!Object.hasOwn(DISPLAY_NAMES, producerProfile)) return null;
  const row = Object.hasOwn(PRODUCER_PROFILE_SUBTYPES, producerProfile) ? PRODUCER_PROFILE_SUBTYPES[producerProfile] : undefined;
  const href = row?.bundle?.url;
  return href ? { text: DISPLAY_NAMES[producerProfile], title: PRODUCER_PROFILE_LABEL.bundleTitle, href } : null;
}
