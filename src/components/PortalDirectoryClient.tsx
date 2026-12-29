'use client';

import { useState, useMemo, useCallback } from 'react';
import { Disclosure } from '@/components/ui/Disclosure';
import FilterDropdown from '@/components/directory/FilterDropdown';
import { AskWithSourceLink, FilterCheckbox, SITE_SOURCES_ONLY, SiteSourceBadge, type SourceActionHref } from '@/components/DirectoryClient';
import { useSearchParams, useRouter } from 'next/navigation';
import type { PortalEntry } from '@/lib/mcp/portal-data';
import { prose } from '@/styles/page-styles';
import type { CSSProperties } from 'react';

const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [25, 50, 100];

// --- Helpers ---

function escapeCsvField(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function generatePortalCsv(portals: PortalEntry[]): string {
  const headers = [
    'Name', 'ID', 'URL', 'Platform', 'Country', 'Owner', 'Owner Type',
    'Government Level', 'Datasets', 'API Endpoint',
  ];
  const rows = portals.map((p) => [
    p.name || p.id,
    p.id,
    p.url,
    p.platform,
    p.country_name,
    p.owner_name,
    p.owner_type,
    p.government_level,
    p.dataset_count.toString(),
    p.api_endpoint,
  ]);
  return [headers, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\n');
}

function downloadPortalCsv(portals: PortalEntry[]) {
  const csv = generatePortalCsv(portals);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'data-portal-directory.csv';
  link.click();
  URL.revokeObjectURL(url);
}

type PortalSortOption = 'name' | 'datasets' | 'country' | 'ownerType';

const SORT_LABELS: Record<PortalSortOption, string> = {
  name: 'Name A-Z',
  datasets: 'Dataset count',
  country: 'Country A-Z',
  ownerType: 'Owner type',
};

/** A level's words (S7 W2, D2). The filter, the address and the CSV keep the value. */
const LEVEL_LABELS: Readonly<Record<string, string>> = {
  local: 'Local',
  state: 'State or region',
  federal: 'National',
  international: 'International',
};

// --- Platform badge ---

function PlatformBadge({ platform }: { platform: string }) {
  const isSocrata = platform === 'socrata';
  return (
    <span
      style={{
        fontSize: '11px',
        fontWeight: 600,
        padding: '2px 8px',
        borderRadius: '3px',
        // PQ8 = (a): the neutral pair, as the server cards' platform badges.
        color: 'var(--text-secondary)',
        backgroundColor: 'var(--card-background)',
        // UX-2-FIX P3, D6 = A: an edge, so the chip stays visible on a hovered row, whose fill is the chip's own.
        border: '1px solid var(--border-color)',
        whiteSpace: 'nowrap',
      }}
    >
      {isSocrata ? 'Socrata' : 'CKAN'}
    </span>
  );
}

// --- Table styles ---

const thStyle: CSSProperties = {
  padding: '10px 12px',
  fontSize: '13px',
  fontWeight: 600,
  color: 'var(--text-muted)',
  textAlign: 'left',
  whiteSpace: 'nowrap',
  borderBottom: '2px solid var(--border-color)',
};

const tdStyle: CSSProperties = {
  padding: '10px 12px',
  fontSize: '14px',
  color: 'var(--text-secondary)',
  borderBottom: '1px solid var(--border-color)',
  verticalAlign: 'middle',
};

// --- Component ---

export default function PortalDirectoryClient({
  portals,
  portalSources,
  actionHref,
}: {
  portals: PortalEntry[];
  /** Portal row id → the offered source fixed to that portal: the rows that carry the mark. */
  portalSources: Readonly<Record<string, string>>;
  actionHref: SourceActionHref;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const hasSiteSources = useMemo(() => portals.some((p) => portalSources[p.id]), [portals, portalSources]);

  const initialQ = searchParams.get('q') || '';
  const initialPlatform = searchParams.get('platform') || '';
  const initialCountry = searchParams.get('country') || '';
  const initialGovLevel = searchParams.get('govLevel') || '';
  const initialOwnerType = searchParams.get('ownerType') || '';
  const initialSort = (searchParams.get('sort') as PortalSortOption) || 'name';
  const initialPage = parseInt(searchParams.get('page') || '1', 10) || 1;
  const initialPageSize = parseInt(searchParams.get('pageSize') || '', 10) || DEFAULT_PAGE_SIZE;

  const initialSite = searchParams.get('site') === 'true';

  const [query, setQuery] = useState(initialQ);
  const [platformFilter, setPlatformFilter] = useState(initialPlatform);
  const [countryFilter, setCountryFilter] = useState(initialCountry);
  const [govLevelFilter, setGovLevelFilter] = useState(initialGovLevel);
  const [ownerTypeFilter, setOwnerTypeFilter] = useState(initialOwnerType);
  const [sortBy, setSortBy] = useState<PortalSortOption>(initialSort);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [siteOnlyChosen, setSiteOnly] = useState(initialSite);
  // With no marked row there is no checkbox, so an address that asks for it filters nothing.
  const siteOnly = siteOnlyChosen && hasSiteSources;
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Platform counts (from full array, not filtered)
  const socrataCount = useMemo(
    () => portals.filter((p) => p.platform === 'socrata').length,
    [portals]
  );
  const ckanCount = useMemo(
    () => portals.filter((p) => p.platform === 'ckan').length,
    [portals]
  );

  // URL sync
  const updateUrl = useCallback(
    (params: Record<string, string>) => {
      const sp = new URLSearchParams();
      sp.set('tab', 'portals');
      for (const [k, v] of Object.entries(params)) {
        if (v && !(k === 'page' && v === '1') && !(k === 'pageSize' && v === String(DEFAULT_PAGE_SIZE))) sp.set(k, v);
      }
      router.replace(`/directory?${sp.toString()}`, { scroll: false });
    },
    [router]
  );

  const setFilter = useCallback(
    (key: string, value: string, setter: (v: string) => void) => {
      setter(value);
      setPage(1);
      const params: Record<string, string> = {
        q: key === 'q' ? value : query,
        platform: key === 'platform' ? value : platformFilter,
        country: key === 'country' ? value : countryFilter,
        govLevel: key === 'govLevel' ? value : govLevelFilter,
        ownerType: key === 'ownerType' ? value : ownerTypeFilter,
        sort: key === 'sort' ? value : sortBy,
        pageSize: pageSize.toString(),
        site: key === 'site' ? value : siteOnly ? 'true' : '',
      };
      updateUrl(params);
    },
    [query, platformFilter, countryFilter, govLevelFilter, ownerTypeFilter, sortBy, pageSize, siteOnly, updateUrl]
  );

  // Filter dropdown options
  const platformOptions = useMemo(
    () => [
      { value: '', label: 'All platforms' },
      { value: 'socrata', label: `Socrata (${socrataCount.toLocaleString()})` },
      { value: 'ckan', label: `CKAN (${ckanCount.toLocaleString()})` },
    ],
    [socrataCount, ckanCount]
  );

  const countryOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of portals) {
      if (p.country_name) counts[p.country_name] = (counts[p.country_name] || 0) + 1;
    }
    return [
      { value: '', label: 'All countries' },
      ...Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ value: name, label: `${name} (${count})` })),
    ];
  }, [portals]);

  const govLevelOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of portals) {
      if (p.government_level)
        counts[p.government_level] = (counts[p.government_level] || 0) + 1;
    }
    return [
      { value: '', label: 'All levels' },
      ...Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([level, count]) => ({
          value: level,
          label: `${LEVEL_LABELS[level] ?? level.charAt(0).toUpperCase() + level.slice(1)} (${count})`,
        })),
    ];
  }, [portals]);

  const ownerTypeOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of portals) {
      if (p.owner_type) counts[p.owner_type] = (counts[p.owner_type] || 0) + 1;
    }
    return [
      { value: '', label: 'All owner types' },
      ...Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([type, count]) => ({ value: type, label: `${type} (${count})` })),
    ];
  }, [portals]);

  // Filter + sort
  const filtered = useMemo(() => {
    let result = portals;

    if (query) {
      const q = query.toLowerCase();
      result = result.filter(
        (p) =>
          (p.name || p.id).toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q) ||
          p.url.toLowerCase().includes(q) ||
          p.country_name.toLowerCase().includes(q) ||
          p.owner_name.toLowerCase().includes(q)
      );
    }
    if (platformFilter) result = result.filter((p) => p.platform === platformFilter);
    if (countryFilter) result = result.filter((p) => p.country_name === countryFilter);
    if (govLevelFilter)
      result = result.filter((p) => p.government_level === govLevelFilter);
    if (ownerTypeFilter) result = result.filter((p) => p.owner_type === ownerTypeFilter);
    if (siteOnly) result = result.filter((p) => portalSources[p.id]);

    // The order is the reader's choice; a mark moves no row.
    result = [...result].sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return (a.name || a.id).localeCompare(b.name || b.id);
        case 'datasets': {
          const ac = a.dataset_count > 0 ? a.dataset_count : -1;
          const bc = b.dataset_count > 0 ? b.dataset_count : -1;
          return bc - ac;
        }
        case 'country':
          return (a.country_name || '\uffff').localeCompare(b.country_name || '\uffff');
        case 'ownerType':
          return (a.owner_type || '\uffff').localeCompare(b.owner_type || '\uffff');
        default:
          return 0;
      }
    });

    return result;
  }, [portals, portalSources, query, platformFilter, countryFilter, govLevelFilter, ownerTypeFilter, siteOnly, sortBy]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const clampedPage = Math.min(page, totalPages);
  const paginatedPortals = filtered.slice(
    (clampedPage - 1) * pageSize,
    clampedPage * pageSize
  );

  const goToPage = (newPage: number) => {
    setPage(newPage);
    const params: Record<string, string> = {
      q: query,
      platform: platformFilter,
      country: countryFilter,
      govLevel: govLevelFilter,
      ownerType: ownerTypeFilter,
      sort: sortBy,
      page: newPage.toString(),
      pageSize: pageSize.toString(),
      site: siteOnly ? 'true' : '',
    };
    updateUrl(params);
  };

  const changePageSize = (newSize: number) => {
    setPageSize(newSize);
    setPage(1);
    const params: Record<string, string> = {
      q: query,
      platform: platformFilter,
      country: countryFilter,
      govLevel: govLevelFilter,
      ownerType: ownerTypeFilter,
      sort: sortBy,
      pageSize: newSize.toString(),
      site: siteOnly ? 'true' : '',
    };
    updateUrl(params);
  };

  const clearFilters = () => {
    setQuery('');
    setPlatformFilter('');
    setCountryFilter('');
    setGovLevelFilter('');
    setOwnerTypeFilter('');
    setSiteOnly(false);
    setSortBy('name');
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
    router.replace('/directory?tab=portals', { scroll: false });
  };

  const hasFilters =
    query || platformFilter || countryFilter || govLevelFilter || ownerTypeFilter || siteOnly;

  return (
    <div>
      {/* Summary */}
      <div style={{ marginBottom: '24px' }}>
        <p style={{ ...prose, marginBottom: '8px' }}>
          <strong>{portals.length.toLocaleString()}</strong> open data portals across 2
          platforms &mdash; {socrataCount.toLocaleString()} Socrata &middot;{' '}
          {ckanCount.toLocaleString()} CKAN
        </p>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
          MCP compatibility: Socrata portals work with socrata-mcp-server
          &middot; CKAN portals work with ckan-mcp-server (ondata)
        </p>
      </div>

      {/* Filters */}
      <div style={{ marginBottom: '24px' }}>
        {/* Search */}
        <div style={{ marginBottom: '12px' }}>
          <input
            type="text"
            placeholder="Search portals..."
            value={query}
            onChange={(e) => setFilter('q', e.target.value, setQuery)}
            style={{
              width: '100%',
              padding: '10px 16px',
              fontSize: '16px',
              border: '1px solid var(--border-color)',
              borderRadius: '4px',
              fontFamily: 'inherit',
              backgroundColor: 'var(--white)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {/* The filters (R14; 0d item 6): a Disclosure below 640 px, always shown at 640 px and up in a browser with
            ::details-content; without it the Disclosure stays (globals.css, #791). */}
        <div className="directory-filter-toggle">
        <Disclosure
          summary={`${mobileFiltersOpen ? 'Hide Filters' : 'Show Filters'}${hasFilters ? ' (active)' : ''}`}
          open={mobileFiltersOpen}
          onToggle={setMobileFiltersOpen}
        >
        {/* Filter row */}
        <div
          className="portal-filters directory-filters"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            alignItems: 'center',
          }}
        >
          <FilterDropdown
            label="All platforms"
            value={platformFilter}
            options={platformOptions}
            onChange={(v) => setFilter('platform', v, setPlatformFilter)}
          />
          <FilterDropdown
            label="All countries"
            value={countryFilter}
            options={countryOptions}
            onChange={(v) => setFilter('country', v, setCountryFilter)}
          />
          <FilterDropdown
            label="All levels"
            value={govLevelFilter}
            options={govLevelOptions}
            onChange={(v) => setFilter('govLevel', v, setGovLevelFilter)}
          />
          <FilterDropdown
            label="All owner types"
            value={ownerTypeFilter}
            options={ownerTypeOptions}
            onChange={(v) => setFilter('ownerType', v, setOwnerTypeFilter)}
          />
          <FilterDropdown
            label="Name A-Z"
            value={sortBy}
            options={Object.entries(SORT_LABELS).map(([val, lbl]) => ({
              value: val,
              label: lbl,
            }))}
            onChange={(v) => {
              setSortBy(v as PortalSortOption);
              setFilter('sort', v, () => {});
            }}
          />
          {hasSiteSources && (
            <FilterCheckbox
              label={SITE_SOURCES_ONLY}
              checked={siteOnly}
              onChange={(checked) => setFilter('site', checked ? 'true' : '', () => setSiteOnly(checked))}
            />
          )}
          {hasFilters && (
            <button
              onClick={clearFilters}
              style={{
                padding: '8px 12px',
                fontSize: '13px',
                border: '1px solid var(--border-color)',
                borderRadius: '4px',
                background: 'var(--white)',
                cursor: 'pointer',
                color: 'var(--text-muted)',
                fontFamily: 'inherit',
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        </Disclosure>
        </div>
      </div>

      {/* Results count + CSV */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
        }}
      >
        <p style={{ fontSize: '14px', color: 'var(--text-muted)', margin: 0 }}>
          {filtered.length === portals.length
            ? `Showing all ${portals.length.toLocaleString()} portals`
            : `Showing ${filtered.length.toLocaleString()} of ${portals.length.toLocaleString()} portals`}
        </p>
        <button
          onClick={() => downloadPortalCsv(filtered)}
          style={{
            padding: '6px 14px',
            fontSize: '13px',
            border: '1px solid var(--border-color)',
            borderRadius: '4px',
            background: 'var(--white)',
            cursor: 'pointer',
            color: 'var(--text-secondary)',
            fontFamily: 'inherit',
            fontWeight: 500,
            whiteSpace: 'nowrap',
          }}
        >
          Download CSV
        </button>
      </div>

      {/* Table or empty state */}
      {filtered.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '64px 24px',
            color: 'var(--text-muted)',
          }}
        >
          <p style={{ fontSize: '18px', marginBottom: '12px' }}>
            No portals match your filters.
          </p>
          <button
            onClick={clearFilters}
            className="ui-button ui-button-secondary"
            style={{ fontSize: '14px', padding: '8px 16px' }}
          >
            Clear all filters
          </button>
        </div>
      ) : (
        <>
          {/* Item 6 (PQ11 = (a)): a table at 640 px and up, in its sideways-scrolling wrapper; below 640 px each row is a
              card (globals.css, `.portal-table`), its cells labelled by their column's own heading. */}
          <div className="portal-table" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '700px', tableLayout: 'fixed' }}>
              <thead>
                <tr>
                  <th style={{ ...thStyle, minWidth: '200px' }}>Portal</th>
                  <th style={{ ...thStyle, width: '90px' }}>Platform</th>
                  <th style={{ ...thStyle, width: '120px' }}>Country</th>
                  <th style={{ ...thStyle, minWidth: '150px', width: '150px' }}>Owner</th>
                  <th style={{ ...thStyle, width: '90px', textAlign: 'right' }}>Datasets</th>
                  <th style={{ ...thStyle, width: '80px' }}>Links</th>
                </tr>
              </thead>
              <tbody>
                {paginatedPortals.map((portal) => (
                  <tr
                    key={portal.id}
                    onMouseOver={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--card-background)';
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <td style={{ ...tdStyle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <a
                        href={portal.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontWeight: 500, fontSize: '14px' }}
                        title={portal.name || portal.id}
                      >
                        {portal.name || portal.id}
                      </a>
                      {portalSources[portal.id] && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', marginTop: '6px' }}>
                          <SiteSourceBadge />
                          <AskWithSourceLink href={actionHref(portalSources[portal.id])} />
                        </div>
                      )}
                    </td>
                    <td data-label="Platform" style={tdStyle}>
                      <PlatformBadge platform={portal.platform} />
                    </td>
                    <td data-label="Country" style={{ ...tdStyle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{portal.country_name || '\u2014'}</td>
                    <td data-label="Owner" style={{ ...tdStyle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={portal.owner_name || undefined}>{portal.owner_name || '\u2014'}</td>
                    <td
                      data-label="Datasets"
                      style={{
                        ...tdStyle,
                        textAlign: 'right',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {portal.dataset_count > 0
                        ? portal.dataset_count === 10000
                          ? '10,000+'
                          : portal.dataset_count.toLocaleString()
                        : '\u2014'}
                    </td>
                    <td data-label="Links" style={tdStyle}>
                      <a
                        href={portal.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          fontSize: '13px',
                          color: 'var(--accent)',
                          textDecoration: 'none',
                        }}
                      >
                        Visit
                      </a>
                      {portal.platform === 'ckan' && portal.api_endpoint && (
                        <>
                          {' \u00b7 '}
                          <a
                            href={portal.api_endpoint}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontSize: '13px',
                              color: 'var(--accent)',
                              textDecoration: 'none',
                            }}
                          >
                            API
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '12px',
                marginTop: '24px',
                marginBottom: '24px',
              }}
            >
              <button
                onClick={() => goToPage(clampedPage - 1)}
                disabled={clampedPage <= 1}
                style={{
                  padding: '8px 16px',
                  fontSize: '14px',
                  border: '1px solid var(--border-color)',
                  borderRadius: '4px',
                  background: 'var(--white)',
                  cursor: clampedPage <= 1 ? 'default' : 'pointer',
                  color:
                    clampedPage <= 1 ? 'var(--text-muted)' : 'var(--text-secondary)',
                  fontFamily: 'inherit',
                  opacity: clampedPage <= 1 ? 0.5 : 1,
                }}
              >
                Previous
              </button>
              <span style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
                Page {clampedPage} of {totalPages}
              </span>
              <button
                onClick={() => goToPage(clampedPage + 1)}
                disabled={clampedPage >= totalPages}
                style={{
                  padding: '8px 16px',
                  fontSize: '14px',
                  border: '1px solid var(--border-color)',
                  borderRadius: '4px',
                  background: 'var(--white)',
                  cursor: clampedPage >= totalPages ? 'default' : 'pointer',
                  color:
                    clampedPage >= totalPages
                      ? 'var(--text-muted)'
                      : 'var(--text-secondary)',
                  fontFamily: 'inherit',
                  opacity: clampedPage >= totalPages ? 0.5 : 1,
                }}
              >
                Next
              </button>
              <span style={{ fontSize: '13px', color: 'var(--text-muted)', marginLeft: '8px' }}>
                Show{' '}
                {PAGE_SIZE_OPTIONS.map((size, i) => (
                  <span key={size}>
                    {i > 0 && ' / '}
                    <button
                      onClick={() => changePageSize(size)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: '2px 4px',
                        fontSize: '13px',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        fontWeight: size === pageSize ? 700 : 400,
                        color: size === pageSize ? 'var(--text-primary)' : 'var(--text-muted)',
                        textDecoration: size === pageSize ? 'none' : 'underline',
                      }}
                    >
                      {size}
                    </button>
                  </span>
                ))}
              </span>
            </div>
          )}
        </>
      )}

      {/* Automation transparency note */}
      <div
        style={{
          marginTop: '32px',
          paddingTop: '16px',
          borderTop: '1px solid var(--border-color)',
          fontSize: '13px',
          color: 'var(--text-muted)',
          lineHeight: 1.5,
        }}
      >
        <strong>How this directory is built:</strong> Portal data is automatically
        discovered and refreshed weekly by a{' '}
        <a
          href="https://github.com/npstorey/civic-ai-tools-website/blob/main/.github/workflows/update-portal-registries.yml"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          GitHub Action
        </a>{' '}
        that queries the Socrata Discovery API and reads two lists of portals:{' '}
        <a
          href="https://github.com/datenoio/dataportals-registry"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          dataportals-registry
        </a>{' '}
        by Common Data Index (
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          CC BY 4.0
        </a>
        ), and{' '}
        <a
          href="https://dataportals.org/"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          DataPortals.org
        </a>{' '}
        by Open Knowledge Foundation (public domain,{' '}
        <a
          href="https://opendatacommons.org/licenses/pddl/1-0/"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          PDDL 1.0
        </a>
        ). From these lists this site keeps only Socrata and CKAN portals and some
        of the fields, and adds dataset counts.{' '}
        <a
          href="https://github.com/npstorey/civic-ai-tools-website/blob/main/scripts/update-portals.mjs"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)' }}
        >
          View source
        </a>
      </div>

    </div>
  );
}
