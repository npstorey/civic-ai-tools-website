// MCP Server Directory data fetching
// Fetches from the configured source at build time, falls back to the
// checked-in snapshot. Source URL is instance configuration — see
// src/lib/site-config.ts (#241). The result carries its provenance so the
// page can attribute entries that are not this instance's own.

import fallbackData from './directory-fallback.json';
import { getDirectorySource } from '@/lib/site-config';
import { errorLogFacts } from '@/lib/streaming';
import type { ContentProvenance } from '@/lib/content-source';

// Types — compatible subset of civic-ai-tools/data/mcp-server-schema.ts

export type Transport = 'stdio' | 'http' | 'sse';

export type CivicDomain =
  | 'open-data-portals'
  | 'census-demographics'
  | 'legislation-legal'
  | 'elections-campaign-finance'
  | 'health-public-health'
  | 'economic-financial'
  | 'government-contracting'
  | 'geospatial-gis'
  | 'weather-environment'
  | 'education'
  | 'transportation'
  | 'international-government'
  | 'framework-multi-portal'
  | 'civic-adjacent'
  | 'federal-government';

export type GovernmentLevel = 'local' | 'state' | 'federal' | 'international' | 'global' | 'multi';
export type Status = 'active' | 'inactive' | 'archived' | 'beta';
export type VerificationStatus = 'official' | 'community' | 'commercial';
export type PriorityTier = 'tier1' | 'tier2' | 'tier3';
export type DataPlatform = 'socrata' | 'ckan' | 'arcgis' | 'custom-api' | 'data-commons';

export interface McpServerEntry {
  id: string;
  name: string;
  description: string;
  repoUrl: string;
  transport: Transport[];
  categories: CivicDomain[];
  governmentLevel: GovernmentLevel[];
  maintainer: string;
  status: Status;
  dateAdded: string;
  dataSources?: string[];
  jurisdiction?: string;
  toolCount?: number;
  notes?: string;
  docsUrl?: string;
  npmPackage?: string;
  license?: string;
  programmingLanguage?: string;
  apiKeyRequired?: boolean;
  verificationStatus?: VerificationStatus;
  included?: boolean;
  dateModified?: string;
  dataPlatform?: DataPlatform[];
  tags?: string[];
  endpointUrl?: string;
  version?: string;
  publisher?: string;
  priority?: PriorityTier;
}

export interface DirectoryData {
  servers: McpServerEntry[];
  /** Whose entries these are: this instance's, the community index's, or the
   *  snapshot bundled with this codebase after a fetch failure. */
  provenance: ContentProvenance;
  /** The URL that was fetched — what the attribution byline points at. */
  sourceUrl: string;
}

export async function getDirectoryData(): Promise<DirectoryData> {
  const { url, provenance } = getDirectorySource();
  try {
    const res = await fetch(url, {
      next: { revalidate: 3600 }, // ISR: 1 hour
    });
    // The status rides on the error as a number, so the log line below keeps it.
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return { servers: (await res.json()) as McpServerEntry[], provenance, sourceUrl: url };
  } catch (error) {
    console.warn(
      '[Directory] Failed to fetch the configured source, using bundled snapshot:',
      errorLogFacts(error)
    );
    // The snapshot is this codebase's own checked-in copy of the community
    // index — upstream content whichever source was configured, so it is
    // attributed as such rather than passed off as the instance's data.
    return { servers: fallbackData as McpServerEntry[], provenance: 'snapshot', sourceUrl: url };
  }
}

// Human-readable labels for domains
export const DOMAIN_LABELS: Record<CivicDomain, string> = {
  'open-data-portals': 'Open data portals',
  'census-demographics': 'Census and demographics',
  'legislation-legal': 'Legislation and legal',
  'elections-campaign-finance': 'Elections and campaign finance',
  'health-public-health': 'Health and public health',
  'economic-financial': 'Economic and financial',
  'government-contracting': 'Government contracting',
  'geospatial-gis': 'Geospatial and GIS',
  'weather-environment': 'Weather and environment',
  'education': 'Education',
  'transportation': 'Transportation',
  'international-government': 'International government',
  'framework-multi-portal': 'Frameworks and multi-portal',
  'civic-adjacent': 'Civic-adjacent',
  'federal-government': 'Federal government',
};

export const DATA_PLATFORM_LABELS: Record<DataPlatform, string> = {
  socrata: 'Socrata',
  ckan: 'CKAN',
  arcgis: 'ArcGIS',
  'custom-api': 'Custom API',
  'data-commons': 'Data Commons',
};

export const GOVERNMENT_LEVEL_LABELS: Record<GovernmentLevel, string> = {
  local: 'Local',
  state: 'State',
  federal: 'Federal',
  international: 'International',
  global: 'Worldwide',
  multi: 'More than one level',
};
