# The answer routes and their cited values

Three routes run the question loop and return an answer: the streaming route, the JSON route and the Sandbox route.
This page describes what each returns as the answer and the list of cited values beside it (civic-ai-tools-website#837).
How a record states the same list is in [`records-publish.md`](records-publish.md).

## The three routes

| Route | Shape | Where the answer is |
|---|---|---|
| `POST /api/compare-stream` | Server-sent events | The `complete` event whose `panel` is `withMcp`: `data.content` is the answer text. |
| `POST /api/compare` | One JSON body | `withMcp.content` is the answer text. |
| `POST /api/query-notebook` | Server-sent events | The `phase_a_answer` event: `content` is the answer text. The same text is `answer` in the `publish_inputs` event. |

Each route reads the instance setting `SITE_CITED_VALUES` once per request ([`docs/deploy.md`](../deploy.md)). With it
off, unset, or set to anything but `on`, no route offers the citing step and no response carries `cited_values`: every
byte a client receives is what it was before the setting existed.

## `cited_values`

With the setting on, the answer may carry `cited_values` beside the answer text, as a sibling of `content`:

- the streaming route: `data.cited_values` in the `withMcp` panel's `complete` event, after `flows`;
- the JSON route: `withMcp.cited_values`, after `flows`;
- the Sandbox route: `cited_values` in the `phase_a_answer` event, after `content`.

The key is present only when the answer cites at least one value. An answer that cites nothing has no `cited_values`
key: never an empty list.

The answer text reads as a normal answer. The site wrote each cited value into it where the AI placed a reference, so
the text holds the values themselves and no reference marks.

### The citing call's outcome

With the setting on, a run's citing call (`cite_values`, the site's own step) states how it ended in `citeOutcome`:
`accepted` (every location the AI named was read), `partly-accepted` (some were) or `refused` (none were). It is on
the call's entry in `tools_called` on the two comparison routes, and on the call's `phase_a_tool_call` event on the
Sandbox route. No other call carries the key, so with the setting off no event or body has it. It states no counts: a
page that says how many locations the AI named counts them from the call's own arguments.

### An entry

`cited_values` is a list of entries, each an object with exactly these keys, in this order:

| Key | Type | What it states |
|---|---|---|
| `n` | integer | The value's number, from 1, in the order the values first appear in the answer text. |
| `value` | text, number or boolean | The cell's value as the data source returned it. A number the source wrote with more precision than a double holds is text, with the source's digits. |
| `shown` | text | The text the site wrote into the answer for this value (thousands separators, except in a column named as an identifier, such as a ZIP code or a year). |
| `call` | integer | The position, from 1, of the call that returned the value, among the run's calls (`tools_called` on the comparison routes; `queries[]` in a record). |
| `row` | integer | The row's position, from 1, in the whole result that call returned. |
| `column` | text | The column's name, as the result spells it. |
| `places` | list of `[start, end]` | Where `shown` stands in the answer text. |

The same cell named twice is one entry with one number and two places.

### Places are UTF-8 byte offsets

Each place is `[start, end]`: `start` is the UTF-8 byte offset into the answer text of the first byte of `shown`, and
`end` is the offset just past its last byte. The bytes of the answer text from `start` to `end` are exactly the UTF-8
bytes of `shown`. Places are in order within an entry, and no two places in the list overlap.

The offsets count bytes, not characters. In the answer `Ñandú count: 1,694,251`, `Ñ` and `ú` are each two bytes in
UTF-8, so `shown` `1,694,251` stands at `[15, 24]`, while a JavaScript string index would put it at 13. A client
reading places encodes the answer text as UTF-8 first (`Buffer.from(text, 'utf8')`, `TextEncoder`), and slices bytes.

### Where else the list is

- In the run's trace, on the root span, as `analysis.cited_values`: JSON text of the same list. The streaming and
  Sandbox routes write a trace (the `trace` and `publish_inputs` events); their `cited_values` equals that attribute.
  The JSON route writes no trace.
- In a published record, as `extensions["org.civicaitools.cited-values"]`, `{ "values": [...] }`, written by the
  packager from the root span and checked against the record's `output` before signing (see
  [`records-publish.md`](records-publish.md)).

## What a citation states, and what it does not

A cited value states one thing: this value is the value the named call returned, at the named row and column, when the
run was made. It does not state that the sentence around it describes that value correctly, that the request was the
right one for the question, or that the source's data is right. A reader checks the first of those by opening the
citation, which shows the call, the row's position and the column.

A number in the answer that has no entry was typed by the AI. It is shown as written, and nothing marks it as wrong.

The record keeps the cell's value, not the row it came from. Asking the data source again asks it now, and its rows or
their order may have changed.

## A record whose answer is stored as a BlobRef

A record's `output` can be a BlobRef: a reference to text stored outside the signed package, by its URL, size and
SHA-256 ([`records-publish.md`](records-publish.md), "Blob references"). The packager does not check a list's places
against such an output, because its bytes are not in the request. This stays as it is.

The record page checks them instead. It fetches the output once and checks those bytes against the reference; only
text that verifies is shown. It then checks each place of each entry against that text, encoded as UTF-8. An entry
whose places all hold its `shown` text is marked in the answer. An entry with a place that does not hold `shown`, or
that falls outside the text, is not marked anywhere; it is still listed under the answer, and the page says how many
values it did not mark. An output the page cannot fetch, or whose bytes do not verify, is not shown, and neither are
its cited values.

The record page draws the marks and the list from the record's own bytes, whatever the setting reads when the page is
served.
