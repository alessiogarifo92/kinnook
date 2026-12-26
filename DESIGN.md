# Design: fridge board (draft A) + lane calendar (from draft B)

> **Reopened 2026-12-26:** the owner found the look below too generic. New drafts E, F, G in `docs/design/` await the owner's pick. Do not build UI until this note is replaced by the chosen direction.

Mockups: `docs/design/` (A and B direction, D other screens in the final style). UI language: Italian. Mobile first (390px).

## Tokens
- Colors: ground `#E6ECEE`, surface `#FFFFFF`, ink `#1E2A32`, muted `#53626C`, tomato (primary) `#A83220`,
  butter `#F7D56A`, mint `#CDE5D8`, sage `#2F6B55`, blue `#245B8A`, amber `#E0A100`.
- Member colors: `#A83220`, `#2F6B55`, `#245B8A`, `#6B3FA0`, `#8A5A00`, `#0F6E7A` (always with the initial).
- Type: Bricolage Grotesque 700/800 (display), Atkinson Hyperlegible 400/700 (body). Self-hosted.
- Scale: 13 / 15 / 18 / 20 / 26 / 34. Spacing: 4 / 8 / 12 / 16 / 20 / 28. Touch targets >= 44px.
- Motion: 150ms and 220ms, `cubic-bezier(.2,.8,.2,1)`; only item check-off, sheet open, note entrance.
  Respect `prefers-reduced-motion`.

## Rules
- Signature: paper notes held by a round magnet, rotated at most 2deg. Only on the "Oggi" screen.
- Lists are flat and straight: 56px rows, round checkbox, member badge.
- Bottom bar: Oggi, Calendario, + (add), Spesa, Spese. Recipes are reached from "Oggi".
- Calendar day view: one column per member; scroll horizontally beyond three.
