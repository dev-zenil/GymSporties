---
name: "Gym Sporties — Technical Retail System"
description: "Clean, high-legibility light-mode design system for Gym Sporties' unified supplement retail platform across Admin, POS, and mobile storefront."
---

## Overview

Gym Sporties unifies in-store POS billing, inventory and accounting administration, and a mobile-first supplement catalogue under one calm, precision-first visual language. Built for speed under retail pressure and clarity on small screens, the system pairs a mint-tinted neutral canvas with deep teal actions, restrained crimson accents for member savings and alerts, and tabular monospace figures for every rupee amount, SKU, and batch count.

The aesthetic is **Technical Minimalism**: flat tonal surface steps, crisp 1px structural hairlines, zero decorative shadows, and generous breathing room around the primary focal point on every screen.

## Colors

The palette uses **Deep Teal** (`#005454` / `#0D6E6E`) as the primary action and navigation anchor, paired with a **Crimson** (`#BA0035` / `#E21E49`) secondary accent reserved for member-price badges, milestone highlights, and urgent expiry/low-stock indicators. Neutral surfaces carry a subtle cool-mint tint (`#F6FAF9`) to keep long POS and Admin sessions easy on the eyes while maintaining crisp WCAG AA contrast.

- **Primary:** Core CTAs, active navigation states, and primary interactive controls.
- **Secondary:** Member pricing callouts, loyalty milestone badges, and high-priority alerts.
- **Surfaces:** Layered neutral tiers (`surface` -> `surface-container-low` -> `surface-container-lowest`) separate panels without heavy shadows.
- **Status:** Semantic success and warning tones communicate stock health, GST/payment settlement, and batch expiry strictly through state — never decoratively.

```yaml
colors:
  success: "#166534"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  warning: "#92400E"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  light:
    primary: "#005454"
    on-primary: "#FFFFFF"
    primary-container: "#0D6E6E"
    on-primary-container: "#9DEDEC"
    secondary: "#BA0035"
    on-secondary: "#FFFFFF"
    secondary-container: "#E21E49"
    on-secondary-container: "#FFFBFF"
    tertiary: "#743C1D"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#915332"
    on-tertiary-container: "#FFD8C6"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F6FAF9"
    on-background: "#181C1C"
    surface: "#F6FAF9"
    surface-dim: "#D7DBDA"
    surface-bright: "#F6FAF9"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F0F4F3"
    surface-container: "#EBEFEE"
    surface-container-high: "#E5E9E8"
    surface-container-highest: "#DFE3E2"
    on-surface: "#181C1C"
    surface-variant: "#DAE5E4"
    on-surface-variant: "#3E4948"
    outline: "#6E7979"
    outline-variant: "#BEC9C8"
    inverse-surface: "#2C3131"
    inverse-on-surface: "#EDF2F1"
    inverse-primary: "#84D4D3"
  dark:
    primary: "#84D4D3"
    on-primary: "#003737"
    primary-container: "#0D6E6E"
    on-primary-container: "#9DEDEC"
    secondary: "#FFB3B6"
    on-secondary: "#68001A"
    secondary-container: "#CC003C"
    on-secondary-container: "#FFDCDC"
    tertiary: "#FFB692"
    on-tertiary: "#532205"
    tertiary-container: "#915332"
    on-tertiary-container: "#FFD8C6"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#101414"
    on-background: "#DFE3E2"
    surface: "#101414"
    surface-dim: "#101414"
    surface-bright: "#353A3A"
    surface-container-lowest: "#0A0F0F"
    surface-container-low: "#181C1C"
    surface-container: "#1C2020"
    surface-container-high: "#262B2B"
    surface-container-highest: "#313635"
    on-surface: "#DFE3E2"
    surface-variant: "#3E4948"
    on-surface-variant: "#BEC9C8"
    outline: "#889392"
    outline-variant: "#3E4948"
    inverse-surface: "#DFE3E2"
    inverse-on-surface: "#2C3131"
    inverse-primary: "#016A6A"
```

## Typography

A three-role Google Fonts system balances geometric clarity with operational speed: **Plus Jakarta Sans** anchors headings and KPI callouts, **Instrument Sans** handles all UI labels and product descriptions with crisp legibility at small sizes, and **Source Code Pro** renders SKUs, batch codes, invoice numbers, and tabular `₹` currency figures.

```yaml
typography:
  display-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop applications (Admin Panel and POS Terminal) use a fluid full-width workspace grid anchored by a fixed sidebar or split-pane checkout rail, built on a strict **4px / 8px** spacing scale. The Customer Website uses a mobile-first single-column layout (`390px` base) with 16px horizontal gutters and sticky bottom navigation or cart bar.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established through **tonal surface steps and 1px hairline borders** (`outline-variant`), with **zero drop shadows** on cards, tables, or POS tiles. Modals and popovers use a clean 1px `outline` border over a subtle scrim rather than heavy elevation blur.

## Shapes

Technical Grid geometry keeps corners crisp and uniform: **6px** (`DEFAULT`) for cards, inputs, and buttons; **4px** for compact badges, SKU chips, and table tags; **8px** for larger containers; and **9999px** (`full`) strictly for status dots, avatars, and filter pills.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are immediate and mechanical. POS tile clicks, quantity steppers, and filter chips respond in `80ms`–`120ms` so cashiers never wait on animation. Drawers and modals enter smoothly at `200ms` with deceleration easing. Nothing loops or animates purely for decoration.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, operational, and clear. No marketing fluff in Admin or POS; concise, benefit-led copy on the Customer Website.
- **Capitalisation:** Sentence case for headings, buttons, and table headers (`Today's sales`, `Retrieve saved cart`, `Add to bill`).
- **Numbers & Currency:** Always use the Indian Rupee symbol `₹` with Indian comma grouping (`₹24,850`, `₹1,25,000`) and `tabular-nums` on all prices, quantities, and invoice totals.
- **Action labels:** Verb-led outcomes (`Finalize & Print Bill`, `Retrieve Cart`, `Restock Batch`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
