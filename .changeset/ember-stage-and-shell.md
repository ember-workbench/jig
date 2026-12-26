---
'@jig-ts/ember': patch
---

Fixes for the canvas and the shell:

- A story that is replaced while its setup or its play function runs leaves no mock and no step for the new story. A step with no `await` does not fail the new story or the next story test, also when the step itself fails late.
- Each cleanup of a story runs, also after one that throws.
- The Accessibility panel shows the result of the last check only. Two checks at the same time do not fail.
- A `ResizeObserver loop` notice of the browser does not fail the story.
- A link to a story that is not encoded correctly shows an error in the shell. Before, the page stayed empty.
- The panels do not follow the pointer after the browser cancels a drag.
- A story file with no `story` gives the error with its file name.
