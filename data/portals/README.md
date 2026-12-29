# Portal lists

The four files here (`ckan.csv`, `ckan.json`, `socrata.csv`, `socrata.json`) are written by
[`scripts/update-portals.mjs`](../../scripts/update-portals.mjs), which a weekly GitHub Action runs. The site's
directory page shows them.

## Sources and licences

| Source | By | Licence |
|---|---|---|
| [dataportals-registry](https://github.com/datenoio/dataportals-registry) | Common Data Index | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [DataPortals.org](https://dataportals.org/) | Open Knowledge Foundation | public domain, [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/) |

The script also queries the Socrata Discovery API, for the Socrata portals and their dataset counts.

## Changes

From the two lists, these files keep only Socrata and CKAN portals and some of the fields, and add dataset counts.
