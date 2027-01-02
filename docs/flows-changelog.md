# Flows statement change log

The flows statement says where a question asked on this site can go: every
recipient by role and host, what each receives, and what each holder says it
keeps. Each instance serves its own at `/api/flows`, derived from its
configuration when asked (see the deployment guide's
[Consent and the flows statement](deploy.md#consent-and-the-flows-statement)).
A reader's consent refers to the statement it was given against (the gate is
on since #632 W3, with the consent card), so this log records, with dates,
each change to what the statement can say (design §4.7 item 12).

**How to read the versions.** Each entry gives the statement's base `version`
(a SHA-256 over the instance-level recipients and their postures) and each
source's own `version`, computed under the configuration the entry names.
Another configuration (another model endpoint, another sign-in provider,
analytics, another notebook runner, another source address) has other
versions: an instance's own are what its `/api/flows` serves. A version moves
when a recipient is added or removed, or a host, a hosting arrangement, what a
recipient receives or a posture changes; it does not move when a statement is
re-read and says the same, or when a source is configured (D5, D7). The
statement's `date` is the latest date on which one of the statements it
carries was read.

`src/lib/flows/changelog.test.ts` recomputes the newest entry's versions under
its configuration and fails when they differ from the code. An earlier entry
is history: the test fails if its versions or its words change. Today's code
can give a different statement under an earlier entry's configuration. It does
since the 2026-11-14 entry, where NYC City Record stopped being a server of its
own. An entry also gives
the statement's **hash** (the SHA-256 of the bytes `/api/flows` serves) under
that configuration when the entry moves the hash but no version: such a
change re-asks no one.

## 2027-01-02 — NYC Checkbook's package, 1.6.3 to 1.9.0 (#927)

This site now runs version 1.9.0 of NYC Checkbook's package,
`@betanyc/nyc-checkbook-mcp`, in its sandbox; it ran 1.6.3. Under the
2026-12-29 entry's configuration, unchanged, the statement has the same 99
source rows.

- NYC Checkbook's recipients, what each receives and what each holder says it
  keeps do not change: the package still runs in this site's sandbox, which may
  reach `www.checkbooknyc.com` and no other host.
- A source's `version` covers the version of the package this site runs, so NYC
  Checkbook's `version` moves. No other source's does, nor does the base
  `version`.
- A reader who answered before this change is asked again about NYC Checkbook,
  whatever state they gave it, and about nothing else. A consent kept in a
  cookie that has no state for NYC Checkbook stays in force.
- The row's line on how current its data is now reads as the package's 1.9.0
  entry in the inventory states it. That line is in the statement's hash, not
  in a `version`.

**Configuration:** the 2026-12-29 entry's, unchanged.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `nyc-checkbook` | `c5ce71c68c85a4bf4695126c26f6fe601a5c9ce05bde121947b6b875d9b01e08` | this site's sandbox (`@betanyc/nyc-checkbook-mcp` 1.9.0), which may reach `www.checkbooknyc.com` | unchanged |

**`date`:** 2026-12-28 (unchanged).

**Hash:** `1ad73e236064fe7cf7736ef16c24d840e80c2118f2f36515dd0d60c1560f1792`

## 2026-12-29 — U.S. Census, and a keyed source's error output (npstorey/civic-ai-tools#379)

One source is added where this site has it set up: U.S. Census, a pinned
package this site runs in its own sandbox. The statement then has 99 source
rows: the 2026-12-24 entry's 98, at the versions that entry records, and this
one, eighth in the statement's order.

- The added row has four recipients: the sandbox platform, and three hosts of
  the U.S. Census Bureau, `api.census.gov`, `geocoding.geo.census.gov` and
  `tigerweb.geo.census.gov`. Each of the three carries the Bureau's own
  statement on its logs, read 2026-12-28.
- Nobody is asked again: U.S. Census is new to every reader's consent, and
  arrives Ask first. Where a question can stop to ask, a reader's first Allow
  enables it.
- NYS Open Legislation's `basis` now says that the bridge reads what the
  source's server writes to its error output and passes it to the sandbox's
  command log. It said the server inherits the bridge's error output, which is
  true only of a source without a key. A source's `version` does not cover its
  `basis`, so no version moves. The statement's hash does: under this entry's
  configuration with U.S. Census not set up, the hash moves from
  `d7e02dd7dfbaace7efc49943da2a70cbfa072ba776fd200003f390158d53e3d4`
  to `6007e78d018c49ee48d05d187a188dcb5f5e295205ed49b28bd9f4719abbcf70`. A
  record that cites the earlier hash shows its statement as a dated link.
- The base `version` does not move. The statement's `date` is 2026-12-28, the
  day the Bureau's statement was read; with U.S. Census not set up it stays
  2026-10-20.

**Configuration:** the 2026-12-24 entry's, with `CENSUS_HOSTING` set to
`sandbox` and `CENSUS_API_KEY` set.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `us-census` | `886fc613191a8b7184f401d9bb27306488781ed467e732ca402f21ff48934ac4` | this site's sandbox (`@cyanheads/census-mcp-server` 0.9.2), which may reach `api.census.gov`, `geocoding.geo.census.gov` and `tigerweb.geo.census.gov` | added: the sandbox platform's; the U.S. Census Bureau, for each of the three hosts: request metadata |

**`date`:** 2026-12-28.

**Hash:** `509ccb71fb0b7b46f2e68ee6e32a424240cdb601f281f28a2245371ed71fe013`

## 2026-12-24 — 91 Socrata sources from the inventory (npstorey/civic-ai-tools#346, S6 B3)

This site now admits the sources its inventory file lists beside the eight it
named before: 91 more Socrata portals, each a pack over the Socrata source's
server. Under the 2026-11-19 entry's configuration, unchanged, the statement
has 98 source rows: that entry's seven, then the 91.

- Each added row has one recipient: the Socrata source's server, at its
  configured host, with the Socrata source's holders. A call to it reaches the
  portal its row names through that server.
- The base `version` does not move, nor does any of the seven sources'
  `version`. The statement's `date` is 2026-10-20: no statement it carries was
  read later.
- Nobody is asked again: each of the 91 is new to every reader's
  consent, and arrives Ask first.
- A record's `sourcesOffered` now states only the sources its run's tools
  offered.
- A trace whose pack call has no `mcp.source` now mints a `dataSources` entry
  for the pack.
- The running answer's step row, where a model chooses the first list, counts
  the sources that run could choose from, not the inventory file's entries.

**Configuration:** the 2026-11-19 entry's, unchanged.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `socrata` | `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629` | `socrata-mcp.civicaitools.org` | unchanged |
| `data-commons` | `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334` | Google's hosted endpoint, the default address | unchanged |
| `nyc-charter` | `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61` | this site's sandbox | unchanged |
| `nyc-checkbook` | `bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4` | this site's sandbox (`@betanyc/nyc-checkbook-mcp` 1.6.3), which may reach `www.checkbooknyc.com` | unchanged |
| `nyc-record` | `ad4994622fa30487bfa46fbc0e74d6e7f9ed57a03afb9edc6a40ed529b6417ce` | `socrata-mcp.civicaitools.org`, the Socrata source's server | unchanged |
| `nys-legislation` | `83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8` | this site's sandbox (`@betanyc/nys-openlegislation-mcp` 2.4.0), which may reach `legislation.nysenate.gov` | unchanged |
| `ckan-server` | `08ed6a84b10037053abd0664602c326ea017447fbadc4754d9898f1edb5ad5d5` | `ckan-mcp.civicaitools.org` | unchanged |
| `healthdata-gov` | `5d6f342f83b65294b3b3d59d18acafe8ebf8f10b27a8e4cf852ea860504c8a62` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-ny-gov` | `2318cfc4e36147430b9081f455364669c21c6cd28e1d89d47f0f0634847e831d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-maryland-gov` | `916c06d68ded5014019fb2d661281499eff836181f1bf8f7f2f33dbadfc9ec72` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-austintexas-gov` | `fd334155872a97e4c047894abd2e404d101ff4e2c4ff6bd50a80c2f1d1df292a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `performance-smcgov-org` | `15a4464247fca3595c9aea36ccb77b78d48ea8120345d7789e269a788a690714` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `bronx-lehman-cuny-edu` | `9b40ee37d4dc20150855ee0d873a3c293cdd1d214684809528bc2651eba199ed` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-bayareametro-gov` | `1bc832c4dd8f57960a150bd8fda3e8fe25f60216c0d1cd3d8a77839e74077b41` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cityofnewyork-us` | `74eb4a255e9517c7735c4a57f84976676f04b7b4ece9fc1c4020431646183e4c` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `performance-fultoncountyga-gov` | `64b58bcd430074d62429ed7fb0731ad9da80fcf342d1f607e90105a63c016984` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-buffalony-gov` | `fe0868e508fef93fe481647f6f87d8d9fb3f4cd4ff8da1aa15aaeafba86ec217` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `open-piercecountywa-gov` | `b030a36ce7bc2d0f03cd704ada212d2230383dcef3dbfb9d6027942b97a8e3e0` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-ramseycountymn-gov` | `8c24df199a3e38fd5a6599e483a37e58d8cd726433212109bd452b2dc8606bb4` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-fultoncountyga-gov` | `1f9baf7acc8960754f69a854e246c70cfb1cf151331362f442fa78ea3db63eb4` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-va-gov` | `eabc6a5a2b57c9f631cac37244ed4da02a5ead423ed64817494f2fb295c80fdf` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-wa-gov` | `b78babef5e910ec849cd220729abf587a8e7c41c51ea31121ec8949cd09df650` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `datahub-austintexas-gov` | `b6ff31848663fa23c20721d0755a00839fc9a4eb46bddad1691f9477f7aa3bfd` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cityofchicago-org` | `28cd88ce7d379053db407892501a575574e0eb5e657835b1c1ff18bcf586c655` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `sharefulton-fultoncountyga-gov` | `91b9b16a6d809ef8515217d13a6fbccaad518b48e9188a834ddf0a1f56564c02` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-sandag-org` | `5a7c2a8276dff1f6330f8ca5548e8fca8fc8fb58b98fb031f67f398ac21c9cc6` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-transportation-gov` | `b15bfcacc0b81ad4bd7189b07ed56c109f6fb724e76de52d11e41060b2e85f9f` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-sccgov-org` | `f66e668cd3a70899276ff8e48e3e43a34b7c11cde10c2ba1066cdd091a274ed9` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-colorado-gov` | `20989845ae38d5502fe84a8e87c00e952901a834dcafc037509916ccc1a086da` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-ct-gov` | `a2e69b9f13e10238727e1cb558eeffbf7118f9e2582448af2931f2267dd9d7f1` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `highways-hidot-hawaii-gov` | `b56c9d560784fc47a5715988f1046d4474bcaa96251be69ee5198ce9b0cfcba4` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cdc-gov` | `8bc7bccb97baa106db5d538b14c829a7dff72ba94b84ab7981d4f04a2e43b461` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-texas-gov` | `6b0c106a001836ea1ec0d5be684cab29303f6e6ce7292cb8ab8ab871648ca845` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-smcgov-org` | `2f33eac7e59d74e191fe198d7e3150cd8e6697c0919fb315ef0b58ac2222a89d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-oregon-gov` | `d74f3d1a7f9e68ede152e1251257bc368ac9e04e1a1933149b56cdc9253076c4` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `datahub-smcgov-org` | `fec688912be35af3ed5a6e60c4fc07b3bf559f31b1ea710f00e602875b0cf38a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-lacity-org` | `4a55a3c527b271fe41ae907fd9ca80e6e2dcf02c7d3906a72fcde322e4091103` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-sf-gov` | `551d5a222e29bfb03e1e96147aaac9a361820fba6eb1e6bfec2a22f81d72062b` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-mesaaz-gov` | `882027b29aa33ceaad4b7c0f603ae6628b02f80401d374a577bbce1f7d33caec` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `citydata-mesaaz-gov` | `98c97417fda08bd4bb36fdbce0da9625910de57175843bd512520c27c738fa6a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `datacatalog-cookcountyil-gov` | `d40988b21d778b2783355537122ec5e324ed463c9a1dd1654467c98e5f29e38f` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `performance-princegeorgescountymd-gov` | `e322f53eb158aae8bb47e9b3bbfad7d8a3d6c50297685219583bb550eb9eb04b` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-montgomerycountymd-gov` | `170e5965328427f6fc01e6f4062c2a61c39be63f4d92db7744d63b452e543eb2` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-pa-gov` | `39031c1d1ce5b46808a0e5efe6e545482d93b1668df85dc6399475d043c61174` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `healthdata-tn-gov` | `405d639d7e7ccf8a80f2451014fd1dee794b618a822135101306d23f89187798` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-oaklandca-gov` | `12b761993a4e1079bee75a093b52eb0ec177a1f0a0abcd09c68f56c19fb13658` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-mo-gov` | `e47776dbba0708543b47de11e822ef0606f40df90d56f3a5470be47128c8c5fe` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-seattle-gov` | `1bab53fe963ced162c0f01edcf3537713f42c6156c1ee4f110593424af25a376` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-nj-gov` | `6442441b7f9eaecc86389cb39d985376e4c76d582104dc4dfe5f2443f0ec5d70` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-sandiegocounty-gov` | `b9d528387c3ee88df877a4821edff42e38164cad1402f9bbde4f8be90e58733f` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `health-data-ny-gov` | `f7fc3c120fc665ab68d6dad005e4b9865755a2698ffdce32ca9c63d2db1c3ebc` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-howardcountymd-gov` | `b4616e736cf94a51ee47d2517c0c9667443bfbb9451fed3cedd7389d6792538a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-bts-gov` | `3e9ccc61ed80e6f4720904133a8e9105b4a8702191e7a97f548bd54c2d126433` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-americorps-gov` | `fb3c9bb95c45c082a5aca0e52b1b0847f1631be718b48eb17d0e8a546eda2017` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-kingcounty-gov` | `c76291936dac55659dd0745d2a75b3f74d7fbabc75edc1cc369bc66d93e6cd52` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-brla-gov` | `fbf8cbe2fc85a3d6f35e9ba8b4dce82fb3914d76dac82438b1edf9d012155b7d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `performance-cityofcamas-us` | `c1143b3c715a23e67bbea0b87ade1ed8f4d00beb8a30f994d0a361548a64721b` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cambridgema-gov` | `ee552dd9f2e0226c70741d048756d6c2259f0e0a8323e6621de4e448a4488f80` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `agtransport-usda-gov` | `3bade0823c80f8e3a6ff1f0dbc34135e6b110aec0f7b945aebca69b015110af6` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-clermontauditor-org` | `b355a566cbd03919bda0852031b7fda0c8fb6eb6093b85a850712c4196215d85` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-kcmo-org` | `20ba5474b3af3ee228f5d8af99add42c8fc4dca1d140f83dc81a137cb515eb0d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-bloomington-in-gov` | `9e0c47dcc636d5e96e0c266d3d8170ebbde6a10ffba676e005817d14a93a4ecb` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-delaware-gov` | `69798c294500b5803c91ecbf0f3ab647e09802b3cdb1e179d21f89c676f95c34` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `controllerdata-lacity-org` | `ad1dda0a7531bc8abdc7d85f5ce45839291c33247a5d96a0f3efb1de7c257c5c` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-everettwa-gov` | `e23b7cbff45074d50e6fee4b2bfc9daf90e9208c2c84c80c24586d63a4f37d60` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-providenceri-gov` | `d40fcaa0f2d959b68fbbb48ac2a81549e3352782aff050e80f4d8d3762625f67` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-sustainablesm-org` | `0f15360697faa67afda2c1c4a4d7a2d1581264958778c5014fd9bb79ea15feec` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `corstat-coronaca-gov` | `77753ef82e34fed68774e34282117b184e532fb9757cc857c5906398e38f84fc` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-nola-gov` | `aee2225ca244094ae98015af2dcaba90edc1c23ec0adce0d8f60a30be51c5681` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-vermont-gov` | `a89ae05b284e6b26d6539508d26252f896659b6e2fdd43b0a16c5a637fc7adb3` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-princegeorgescountymd-gov` | `80fdc311deb514406d788efa3b44c01e88a548e9a79d9d63dbab2d5988a286d6` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-napacounty-gov` | `dfae51d0f232f7703dbfea068fc28e522e8f06e7807d2e8fde2841a67135b339` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `educationtocareer-data-mass-gov` | `ea1559c5d4cc325777866aa7de34fc88022f6b5a147183572583ac886daf9518` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `mi-treasury-data-socrata-com` | `3e01c5add45989daa7b240ad3673e4bca0f1f08849d3f1a06e1721e1c699b6d1` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `performance-ci-janesville-wi-us` | `3ef3f01a5beb2eeb40490078589ef6dc642113e0f4f0e4b976f3100bfdb1bb7a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-myneighborhooddata-org` | `e61823bd0fbc14142ac537b3bceb844e728f6d817aa2365b77649485dccc9e62` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-norfolk-gov` | `d3cd81a2478918392318054897558cec49ed0cf5c0d720499f62be65b13f4c6e` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `datainsights-encinitasca-gov` | `fcb88294e9e9ad22bd4c4db1178aaf23839209329819e0cfb8b1d1bbb0e8b86a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-montgomeryschoolsmd-org` | `4eef735bf01119ec785315c21801e5524a92c6352b751b1789fa0c4f2b1344f5` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-roseville-ca-us` | `3758f10ba8fc9b573747b1693162317b5ec1250de7d84168afda8d8f19608817` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cityofgainesville-org` | `426001cbb965ca1add2b138bd9095df7ac2494d2f0ef3b3a1fda9e7d319d694d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `fortlauderdale-data-socrata-com` | `06b20be0453bf74aad7715b83f643388526751e9e42621d0e3e2724870848a40` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `fiscalfocus-pittsburghpa-gov` | `6a7bf5d39ec88fec39c1395653d8c95d9b2c8413f42dd816f0a88a0f5bcf5dd2` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `bythenumbers-sco-ca-gov` | `ebebb89b34fcf28d5123ab05fbf2c9bab704ddc8a6f062df40ea2b246927d0a0` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `cookcounty-data-socrata-com` | `52d80efbead34d98774dc4809e4c064d872b0491b0f55c26245829659479c764` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-modestogov-com` | `57683b42e423ed7c588560c333436e9ec6a7848bf583cfbb6fba4f187f857205` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `fusioncenter-nhit-org` | `b20c78a13b8224beb7c7a1a79aa66c304a2034b3466717e6f81dc66e380e4aa1` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `datadiscovery-nlm-nih-gov` | `833668e61bbea9c4c8551567e18d075a9d988ff6dab36450f7bf2fe868bf1dfc` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `healthdata-nj-gov` | `3f4cb221af69eb4dfbaf618653c3fb19271880a3a3152aef27ce8dc4dd1ab13e` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `transparencyarchive-michigan-gov` | `2f9033f24e864bb39f385c6269c94e3c116fb6c87cf43365760b31cc5f92175b` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-cincinnati-oh-gov` | `055ce880d2993572ccb8a07eaa1b955c7f10afdc69e36ad1c8dace01333ec894` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-sonomacounty-ca-gov` | `f336612517a0007ddf2e227b2883cca9203dac4002ceb8e85ea399a12e872adc` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `dashboard-plano-gov` | `030838fe9d4c52942782aac96838f7f5d825448d37d81a8a657fa73656eed7b7` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `data-dumfriesva-gov` | `941e29000f13d4bad80f6e01469cf44afdf16b3c690f7c00ee6837ff286dd769` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `springfield-data-socrata-com` | `f256dd833113a83b2af1669324664bf01a0d9958fbe43801beaa5a347d82979a` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `impact-stlouisco-com` | `933a6c83c07861abf68f53e051e40a16ec74d840c7e2f5e84b0f453aae64c4b6` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `covid19-buffalony-gov` | `bd2caccd38dccce62cac4cedbcb0227d270120f242cd3814f568fa2981004a01` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |
| `opendata-fcc-gov` | `ebb38e2aefb04aabdd3c55370295091c176e2ad9327dc979351433506ea14a4d` | `socrata-mcp.civicaitools.org`, the Socrata source's server | added: the Socrata source's holders |

**`date`:** 2026-10-20 (the 2026-11-19 entry's).

## 2026-11-19 — the CKAN source's portal line (npstorey/civic-ai-tools#329, CKAN-2-WEB P2)

This is the log's first entry with `CKAN_MCP_URL` set. Under it the statement
has a row for the CKAN source, whose server's calls each name a CKAN portal.
The row's portal line now names the operator of each portal a call names. It
replaces the City of Boston's line, written for the one portal of a pack that
an earlier router offered over the same server.

- The CKAN source's row has one recipient: its server, at its configured host.
  Its holders are two. The server's operator: what it keeps is for this site's
  operator to state. The operator of each portal a call names (the record
  names each portal by its address): not read. This site has not read each
  portal's statement, and the privacy page defines "not read".
- The City of Boston is no longer named, nor its statement, which the earlier
  line cited as read 2026-11-16.
- The CKAN source's `version` is the one below; the base `version` does not
  move. The statement's `date` is 2026-10-20: no statement it carries was read
  later.
- On an instance that sets `CKAN_MCP_URL` for the first time, nobody is asked
  again: CKAN is new to every reader's consent, and arrives Ask first.
- On an instance that set it before this change, a reader who answered
  before it is asked again about CKAN, and about nothing else.

**Configuration:** the 2026-11-14 entry's, with `CKAN_MCP_URL` set to an
address at `ckan-mcp.civicaitools.org`. The statement reads the address's host
only. With `CKAN_MCP_URL` unset the statement has no CKAN row, and its versions
are the 2026-11-14 entry's.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `socrata` | `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629` | `socrata-mcp.civicaitools.org` | unchanged |
| `data-commons` | `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334` | Google's hosted endpoint, the default address | unchanged |
| `nyc-charter` | `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61` | this site's sandbox | unchanged |
| `nyc-checkbook` | `bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4` | this site's sandbox (`@betanyc/nyc-checkbook-mcp` 1.6.3), which may reach `www.checkbooknyc.com` | unchanged |
| `nyc-record` | `ad4994622fa30487bfa46fbc0e74d6e7f9ed57a03afb9edc6a40ed529b6417ce` | `socrata-mcp.civicaitools.org`, the Socrata source's server | unchanged |
| `nys-legislation` | `83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8` | this site's sandbox (`@betanyc/nys-openlegislation-mcp` 2.4.0), which may reach `legislation.nysenate.gov` | unchanged |
| `ckan-server` | `08ed6a84b10037053abd0664602c326ea017447fbadc4754d9898f1edb5ad5d5` | `ckan-mcp.civicaitools.org` | The server's operator: what it keeps is for this site's operator to state. The operator of each portal a call names (the record names each portal by its address): not read. |

**`date`:** 2026-10-20 (the 2026-11-14 entry's).

## 2026-11-14 — NYC City Record through the Socrata source (npstorey/civic-ai-tools#309 W8)

NYC City Record no longer has a server of its own on this site. Its requests
now go to the Socrata source's MCP server, and from there to
`data.cityofnewyork.us`, the portal that holds its dataset (`dg92-zbpx`). The
switch `NYC_RECORD_HOSTING` is retired, and this site no longer runs
`@betanyc/nyc-record-mcp`.

- City Record's row has one recipient: the Socrata server at its configured
  host, with the Socrata source's holders. Its sandbox, and its own entry for
  `data.cityofnewyork.us`, are gone.
- For `data.cityofnewyork.us` the statement now names one set of holders, the
  Socrata source's. The City of New York, which the 2026-10-21 entry named for
  that host, is no longer named.
- City Record's `version` moves; the base `version` does not. A reader who
  answered before this change is asked again about City Record, and about
  nothing else.

**Configuration:** the 2026-10-21 entry's, without `NYC_RECORD_HOSTING=sandbox`.
City Record has no setting of its own: it is configured when Socrata is
(`SOCRATA_MCP_URL`).

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `socrata` | `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629` | `socrata-mcp.civicaitools.org` | unchanged |
| `data-commons` | `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334` | Google's hosted endpoint, the default address | unchanged |
| `nyc-charter` | `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61` | this site's sandbox | unchanged |
| `nyc-checkbook` | `bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4` | this site's sandbox (`@betanyc/nyc-checkbook-mcp` 1.6.3), which may reach `www.checkbooknyc.com` | unchanged |
| `nyc-record` | `ad4994622fa30487bfa46fbc0e74d6e7f9ed57a03afb9edc6a40ed529b6417ce` | `socrata-mcp.civicaitools.org`, the Socrata source's server | the same two as `socrata`'s. The server's operator: what it keeps is for this site's operator to state. The portal platform (Tyler Technologies): not stated (read 2026-10-19). |
| `nys-legislation` | `83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8` | this site's sandbox (`@betanyc/nys-openlegislation-mcp` 2.4.0), which may reach `legislation.nysenate.gov` | unchanged |

**`date`:** 2026-10-20 (unchanged).

## 2026-10-21 — three more hosted sources (#644 W3)

The statement gains three sources: NYC Checkbook, NYC City Record and NYS
Open Legislation, each a server this site runs in its own sandbox and each
offered by its own switch (#656, merged 2026-10-21). That evening the
reference instance turned the three switches on in production: the redeploy
`dpl_3VS66T1g6TYb5Wx4ACLX7ofhB6rA` of commit `bfa7c87`, created 22:52:46Z
(#644, the R8 G9 record, part 2).

- Each new source has two recipients. The first is its sandbox, as NYC
  Charter's is: role `sandbox-platform`, with the sandbox platform's posture.
  The second is new to this log: the one upstream host its sandbox may reach,
  as a recipient of its own (role `source`, id `source:<id>:<host>`). It
  receives "the requests the connector makes for data, which can include
  words from your question", and its holder is the one the source's manifest
  entry states (router 0.6.0). NYC Charter reaches no upstream host and gains
  nothing.
- The base version does not move, so a consent given against the 2026-10-20
  entry stays in force. Each new source is new to every consent given before
  it: an existing consent takes it as Ask first (`source-added`,
  `src/lib/sources/consent.ts`), and a first consent takes the source's
  default (Ask first for NYC Checkbook and NYS Open Legislation, On for NYC
  City Record).
- The new holders' statements were read on 2026-10-19 and the sandbox
  platform's on 2026-10-20, so the statement's `date` does not move.
- With `NYS_LEGISLATION_HOSTING` set and `NYS_LEGISLATION_API_KEY` unset,
  State legislation is not configured and the statement has no row for it.

**Configuration:** the 2026-10-20 entry's, with the three switches and State
legislation's key set. As variables:
`SOCRATA_MCP_URL=https://socrata-mcp.civicaitools.org`,
`NYC_CHARTER_HOSTING=sandbox`, `NYC_CHECKBOOK_HOSTING=sandbox`,
`NYC_RECORD_HOSTING=sandbox`, `NYS_LEGISLATION_HOSTING=sandbox`,
`NYS_LEGISLATION_API_KEY` set, `VERCEL_ENV` set, `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET` set, `EXECUTOR_DRIVER=vercel-sandbox`,
`NEXT_PUBLIC_ANALYTICS_SERVICE=plausible` and `NEXT_PUBLIC_ANALYTICS_ID` set;
`MODEL_API_BASE_URL` unset or at `openrouter.ai`, `DATA_COMMONS_MCP_URL`
unset or at Google's endpoint, and `SITE_DEPLOYMENT_GUIDE_URL` and
`SITE_OPERATOR_STATES_NO_TRAINING` unset. The key is read for its presence
only, like the sign-in pair, the analytics id and `VERCEL_ENV`, so the
versions below hold for any value of it. `SOURCE_BRIDGE_SECRET`, which every
hosted source needs to run, is not read by the statement. The statement
production served after the redeploy (read 2026-10-21 at 22:55Z) carries the
versions below; it differs from this configuration's only in the two
settings left unset here, which move no version.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `socrata` | `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629` | `socrata-mcp.civicaitools.org` | unchanged |
| `data-commons` | `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334` | Google's hosted endpoint, the default address | unchanged |
| `nyc-charter` | `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61` | this site's sandbox | unchanged |
| `nyc-checkbook` | `bb350a722fbf9a740096edbb561d00182bd4c9841d3254336a61ebfadeb17ec4` | this site's sandbox (`@betanyc/nyc-checkbook-mcp` 1.6.3), which may reach `www.checkbooknyc.com` | the sandbox platform (Vercel): not stated (read 2026-10-20); for `www.checkbooknyc.com`, the Office of the New York City Comptroller: not stated (read 2026-10-19) |
| `nyc-record` | `d1f97a2e2eb4d52cd31119f384047a96c19fa60b3a386999d13b1bb58bf36f43` | this site's sandbox (`@betanyc/nyc-record-mcp` 1.1.0), which may reach `data.cityofnewyork.us` | the sandbox platform (Vercel): not stated (read 2026-10-20); for `data.cityofnewyork.us`, the City of New York: not stated (read 2026-10-19) |
| `nys-legislation` | `83b334e65e930c58f4adca15b11fe59e04e212c978fbd60d1b645693d587adf8` | this site's sandbox (`@betanyc/nys-openlegislation-mcp` 2.4.0), which may reach `legislation.nysenate.gov` | the sandbox platform (Vercel): not stated (read 2026-10-20); for `legislation.nysenate.gov`, the New York State Senate: not stated (read 2026-10-19) |

**`date`:** 2026-10-20 (unchanged).

## 2026-10-20 — the consent surfaces (#632 W3)

The wording changes; no version moves, so no reader is asked again by this
change alone (the anonymous cookie and the signed-in row given against the
2026-10-19 entry are still in force).

- The omitted-guide line is now "This site does not name a deployment guide."
  When `SITE_DEPLOYMENT_GUIDE_URL` is set, `links.deploymentGuide` carries the
  guide's address instead.
- The hosted source's sandbox line is two: this site's own setting (the
  sandbox is created persistent, keeps its last snapshot, and sets each
  snapshot to expire 30 days after its last use; `lifecycle.ts`), and
  Vercel's own statement, "Snapshots expire 30 days after their last use by
  default." (its sandbox snapshots page, read 2026-10-20). The sandbox
  platform's statement address is that page, read 2026-10-20, so the
  statement's `date` is 2026-10-20 under a configuration with a hosted source.
- When the operator sets `SITE_OPERATOR_STATES_NO_TRAINING`, the model
  endpoint's line carries the operator's statement (`operatorStatement`): the
  endpoint is set to send questions only to providers that do not train on
  them. It is the operator's statement, not a posture, and moves no version.

**Configuration:** the 2026-10-19 entry's, unchanged, with
`SITE_DEPLOYMENT_GUIDE_URL` and `SITE_OPERATOR_STATES_NO_TRAINING` unset.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c` (unchanged)

**Source versions:** unchanged: `socrata` `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629`,
`data-commons` `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334`,
`nyc-charter` `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61`.

**`date`:** 2026-10-20.

**Hash:** `7edd882ed18028dfc1dbd6a94bc103523f268e280846b1e72f4bb8fb65019a4d`

## 2026-10-19 — first publication

The statement is first published (#632 W2).

**Configuration:** the reference instance's configuration as its privacy page
stated it on 2026-10-19: the model service at `openrouter.ai`, Plausible
analytics loaded from `plausible.io`, notebooks in a Vercel Sandbox, GitHub
sign-in, Socrata at `socrata-mcp.civicaitools.org`, Data Commons at Google's
endpoint, and NYC Charter hosted. As variables:
`SOCRATA_MCP_URL=https://socrata-mcp.civicaitools.org`,
`NYC_CHARTER_HOSTING=sandbox`, `VERCEL_ENV` set (the site runs on Vercel),
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` set,
`EXECUTOR_DRIVER=vercel-sandbox`, `NEXT_PUBLIC_ANALYTICS_SERVICE=plausible` and
`NEXT_PUBLIC_ANALYTICS_ID` set; `MODEL_API_BASE_URL` unset or at
`openrouter.ai`, and `DATA_COMMONS_MCP_URL` unset or at Google's endpoint.
Where a variable is only "set", the statement reads its presence and not its
value (the sign-in pair, the analytics id, `VERCEL_ENV`), so the versions
below hold for any value of it.

**Base `version`:** `2489d0dda25a79b3286c380379c6d2c8202e66a77fe5b4f493f558a7ce190f9c`

| Recipient | Where | What the holder says it keeps |
|---|---|---|
| The model endpoint | `openrouter.ai` | as the operator states (correction g) |
| The hosting platform's function logs | Vercel | metadata: this site's reading of Vercel's runtime logs page (kept 1 hour to 30 days, by the operator's plan) and of this site's tested guarantee that its logs carry no question, query or answer |
| Sign-in | `github.com` | metadata, as long as the account is active (GitHub's privacy statement, read 2026-10-19) |
| Analytics | `plausible.io` | metadata (Plausible's data policy, read 2026-10-18) |
| The notebook executor | Vercel Sandbox | not stated (Vercel's Sandbox pages, read 2026-10-19) |

| Source | Its `version` | Where it runs | What its holders say they keep |
|---|---|---|---|
| `socrata` | `fe99ec852eb7bfa3c95ce0db20cf5d2c7411b79b1e61c5ddbad3c19190a61629` | `socrata-mcp.civicaitools.org` | the server's operator: as the operator states; the portal platform (Tyler Technologies): not stated (read 2026-10-19) |
| `data-commons` | `a0d757284510792921c7889ed537e75ebbc9890a1f96c71b0fe393bc46ceb334` | Google's hosted endpoint, the default address | Google: content (read 2026-10-18) |
| `nyc-charter` | `e381ddafc6d461ef1fdb913270aaac637d51801909613f6d7dc495fbcf6c7e61` | this site's sandbox | the sandbox platform (Vercel): not stated (read 2026-10-19) |

Boston OpenContext is not configured in this shape. When it is, it adds a row
whose version depends on its address and moves no base version.
