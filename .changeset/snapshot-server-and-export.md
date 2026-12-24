---
'@jig-ts/snapshot': patch
---

Fixes for the screenshots and the design system export:

- The server gives only files of the build folder. A bad address, such as `//` or `/%`, does not stop it.
- The server closes when the browser does not start.
- The export takes a theme whose name has a space, and a story that links to an address with a bare `%`.
- `components/bundle.css` keeps the tokens and the images that a component class sets for itself.
- `jig-snapshot` refuses a `--max-diff` that is not a number from 0 to 1.
