# Phase 5.5 · Design system standardization

The root layout loads three stylesheets in order. Add shared values to [tokens.css](../src/app/tokens.css), base controls and page layouts to [globals.css](../src/app/globals.css), and reusable feedback styles to [patterns.css](../src/app/patterns.css).

## Building a screen

- Use the body and heading font families and the rem type scale. Reserve the editorial family for display copy.
- Use the spacing scale in multiples of 4 px. A standard `.panel` uses 24 px padding, 20 px at 960 px and below, and 16 px at 700 px and below. Dense tables can set their own cell spacing.
- Use `.button.primary` for the main action and `.button.secondary` for alternatives. The base control size is 44 px. Give icon buttons an accessible name and keep keyboard focus visible.
- Use [SubmitButton, FormNotice and Modal](../src/components/ui.tsx) for client forms. SubmitButton disables itself and announces busy state during submission.
- Use [Notice and EmptyState](../src/components/feedback.tsx) for feedback. Pass translated content and choose a heading level that fits the surrounding page. Success uses a status region and failure uses an alert.
- Pair every status color with text. Standard risk is neutral, completed visits are green, review items are amber, and high risk or missed appointments use the danger palette.
- Keep tenant colors scoped to the public shop container using `shopTheme`. Use the matching on-accent text for solid accent surfaces. Keep warning and error colors independent of shop branding.

## Verification

Run `npm test` for token references and text contrast. Run `npm run test:e2e -- foundation.spec.ts accessibility.spec.ts bookings.spec.ts` with local Supabase for keyboard focus, weekday alignment, responsive layout, booking flows and accessibility checks. When changing a component, review its long labels, empty state and disabled state at desktop and mobile widths.
