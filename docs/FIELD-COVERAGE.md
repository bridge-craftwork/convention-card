# Field coverage

Where each card field goes on every card we write, and what has no place.

The page is `bridge-craftwork.com/card/fields.html` (`web/fields.html`,
`web/src/fields/`). Its data, `web/src/fields/coverage.json`, is generated:

    node scripts/field-coverage.mjs      # about two minutes

Re-run it after changing a format map, a template, the notes page or the
overflow lines, or after syncing the pack, and commit the result.

## How it's measured

The script doesn't read the maps. It asks each export, so rules written in
code (the BBO lead circles, the 1NT defence headings, the PDF's spare lines)
count too. For every field, and for every option of an enum:

1. A card holding just that value, plus whatever the value means nothing
   without, is exported. "Whatever it means nothing without" is the field it
   `requires`, the number a `_plus` or `_minus` qualifies, and a range's
   other end.
2. The export is compared with the export of a card holding only that
   context. Whatever changed is where the field went: the PDF boxes, BBO
   slots, or file keys.
3. For a format we also read, the export is read back. A value that doesn't
   come back is **written** (one way), not **carried**.

The PDFs also report a **spare line** (`line`), which is a free line the
export borrows for a text field with no box. They also report the **notes
page** (`notes`).

The places no field fills are listed too: boxes on the ACBL and Bridgodex
cards, and BBO's slots (`bbo-slots.toml`). The file formats (Swan, BBA)
list only the keys the export writes.

## Handling a gap

A **gap** is a field a card can hold that one of the cards we write has no
place for. For each card, each gap should end up as exactly one of these:

1. **Mapped.** The card does have a place for it, or for one of its values.
   Add the map entry. The "places no field fills" lists are the first place
   to look.
2. **On a spare line.** Text with no box goes on a free line in its section,
   labelled. The ACBL PDFs already do this for text fields (`OVERFLOW_LINES`
   in `js/acblClassicFillPdf.js`).
3. **On the notes page.** Text with no line goes on page 2 under its
   section's heading, as "label: value". The PDFs already do this. Yes/no
   and number fields don't go there: most are left at their usual value
   almost every time, and a page of them would be clutter (Rick,
   2026-11-30). Once systems are defined, the notes page could list only
   the ones that differ from the system's usual value.
4. **On an Other line**, for a format with write-in lines, such as BBO's
   section Other lines and the Other Leads line. It uses the same words as
   the notes page.
5. **Left out on purpose**, with the reason recorded in that format's map.
   Examples are a field only an engine reads (`hidden`, which is left out
   everywhere), or one the format already says another way.

Until a gap is one of these, it is **unhandled**: the value is silently
lost on that card. The aim is no unhandled gaps. A field that has no place on
any card is a question for the pack: is it an agreement a card should show,
or something only a program needs?

## Layers

The pack (bridge-common-conventions) knows the conventions and the fields,
and nothing about card formats. This repo knows the formats, so the coverage
is kept here. A system or convention that fills in fields will name them by
their setting paths in the pack. This page then shows where each of those
fields ends up on each card.
