/*!
 * badge.js — "Webflow Certified Partner" badge for cagd.as
 *
 * Injects the official Webflow Certified Partner badge into every
 * .webflow_badge on the page — a black (#080808) rounded card holding, top to
 * bottom, the Webflow icon and the "Certified Partner" lockup:
 *   - "Certified Partner" set vertically (reads bottom-to-top), as TRUE SVG
 *     <path> outlines vectorized from WF Visual Sans 600 — NOT live <text>.
 *     No @font-face, no font download, no document.fonts. The <g> is rotated
 *     -90deg at author time so the lockup is authored natively vertical.
 *   - At REST the icon is the Webflow-blue (#146EF5) "W" (the official mark).
 *     On HOVER it TRANSFORMS into the verified seal-with-tick: the blue seal
 *     blooms in (opacity), the glyph morphs W→check (JS ring-lerp) + shrinks to
 *     fit the seal (scale) + recolours blue→white, and the label crossfades to
 *     "Verify on Webflow". The badge is a link to BADGE_HREF (opens in a new
 *     tab) — the auto-created element is an <a>; set BADGE_HREF='' for a plain,
 *     non-linking div.
 *   - Respects prefers-reduced-motion (the morph snaps instead of easing; CSS
 *     transitions are disabled).
 *
 * Self-contained — ZERO runtime dependencies and ZERO web requests. Every
 *   glyph (labels + seal) is baked path data; it injects its own scoped <style>
 *   and HTML and does its own shape-morph (a small ring aligner + lerp). The
 *   two labels are vectorized outlines, so they render pixel-identically with
 *   no font to load. Injecting the badge's own CSS from JS is an intentional,
 *   scoped exception to the "never inject <style> from JS" rule. NO page/site
 *   CSS is included. (Outlines are fixed text — regenerate to change wording.)
 *
 * Design source: Claude Design "cagd.as Design System" -> project/Badge.html
 *   Labels vectorized via fonttools + uharfbuzz (WFVisualSansVF @ wght=600,
 *   natural shaping) to match the browser's font rendering of the first version.
 *
 * Webflow usage — zero setup: just load this bundle. If no .webflow_badge
 *   element exists, the script creates one (an <a> linking to BADGE_HREF in a
 *   new tab, or a div if BADGE_HREF is '') and positions it. If you instead
 *   place your own <a class="webflow_badge"> in Webflow, the script uses it and
 *   sets the BADGE_HREF/target on it (skips creating its own element).
 *   Positioning: the script moves .webflow_badge to <body> and sets
 *   position:absolute, vertically centered in the FIRST viewport (top:50vh) on
 *   load and scrolling away with the page (NOT sticky/fixed). Right edge pinned
 *   to a centered 120rem container with a 5% gap (right:max(5vw,(100vw-120rem)/2)).
 *   Responsive: at ≤767px (landscape + mobile) the lockup turns HORIZONTAL
 *   (label reads left-to-right; the seal stays upright — never rotated), scales
 *   ~15% smaller, and anchors bottom-left at bottom:50px within the first 100vh
 *   (still absolute, scrolls away).
 *   Scroll fade (ALL breakpoints): the badge fades out smoothly as the page
 *   scrolls past the first viewport and fades back in when the first 100vh
 *   returns to view (opacity only; JS toggles .wfb-faded on scroll). On the
 *   homepage this fade is YIELDED to home.js (when it sets
 *   window.__cagdasHeroFadesBadge) so the badge fades in lock-step with the
 *   hero scroll choreography rather than running its own threshold.
 *   Per-page: on the contact/call/terms/privacy/cookies page slugs the badge
 *   is hidden at ≤991px (tablet + landscape + mobile); shown there above 991px.
 *   Load in the footer / before </body>, or with defer:
 *     <script src="https://files.cagd.as/scripts/badge.min.js" defer></script>
 *
 * SSOT: sites/cagdas/scripts/src/badge.js
 * Build: python3 scripts/site_deploy.py build --site cagdas --src badge
 */
