# DataRights — DESIGN.md

UI source of truth for DataRights. **Light** is the default brand look; **dark** uses the same roles (background, card, primary, ring) with tuned values for contrast. For library install commands and full component maps, follow the project master prompt and official docs for shadcn/ui, Motion (`motion/react`), Magic UI (four components only), Aceternity FileUpload, and Sonner.

Theme switching uses `next-themes` (`class` on `<html>`). Reference tokens live in `src/app/globals.css` (`:root` and `.dark`).

## Tokens

- Background: warm off-white `#FBFAF6`
- Primary actions: black pill (`#0F1226` on `#FFFFFF` text)
- Accent / ring: indigo `#4F46E5`
- Cards: white, `rounded-2xl`, subtle border and light shadow per mockups
- Hero: pastel gradient `linear-gradient(120deg,#EEF0FF_0%,#FBFAF6_50%,#F3EBFF_100%)`

## Typography

- Geist (sans) and Geist Mono for hashes — loaded via `next/font/google`

## Stitch reference

Primary screen: **P01 — DataRights Landing Page** in Stitch project **DataRights AI Marketplace Platform**.
