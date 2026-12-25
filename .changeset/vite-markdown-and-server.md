---
'@jig-ts/vite': patch
---

Fixes for markdown pages and stories, and for the dev server:

- A mustache, a component tag or inline code in a line of text stays in its paragraph. Inline code has no extra space.
- An import in an `imports`, `live` or `story` fence can have its names on many lines.
- A fence keeps each line of its code, also when the code shows a different fence.
- A fence in a list or a quote is highlighted.
- A docs page with an empty `order:` has no order.
- A request for the address `//` does not stop the dev server.
- The dev server prints the `https` address of the Jig page when it uses HTTPS.
