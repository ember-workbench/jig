---
'@jig-ts/core': patch
---

A blocked `XMLHttpRequest` now ends as a real network error does: `readyState` becomes 4, and the `readystatechange` and `loadend` events come. Before, only the `error` event came, so code that waits for one of the others never ended.
