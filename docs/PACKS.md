# Board packs (prototype)

Board packs are shareable board templates stored as JSON in git. They are the
"shared, non-personal content" role for git described in
[ADR 0001](adr/0001-git-repo-as-backend-store.md), option C. Live data about
people (boards they have edited, photos, presses, carer links) stays in
Supabase.

## Where packs live

- `assets/packs/<id>.<locale>.json`: packs bundled with the app, so first run
  works offline. `starter.en-GB.json` is the first-run vocabulary that used to
  be hard-coded in `src/data/seed.ts`.
- [Jubblin/talk2me-content](https://github.com/Jubblin/talk2me-content): the
  pack library. `index.json` lists the packs; each lives in `packs/`. The app
  reads it anonymously through jsDelivr
  (`https://cdn.jsdelivr.net/gh/Jubblin/talk2me-content@main`), which works in
  the PWA too because jsDelivr sends CORS headers. Set `extra.packsBaseUrl` in
  `app.json` to point somewhere else, such as a release tag. The repo must be
  public for this to work.

## Adding packs for a person

Carer settings, Boards, **Add ready-made boards** lists the library. Adding a
pack copies its boards into the current person's boards (after the ones they
already have), then fills in pictures in the background. From then on they
are ordinary boards: they sync through Supabase and can be edited. Nothing
flows back to the library.

## Format

```json
{
  "format": 1,
  "id": "starter",
  "version": "1.0.0",
  "locale": "en-GB",
  "title": "Starter vocabulary",
  "licence": "CC0-1.0",
  "homeBoard": "home",
  "boards": [
    {
      "key": "home",
      "name": "Home",
      "columns": 4,
      "tiles": [
        { "label": "Help", "colour": "Red", "speech": "I need help" },
        { "label": "Feelings", "colour": "Purple", "navigate": "feelings" }
      ]
    }
  ]
}
```

Tile fields: `label` (required), `speech`, `colour` (a palette name such as
`Orange`, `Blue`, `Purple`), `arasaacId` (id only, never the image, because of
licence risk R1), `navigate` (key of another board in the pack) or `url`
(https only).

## Checks

`__tests__/packs.test.ts` validates every file in `assets/packs` on each pull
request: known colours, https-only links, folder links that point at real
boards, size limits, and a file name that matches `id` and `locale`. The app
runs the same `validatePack` on anything it loads, because a downloaded pack
is untrusted input.

## Adding a pack

1. Copy `packs/starter.en-GB.json` to `packs/<new-id>.<locale>.json`, edit it
   and list it in `index.json`.
2. Run `node scripts/validate.mjs`.
3. Open a pull request in talk2me-content (its CI runs the same checks).
   Merging publishes it; jsDelivr can take up to 12 hours to pick it up.
