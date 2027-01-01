# Design: card folders (draft H, picked by the owner on 2026-12-26)

Mockups: `docs/design/H-card-folders.html` (Oggi, Agenda, Spesa, new event) and `H-card-folders-2.html`
(Conti, Ricette, recipe, join). Other drafts in that folder are rejected. UI language: Italian. Mobile first (390px).

## Frame (every screen)
Section-colored background; folder tab with the page title (top left) and member avatar (top right);
paper sheet with scrolling content; one labelled primary button at the bottom of the sheet; tab bar with
Oggi, Agenda, Spesa, Conti, Ricette (icon + label, active one on paper color). Respect safe areas; the
page never scrolls under the tab bar. Sub-pages keep their section color and add a back control in the tab.

One exception: the QR code to show to somebody (Famiglia, "Condividi Kinnook") has the whole screen, section color, without
folder tab and tab bar: close at the top left, then name, code, address, and the actions at the bottom. The code is ink on
white (`#FFFFFF`, not paper) with a light border of 4 modules, at least 180px wide.

## Tokens
- Sections: Oggi `#33415C`, Agenda `#0B6E69`, Spesa `#3F6B1F`, Conti `#7A2E6E`, Ricette `#A63D1F`.
- Paper `#FFFDF8`, ink `#1C1C1C`, divider `#D9D4C6`, field border `#B9B3A3`, muted text `#55524A`.
- Member colors: `#B03A2E`, `#1D6B4F`, `#2456A6`, `#6B3FA0`, `#8A5A00`, `#222222` (always with the name).
- Type: Gabarito 700/800 (titles, buttons, times), Atkinson Hyperlegible 400/700 (body). Self-hosted.
- Sizes: 15 / 17 / 19 / 20 / 30. Spacing: 4 / 8 / 12 / 16 / 24. Radius: 8 (checkbox), 12 (fields), 14 (button), 16 (tab, sheet).
- Rows at least 58px; touch targets at least 44px.
- Icons: 24px authored SVG, 2px stroke.
- Rows that open another section (Oggi): that section's icon at the left and its link label at the right (15px, 700),
  both in that section's color.

## Motion
150ms and 220ms, `cubic-bezier(.2,.8,.2,1)`: item check-off, sheet open, section color crossfade.
Nothing else animates. Respect `prefers-reduced-motion`.

## Forms
Preset choices before pickers (Oggi / Domani / Scegli; member chips). Event creation: what, when, who.
