# Design

How the convention card is put together, who uses it, and where each
responsibility lives. Decisions and open questions are tracked in
[DECISIONS.md](DECISIONS.md); the move from the old homes is in
[MIGRATION.md](MIGRATION.md).

## Why a repo of its own

The card began as a lobby tab in Bridge Classroom. It has since become a
general tool, and a cross-repo dependency:

- **The converters are general-purpose.** BBO, BridgeWinners, Bridgodex, BBA `.bbsa` and the
  ACBL PDFs are formats every bridge player meets, whether or not they use Bridge
  Classroom.
- **The card format already exists twice.** rusty-bidding-bot's `bridge-card`
  crate reads and writes "the nested JSON used by the Bridge-Classroom card
  editor", from its own field list (`conventions/card/fields.toml`). Bridge
  Classroom's `conventionCatalog.js` is a second, separate list. Bridge
  Classroom doesn't even agree with itself: its seed card and its editor catalog
  use different paths for some fields (RKCB is `slam.blackwood.*` in one and
  `other_conventions.blackwood.*` in the other). The crate picked one of each and
  carries the other as an alias.
- **The skill taxonomy exists three times**: in Bridge Classroom
  (`bakerBridgeTaxonomy.js`, `public/data/skillPaths.json`), in the bot
  (`conventions/card/skills.toml`, "a copy: change it there first"), and in
  lesson-studio's validation, whose Contract 4 already proposes a single
  versioned `taxonomy.json`.

One home, one definition, and each consumer depends on it.

