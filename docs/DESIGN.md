# Design direction

The owner delegated the visual choice for this preview. ResourceFitLens uses ink surfaces, cool blue accents, and a light counterpart. A semantic budget table leads into a focused per-cell evidence panel. Baseline and candidate remain explicit. The primary question is “At which tested budget did behavior change?”

The app, CLI, README banner, and matching site share concise language and a consistent palette. The website embeds the actual inspector, with its evidence source labeled. Previous-brand raster captures were removed during the rename. New screenshots must come from the running application, not edited images or mockups.

Use text and icons alongside status color, visible keyboard focus, semantic tables and headings, Ctrl/Cmd+K search, arrow-key tabs, reduced motion, bounded code regions, and Radix dialog focus handling. On mobile, preserve the comparison and move detail below; avoid page-level horizontal scrolling. Keep exports reviewable and never present sample data as live measurements.

Text never goes below 12px. Use the rem type tokens in `packages/ui/styles.css` instead of pixel sizes, and keep interactive targets at least 24×24 px. Without a stored choice, the theme follows the system preference.
