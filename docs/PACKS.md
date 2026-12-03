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
- Later: a public content repo published to GitHub Pages, read with
  `fetchPack(url)`. Nothing in a pack is secret, so anonymous static reads are
  fine.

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

1. Copy `starter.en-GB.json` to `<new-id>.<locale>.json` and edit it.
2. Run `npx jest __tests__/packs.test.ts`.
3. Open a pull request. Review covers wording, symbols and licence.