**Since 2026-11-15 that home is two repos.** The definitions themselves (the
conventions, the names of card settings, the levels, the alert rules and the
card migrations) are in [bridge-common-conventions](https://github.com/bridge-craftwork/bridge-common-conventions), with the bidding
rules that read them. This repo keeps the card tools: the library, the editor,
the crate and the format maps. It reads the definitions from a copy of that
repo's published snapshot, `spec/pack.json`.

## Who uses it

| Consumer | What it needs |
|---|---|
| **People** | The editor at `bridge-craftwork.com/card/`, with no account needed; import from BBO, BridgeWinners (Swan), Bridgodex, `.bbsa` and PDF; export to BBO, Swan, Bridgodex and `.bbsa`, plus the ACBL PDFs: flat by default, so they look as designed in every viewer, or fillable when asked (it keeps its font in Acrobat and Chrome, not in Preview or Safari; Rick, 2026-11-21). Exports are of the saved card, so they wait while there are unsaved edits. **Print**, **Preview PDF** and **Export PDF** ask the same questions (which ACBL card, the second page for printing on both sides, flat or fillable; the answers are remembered in the browser), and Print and Preview show the card on screen, unsaved edits included; the card list's Print, Download and Preview icons ask them too (Rick, 2026-11-21). Share's link to the card's PDF (Bridge Classroom) asks which ACBL card and the second page; it is always flat (Rick, 2026-11-22). **Export…** saves the card for another app: this editor's own file, BBO, Bridgodex, BridgeWinners (Swan) or `.bbsa`. BBO has no card files of its own, so moving a card to and from BBO is the extension's job; Export…'s BBO entry saves the same file format the extension's export writes and its import reads, as `<name>.BBO.json`. The editor's toolbar has two groups, the cards (New, Duplicate, Make primary, Rename, Delete) and printing and files (with Share), and a banner across the card says whether it is being viewed or edited, with the switch between them. |
| **Bridge Classroom** | The editor embedded as a lobby tab; saved cards per user; the "My proficiency" overlay; later, "practice our card". |
| **rusty-bidding-bot** | The Rust card model: read a card, resolve aliases and defaults, and switch rule modules on from its agreements. `.bbsa` import and export. |
| **lesson-studio** | The skill vocabulary, to validate lesson front matter. |
| **Lesson collections** (Baker-Bridge, Practice-Bidding-Scenarios, …) | The skill vocabulary, to tag boards with skills in their manifests. |
| **Better BBO Convention Card** (browser extension) | A card to and from BBO's XML (`importBboJson`, `exportBboCard`) and the PDF renderer. Its own files are this library's card JSON: BBO has no card files of its own (Rick Wilson, 2026-10-05). |

## The four parts

### 1. The spec (`spec/`): data, not code

Language-neutral files that every other part reads. Two kinds:

**`spec/pack.json`** is a copy of the published snapshot of
[bridge-common-conventions](https://github.com/bridge-craftwork/bridge-common-conventions),
without its rule files. Nothing in it is edited here: a change is made in
that repo, and `scripts/sync_pack.mjs` copies the new snapshot in. It holds:

- **Conventions**, by ID (`bidding_conventions/stayman`): name, level, the
  names people write it as, a summary and sources, the treatments it has and
  the context it applies in.
- **Settings**: everything a card holds that is not a convention (a range, a
  style, a lead). Each has a kind (`bool | int | enum | text`), a label,
  options or bounds and a default.
- **Functions**, **contexts**, **levels** and **alerts**.
- **Migrations**: how a card saved in an older schema version is read in the
  current one, applied once on read by the JS library and the crate.
  Permanent: they are how old cards, files and PDFs keep loading.

A saved card is schema 3: `conventions`, keyed by ID, and `settings`. Inside
the JS library the working form is still schema 2, where every setting and
treatment has a dotted path (`notrump.one_nt.range_min`) and a convention is a
group with a `play` switch (`notrump.jacoby_transfers.play`, ADR-0002).
`js/pack.js` builds that field list from the snapshot (`schema2Fields`) and
`js/schema3.js` converts a card on the way in and out. Where the sections
below say "field" and "`fields.toml`", read the field list built from the
snapshot: `fields.toml` itself is gone, except as a frozen test fixture
(`crates/bridge-card/tests/fixtures/schema2/fields.toml`).

**`spec/formats/`** is this repo's own:

- **Format maps**: how each outside format lands on the fields, read both
  ways (import and export). The first was the bot's `bbsa-map.toml`; BBO's
  ACBL card (`bbo-map.toml`) and Bridgodex's (`bridgodex-map.toml`) followed
  on 2026-10-05, and BridgeWinners' Swan JSON (`swan-map.toml`) on
  2026-11-21: the ACBL Classic card box for box, so its map follows the
  Classic PDF's, and it lists every box of the format, so an export writes a
  whole file, as BridgeWinners' import is used to. The ACBL PDF field maps are tables inside JavaScript today
  and move next, for [card templates of your own](#card-templates-of-your-own).
  Each map's JSON twin is generated by `scripts/build_spec.py`, which CI
  runs on every push to `main` that changes a map, committing the result.
  Never edited by hand.

The pack's conventions are the **standard list**. Conventions outside it are
named under their author's own namespace and carried in the card's
`other_agreements` list: see
[ADR-0001](adr/0001-standard-and-namespaced-conventions.md). See also
[The skill taxonomy](#the-skill-taxonomy).

**The interchange format is Bridge Classroom's existing nested `card_data`
JSON.** Cards already saved in Bridge Classroom must keep loading. A card
records its `schema_version`; a rename moves saved cards by schema version
(ADR-0002): reading a card older than the current version applies the
pack's migrations once (`js/migrate.js`, the crate's `migrate.rs`), and the
card is written back in the current version. Fields a
reader does not know are kept and written back untouched, as the Rust crate
already does.

#### Conventions written as text

Much of what players type into a card's text boxes names a convention or
treatment the card has no checkbox for. Rick's partnership cards (2026-09-30)
name Exclusion Blackwood, Minorwood, Spiral, Sandwich NT, SOS redouble, Kokish,
Mini-Roman, Suction, Ingberman and more, all in notes. Those are agreements that
differ between partners, that a bot needs, and that a lesson teaches, so the
spec treats them as agreements, named by their convention IDs
([ADR-0001](adr/0001-standard-and-namespaced-conventions.md)):

1. **A convention carries names**: the ways people write it ("Exclusion
   Blackwood", "Exclusion RKC"). Standard conventions get them in `spec/`; a
   namespaced convention's come from its `convention.toml`.
2. **The library and the crate recognise names in text.** "Exclusion
   Blackwood, 5NT Pick-a-slam" yields two conventions. The typed text is never
   rewritten.
3. **A specific name is ticked on import; a generic one waits for a
   person** (Rick Wilson, 2026-10-26, replacing "a person confirms every
   match"). A name that is an ordinary word or could mean another convention
   ("weak 2", "balancing", "Jacoby", "Drury") is marked in the convention's
   file (`confirm`, `confirm_names`); text naming a convention only that way
   is a suggestion the editor offers ("This mentions…: add it?"). Any other
   name ("Kokish relay", "Minorwood") is specific enough that import ticks it
   on another tool's card and reports what it ticked. Either way the
   convention's fixed field is set if it has one, else an `other_agreements`
   entry is added with its ID and the text (ADR-0001 D5), and the typed text
   stays. A bot reads fields and `other_agreements` IDs, never raw matches.
   On Rick's Bridgodex cards every specific match was right and every wrong
   one generic ("our weak 2", "balancing position", "Direct cuebids").
4. **Text that matches nothing is the vocabulary's to-do list.** Unmatched
   phrases from real cards and imports show which conventions to add next.

*Built: steps 1–3 in the library and the editor* (Rick Wilson, 2026-10-20).
`findConventions(text)` (`js/recogniseConventions.js`) finds the spec's
names, longest first and as whole words; `suggestConventions(card_data)`
lists, once per convention, those the card's text fields name but the card
doesn't play (as `Card::names_convention` reads it, or a choice field
holding it, as Suction does the defence to 1NT), each with where it was
found and what adding it sets: its base yes/no field, else an
`other_agreements` entry (`{ id, text, section, from }`). The editor shows
them in a collapsed panel above the card ("Your notes name 20 conventions
the card doesn't play yet"), with Add, Not this, and Add all. **A "Not
this" is remembered on the card** (`metadata.dismissed_conventions`, the
IDs) and not offered again, and **Ask again** offers them all once more:
the vocabulary grows, and an answer can deserve a second look (Rick
Wilson, 2026-10-20). On four of Rick's Bridgodex cards it suggests 18–20
conventions each; the wrong guesses come from generic names ("balancing
position", "Direct cuebids", "weak 2"), which is why a person confirms.
From those notes the vocabulary gained "UvsU" (Unusual vs Unusual),
"Leap Mich" (Leaping Michaels) and the mixed raise (advancer's jump cuebid,
`overcalls.responses.jump_cuebid_mixed`). Not yet: importers applying
matches with a report; the crate's side; suggesting an enum value, not only
a yes/no box ("Schuler Shift" is a value of the 2/1 rebid style in PR #60);
and Miller super-accepts and Baze, which need specifying first.

The same names resolve enum values that importers write as prose ("Strong -
Suction" for the defence to 1NT).

A card never states which skill a convention belongs to; the spec does. Some
saved cards carry `<path>.skill_path` values; they are kept and written back
like any unknown field, but nothing new writes them.

#### Text on the card, and playing a card with a bot

*Rick Wilson, 2026-10-26.* A card holds both **bidding** agreements and
**cardplay** ones (carding, leads). They go to different bots:
rusty-bidding-bot bids, and reads the bidding fields; BEN plays the cards
and, for now, can't be given a card's settings at all, nor does it signal.
So for "play my card", carding and leads are recorded and printed but no bot
uses them yet, and Rusty's `rbb card coverage` already keeps them out of its
count. On two of Rick's Bridgodex cards, after the suggestions above, Rusty
reads 45% and 41% of the bidding settings; what it ignores is its work list
(the weak notrump, inverted minors, Modified Jacoby 2NT first).

*2026-10-28.* The editor shows this as a **bot report**, a view of its own
modelled on Rusty's status page: the bot's version, the share it reads, and
one tile per convention the card plays (plays it, some settings, not read,
named only), by level band, with a filter for what needs work and a link to
the convention on the status page. The host supplies the bot
(`overlays.bot`: `info()` and `coverage(card_data)`, Rusty's WASM call in
Bridge Classroom); the standalone editor has none and shows no report. The
grouping is the library's (`botReport.js`). The "Practice deals" overlay
(formerly "Solo practice coverage") is another thing: whether a lesson
collection has deals for a convention, not whether a bot plays it.

The same day it became the **Solo practice** report, since there are three
ways to practise a card alone: Baker Bridge lessons, PBS scenarios (deal
collections, which tag their deals with skill IDs: Baker Bridge's PBNs,
PBS's `btn/-scenario-skills.txt` carried into its manifest as
`scenarios[name].skills`) and the bot. Each tile carries a mark per
collection and the bot's status; filters pick out conventions with no
deals, those the bot doesn't play, and those with no way to practise at
all. The host supplies the collections (`overlays.practice`, each with
`load() → { skills: { skillId: [{ name, href? }] } }`) beside the bot; the
merging is the library's (`practiceReport.js`).

A bot reads boxes, never prose, so the editor can sort a card's text by
whether a tool can see what it says (`textMapping(card)`,
`js/textMapping.js`; the editor's **Text mapping** view, off unless ticked):

| Status | The text | Example |
|---|---|---|
| mapped | names only conventions the card ticks | "Spiral" with Spiral ticked |
| explained | spells out a convention the card sets, the same way | "♦ or majors" for Suction's 2♣ |
| differs | spells it out differently: the card's own agreement, which a tool reading the convention misses | "Penalty" for Suction's double |
| pending | names a convention not ticked (the suggestions) | "Kokish relay" |
| not mapped | holds an agreement no box holds | "Redouble: denies fit" |
| cardplay | carding and leads that name no convention (one that does, "Trump suit preference", is mapped or pending) | "Low from a doubleton" |

Two field attributes say how a text field relates to the
boxes: **`explains`** names the field whose agreement it spells out (each bid
of a defence to 1NT, by the defence chosen), so the bid-by-bid lines need
nothing more once the convention is known, unless they differ; and
**`implies`** says which box a convention named in it means ("Puppet" as the
1NT 3♣ response is Puppet Stayman over 1NT, not over 2NT). A third, on
choice fields, **`plays`**, says which option plays a convention (2♥ meaning
"weak" plays Weak Twos), so text naming Weak Twos on a card whose 2♥ is
weak needs nothing more; the crate's `names_convention` reads it too. That
is how the card plays, not a separate agreement: McCabe, after the opponents
double our weak two, is its own convention and box. Import ticks
implied boxes on another tool's card (`applyImplied`, reported as it goes),
not on the editor's own; the suggestions use them too. "Differs" compares
with a convention's standard bids where the library knows them
(`ntDefenses.js`, matched by exact name only), loosely ("both", "+", "and"
and "black suits" are spelling).

A few text boxes hold a bid, not prose, and **`bid`** marks them: the level
an agreement applies through, as a 1NT range bounds an opening. Negative
doubles through 4♥ are negative over overcalls up to 4♥; a double of 4♠ or
higher is not (likewise responsive and support doubles, and the takeout
double of a preempt). "4h", "4H" and "4 ♥" read as 4♥, so cards compare by
the bid; a box holding a bid is not listed as text, and words in one
("game") are "not mapped", for a person to put as a bid.

Not yet: the same text shows twice where the Bridgodex import also gathers
it into a section's notes; marks beside each text box in the card itself,
not only in the list; and a box (or `implies`) for what the remaining text
holds (1NT–3♦ both minors, splinters over 1NT, preempt styles).

#### Describing a convention: summary and sources

Each standard convention's definition (in bridge-common-conventions, and so
in the snapshot) carries, beside its ID, name, level and names:

- **`summary`**: what the convention is, in a few lines of plain text in our own
  words. It is sized for a chat line: Practice-Bidding-Scenarios already puts a
  summary like this in each scenario's `@chat` block, and it goes into BBO chat
  when a player picks that scenario. Suits are written as ♣♦♥♠; a tool that
  writes BBO chat converts them (`!C`).
- **`see`**: where to read more, and what informed our treatment. Each entry is
  a citation only (title, author, site or book, chapter or URL): never another
  source's text, summaries or level numbers.

```toml
# conventions/competitive_bidding/dont/convention.toml, in bridge-common-conventions
id = "competitive_bidding/dont"
name = "DONT"
source = "taxonomy"
level = 5
summary = """
Over their strong 1NT: X shows one long suit (partner relays 2♣); 2♣ and 2♦
show that suit and a higher one; 2♥ both majors; 2♠ six or more spades.
"""
see = [
  { title = "DONT", site = "Bridge Bum", url = "https://www.bridgebum.com/dont.php" },
  { title = "NT Bidding: DONT and Meckwell", by = "Robert S. Todd",
    site = "Advancing in Bridge", url = "https://www.advinbridge.com/this-week-in-bridge/541" },
  { title = "25 Bridge Conventions You Should Know", kind = "book", chapter = 18 },
]
```

Every tool reads the same entry: the editor shows it beside the convention
("learn more"), lessons and scenarios can quote it, and the bot links to it.
Each tool keeps its own record of how it *applies* a convention:
rusty-bidding-bot's `.notes.md` files already end with a Sources section saying
which source shaped which rule and where the module differs (its
`docs/CONTRACT.md`, Part 2). A scenario's `@chat` text stays specific to the
scenario ("15-17 notrump opening and DONT action"); it can name its convention
ID to pick up the shared summary and links.

### 2. The JavaScript library (repo root + `js/`)

Reads and writes cards against the spec, and holds the converters: BBO
(both ways, `js/bbo.js`, for the Better BBO extension), Bridgodex (both ways,
`js/bridgodex.js`), BridgeWinners' Swan JSON (both ways, `js/swan.js`; the
two share their map reader, `js/boxMap.js`), `.bbsa`, the ACBL fillable-PDF export (`acblClassicFillPdf.js`),
the drawn PDF (`acblCardPdf.js`), and PDF re-import (the source card is
embedded in the PDF's Info dictionary). No framework and no network: it runs
in a page, a browser extension or Node.

- **The spec** (`js/spec.js`, read from `spec/pack.json` and the format
  maps' JSON): `FIELDS`, `field(path)` (aliases resolved; it also takes a
  pack address or a convention ID), `BBSA_MAP`, `BBSA_LAYOUT`, `CONVENTIONS`. A test checks
  every card path the converters and the PDF maps name against it.
- **Assets from the caller.** The PDF export needs the ACBL template PDFs and
  the Barlow Condensed font (`assets/`). The library never fetches them: the
  caller says how to get them, once, with `setAssetLoader({ template, font,
  boldFont })` (a page fetches them from wherever it serves them; Node reads
  them from disk). `boldFont`, Barlow Condensed SemiBold, is optional: it sets
  the card's names and general approach in semibold, a size up where the line
  has room, embedded as a subset (about 8KB) even on a fillable card (Rick,
  2026-11-25). Without it those lines are regular.
- **Green entries.** The export prints what the card says (every text box)
  in green, `#2e7d32`, as BBO's card shows it, so a partnership's entries
  stand out from the black and red form (#140). The colour is in each box's
  default appearance, so a fillable card types in it too; ticks stay as the
  template draws them. `ink: 'black'` (`INKS`) prints them black; the
  editor's PDF dialog asks, green unless unticked, and remembers.
- **One reader for every format** (`importCard`, `js/importCard.js`): the
  editor's own JSON, BBO, Bridgodex, Swan, `.bbsa`, our PDFs and the URL hand-off,
  told apart by their content. The editor's Import and the standalone page's
  `window.card` both read through it.
- **Hand edits in our PDFs** (`js/acblPdfImport.js`): the export records
  what it wrote into each box beside the card it embeds, and an import
  compares the boxes with that record. Each changed box is mapped back to its
  field through the fill map: ticks settle a yes/no or a choice, numbers are
  parsed, and text keeps the card's own words (suit symbols the PDF's font
  cannot show) while taking the words typed by hand. A box it cannot place
  is reported, not guessed. A filled-in ACBL Classic or New card with no card
  inside is read from its boxes alone.
- **A card check** (`checkCard`, `js/checkCard.js`): which paths came in
  through an alias, which the spec doesn't know, which values it rejects, and
  which choice groups have two alternatives on, as the crate's `LoadReport`
  reports them, plus the same in sentences. It changes nothing.
- **Single modules can be imported** (`…/js/acblClassicFillPdf.js`), so a page
  can load the PDF code, with pdf-lib and its fonts, only when the user
  exports, as Bridge Classroom does. They share one asset loader with the
  index.

**`.bbsa` in JavaScript, in parallel with the Rust crate.** The crate already
reads and writes BBA's `.bbsa` files; the library gets its own converter,
reading the same map (`spec/formats/bbsa-map.toml`), so the editor can import
and export them with no WASM. The two are kept in step by golden files: for
each test card (the 18 Practice-Bidding-Scenarios cards), the crate writes the
card JSON it reads and the `.bbsa` it writes back, and the JS tests must
produce the same. A change in either that the other lacks fails a test.
Browsers read no TOML, so CI generates `spec/formats/bbsa-map.json` (and the
other maps' JSON), and the library reads those.

The library's `package.json` sits at the **repository root**, because npm can
install a GitHub dependency only from a repo's root. The editor in `web/` is a
separate app with its own `package.json`.

### 3. The editor (`web/`)

The Vue 3 editor Bridge Classroom had: a section tree, a detail panel,
purpose-built panels (carding, leads, defense to notrump, …), skill-level
filters and overlays (`web/src/editor/`). It is used two ways:

- **As a component** that Bridge Classroom embeds
  (`@bridge-craftwork/convention-card/web/src/editor/ConventionCardEditor.vue`,
  compiled by the host's own Vite; Vue is a peer dependency), handing it two
  adapters.
- **As a standalone app** (`web/`; `npm run dev`, `npm run build`), deployed
  at `bridge-craftwork.com/card/`.

It never talks to a server itself. Everything outside the card goes through
the adapters, whose full shape is in `web/src/editor/useCardEditor.js`:

```js
// storage: where cards live, and who may edit them
{ user /* ref */, loadDefault(), load(id), listLinks(), save(card, cardData),
  overwrite(id, …), create(…), remove(id), canEdit(card, user),
  setPrimary(id) /* optional */, unlink(id) /* optional */ }

// overlays (optional): extra information beside each convention
{ covered(skillPath), mastery(user) }   // e.g. Bridge Classroom's practice deals and lesson mastery
```

One editor state is kept per storage adapter, so a host that unmounts and
remounts the editor (a lobby tab) finds the card it left.

**A home page before the editor** (`CardCatalog.vue`, Rick Wilson
2026-10-03): what the editor does (the cards it prints, import and export,
the BBO extension; where cards are kept: in the browser for the standalone
app, in the player's account, with their name and initials, inside Bridge
Classroom; and that Bridge Classroom is adding cards shared between
partners), and a
table of the person's cards: name, names on the card, system, the card's
level, how many conventions it plays by band, and up to three settings where
the cards differ (1NT range, 2/1, signals, keycard). Choosing a card opens
the editor, with a way back. The host does the routing: the standalone app
at `#/card/<id>`, Bridge Classroom at `/convention-card?card=<id>`. The overlay
controls appear only when the host gives overlays.

**The standalone app** keeps cards in the browser's IndexedDB with no
account (`web/src/browserStorage.js`); the starter card (Bridge Classroom's
"2/1 Intermediate") is read-only, and Duplicate makes an editable copy. It
imports BBO, BridgeWinners (Swan), Bridgodex, `.bbsa` and its own PDFs, and
exports PDFs, its JSON, BBO, Swan, Bridgodex and `.bbsa`. **Save to Bridge Classroom** opens Bridge Classroom with the card
compressed into the URL's fragment (`js/handoff.js`; DECISIONS, 20), where it
is saved under Bridge Classroom's own session. The same hand-off works the
other way in: another tool opens `…/card/#import=v1.<data>`, and the card is
added to the browser's cards and opened. That is how the Better BBO
Convention Card extension will open a BBO card here (MIGRATION.md, Phase 5).


#### Every field has a place

The sections grew from the ACBL card, but a card holds more than that card has
room for, so nothing depends on a section having a row for a field.
`web/src/editor/cardFields.js` gives each field of the spec a section. A field
that no row or panel of that section shows is listed under "More fields" by a
generic row (`FieldRow.vue`, by the field's kind), and `other_agreements` are
listed under Other conventions. They are grouped by the convention each
belongs to (its `skill`): the convention's switch heads the group, and its
other settings show while it is played or when they hold something; the rest
follow under "Other settings". A setting the pack marks `hidden` (an
engine's, such as `general.style`) is not offered. A new spec field therefore shows up without any
editor change. `widgetFields.json` lists what the panels read; a test renders
them and fails when it goes stale (`UPDATE_WIDGET_FIELDS=1` rewrites it).

The search box works from the same list: every word of the query in a field's
label, its convention's names, its path, description or options, its section's
name, or the value the card holds. It ignores the level filter, reads `2h` as
`2♥`, and its results can be edited where they stand.

### 4. The Rust crate (`crates/bridge-card`)

rusty-bidding-bot's crate, moved here with its history: the field registry,
`Card` (load, resolve aliases and defaults, write back), JSON Schema generation,
and `.bbsa` import/export. A caller chooses the vocabulary, and the crate
refuses a card from a different one. The standard vocabulary is the pack snapshot in
`spec/pack.json`: `bridge_card::standard` carries its text as of the tag a
program depends on (`Vocabulary::from_snapshot`, `Skills::from_snapshot`),
and a program handed a newer snapshot loads that the same way. Namespaced
conventions cover anything a rule author adds
([ADR-0001](adr/0001-standard-and-namespaced-conventions.md)). A card's
`other_agreements` are typed (`OtherAgreement`), and `Card::names_convention`
says whether a card plays a convention, by a fixed field or an
`other_agreements` entry.

## Alerts

Which calls are alerted or announced is in the pack, its **`alerts.toml`**
(the snapshot's `alerts`; Rick Wilson, 2026-10-03), not in the editor. Alerting belongs to calls, not
to conventions: Jacoby 2NT's 2NT is alerted, while opener's natural rebids
are not; Garbage Stayman needs no alert at all, since its 2♣ is Stayman and
the pass of the reply is natural. So each entry names a call, the auction it
follows and who makes it, and the card field it belongs to.

- **One rule, and the regulators that differ.** `rule` is what most of the
  regulators covered do (`alert`, `announce`, `delayed` or `none`); a
  regulator that does otherwise gets its own key, and only then. The first
  three are the ACBL, the EBU and the WBF, each cited by its document; more
  can be added without a format change.
- **The editor shows it for a chosen regulator,** ACBL by default (the
  cards it prints are the ACBL's): a row's badge is its strongest rule
  ("Alert", "Delayed alert", "Announce"), and the tooltip lists each call.
- **A guide, not a ruling.** The entries are our reading of each
  regulator's document, in our own words. Where a document leaves a call
  unclear, the entry says so in its note.
- **Agreements, not meanings.** An alert entry says what a regulator asks
  for when a partnership plays a convention; what the call means is still
  the business of whoever reads the card (CLAUDE.md).

## Accounts and storage: local first

**The standalone editor needs no account.** Cards live in the browser
(IndexedDB) and in files the user imports and exports. Nothing is lost if the
browser is cleared, as long as the user exported, and the editor says so plainly.

**Bridge Classroom keeps what it has**: the `convention_cards` table and API,
linking cards to users, and the proficiency overlay. Embedded in Bridge
Classroom, the editor's storage adapter is the Bridge Classroom API.

**"Save to Bridge Classroom" from the standalone editor is a hand-off, not an
API call.** Bridge Classroom's durable session is a cookie on
`api.bridge-classroom.com`. From a page on `bridge-craftwork.com`, sending that
cookie is a third-party cookie, which Safari blocks outright and other browsers
are phasing out. So the standalone editor sends the card *to* Bridge Classroom
(by opening it with the card attached), and Bridge Classroom saves it under its
own signed-in session. The exact mechanism is open (DECISIONS.md).

## The skill taxonomy

The taxonomy splits in two:

- **The skill vocabulary** (which skills exist: path, display name, level
  `basic | intermediate | advanced | expert`) lives in the convention pack
  (bridge-common-conventions; here as `spec/pack.json`). Card
  fields name skills; lesson-studio validates against it; collections tag
  boards with it; the bot's `.bid` modules name it.
- **Which lessons teach each skill** lives **with each lesson collection**, in
  its collection manifest. Baker-Bridge's `pbn` and `dealCount` per skill, which
  sit in Bridge Classroom's `bakerBridgeTaxonomy.js` today, belong to
  Baker-Bridge.

That split is what makes **"practice our card"** possible without Bridge
Classroom knowing the inside of any collection:

```
card → the fields it switches on → their skills → each collection's manifest
     → boards tagged with those skills → a practice set
```

## Difficulty levels

One scale, **1 to 10**, for everything: skills and conventions, bidding and
cardplay. A level says how hard a thing is to learn, which is the same as when
a partnership might put it on its card. Named bands (for the editor's filter,
lesson front matter) are ranges of the number, derived, never stored. The bands
are the pack's `levels.toml` (the snapshot's `levels`); the editor's filter
takes each row's level from its field, or else from its convention.

**A convention's level is the lowest level at which it is taught.** Its
extensions are taught later, and they carry their own, higher levels while
staying part of the same convention:

- **Stayman** is taught early: the invitational and game-forcing sequences,
  often with Garbage Stayman. Responder's three of the other major, agreeing
  opener's suit with slam interest, comes later.
- **Keycard**: the basic responses come early; responding with a void, later.
- **After interference**: when advancer doubles a Jacoby transfer, completing
  it shows three-card support or a stopper in the doubled suit, so responder
  can invite with 2NT. That is more Jacoby, not a new convention.

The model: every field names the **convention** it belongs to, by its ID
(ADR-0001: `bidding_conventions/stayman`, which is also its skill path), and
has its own **level**. The convention's level is its base
field's, the lowest. The editor shows an extension as part of its convention
("Stayman › slam tries"); a card's difficulty counts it as more of an agreement
it already has, not as one more convention. Grouping is an attribute, not the
path: saved cards fix the paths, and they already split one convention across
sections (`other_conventions.blackwood.*` and `slam.blackwood.*`).

Evidence for the values (2026-09-30): Bridge Classroom's editor levels (67
conventions) and skill levels (50 skills); Advancing in Bridge's lesson levels
(1–10, about 490 lessons; lessons before about #338 use an earlier, compressed
scale); Bridge Master's hand levels (1–5, declarer play); the conventions BBA's
`.bbsa` files switch; and the three-section ordering ("learn these first",
"more complicated", "sophisticated stuff") of *25 Bridge Conventions You Should
Know* and *25 More Bridge Conventions You Should Know*, which on Advancing in
Bridge's scale cover roughly 3–6 and 5–9. Each value is our own judgment, informed by these; the
spec does not reproduce another source's list.

## A card wizard for newer players

*Planned, after the migration.* The editor filters by convention, which suits
players who know what they play. A newer player needs something simpler: about
twenty questions on the most common agreements (notrump range, discards,
Stayman, transfers, Puppet, …), from which the wizard writes an ordinary card
that they then adjust in the regular editor.

Most of it comes from the spec:

- **Help text**: each question shows the convention's `summary` and its level
  band, so a newer player sees what is basic and what can wait.
- **Question types**: a choice group is one radio question (standard or
  upside-down count); a yes/no field a checkbox; a range a few presets (1NT
  15–17, 14–16, 12–14).
- **Follow-ups**: extensions share their convention's ID with a higher level,
  so "Texas too?" appears only after "Transfers?", and "Smolen?" after
  "Stayman?".
- **Defaults**: the settings' defaults fill whatever is not asked.

What it adds is a short curated list, `spec/wizard.toml`: the questions in
order, each naming its field paths, with optional preset answers, checked by a
test that every path exists. Level alone cannot choose them: the notrump range
and discards are settings, not conventions, and Puppet is common in places
despite its level. The wizard can start from a template card ("Standard 2/1",
"SAYC") and ask only what differs, and show the card's difficulty once that
exists. One partner can run it and then share the card (below).

## Card templates of your own

*Planned, not in the current version* (Rick Wilson, 2026-10-02). The editor
fills two PDFs, the ACBL Classic and New cards, from fill maps built into
the library. Other cards exist: clubs' own layouts, a third fillable ACBL
layout (279 named fields, `CNegativeD`, `TNegativeD`, found on real cards),
and national federations' cards. The editor will let a person **upload a
card PDF with a mapping file**, then export to it and import from it as it
does the built-in two. A person can make one for their own card, and the
built-in cards are the same kind of thing, shipped with the editor.

- **A mapping is data, not code.** Each entry names a form field in the PDF
  and a card path (`notrump.smolen.play`), with its kind (tick or text) and,
  for a tick that stands for one value of a choice, that value. That is the
  shape of today's fill maps (`FIELD_MAP_CLASSIC`, `FIELD_MAP_NEW` in
  `js/acblClassicFillPdf.js`), so the first step is moving those two into
  `spec/formats/` as files in this format, as "Format maps" above already
  plans. The few entries that hold code (Lebensohl's `transform`) need a
  declarative form first.
- **Checked against the spec.** A mapping that names a path the spec
  doesn't have is refused with that path, as the test of the built-in maps
  does now. A form field the mapping names that the PDF lacks is reported.
- **Both directions from one file.** Export fills the boxes; import reads
  them back, including hand edits (`js/acblPdfImport.js` already works this
  way from the built-in maps).
- **Built in the editor, with an assistant, not by hand.** Writing a
  mapping for a 279-field PDF by hand is slow, so the editor has a mapping
  assistant (Rick Wilson, 2026-10-02):
  1. **Two lists side by side:** the card's known fields, from the spec
     (path, label, kind, values), and the fields scraped from the uploaded
     PDF (name, tick or text, page, position, the field's tooltip if it has
     one, and the printed words next to it on the page).
  2. **A first mapping, proposed:** each PDF field matched to a card field
     by its name (`TNegativeD` and "Negative double"), its tooltip and the
     printed words beside it, against the spec's labels, aliases and the
     names its conventions are written as. A built-in map that already
     covers a field with the same name (the third ACBL layout shares a few
     with Classic) is reused. Each proposal shows how sure it is, and
     nothing is accepted unseen.
  3. **An editor for the mapping:** the PDF with each field outlined and
     named, as the debug export draws it today (`downloadAcblFieldDebugPdf`);
     click a box to set, change or clear its card field, or mark it as one
     value of a choice. Unmapped fields and card fields with no box are
     listed, so the gaps are visible.
  4. **Try it both ways before saving:** fill the PDF from a sample card
     (the starter, or the person's own) and look at it; then read that PDF
     back through the mapping and compare it with the card, which catches a
     box mapped to the wrong field or one value missing from a choice.
  The result is an ordinary mapping file under the contract, checked by
  the same checker, with the hash written in.
- **Local first.** An uploaded template and its mapping live with the
  person's cards (IndexedDB in the standalone editor), and can be shared as
  a file. A good mapping can be added to the built-in set.
- **The mapping file has a contract,** written when the maps move into
  data and before anyone else writes one: `docs/TEMPLATE-CONTRACT.md`, on
  the model of rusty-bidding-bot's `docs/CONTRACT.md`. Part 1 is what the
  library promises a mapping file; part 2 is what a good mapping file does.
  It settles:
  - **A format version in the file** (`format = 1`), which every reader
    checks. A file asking for a newer format is refused, naming the file and
    the versions read ("a newer editor is needed"). Missing required keys
    refuse the file too.
  - **The schema:** the template's metadata (name, the PDF it fits, which
    page each field is on), the entry kinds (tick, tick-for-a-value, text,
    a value split across several boxes, a declarative text shaping in place
    of today's code `transform`; and the title box with its optional
    pattern), and how a PDF is recognised as this
    template: by its field names, with an **optional** hash of the blank
    PDF to tell apart templates that share field names (decided 2026-10-02).
  - **Paths are the spec's:** a mapping names card paths and their aliases,
    and is checked against the spec version it declares. A newer spec still
    reads an older mapping by moving its paths through the card schema's
    migrations (the pack's).
  - **What the library does with each entry, both ways:** the export rule
    and the import rule (the reverse mapping in `js/acblPdfImport.js`, written
    down), including what is reported rather than guessed.
  - **Unknown keys** are warned about and otherwise ignored, so an older
    editor can read a newer file's known parts.
  - **A JSON Schema and a checker,** generated and run like the rest of
    `spec/`, so a person building a mapping (or the editor's mapping tool)
    gets the same errors CI does. The built-in Classic and New maps are the
    first files checked against it.
  - **Whatever the contract asks for, the editor can produce.** For the
    blank PDF's hash, the standalone editor gets an
    **Advanced** area with a tool that computes it: drop in the PDF, copy
    the hash (SHA-256 of the file's bytes). The editor's own mapping tool
    writes it into the file itself, so only a person writing a mapping by
    hand needs the Advanced tool. The same area lists a PDF's form fields
    and runs the mapping checker on a file, so nothing the contract asks
    for needs software outside the editor. The hash identifies the blank
    template; a filled-in card's bytes differ, so an import recognises
    the template by its field names and uses the hash only to tell
    apart templates that share them.
- **What a PDF without a form needs is different.** Most Bridgodex PDFs
  have no form fields (the text is printed into the page), so a mapping by
  field name cannot read them; that would need text extraction by
  position.

## Three views: guided, ACBL Classic, ACBL New

*Planned* (Rick Wilson, 2026-10-03; reopened 2026-11-27, #139). Like a tax
program's "walk me through it" and "forms" modes, the editor shows the same
card three ways, switched in its toolbar: **Guided | ACBL Classic | ACBL
New** (later WBF). All three read and write the same card_data through the
same editor state and undo history, so a person can switch in the middle of
an edit; none stores anything of its own. The browser remembers the last
view (a convenience).

- **Guided** (what the editor is today): a section at a time, conventions
  as rows with their level, alerts and notes, filtered by level band. Good
  for building a card and for newer players; the card wizard (above) is its
  first-time form.
- **ACBL Classic, ACBL New** (the form views): the card as it prints, edited
  where each box sits, for players who know the card and want all of it in
  view. Tomasz's case for it (2026-11-25): in Acrobat he could "copy 1:1
  his CC without thinking what the editor fields represent". Bridgodex
  has such a view for the New card.

### How a form view works

- **The page:** each template's card page as an image, without its form
  fields: `assets/forms/acbl-<template>-1.webp`, made by
  `scripts/form-view-pages.sh`, about 180 KB each (the editor needs no
  pdf.js, which is about 1 MB).
- **Card to box** is the export's own: `formView(card, template)`
  (`js/formView.js`) fills the card as for a PDF and reads back each box's
  rectangle, text, size and tick, after the typography pass and the
  overflow, with the card fields it shows (the fill map, split groups,
  overflow lines). The editor places an element over each box, scaled with
  the image, in Barlow Condensed and green ink, suits as symbols. Building
  it takes about 150 ms, so the view follows each edit a moment after it.
- **Box to card** is the PDF import's: what `readCardFromPdf` does for a box
  edited in Acrobat becomes `applyBoxEdit(cardData, template, box, value)`,
  which the import and the form views share. Typing in a box is then the
  same as editing it in Acrobat and importing, at once.
- **Lead circles** are spots to click; the export already knows where each
  circle goes. *Done (2026-11-28):* a click circles a card or uncircles it.
- **Leads in bold.** The ACBL cards say "circle card led, if not in bold": a
  lone lead of the card a template prints in bold is not circled on it
  (`js/leadDefaults.js`, read from the templates' fonts; the New bolds only
  honor holdings). The guided view shows the Classic's bold cards (Rick,
  2026-11-28).

### Settled (Rick, 2026-11-27 and 28)

- **Unticking** a box several settings tick (`any:` entries, such as
  "Single raise" from inverted minors or a forcing single raise) clears all
  of them. Ticking it sets the entry's own `card` setting.
- **A box with no card setting yet** (bridge-common-conventions#137, the
  boxes no map entry names) shows greyed, "no setting for this yet", and
  takes no typing. Loose text in an overlay can come later if it's missed.
- **Two kinds of user.** Most people want a card to print, share and have on every device; some want the detailed
  agreements, for robot play or as the partnership's contract. The first
  shouldn't be shown choices they didn't ask for; the second should see
  where there is more to say. As in the guided view, which can show Basic
  only, a form view follows the same setting:
  - **Card only:** each box takes what it prints, and nothing more opens,
    not even on a long press or double-click: an unexpected menu of
    options from a slip of the finger would confuse (Rick, 2026-11-28).
  - **Details:** a box with more behind it (levels, alerts, conventions'
    options) carries a small mark, and clicking it opens the field panel:
    that field's guided control, its options, alert and notes.
- **A box opens its own field, in a pop-up** beside it (Rick, 2026-11-28:
  not the whole guided view): the field's control, and how its value
  prints. "More in the guided view" opens the rest, and a button brings
  the reader back to where they were on the card, since the save bar
  covers the VIEW switch.
- **A text box takes more than the ACBL box shows.** The guided view's
  text boxes wrap as they are typed (`autoGrow.js`), and say where a
  value doesn't print as it is: set smaller, carried to a second line,
  on a spare line, or on the notes page (`formView`'s `fit`,
  `acblFit.js`), for the template the PDF dialog last chose.
- **A printed rule our text crosses is whited out**, across the box: the
  3NT box's second line ran through its own underline, which read as a
  strike-through (`eraseStruckRules`). A rule a line sits on stays.
- **The notes page shows** after the card page, as notesPage.js sets it,
  each item opening its field; it says whether the card needs it or it
  prints only when chosen.
- **Words beside a number survive.** The 1NT range is four boxes, room for
  the numbers with their + and -; a "15-17 Vul, 12-14 NV" card keeps
  "Vul" and "NV" (`seat_vul`), shown beside the range and printed. Both
  cards print the second range's on a spare line ("Alternate 1NT seat /
  vulnerability: NV"; New since #145).

### Open

- **The field panel, in Details:** whether a long press or double-click
  opens it on an unmarked box (for its alert and notes), and on phones,
  whether every tap opens it.
- **Text that doesn't fit** shrinks as the PDF shrinks it, and is marked
  where it carries on to the notes page.
- **What the form can't show** (levels, alert details, conventions with no
  box) stays in the guided view; a form view links to it ("9 things on this
  card aren't on the ACBL form"), as the coverage page would (#122).
- **Phones:** pinch to zoom and pan.

### Order

1. *Done (2026-11-28).* A read-only Classic view in the editor
   (`FormView.vue`, VIEW: Guided | ACBL Classic), unsaved changes
   included, where clicking a box opens its field in the guided view,
   shown whatever the level filter: useful alone (no Preview PDF round
   trip), and it proves the page images and box positions.
   *Then (2026-11-28):* a box's own field in a pop-up, the notes page,
   the guided text boxes that wrap and say how they print.
2. Typing in the boxes themselves on Classic: checkboxes and plain text,
   then the boxes several settings feed, the split lines and the lead
   circles.
3. ACBL New: mostly data, since its map and import exist. *Viewing done
   (2026-11-28):* VIEW: Guided | ACBL Classic | ACBL New, with the same
   pop-ups and notes page.
4. The two-card form view (Comparing cards, below).

## Shared cards

On BBO and Bridgodex, partners share one card and either can edit it. Bridge
Classroom's saved cards will work the same way. Storage and membership stay
in Bridge Classroom (DECISIONS, 7); the API side is
[Bridge-Classroom #436](https://github.com/bridge-craftwork/Bridge-Classroom/issues/436).

- **Membership, not ownership.** A card has members, each with a role:
  owner, editor or viewer. Bridge Classroom's `user_convention_cards` table
  already links several users to one card; it gains the role, and the read
  and write checks look at membership instead of only `owner_id`.
- **Partners join by an invitation link.** The owner makes a link that
  carries a one-off token and a role (editor or viewer). Whoever opens it
  while signed in joins the card with that role. That identifies the partner
  without looking anyone up: the partner is whoever accepts. Links expire
  after 30 days, and the owner can revoke a link or remove a member.
- **Two partners editing at once.** A save names the version it started
  from; if the card has changed since, it is refused, and the editor merges.
  A card is paths and values, so a three-way merge (the version both started
  from, mine, theirs) applies changes to different fields by itself; only a
  field both changed differently needs a person, shown as in the comparison
  matrix below. The merge is a library function, so it works the same in
  Bridge Classroom and anywhere else.
- **History.** Each save is kept with who made it, so partners can see who
  changed what ("our 1NT range went from 15-17 to 14-16 on Tuesday").

In the editor, a host whose storage adapter shares cards (useCardEditor.js)
gets a Share dialog: who has the card and their roles, invitation links
(owners), and the card's read-only PDF link. A save a partner's save got in
before is merged with `mergeCards` (js/mergeCards.js): by itself where the
two changed different fields, else in a dialog that asks, field by field,
whose value to keep.

The standalone editor has no account, so it shares only by file or by
handing the card to Bridge Classroom (DECISIONS, open question 4).

## A card's difficulty, and your cards side by side

*Planned* (Rick Wilson, 2026-10-02). Every convention and extension has a
level (1–10), so a card's difficulty can be worked out from what it plays:
something a newer player can use to choose a card, a teacher to suggest
one, and a partnership to see what it has taken on.

- **Worked out, never stored.** `cardDifficulty(card)` in the library, a pure
  function of the card and the spec. A stored figure would go stale with
  every edit and every revision of a level in `spec/`; a card records
  agreements, and this is about them, not one of them.
- **Two numbers, because one hides the difference** between a card with one
  exotic convention and a card dense with intermediate ones:
  - **Level:** how advanced the card is, on the 1–10 scale, with its band
    name ("intermediate").
  - **Load:** how much there is to remember, counted in agreements, not
    checkboxes: a choice group counts once, and an extension counts as part
    of its convention (DESIGN, "Difficulty levels") rather than as another.
  Each comes with its reasons: which agreements set the level, so "level 7"
  can be read as "because of Exclusion Blackwood and Kokish". How exactly
  the level is drawn from the agreements' levels (the highest, or a level
  several agreements reach, so that one exotic entry doesn't decide it) is
  open (DECISIONS, open question 9).
- **What has no level** (a namespaced convention whose file gives none,
  free text) counts toward the load, not the level, and is listed as
  unrated.
- **It can go in the card's title.** A template mapping names its **title
  box** (on the ACBL cards, the names line) and can give it a **title
  pattern**: card paths and calculated values in braces, with words
  around them.

  ```
  title = { box = "NAMES", pattern = "{metadata.partner_names} ({difficulty.level:.1}/{difficulty.load:.1})" }
  ```

  prints "Rick and Art (6.5/4.3)"; `:.1` is the number of decimals. Without
  a pattern the title is the partner names, as today. The calculated values
  (`difficulty.level`, `difficulty.band`, `difficulty.load`, and any added
  later) are named in `spec/` beside the fields, so the mapping checker
  knows them. On import the title box is matched against its pattern: the
  partner names are read back, the calculated values are skipped (the card
  recomputes them), and a title that no longer fits is reported, not
  guessed. Other boxes stay one card path each; patterns are for the title
  only (Rick Wilson, 2026-10-02).
- **A table of your cards.** The editor lists a person's cards (in this
  browser, or in Bridge Classroom): name, partners, last changed, level,
  load. Picking two or more opens the **comparison** (below) for them;
  the difficulty is one more row of it, so partners see whose card asks
  for more.

## Printing, and material beyond the card

*Ideas, not planned in detail* (Rick Wilson, 2026-10-03; several are things
Bridgodex already offers).

- **Paper sizes and large print.** The PDFs are letter size today. Card
  size (8" × 8.5"), A4, and a **large-print** version over two pages would
  help players who find the card's small type hard to read.
- **Footnotes and supplementary pages.** Advanced cards often run to one or
  more pages of additional material: relay schemes, defences, sequences the
  card has no room for. Today a value that doesn't fit is shrunk and
  wrapped; a value that still doesn't fit should continue in a numbered
  footnote, and a card should be able to carry **supplementary pages** of
  its own text (with headings, by section), printed after the card. They
  belong in the card as data (sections of text the editor edits and the
  PDF lays out), so they survive import, export and a hand-off like any
  other agreement. The WBF card's "supplementary sheets" are the same idea.
  **Built (0.31.0):** the PDF's second page may be **Notes** (`secondPage:
  'notes'`, `js/notesPage.js`): the card's `[notes]` section (which no ACBL
  box takes) under each note's `heading`, with the `other_agreements` and
  any value the card page set below 5pt of the sections it is `about`, then
  `notes.supplementary`, free text whose `# ` lines are headings. Two
  columns, as many pages as it takes, suit symbols drawn in the card's
  colours. Numbered footnotes are still to come.
  **Outlines (Rick, 2026-11-25):** notes are kept as plain text, and a note
  written as a Markdown list prints as an outline: `- `, `* `, `• `, `1. `
  or `a) ` starts an item, each two spaces before it (a tab is two) is a
  level, and a long item wraps under its own text. A line wrapped by hand
  (a long line, then one indented to where its text starts, as a
  fixed-width font lines it up) is joined back to its item. An emoji the
  font has no glyph for is left out rather than printed as a box.
  In the editor's notes boxes, Tab and Shift-Tab move an item (or every
  line of a selection) a level in or out, and Enter on an item starts the
  next at its level ("2." after "1."), or ends the list on an empty one
  (`web/src/editor/outlineKeys.js`). Off an outline line, Tab moves to the
  next field as usual.
  **No repeats (#132, Rick 2026-11-22):** a box fills its field and
  nothing else. Older Bridgodex imports also wrote each box as a line of
  the section's notes ("2NT: 2-under Texas" beside the 2NT notes). The
  notes page leaves such lines out (a section note line that is a field's
  text, with or without its label: `js/noteRepeats.js`), and the editor
  lists them with an offer to remove them. The general notes are the
  partnership's own words and are never touched.
  **Overflow:** a text value the template has no box for (on the Classic
  the 2NT notes, a 1NT seat/vulnerability, the leads exceptions; on the
  New the second 1NT range's seat/vulnerability, #145) is not left off.
  It goes on a free line in its own section; else on the two write-in lines
  at the bottom right (Classic: OTHER CONV. CALLS; New: the OTHER
  section's last two), labelled and sharing a line while they fit; else on the notes page, which is then added even if not asked
  for (third page after the scoresheet). Rick, 2026-11-20. The section
  lines are `OVERFLOW_LINES` in `js/acblClassicFillPdf.js`; the export
  records which value each line holds, so an edit there reads back into
  that value.
  **The font, by viewer:** a fillable card embeds the whole of Barlow
  Condensed (about 50 KB more), a flattened one only the letters it uses.
  Acrobat and Chrome draw and type the boxes in the embedded font, and
  leave a typed letter the subset lacks blank. Preview and Safari (PDFKit)
  draw and type every box in Helvetica whatever the file says, shrinking
  what does not fit; only a flattened card looks as designed there. A box the card leaves empty
  gets our font at a filled box's size, not the template's size-to-fit,
  which Chrome grows to fill a box with a short entry.
  Rick's tests, 2026-11-21; convention-card#129.
- **The mark.** Every ACBL PDF the library makes carries bridge-craftwork's
  wrench and `bridge-craftwork.com` at the right end of the NAMES line
  (the templates have no free space; Bridge Winners puts its logo there),
  and at the foot of each notes page (`js/pdfMark.js`; Rick, 2026-10-31:
  the address alone, easier to remember than `/card`).
- **Last edit.** The card page prints when the card was last saved (its
  record's `updated_at`), as Bridge Winners and Bridgodex do: on the
  Classic, "Last edit:" at the right of the GENERAL APPROACH heading and the
  date at the right of the line under it; on the New, both at the right of
  the General Approach line. A card never saved prints neither.
- **Other card services.** Bridgodex's "config files" are a minimal JSON
  form of its card that RSVP Bridge reads and writes too, so our Bridgodex
  importer may read RSVP Bridge cards as well; to be checked against a
  real file before saying so.

## Comparing cards

A player with several partners has different agreements with each, and wants a
quick reference that flags where they differ: a matrix, one column per card,
one row per agreement that is not the same on every card. It belongs in the
library (a pure function over cards and the spec), with a view in the editor
and a printable version.

Bridgodex offers a two-card version ("Compare with another card"): the whole
form of the first card, and under each setting where the second card
differs, the second card's value on a highlighted row (2026-10-03). It reads
well for two cards because it is the familiar form; ours should work the
same way in the form view (two cards: each difference under its box), and
use the matrix for three or more. A plain field-by-field comparison is too
noisy to use. Across Rick's five
partnership cards (2026-09-30), 165 of the 212 fields set on any card differ.
Most of the noise comes from things the spec can fix:

- **One agreement, several fields.** Count signals are
  `carding.suits.standard_count` on one card and
  `carding.suits.upside_down_count` on another: two rows for one difference.
  The spec needs a way to say that fields are alternatives to one another (a
  choice group), so the comparison shows one row: "Count: standard | UDCA".
- **Unset is not the same as different.** A card imported from a sparser format
  leaves fields unset that another card fills in. "Not recorded" should look
  different from a real disagreement.
- **Same text, different spelling.** "Penalty" and "penalty"; enum values
  written by importers ("Strong 1NT"). Compare after the spec's normalisation.
- **References to other fields.** "Same" in the defence to a weak notrump means
  the defence to a strong one.

Choice groups are the spec's `choice` attribute, 23 of them
from 2026-09-30. Loading reports a card that sets two alternatives as a
conflict, which kept the grouping honest: four first guesses (negative and
penalty doubles of interference over 1NT, DOPI and DEPO, NMF and two-way NMF,
the direct cue-bid boxes) are combined on real cards, so they are not groups.
Choice groups also serve the planned difficulty rating for cards (above): a
card's load is counted in agreements, not checkboxes.

**Built: the grid** (Rick Wilson, 2026-10-14). `compareCards(cards)` in the
library (`js/compareCards.js`) returns the columns and one row per agreement,
each with a status: *differs* (two cards record different values, or one
records it and another doesn't) or *same*. Rows follow the spec's order, and:

- a choice group is one row, its label the words its members' labels share
  ("Count vs suits": "Standard" | "Upside-down");
- a range is one row, its plus and minus folded in ("1NT range": "14+–17");
- an unset yes/no field is off, or its default where it has one (five-card
  majors): an unticked box is left out by some formats and written as false
  by others, and that is no difference;
- any other unset field is "not recorded": a difference from a card that
  records it, shown in grey so "says nothing" reads apart from "says
  something else" (Rick Wilson, 2026-10-14: hiding them hid "Suction"
  against a card silent on the defence to 1NT);
- text is compared ignoring case and spacing, enums after the spec's
  normalisation, and `other_agreements` by ID, else by text;
- with three or more cards, each value apart from the most common gets its
  own colour, so cells that agree share one and subtle differences
  ("14+–17" against "14–17") stand out: "Yes, Yes, Yes, –" shades the "–";
  on a tie the first card's value stays plain ("Yes, –, Yes, –" shades the
  dashes); when every card differs, all are shaded. Not recorded counts as
  a value of its own (Rick Wilson, 2026-10-14).

The editor's `CardCompare.vue` shows it: a "Card level" row first, then the
rows by section, filtered to differences or everything, with a printable
layout. The table of cards gets tick boxes and a **Compare** button when the host passes `compare` and routes the
`compare` event (the standalone app: `#/compare/<id>,<id>…`). Across four of
Rick's Bridgodex cards, 73 of 209 agreements differ, 16 of them because some
cards don't record them. Not yet: the two-card form view, the difficulty load row,
and "Same" in the weak notrump defence read as the strong one's.

## Deployment

The editor follows the site conventions in `bridge-craftwork-site`:

- **Its own Cloudflare Pages project** (`convention-card`), deployed by this
  repo's CI. The site's router proxies `bridge-craftwork.com/card/` to it. No
  subdomain: *subdomains are machines, paths are pages*.
- **Relative asset URLs** (`base: './'` in Vite), so the build works at any path
  depth, and `/card` redirects to `/card/`.
- **Machine-readable reference** (site issue #3): `/card/reference.txt` and
  `/card/llms.txt`, written from the spec before each build
  (`scripts/emit-reference.mjs`, `web/src/referenceText.js`) and never
  committed, so they can't drift from the editor. The reference holds every
  field (path, kind, values, default, older paths, convention, level, choice
  group), every convention (ID, level, names, summary, citations), the card
  format and `window.card`; the build fails if it misses a field or a
  convention.
- **`window.card`** (`web/src/tool.js`), the tool contract's
  `run / validate / getInput / setInput / getOutput`. It reads through the
  library's `importCard` and checks with `checkCard`, as the Import button
  does, and produces the export JSON, `card_data`, `.bbsa`, the three PDFs, a
  `#import=` link or the Bridge Classroom hand-off. Diagnostics are
  `{severity, message, path?, hint?}`, where `path` is the field.
- **Real 404s** (`web/public/404.html`), and cache and referrer rules in
  `web/public/_headers`. Deployed by `.github/workflows/pages.yml` with the
  org's Pages token.
- **Human docs** at `bridge-craftwork.com/docs/card/`, in the site repo.

## Versioning

Tags `vX.Y.Z`; consumers pin a tag. **Cut a tag only after CI's commit of
the format maps' JSON for that change has landed on `main`**, so the tagged
tree's generated files match their sources. A tag carries the pack snapshot
that was in `spec/pack.json` when it was cut. The spec's compatibility promise is the
important one: **a card that loaded under an older version loads under a newer
one**, through aliases or, for a renamed field, the card schema's migration
(in the pack, ADR-0002). Removing a field or changing its kind is a
major version.