(function () {
  'use strict';

  if (window.__cagdasWebflowBadge) return; // guard against double-load
  window.__cagdasWebflowBadge = true;

  // ── Global kill-switch ──────────────────────────────────────────────────
  // When true the badge renders on NO page (any authored .webflow_badge is
  // hidden via display:none). When false (current) the badge shows everywhere
  // EXCEPT the per-page ≤991px hides (contact/call/terms/privacy/cookies via
  // .wfb-page-hide), which stay in effect regardless. (Hidden 2026-06-14,
  // shown again 2026-06-15.)
  const BADGE_HIDDEN = false;

  // The badge is a link to this URL, opened in a new tab. Empty string ('')
  // = no link (render the badge as a plain div). Applied to the auto-created
  // element and to any author-placed <a class="webflow_badge">.
  const BADGE_HREF = 'https://webflow.com/@cagdas';

  const TARGET = '.webflow_badge';
  const STYLE_ID = 'cagdas-webflow-badge-styles';
  // Page slugs where the badge is hidden at ≤991px (tablet + landscape +
  // mobile) via .wfb-page-hide. These pages still show it above 991px; every
  // other page is unaffected. Matches the LAST path segment, so it works
  // whether a page lives at /privacy or /doc/privacy.
  const HIDE_PAGES = ['contact', 'call', 'terms', 'privacy', 'cookies'];
  const PAGE_SLUG = location.pathname.replace(/\/+$/, '').split('/').pop().toLowerCase();
  const ON_HIDE_PAGE = HIDE_PAGES.indexOf(PAGE_SLUG) !== -1;
  const RING = 140;        // sample points per seal glyph (morph smoothness)
  const CYCLE = 9200;      // ms for one check -> W -> check loop

  // Ink extents of the baked label outlines (baseline y=0, y grows down):
  //   LABEL_FROM "Certified Partner"  y -11.89 → +0.21  (no descender)
  //   LABEL_TO   "Verify on Webflow"  y -11.94 → +3.50  ('y' descender)
  // The VERTICAL svg centres the UNION of both (desktop hover crossfades
  // between them). The HORIZONTAL svg is only ever seen ≤767px, where hover is
  // impossible (see runSeal + the ≥992px hover media query), so its box hugs
  // LABEL_FROM's ink alone — then the lockup's `align-items:center` centres the
  // TEXT ink against the W's ink (sampleRing centres the W exactly inside the
  // 30px seal). Sizing that box 16px tall with the baseline at y=12 centred the
  // union instead, leaving "Certified Partner" 1.84px above the W's centre.
  const HLABEL_TOP = -11.89;   // LABEL_FROM ink top (ascender)
  const HLABEL_H = 12.1;       // LABEL_FROM ink height (ascender → overshoot)

  // --- label outlines: WF Visual Sans 600, baseline y=0, x grows right.
  //     Dropped into a -90deg group so the lockup reads bottom-to-top. ------
  const LABEL_TRACK = 132;   // svg height = max label advance + 2
  const LABEL_FROM = "M0.35 -5.75Q0.34 -7.47 1.09 -8.82Q1.84 -10.17 3.19 -10.93Q4.53 -11.69 6.25 -11.69Q7.74 -11.69 8.97 -11.12Q10.21 -10.56 11.00 -9.52Q11.80 -8.48 12.03 -7.12H9.59Q9.37 -7.86 8.89 -8.43Q8.41 -8.99 7.73 -9.30Q7.06 -9.61 6.26 -9.61Q5.22 -9.61 4.42 -9.13Q3.62 -8.65 3.17 -7.77Q2.72 -6.89 2.72 -5.75Q2.72 -4.61 3.17 -3.74Q3.62 -2.87 4.42 -2.38Q5.22 -1.89 6.27 -1.89Q7.11 -1.89 7.80 -2.19Q8.49 -2.49 8.95 -3.04Q9.41 -3.59 9.58 -4.32H12.01Q11.80 -2.99 11.01 -1.97Q10.23 -0.95 8.99 -0.38Q7.76 0.19 6.25 0.19Q4.53 0.19 3.19 -0.57Q1.84 -1.33 1.09 -2.68Q0.34 -4.03 0.35 -5.75ZM12.43 -4.30Q12.43 -5.57 13.03 -6.60Q13.62 -7.63 14.64 -8.21Q15.65 -8.79 16.90 -8.79Q18.30 -8.79 19.36 -8.16Q20.42 -7.54 20.95 -6.39Q21.48 -5.25 21.33 -3.77H13.30V-5.22H19.51L19.13 -5.04Q19.11 -5.62 18.82 -6.08Q18.54 -6.54 18.05 -6.80Q17.57 -7.06 16.96 -7.06Q16.32 -7.06 15.78 -6.76Q15.25 -6.46 14.94 -5.93Q14.64 -5.39 14.64 -4.72V-3.92Q14.63 -3.24 14.93 -2.71Q15.23 -2.17 15.76 -1.88Q16.29 -1.57 16.95 -1.58Q17.45 -1.58 17.88 -1.75Q18.31 -1.92 18.61 -2.21Q18.90 -2.50 19.03 -2.87H21.27Q21.07 -1.97 20.46 -1.27Q19.85 -0.57 18.92 -0.18Q18.00 0.21 16.91 0.21Q15.63 0.21 14.61 -0.36Q13.60 -0.93 13.01 -1.96Q12.43 -2.99 12.43 -4.30ZM22.12 -8.61H24.16V-6.72L23.75 -6.57Q23.89 -7.25 24.27 -7.75Q24.64 -8.26 25.19 -8.52Q25.74 -8.79 26.40 -8.79Q26.40 -8.79 26.40 -8.79Q26.40 -8.79 26.40 -8.79V-6.80Q26.40 -6.80 26.40 -6.80Q26.40 -6.80 26.40 -6.80Q25.72 -6.81 25.23 -6.55Q24.74 -6.29 24.48 -5.80Q24.22 -5.30 24.22 -4.60V0.00H22.12ZM28.33 -10.73H30.43V0.00H28.33ZM26.82 -8.61H31.94V-6.80H26.82ZM32.52 -8.61H34.66V0.00H32.52ZM32.49 -11.70H34.73V-9.52H32.49ZM40.41 -11.78Q40.41 -11.78 40.41 -11.78Q40.41 -11.78 40.41 -11.78V-9.83Q40.41 -9.83 40.41 -9.83Q40.41 -9.83 40.41 -9.83Q40.41 -9.83 40.41 -9.83Q40.41 -9.83 40.41 -9.83Q39.90 -9.82 39.54 -9.61Q39.18 -9.39 38.99 -9.01Q38.79 -8.62 38.79 -8.12V0.00H36.65V-8.13Q36.65 -9.18 37.14 -10.00Q37.62 -10.83 38.47 -11.30Q39.33 -11.77 40.41 -11.78ZM35.28 -8.61H40.36V-6.80H35.28ZM41.01 -8.61H43.15V0.00H41.01ZM40.98 -11.70H43.22V-9.52H40.98ZM43.97 -4.30Q43.97 -5.57 44.56 -6.60Q45.15 -7.63 46.17 -8.21Q47.19 -8.79 48.43 -8.79Q49.84 -8.79 50.90 -8.16Q51.95 -7.54 52.48 -6.39Q53.01 -5.25 52.87 -3.77H44.83V-5.22H51.04L50.66 -5.04Q50.64 -5.62 50.36 -6.08Q50.07 -6.54 49.59 -6.80Q49.10 -7.06 48.49 -7.06Q47.85 -7.06 47.32 -6.76Q46.78 -6.46 46.48 -5.93Q46.17 -5.39 46.17 -4.72V-3.92Q46.17 -3.24 46.46 -2.71Q46.76 -2.17 47.29 -1.88Q47.82 -1.57 48.48 -1.58Q48.98 -1.58 49.41 -1.75Q49.84 -1.92 50.14 -2.21Q50.44 -2.50 50.56 -2.87H52.80Q52.60 -1.97 51.99 -1.27Q51.38 -0.57 50.45 -0.18Q49.53 0.21 48.44 0.21Q47.16 0.21 46.15 -0.36Q45.13 -0.93 44.55 -1.96Q43.97 -2.99 43.97 -4.30ZM53.26 -4.33Q53.26 -5.63 53.79 -6.65Q54.32 -7.67 55.26 -8.24Q56.20 -8.80 57.39 -8.80Q58.17 -8.80 58.88 -8.49Q59.59 -8.18 60.06 -7.64Q60.53 -7.09 60.64 -6.43H60.12V-11.89H62.27V0.00H60.14L60.15 -2.08L60.65 -2.13Q60.47 -1.47 59.96 -0.95Q59.45 -0.43 58.75 -0.13Q58.05 0.16 57.33 0.16Q56.15 0.16 55.22 -0.42Q54.29 -0.99 53.77 -2.01Q53.25 -3.03 53.26 -4.33ZM60.20 -4.33Q60.20 -5.07 59.88 -5.65Q59.56 -6.23 59.00 -6.56Q58.44 -6.88 57.77 -6.88Q57.10 -6.88 56.57 -6.57Q56.05 -6.25 55.76 -5.67Q55.47 -5.08 55.47 -4.33Q55.47 -3.59 55.76 -3.01Q56.05 -2.43 56.57 -2.11Q57.10 -1.78 57.77 -1.78Q58.44 -1.78 58.99 -2.11Q59.54 -2.45 59.87 -3.02Q60.19 -3.60 60.20 -4.33ZM66.61 -11.50H70.94Q72.09 -11.50 72.99 -11.03Q73.89 -10.55 74.39 -9.69Q74.88 -8.83 74.88 -7.73Q74.88 -6.63 74.39 -5.76Q73.89 -4.90 72.99 -4.41Q72.10 -3.93 70.95 -3.93H68.04V-5.91H70.66Q71.20 -5.91 71.63 -6.14Q72.05 -6.37 72.28 -6.77Q72.52 -7.17 72.52 -7.70Q72.52 -8.22 72.28 -8.63Q72.05 -9.04 71.62 -9.26Q71.20 -9.48 70.65 -9.48H68.86V0.00H66.61ZM75.05 -4.33Q75.05 -5.62 75.59 -6.64Q76.13 -7.66 77.07 -8.23Q78.01 -8.80 79.19 -8.80Q79.96 -8.80 80.66 -8.50Q81.37 -8.21 81.84 -7.68Q82.32 -7.16 82.44 -6.51L81.90 -6.53V-8.61H84.04V0.00H81.92L81.93 -1.80L82.50 -2.11Q82.30 -1.45 81.77 -0.93Q81.25 -0.42 80.55 -0.13Q79.85 0.16 79.13 0.16Q77.95 0.16 77.03 -0.42Q76.10 -1.01 75.57 -2.03Q75.05 -3.05 75.05 -4.33ZM81.99 -4.33Q81.99 -5.07 81.67 -5.65Q81.34 -6.23 80.78 -6.56Q80.22 -6.89 79.55 -6.89Q78.88 -6.89 78.36 -6.58Q77.84 -6.26 77.55 -5.67Q77.27 -5.09 77.27 -4.33Q77.27 -3.58 77.55 -3.00Q77.84 -2.42 78.36 -2.09Q78.88 -1.76 79.55 -1.76Q80.22 -1.76 80.78 -2.10Q81.34 -2.43 81.66 -3.01Q81.99 -3.59 81.99 -4.33ZM85.23 -8.61H87.27V-6.72L86.86 -6.57Q87.00 -7.25 87.38 -7.75Q87.75 -8.26 88.30 -8.52Q88.85 -8.79 89.51 -8.79Q89.51 -8.79 89.51 -8.79Q89.51 -8.79 89.51 -8.79V-6.80Q89.51 -6.80 89.51 -6.80Q89.51 -6.80 89.51 -6.80Q88.83 -6.81 88.34 -6.55Q87.85 -6.29 87.59 -5.80Q87.33 -5.30 87.33 -4.60V0.00H85.23ZM91.44 -10.73H93.54V0.00H91.44ZM89.93 -8.61H95.05V-6.80H89.93ZM97.73 0.00H95.59V-8.61H97.68V-6.69L97.25 -6.50Q97.38 -7.17 97.81 -7.70Q98.23 -8.23 98.86 -8.51Q99.48 -8.80 100.20 -8.80Q101.12 -8.80 101.81 -8.40Q102.50 -8.00 102.88 -7.26Q103.26 -6.53 103.26 -5.56V0.00H101.12V-5.08Q101.12 -5.63 100.92 -6.03Q100.73 -6.44 100.36 -6.65Q100.00 -6.87 99.51 -6.87Q99.01 -6.87 98.60 -6.60Q98.20 -6.34 97.97 -5.89Q97.73 -5.43 97.73 -4.86ZM103.95 -4.30Q103.95 -5.57 104.54 -6.60Q105.13 -7.63 106.15 -8.21Q107.17 -8.79 108.42 -8.79Q109.82 -8.79 110.88 -8.16Q111.93 -7.54 112.46 -6.39Q112.99 -5.25 112.85 -3.77H104.81V-5.22H111.02L110.64 -5.04Q110.62 -5.62 110.34 -6.08Q110.05 -6.54 109.57 -6.80Q109.08 -7.06 108.48 -7.06Q107.83 -7.06 107.30 -6.76Q106.77 -6.46 106.46 -5.93Q106.15 -5.39 106.15 -4.72V-3.92Q106.15 -3.24 106.45 -2.71Q106.74 -2.17 107.27 -1.88Q107.80 -1.57 108.46 -1.58Q108.96 -1.58 109.39 -1.75Q109.82 -1.92 110.12 -2.21Q110.42 -2.50 110.54 -2.87H112.78Q112.58 -1.97 111.97 -1.27Q111.36 -0.57 110.44 -0.18Q109.51 0.21 108.42 0.21Q107.15 0.21 106.13 -0.36Q105.11 -0.93 104.53 -1.96Q103.95 -2.99 103.95 -4.30ZM113.64 -8.61H115.68V-6.72L115.26 -6.57Q115.40 -7.25 115.78 -7.75Q116.16 -8.26 116.70 -8.52Q117.25 -8.79 117.92 -8.79Q117.92 -8.79 117.92 -8.79Q117.92 -8.79 117.92 -8.79V-6.80Q117.92 -6.80 117.92 -6.80Q117.92 -6.80 117.92 -6.80Q117.23 -6.81 116.74 -6.55Q116.25 -6.29 116.00 -5.80Q115.74 -5.30 115.74 -4.60V0.00H113.64Z";   // "Certified Partner"
  const LABEL_TO = "M6.23 -0.63 4.75 -0.66 8.42 -11.50H10.71L6.60 0.00H4.16L0.04 -11.50H2.53ZM9.53 -4.30Q9.53 -5.57 10.12 -6.60Q10.71 -7.63 11.73 -8.21Q12.75 -8.79 14.00 -8.79Q15.40 -8.79 16.46 -8.16Q17.51 -7.54 18.04 -6.39Q18.57 -5.25 18.43 -3.77H10.39V-5.22H16.60L16.22 -5.04Q16.20 -5.62 15.92 -6.08Q15.63 -6.54 15.15 -6.80Q14.66 -7.06 14.05 -7.06Q13.41 -7.06 12.88 -6.76Q12.35 -6.46 12.04 -5.93Q11.73 -5.39 11.73 -4.72V-3.92Q11.73 -3.24 12.03 -2.71Q12.32 -2.17 12.85 -1.88Q13.38 -1.57 14.04 -1.58Q14.54 -1.58 14.97 -1.75Q15.40 -1.92 15.70 -2.21Q16.00 -2.50 16.12 -2.87H18.36Q18.16 -1.97 17.55 -1.27Q16.94 -0.57 16.02 -0.18Q15.09 0.21 14.00 0.21Q12.73 0.21 11.71 -0.36Q10.69 -0.93 10.11 -1.96Q9.53 -2.99 9.53 -4.30ZM19.22 -8.61H21.26V-6.72L20.84 -6.57Q20.98 -7.25 21.36 -7.75Q21.74 -8.26 22.28 -8.52Q22.83 -8.79 23.50 -8.79Q23.50 -8.79 23.50 -8.79Q23.50 -8.79 23.50 -8.79V-6.80Q23.50 -6.80 23.50 -6.80Q23.50 -6.80 23.50 -6.80Q22.81 -6.81 22.32 -6.55Q21.83 -6.29 21.58 -5.80Q21.32 -5.30 21.32 -4.60V0.00H19.22ZM24.18 -8.61H26.32V0.00H24.18ZM24.15 -11.70H26.39V-9.52H24.15ZM32.15 -11.94Q32.15 -11.94 32.15 -11.94Q32.15 -11.94 32.15 -11.94V-10.04Q32.15 -10.04 32.15 -10.04Q32.15 -10.04 32.15 -10.04Q31.61 -10.03 31.23 -9.82Q30.85 -9.60 30.65 -9.20Q30.45 -8.79 30.45 -8.24V0.00H28.31V-8.33Q28.31 -9.38 28.79 -10.19Q29.26 -11.01 30.13 -11.46Q30.99 -11.92 32.15 -11.94ZM26.94 -8.61H32.10V-6.80H26.94ZM34.63 3.50H33.08V1.66H34.32Q34.57 1.66 34.77 1.58Q34.96 1.50 35.09 1.35Q35.23 1.20 35.33 0.96Q35.35 0.90 35.36 0.87Q35.37 0.83 35.40 0.78L35.66 0.01L32.34 -8.61H34.73L37.47 -0.66H36.13L38.63 -8.61H40.92L37.37 1.47Q37.12 2.15 36.75 2.60Q36.38 3.05 35.85 3.27Q35.32 3.50 34.63 3.50ZM44.30 -4.30Q44.30 -5.60 44.88 -6.63Q45.47 -7.66 46.49 -8.23Q47.52 -8.80 48.83 -8.80Q50.14 -8.80 51.17 -8.23Q52.20 -7.66 52.78 -6.63Q53.36 -5.61 53.37 -4.30Q53.36 -3.00 52.79 -1.98Q52.21 -0.96 51.18 -0.39Q50.14 0.19 48.83 0.19Q47.52 0.19 46.49 -0.39Q45.47 -0.96 44.88 -1.98Q44.30 -3.00 44.30 -4.30ZM51.15 -4.30Q51.15 -5.05 50.86 -5.62Q50.58 -6.20 50.04 -6.52Q49.51 -6.83 48.83 -6.83Q48.14 -6.83 47.62 -6.52Q47.09 -6.20 46.80 -5.62Q46.51 -5.05 46.52 -4.30Q46.52 -3.55 46.81 -2.98Q47.10 -2.41 47.62 -2.09Q48.15 -1.77 48.83 -1.77Q49.51 -1.77 50.04 -2.09Q50.58 -2.41 50.86 -2.98Q51.15 -3.55 51.15 -4.30ZM56.30 0.00H54.16V-8.61H56.25V-6.69L55.82 -6.50Q55.95 -7.17 56.37 -7.70Q56.80 -8.23 57.42 -8.51Q58.05 -8.80 58.77 -8.80Q59.68 -8.80 60.38 -8.40Q61.07 -8.00 61.45 -7.26Q61.83 -6.53 61.83 -5.56V0.00H59.69V-5.08Q59.69 -5.63 59.49 -6.03Q59.29 -6.44 58.93 -6.65Q58.57 -6.87 58.08 -6.87Q57.57 -6.87 57.17 -6.60Q56.77 -6.34 56.53 -5.89Q56.30 -5.43 56.30 -4.86ZM65.39 -11.50H67.83L70.68 -1.09L69.29 -1.09L72.33 -11.50H74.36L77.73 -1.03L76.17 -1.04L78.97 -11.50H81.20L77.90 0.00H75.80L72.28 -10.50H74.13L70.90 0.00H68.77ZM80.44 -4.30Q80.44 -5.57 81.03 -6.60Q81.62 -7.63 82.64 -8.21Q83.66 -8.79 84.91 -8.79Q86.31 -8.79 87.37 -8.16Q88.43 -7.54 88.96 -6.39Q89.48 -5.25 89.34 -3.77H81.31V-5.22H87.52L87.14 -5.04Q87.12 -5.62 86.83 -6.08Q86.55 -6.54 86.06 -6.80Q85.58 -7.06 84.97 -7.06Q84.33 -7.06 83.79 -6.76Q83.26 -6.46 82.95 -5.93Q82.64 -5.39 82.64 -4.72V-3.92Q82.64 -3.24 82.94 -2.71Q83.24 -2.17 83.77 -1.88Q84.30 -1.57 84.95 -1.58Q85.45 -1.58 85.89 -1.75Q86.32 -1.92 86.61 -2.21Q86.91 -2.50 87.04 -2.87H89.28Q89.08 -1.97 88.46 -1.27Q87.85 -0.57 86.93 -0.18Q86.01 0.21 84.92 0.21Q83.64 0.21 82.62 -0.36Q81.60 -0.93 81.02 -1.96Q80.44 -2.99 80.44 -4.30ZM91.78 -2.13 92.28 -2.08 92.29 0.00H90.17V-11.89H92.31V-6.43H91.79Q91.90 -7.09 92.38 -7.64Q92.85 -8.18 93.55 -8.49Q94.26 -8.80 95.04 -8.80Q96.23 -8.80 97.18 -8.24Q98.12 -7.67 98.65 -6.65Q99.17 -5.63 99.18 -4.33Q99.18 -3.03 98.66 -2.01Q98.15 -0.99 97.22 -0.42Q96.29 0.16 95.10 0.16Q94.38 0.16 93.68 -0.13Q92.98 -0.43 92.47 -0.95Q91.96 -1.47 91.78 -2.13ZM96.96 -4.33Q96.96 -5.08 96.67 -5.67Q96.39 -6.25 95.86 -6.57Q95.33 -6.88 94.66 -6.88Q93.99 -6.88 93.43 -6.56Q92.88 -6.23 92.55 -5.65Q92.23 -5.07 92.23 -4.33Q92.24 -3.60 92.56 -3.02Q92.89 -2.45 93.44 -2.11Q94.00 -1.78 94.66 -1.78Q95.33 -1.78 95.86 -2.11Q96.39 -2.43 96.67 -3.01Q96.96 -3.59 96.96 -4.33ZM104.38 -11.78Q104.38 -11.78 104.38 -11.78Q104.38 -11.78 104.38 -11.78V-9.83Q104.38 -9.83 104.38 -9.83Q104.38 -9.83 104.38 -9.83Q104.38 -9.83 104.38 -9.83Q104.38 -9.83 104.38 -9.83Q103.88 -9.82 103.52 -9.61Q103.16 -9.39 102.96 -9.01Q102.77 -8.62 102.77 -8.12V0.00H100.63V-8.13Q100.63 -9.18 101.11 -10.00Q101.59 -10.83 102.45 -11.30Q103.30 -11.77 104.38 -11.78ZM99.26 -8.61H104.34V-6.80H99.26ZM107.09 0.00H104.95V-11.90H107.09ZM104.95 -11.90H107.09V-10.18H104.95ZM104.95 -1.72H107.09V0.00H104.95ZM107.88 -4.30Q107.88 -5.60 108.47 -6.63Q109.05 -7.66 110.08 -8.23Q111.10 -8.80 112.41 -8.80Q113.72 -8.80 114.75 -8.23Q115.79 -7.66 116.37 -6.63Q116.95 -5.61 116.95 -4.30Q116.95 -3.00 116.37 -1.98Q115.80 -0.96 114.76 -0.39Q113.72 0.19 112.41 0.19Q111.10 0.19 110.08 -0.39Q109.05 -0.96 108.47 -1.98Q107.88 -3.00 107.88 -4.30ZM114.73 -4.30Q114.73 -5.05 114.45 -5.62Q114.16 -6.20 113.63 -6.52Q113.09 -6.83 112.41 -6.83Q111.73 -6.83 111.20 -6.52Q110.68 -6.20 110.39 -5.62Q110.10 -5.05 110.10 -4.30Q110.10 -3.55 110.39 -2.98Q110.68 -2.41 111.21 -2.09Q111.73 -1.77 112.41 -1.77Q113.09 -1.77 113.63 -2.09Q114.16 -2.41 114.45 -2.98Q114.73 -3.55 114.73 -4.30ZM116.78 -8.61H119.15L121.31 -0.74L119.95 -0.74L122.26 -8.61H124.34L126.71 -0.74L125.27 -0.73L127.41 -8.61H129.56L126.99 0.00H124.94L122.40 -7.62H123.77L121.43 0.00H119.35Z";       // "Verify on Webflow"

  // --- seal path data (verbatim from Badge.html) --------------------------
  const CB_SEAL = "M1736 3129 c6 -10 -37 -40 -48 -33 -4 3 -6 -1 -3 -8 3 -7 -15 -33 -40 -57 -25 -24 -45 -47 -45 -52 0 -5 -7 -9 -15 -9 -8 0 -15 -5 -15 -11 0 -6 -7 -9 -15 -5 -8 3 -14 0 -12 -7 1 -7 -4 -11 -11 -9 -8 1 -11 -2 -8 -6 3 -5 -2 -19 -12 -30 -16 -19 -30 -20 -195 -21 -98 0 -182 -3 -188 -6 -5 -4 -9 -82 -9 -181 0 -168 -8 -223 -31 -209 -5 4 -9 1 -9 -5 0 -6 -4 -8 -10 -5 -6 4 -7 -1 -3 -11 5 -14 3 -16 -11 -11 -10 4 -15 3 -11 -3 8 -12 -96 -121 -107 -113 -5 2 -7 -1 -6 -9 2 -7 -5 -12 -14 -12 -11 1 -14 -4 -10 -14 4 -11 1 -14 -11 -9 -11 4 -14 2 -10 -8 3 -8 -2 -17 -10 -21 -27 -10 7 -104 38 -104 6 0 20 -9 30 -20 10 -11 15 -20 10 -20 -4 0 -2 -7 5 -15 7 -8 16 -13 20 -10 8 5 61 -51 54 -58 -6 -6 64 -67 76 -67 6 0 10 -74 10 -189 l0 -188 31 -7 c17 -3 105 -6 195 -6 94 0 164 -4 164 -9 0 -15 51 -72 60 -66 4 3 13 -2 20 -10 7 -8 9 -15 5 -15 -4 0 -2 -7 5 -15 7 -8 16 -12 21 -9 5 3 13 -5 18 -18 10 -26 75 -90 106 -105 22 -11 85 9 85 26 0 13 50 71 58 68 4 -1 8 3 10 8 7 20 35 44 45 38 6 -3 7 -1 3 5 -4 7 -1 12 9 12 9 0 14 3 11 8 -7 11 16 36 47 49 15 7 27 17 27 23 0 6 64 10 180 10 136 0 182 3 185 13 3 6 6 93 7 192 2 129 6 180 15 180 12 0 28 13 28 23 0 11 58 72 63 67 10 -10 31 17 25 32 -4 11 -2 14 5 9 6 -3 16 3 22 14 6 11 15 18 21 15 5 -4 9 1 9 9 0 9 3 15 8 14 4 -1 21 12 39 30 17 17 26 32 20 32 -8 0 -7 4 1 12 18 18 15 36 -8 43 -11 3 -20 12 -20 19 0 7 -12 22 -26 32 -15 10 -30 24 -35 29 -42 50 -67 73 -81 78 -10 4 -18 13 -18 22 0 8 -6 15 -13 15 -7 0 -21 15 -32 33 -17 28 -20 56 -23 208 l-4 177 -64 7 c-35 4 -109 3 -164 -1 -86 -6 -107 -4 -140 11 -22 10 -40 23 -40 30 0 7 -12 21 -26 31 -15 10 -32 25 -38 32 -39 46 -66 71 -85 82 -13 6 -20 14 -17 17 12 13 -37 47 -69 48 -19 1 -32 -2 -29 -6z";
  const CB_CHECK = "M1940 2430 c0 -5 -6 -9 -12 -7 -7 1 -12 -6 -12 -15 1 -10 -2 -18 -7 -18 -18 0 -160 -150 -153 -162 4 -7 3 -8 -4 -4 -7 4 -12 3 -12 -3 0 -6 -12 -14 -26 -17 -19 -5 -22 -9 -12 -15 7 -5 8 -9 2 -9 -5 0 -23 14 -39 30 -16 17 -25 30 -20 30 5 0 0 6 -10 14 -11 8 -23 12 -26 10 -4 -2 -6 4 -5 13 2 25 -30 27 -53 4 -12 -12 -25 -21 -31 -21 -5 0 -10 -5 -10 -11 0 -5 -4 -8 -8 -5 -4 2 -8 -5 -7 -17 0 -14 31 -54 83 -107 45 -47 90 -93 99 -102 18 -20 33 -23 33 -8 0 6 6 10 14 10 18 0 35 21 39 51 2 13 10 24 18 25 33 2 38 5 44 24 3 11 12 20 18 20 14 0 65 53 83 87 7 13 8 26 3 32 -6 8 -5 8 3 1 7 -5 15 -10 19 -10 15 0 89 77 89 92 0 26 -11 48 -21 42 -5 -3 -9 0 -9 6 0 14 -40 49 -57 50 -7 0 -13 -4 -13 -10z";
  const CB_W = "M1080 0L735.385 673.684H411.695L555.915 394.481H549.444C430.463 548.934 252.941 650.61 -0.000976562 673.684V398.344C-0.000976562 398.344 161.812 388.787 256.938 288.776H-0.000976562V0.0053214H288.77V237.515L295.252 237.489L413.254 0.0053214H631.644V236.009L638.125 235.999L760.555 0H1080Z";
  const G = "translate(0,450) scale(0.1,-0.1)";
  const SVGNS = 'http://www.w3.org/2000/svg';

  // --- scoped CSS (badge only; namespaced; nothing leaks to the page) -----
  const CSS = [
    ".webflow_badge{--wfb-hover:#8f8f8f;position:absolute;top:50vh;right:max(5vw, calc((100vw - 120rem) / 2));left:auto;bottom:auto;transform:translateY(-50%);z-index:100;transition:opacity .3s ease;text-decoration:none;-webkit-tap-highlight-color:transparent}",
    // Scroll fade (ALL breakpoints): JS toggles .wfb-faded as the page scrolls
    // past the first viewport; the badge fades back in when the first 100vh
    // returns to view. Opacity only — positioning/transform are untouched.
    ".webflow_badge.wfb-faded{opacity:0;pointer-events:none}",
    ".webflow_badge .wfb-corner{display:flex;align-items:center;justify-content:center;width:auto;background:#080808;border:none;border-radius:12px;padding:0;box-sizing:border-box;margin:0 auto}",
    ".webflow_badge .wfb-vlockup{display:flex;flex-direction:column;align-items:center;gap:13px}",
    ".webflow_badge .wfb-vsvg{display:block;overflow:visible}",
    ".webflow_badge .wfb-hsvg{display:none;overflow:visible}",
    ".webflow_badge .wfb-vword{transform-box:fill-box;transition:opacity .4s ease,transform .55s cubic-bezier(.22,.9,.24,1)}",
    ".webflow_badge .wfb-vword.wfb-from{fill:#fff;opacity:1;transform:translateX(0)}",
    ".webflow_badge .wfb-vword.wfb-to{fill:var(--wfb-hover);opacity:0;transform:translateX(-7px)}",
    ".webflow_badge .wfb-seal{position:relative;flex:none;display:inline-block;width:30px;height:30px}",
    ".webflow_badge .wfb-seal-bg{position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .45s ease}",
    ".webflow_badge .wfb-glyphs{position:absolute;inset:0;display:grid;place-items:center}",
    ".webflow_badge .wfb-tween{display:block;transform:scale(1.42);transition:transform .45s cubic-bezier(.22,.9,.24,1)}",
    ".webflow_badge .wfb-tween path{fill:#146EF5;transition:fill .45s ease}",
    // Hover is DESKTOP-ONLY (≥992px). On tablet/landscape/mobile (≤991px) hover
    // is unreliable on touch and can stick, so the badge stays at REST there
    // (blue W, "Certified Partner") — the JS morph is gated to ≥992px too (see
    // runSeal). On hover the Webflow W transforms into the verified
    // seal-with-tick: the seal blooms in (opacity), the label crossfades, the
    // glyph morphs W→check (JS), shrinks to fit the seal (scale 1.42→1), and
    // recolours blue→white.
    "@media (min-width:992px){" +
      ".webflow_badge .wfb-corner:hover .wfb-vword.wfb-from{opacity:0;transform:translateX(7px)}" +
      ".webflow_badge .wfb-corner:hover .wfb-vword.wfb-to{opacity:1;transform:translateX(0)}" +
      ".webflow_badge .wfb-corner:hover .wfb-seal-bg{opacity:1}" +
      ".webflow_badge .wfb-corner:hover .wfb-tween{transform:scale(1)}" +
      ".webflow_badge .wfb-corner:hover .wfb-tween path{fill:#fff}" +
    "}",
    "@media (prefers-reduced-motion:reduce){.webflow_badge .wfb-seal-bg,.webflow_badge .wfb-tween,.webflow_badge .wfb-tween path,.webflow_badge .wfb-vword{transition:none}}",
    // ≤767px (landscape + mobile): horizontal lockup, scaled down a little
    // (0.85), anchored bottom-LEFT (left:5vw) at bottom:50px within the FIRST
    // 100vh (absolute, scrolls away). The scale origin is the bottom-left
    // corner, so shrinking keeps the lockup glued to that anchor. The seal is
    // NOT rotated. (The scroll fade is global — see .wfb-faded in the base CSS.)
    "@media (max-width:767px){" +
      ".webflow_badge{top:calc(100vh - 50px);bottom:auto;left:5vw;right:auto;transform:translateY(-100%)}" +
      ".webflow_badge .wfb-corner{padding:0;transform:scale(0.85);transform-origin:bottom left}" +
      ".webflow_badge .wfb-vlockup{flex-direction:row;gap:10px}" +
      ".webflow_badge .wfb-vsvg{display:none}" +
      ".webflow_badge .wfb-hsvg{display:block}" +
    "}",
    // Per-page override: on a hidden-page slug (contact/call/terms/privacy/
    // cookies), hide the badge entirely at ≤991px (tablet + landscape + mobile).
    // JS adds .wfb-page-hide only on those pages; above 991px (and on every
    // other page) the badge still shows.
    "@media (max-width:991px){.webflow_badge.wfb-page-hide{display:none}}"
  ].join("\n");

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // --- label SVGs: two baked outlines (from + to), crossfaded. Rendered in
  //     BOTH orientations; CSS shows exactly one per breakpoint:
  //       • vertical  (desktop ≥768px): the -90deg group reads bottom-to-top.
  //       • horizontal (≤767px landscape/mobile): the SAME outlines in their
  //         NATIVE orientation (no rotation) so the text reads left-to-right.
  //     Two SVGs (not one CSS-rotated SVG) keep each viewBox exact — rotating
  //     a single SVG via CSS leaves its layout box unrotated, which would
  //     throw off the bottom:50px anchor. The seal is shared and never rotated.
  function labelSVG() {
    const vertical =
      '<svg class="wfb-vsvg" width="20" height="' + LABEL_TRACK + '" viewBox="0 0 20 ' + LABEL_TRACK + '" aria-hidden="true">' +
        '<g transform="translate(14.5,' + LABEL_TRACK + ') rotate(-90)">' +
          '<path class="wfb-vword wfb-from" d="' + LABEL_FROM + '"></path>' +
          '<path class="wfb-vword wfb-to" d="' + LABEL_TO + '"></path>' +
        '</g>' +
      '</svg>';
    const horizontal =
      '<svg class="wfb-hsvg" width="131" height="' + HLABEL_H + '" viewBox="0 ' + HLABEL_TOP + ' 131 ' + HLABEL_H + '" aria-hidden="true">' +
        '<g transform="translate(0.5,0)">' +
          '<path class="wfb-vword wfb-from" d="' + LABEL_FROM + '"></path>' +
          '<path class="wfb-vword wfb-to" d="' + LABEL_TO + '"></path>' +
        '</g>' +
      '</svg>';
    return vertical + horizontal;
  }

  function sealHTML() {
    const bg = '<svg class="wfb-seal-bg" viewBox="86.7 136.5 181.2 180.5" xmlns="' + SVGNS + '">' +
      '<g transform="' + G + '"><path d="' + CB_SEAL + '" fill="#146EF5"/></g></svg>';
    const inner = '<div class="wfb-glyphs"><svg class="wfb-tween" width="20" height="20" viewBox="0 0 100 100" xmlns="' + SVGNS + '"><path></path></svg></div>';
    return '<span class="wfb-seal">' + bg + inner + '</span>';
  }

  // --- sample a glyph path into RING evenly-spaced points in a 100x100 box -
  function sampleRing(d, flipY) {
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:10px;height:10px;';
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    document.body.appendChild(svg);
    const bb = p.getBBox(), total = p.getTotalLength();
    const scale = 80 / Math.max(bb.width, bb.height);
    const ox = (100 - bb.width * scale) / 2, oy = (100 - bb.height * scale) / 2;
    const pts = [];
    for (let i = 0; i < RING; i++) {
      const pt = p.getPointAtLength(total * i / RING);
      const x = (pt.x - bb.x) * scale + ox;
      let y = (pt.y - bb.y) * scale + oy;
      if (flipY) y = 100 - y;
      pts.push([x, y]);
    }
    document.body.removeChild(svg);
    return pts;
  }

  // --- align `to` ring against `from` (best rotation + winding), so the
  //     point-by-point lerp morphs cleanly (replaces flubber for this case).
  function makeMorph(from, to) {
    const N = from.length;
    const rev = to.slice().reverse();
    const seqs = [to, rev];
    let best = null;
    for (let s = 0; s < seqs.length; s++) {
      const seq = seqs[s];
      for (let k = 0; k < N; k++) {
        let d = 0;
        for (let i = 0; i < N; i++) {
          const q = seq[(i + k) % N];
          const dx = from[i][0] - q[0], dy = from[i][1] - q[1];
          d += dx * dx + dy * dy;
          if (best && d > best.d) break; // prune
        }
        if (!best || d < best.d) best = { d: d, seq: seq, k: k };
      }
    }
    const aligned = new Array(N);
    for (let j = 0; j < N; j++) aligned[j] = best.seq[(j + best.k) % N];
    return function (t) {
      let out = '';
      for (let m = 0; m < N; m++) {
        const f = from[m], a = aligned[m];
        out += (m ? 'L' : 'M') + (f[0] + (a[0] - f[0]) * t).toFixed(2) + ' ' + (f[1] + (a[1] - f[1]) * t).toFixed(2);
      }
      return out + 'Z';
    };
  }

  // --- drive the icon glyph: Webflow W (rest) → check/tick (hover). No loop —
  //     it rests on the W and morphs to the tick only while hovered (in concert
  //     with the seal blooming in + the recolour/scale, both CSS). morph(0)=W,
  //     morph(1)=check. Reduced-motion snaps instead of easing.
  function runSeal(pathEl, isHover) {
    const morph = makeMorph(sampleRing(CB_W, false), sampleRing(CB_CHECK, true));
    const snap = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mqDesktop = matchMedia('(min-width:992px)'); // hover only ≥992px
    let cur = 0;
    pathEl.setAttribute('d', morph(0)); // rest = W
    (function frame() {
      const goal = (isHover() && mqDesktop.matches) ? 1 : 0;
      cur += (goal - cur) * (snap ? 1 : 0.14);
      pathEl.setAttribute('d', morph(cur));
      requestAnimationFrame(frame);
    })();
  }

  function setup(host) {
    if (host.getAttribute('data-wfb-init') === '1') return;
    host.setAttribute('data-wfb-init', '1');

    // Hidden-page slugs: tag the badge so CSS hides it at ≤991px.
    if (ON_HIDE_PAGE) host.classList.add('wfb-page-hide');

    // Anchor positioning to the document so position:absolute is relative to
    // the page (not a Webflow ancestor). The badge is out of flow, so moving
    // it has no layout impact; this keeps placement consistent everywhere.
    if (host.parentNode !== document.body) document.body.appendChild(host);

    // Wire the badge as a link to BADGE_HREF, opening in a new tab. Only an
    // anchor can navigate: the auto-created host is an <a> (see init), and any
    // author-placed <a class="webflow_badge"> is given the same href/target.
    if (BADGE_HREF && host.tagName === 'A') {
      host.setAttribute('href', BADGE_HREF);
      host.setAttribute('target', '_blank');
      host.setAttribute('rel', 'noopener noreferrer');
    }

    // Readable name: the label is SVG outlines (aria-hidden), so the host has no
    // text a machine or screen reader can read. A non-anchor host needs role=img
    // for the name to count.
    host.setAttribute('aria-label', 'Certified Webflow Partner');
    if (host.tagName !== 'A') host.setAttribute('role', 'img');

    // Icon FIRST, label SECOND — matches the official badge (W/seal on top,
    // "Certified Partner" below). Desktop column = icon-top; mobile row =
    // icon-left.
    host.innerHTML =
      '<span class="wfb-corner">' +
        '<span class="wfb-vlockup">' + sealHTML() + labelSVG() + '</span>' +
      '</span>';

    const corner = host.querySelector('.wfb-corner');
    let hover = false;
    corner.addEventListener('pointerenter', function () { hover = true; });
    corner.addEventListener('pointerleave', function () { hover = false; });

    const seal = host.querySelector('.wfb-tween path');
    if (seal) runSeal(seal, function () { return hover; });
  }

  // ALL breakpoints: fade the badge out once the page scrolls past the first
  // viewport, and fade it back in when the first 100vh returns to view. The
  // badge stays position:absolute (it still scrolls with the page) — this only
  // toggles the .wfb-faded opacity class (CSS handles the smooth transition).
  // A small hysteresis band (show <10vh, hide >20vh) prevents flicker at the
  // boundary. rAF-throttled + passive.
  function attachScrollFade(hosts) {
    let hidden = false, ticking = false;
    function setHidden(v) {
      if (v === hidden) return;
      hidden = v;
      for (let i = 0; i < hosts.length; i++) hosts[i].classList.toggle('wfb-faded', v);
    }
    function apply() {
      ticking = false;
      // On the homepage, home.js drives the badge fade in lock-step with the hero
      // scroll choreography — yield to it so the two never fight.
      if (window.__cagdasHeroFadesBadge) return;
      const y = window.pageYOffset || document.documentElement.scrollTop || 0;
      const vh = window.innerHeight || 1;
      if (y > vh * 0.2) setHidden(true);        // scrolled past first 100vh -> fade out
      else if (y < vh * 0.1) setHidden(false);  // first 100vh back in view -> fade in
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(apply); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    apply(); // set the correct state on load
  }

  function init() {
    if (BADGE_HIDDEN) {
      // Render nothing; also hide any author-placed .webflow_badge element.
      if (!document.getElementById(STYLE_ID)) {
        const s = document.createElement('style');
        s.id = STYLE_ID;
        s.textContent = '.webflow_badge{display:none}';
        (document.head || document.documentElement).appendChild(s);
      }
      return;
    }
    injectStyles();
    const hosts = document.querySelectorAll(TARGET);
    if (!hosts.length) {
      // No .webflow_badge on the page — create one so the badge needs zero
      // Webflow setup. It's an <a> when BADGE_HREF is set (clickable link,
      // wired in setup), else a plain div. An author-placed element is used
      // as-is when present (this branch is skipped).
      const created = document.createElement(BADGE_HREF ? 'a' : 'div');
      created.className = 'webflow_badge';
      (document.body || document.documentElement).appendChild(created);
      setup(created);
      attachScrollFade([created]);
      return;
    }
    for (let i = 0; i < hosts.length; i++) setup(hosts[i]);
    attachScrollFade(Array.prototype.slice.call(hosts));
  }

  // Loaded with `defer` or in the footer, so the DOM is already parsed.
  init();
})();
