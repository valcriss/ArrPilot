# Design direction

The [interface specification](docs/specifications/16-web-interface.md) is authoritative. The [approved fixture reference](docs/prototypes/README.md) records the first visual decisions. The shared primitives live in [packages/ui](packages/ui/README.md).

Prefer compact admin navigation, readable tables and quiet slate surfaces; make covers prominent in the library, not in operational screens. Use semantic state colors with text or icons, modest radii and local assets. A screen should work with keyboard, zoom, light/dark themes and French or English labels.

Prototype dashboard, library, queue, instance setup, health and MCP selection with synthetic data. Capture desktop and narrow mobile states, including loading, empty, error and partial results. The maintainer reviews the screens and visual identity before they are generalized. Never present fixture screens as production features.
