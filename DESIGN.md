# Design

How the IT Spend dashboard looks, and why. Read this before changing any page,
card, table, chart or colour.

The short version: **nothing here was chosen for this tool.** Saras decided on
16 Dec 2026 that every internal tool wears the growth dashboard's design
language, so the colours, type, radii and component rules below are quoted from
it. Where you are tempted to improve one, don't — change it there.

## Owner and where the values came from

| | |
|---|---|
| Owner | Saras Analytics |
| Design language | `sarasanalytics-com/growth-dashboard` (built by Rakesh for the GTM team and the CEO) |
| Taken from | the `site-specific-ui-design` skill's bundled copy: `assets/saras-tokens.css` and `references/growth-dashboard/*.md`, generated from that repo's `globals.css` at commit `9579c2f`, 16 Dec 2026 |
| Spelled as | `anudeepkolla16/IT-Asset-Management` (the Asset Hub, ithub.sarasanalytics.com) spells it in `tools/template.html`, so the two tools match token for token |
| Rulebook | `references/growth-dashboard/design-system.md` — it wins over any judgement here |

When the growth-dashboard repo is readable, **the repo wins** over the bundled
copy; refresh it when it moves. This file is downstream of both.

### What was replaced, 30 Dec 2026

The dashboard used to be a blue `#2a78d6` on a cool grey ground `#f3f4f7`, in
Inter, with gradient-filled KPI and action tiles, tinted status pills and emoji
icons. `#f6f7fb`, Inter and a violet accent are on the skill's "do not carry
into Saras tools" list — they are the older internal-tool look. Gradients,
glass and emoji are on the rulebook's own Never list. They are gone and must
not come back.

## Colors

Tokens only. **No hex in a component**: a hex is the same in light and dark, so
it breaks one of them. The token names in `index.html` are this dashboard's own,
kept so four hundred existing rules did not have to be rewritten; each carries a
Saras token, named in a comment beside it in the `:root` block.

| Role | Light | Dark | Saras token |
|---|---|---|---|
| Page | `#f4f4f8` | `#0c0c0f` | `--background` |
| Card | `#ffffff` | `#18181d` | `--card` |
| Rail | `#fcfcfe` | `#121216` | `--sidebar` |
| Text / muted / faint | `#191b1e` / `#535768` / `#6a6d80` | `#e8e9ef` / `#a1a2b0` / `#85879a` | `--foreground`, `--muted-foreground`, `--faint-foreground` |
| Border / input | `#e8e8ee` / `#dcdce4` | white 7.5% / white 12% | `--border`, `--input` |
| Brand indigo | `#3f3de2` | `#9494f9` | `--primary` |
| Selected tint / brand ink | `#ebebfb` / `#3532c9` | indigo 14% / `#b4b4ff` | `--accent`, `--brand-ink` |
| Chart 1–6 | `#3f3de2` `#e2622b` `#1a9bb5` `#c08400` `#d6457e` `#a35ce8` | `#8280ec` `#d9622b` `#1fa5bc` `#c98500` `#d55181` `#a86aea` | `--chart-1…6` |

- **Brand indigo is for primary actions, focus and selection only.** The rail's
  selected row, the focus ring, the primary button, series 1. Not decoration.
- **Semantic colour carries meaning only**: a fall in spend is green, a rise is
  red, a >30% jump is amber (a notice, not an error), zero is neutral.
- The chart colours passed contrast and colour-blind checks in both themes
  upstream. Use them in order and leave them alone. `--s7` / `--s8` are
  `--brand-primary-300` and `--status-magenta`, both real Saras tokens. The JS
  reads all eight out of the CSS rather than repeating them as hexes.
- **Colour follows the entity, never its rank.** A department, supplier or
  application keeps one chart colour wherever it is named: a dot beside the
  name, its slice of a composition bar, its row's bar. Six chart colours
  cannot give seven departments one each, so within a single list the hashed
  slot is the preferred one and a clash moves to the next free colour — no two
  names in one legend look alike. `entColor`, `entColors`, `shareBar`.
- **Dark mode is designed, not inverted.** It follows the operating system;
  `data-theme` on `<html>` overrides it either way. Check every change in both.

## Typography

Geist and Geist Mono, from Google Fonts. Page title 22px/28 semibold at
`-0.44px`; card title 14px/20 semibold; body 14px; table cells 13px/20 in 40px
rows; table headers and captions 12px. Figures are `tabular-nums` and
right-aligned.

## Shapes and elevation

Cards 14px, controls 8px. Cards sit **flat with a ring** (`--elev-tile`), not
with a border and not raised. Heavier shadows are for things that float.

## Layout

The structure is this tool's own — same language as the growth dashboard,
different shape, because the content is different. The rulebook's page anatomy
(§4) is followed top to bottom: top bar, filter bar, headline numbers, then the
detail as charts and then tables.

| Decision | Why |
|---|---|
| Report page: figures above, charts, then tables | The content is money by month across ~90 apps, which is the rulebook's own order. The primary question is "what did we spend and what moved it", not "find one record". |
| Left rail, flat, labelled groups, never nested | The Saras sidebar rule. 232px, the dashboard's own width. Sixteen destinations do not fit a top bar. |
| One joined metric panel, cells split by hairlines | The most recognisable thing about a growth-dashboard page, so it is matched rather than approximated. Not a row of separate bordered tiles. The donut is a chart and the two actions are buttons, so each keeps its own card beside the panel. |
| One figure size; the lead figure leads by sitting first | The rulebook's tile rule. A cell's second measure is quiet, under a hairline. |
| Every figure on one baseline | The label row reserves two lines, so a label that wraps never lifts its own figure. Measured at 1512, 1280 and 390. |
| Signature element: the **month pivot** | 90 apps × 12 months with a sticky name column and a sticky total row. It is the one view the sheet itself cannot give you. |

## Tables

A quiet ledger. The header is 12px in the faint colour **on the table's own
surface** with one hairline under it — no fill, no uppercase. Rows are separated
by hairlines only: no zebra stripes. The sort arrow shows on the sorted column,
and on hover or focus on the others — never an arrow on every column. Figures
right-aligned in tabular digits. The total row is semibold over a stronger
hairline, **with no fill**. Wide tables scroll inside their card; the page never
scrolls sideways.

## Don'ts

Straight from the rulebook's "Never" list, all of which this dashboard now obeys:

- No gradients, glow, glassmorphism or abstract "data" art.
- No coloured bar on the edge of a row, card or tile.
- No uppercase or banded table headers, no zebra stripes, no sort arrow on
  every column.
- No hex colours in components.
- No `alert()`, `confirm()` or `prompt()`.
- No emoji as an icon: the rail and the action tiles use inline stroke SVG.

## Floor

Light and dark both work. The page does not scroll sideways at 390, 1024, 1280
or 1512. Focus is visible (2px `--primary`, keyboard only). Status is never
colour alone — the dot always sits beside its word.
