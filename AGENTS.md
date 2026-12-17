# jig

Contributor guide: [CONTRIBUTING.md](CONTRIBUTING.md). Gates are in its "The gate" section;
run them, do not assume them.

The plan and every design decision is in the PRD page `docs/prd/2026-12-01-jig-plan/index.html`.
Work proceeds one phase at a time, TDD throughout. Do not reopen a decision recorded there
without asking; if a prototype shows one is wrong, say so and record the change in the plan
(see "Plans and decisions").

## Skillsaw

When working in this repository, use the Skillsaw skills that apply to your task.

## Plans and decisions

The plan is a skillsaw page: one HTML file, and the HTML is the source. It is on the site at
https://ember-workbench.dev/jig/docs/index.html, the knowledge base. Do not write a new plan or ADR
in Markdown.

- To record a change in the plan: edit its section (for example "Changes during the build",
  under Alternatives considered), add a row to its changelog, then run
  `npx @skillsaw/cli prd build docs/prd/2026-12-01-jig-plan/index.html` and
  `npx @skillsaw/cli tree build`.
- A new decision: `npx @skillsaw/cli adr new <slug> --title "<Decision>" --owner "<Deciders>" --prd docs/prd/2026-12-01-jig-plan`.
- Do not edit `docs/prd/index.html`, `docs/index.html` or `docs/*/_assets/`: the CLI writes
  them. `docs/tree.json` places the pages in the knowledge base. Its `up` link goes to the
  Ember Workbench knowledge base.
- The plan came from `JIG_PLAN.md` and keeps its text. A section that the Markdown file did
  not have says "Not recorded in the original plan", so `prd check` reports those sections.

## Prose

Write the site and the guide at about 80% strictness to ASD-STE100 Simplified Technical English:

- Use the active voice. Use the imperative for instructions.
- Use simple, common words: "use", not "utilize"; "show", not "display".
- Keep each sentence under 20 words. Put one action in each sentence.
- Remove fluff, filler adjectives, jokes and ambiguity. Write "do not", not "don't".

Code, commands, identifiers, quoted text and the UI copy of examples stay as they are.
