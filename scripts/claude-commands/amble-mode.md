---
name: amble-mode
description: View or switch the AMBLE project mode (Scaffold or Rigor). Controls which document layer feeds spec generation.
---

# /amble-mode [scaffold | rigor]

Manage which document pipeline AMBLE uses to feed `amble spec generate`.

## Modes

- **Scaffold (Mode 1, default)** — zero-ceremony. Pipeline is `intent.md → specs`. Best for prototypes, exploration, single-developer projects.
- **Rigor (Mode 2)** — full document chain. Pipeline is `BRD → PRD → SRS → specs`. `intent.md` retires to the BRD's `raw/founding-intent.md`. Best for serious initiatives, multi-stakeholder work, regulated industry.

The choice is project-level and checked into git so the team shares it.

## Usage

- `/amble-mode` — show current mode and present a picker
- `/amble-mode scaffold` — switch to (or activate) Scaffold mode
- `/amble-mode rigor` — switch to (or activate) Rigor mode; runs graduation step the first time

## State file

- Path: `specs/.amble/mode`
- Format: a single line containing `scaffold` or `rigor`
- Missing file = `scaffold` (default)
- Checked into git

## How to act

1. **Read current mode.** `cat specs/.amble/mode 2>/dev/null` — if the file is missing or empty, current mode is `scaffold`.

2. **If no argument was passed**, present an `AskUserQuestion` with these two options (annotate the current mode with `(current)` in the label):

   - **Scaffold** — "Zero-ceremony. `amble spec generate` reads only `specs/.amble/intent.md`. No BRD/PRD/SRS layers active. Best for prototypes and small projects."
   - **Rigor** — "Full document chain. `amble spec generate` reads BRD → PRD → SRS context. `intent.md` retires to the BRD's `raw/`. Best for multi-stakeholder, regulated, or long-lived initiatives."

   Use the user's pick as the resolved argument and continue.

3. **If the resolved mode equals current mode**, print one line: `Mode: <mode>. No change.` and stop.

4. **If switching to `scaffold`** (from `rigor`):
   - Write `scaffold\n` to `specs/.amble/mode` (create parent dir if missing).
   - Print:
     ```
     Mode: Scaffold.
     BRD / PRD / SRS documents remain on disk but will no longer be consulted by `amble spec generate`.
     intent.md is the active prompt-context source. Re-enter Rigor mode any time to resume the document chain.
     ```

5. **If switching to `rigor`** (from `scaffold` or activating for the first time):

   a. Write `rigor\n` to `specs/.amble/mode`.

   b. Attempt graduation. Run via Bash:
      ```bash
      amble brd init --seed-from-intent 2>&1
      ```
      Inspect the exit code and output:

      - **Exit 0 (graduation ran successfully)** — print the captured output, then the Rigor pipeline summary (step 5d).
      - **Command not found / unknown subcommand / "no such command 'brd'"** (the BRD CLI hasn't shipped yet in this AMBLE version) — print the graduation checklist (step 5c).
      - **Any other error** — print the error verbatim, then the graduation checklist (step 5c).

   c. **Graduation checklist** (printed when the CLI can't auto-graduate):
      ```
      Mode: Rigor — manual graduation required (BRD CLI not yet available in this AMBLE version).

      When `amble brd` lands (v0.6), run:
        amble brd init <project-name> --seed-from-intent
        amble brd validate <project-name>

      Until then, the manual equivalent is:
        1. mkdir -p brd/<project-name>/{raw,.amble}
        2. cp early-documentation/AMBLE-BRD-Template.md brd/<project-name>/BRD.md
        3. Fill §1, §4.1, §5.1, §6.1 from specs/.amble/intent.md
        4. mv specs/.amble/intent.md brd/<project-name>/raw/founding-intent.md

      Until graduation completes, `amble spec generate` will continue reading intent.md
      (and warn that the project is in Rigor mode without a BRD).
      ```

   d. **Rigor pipeline summary** (always printed after a successful switch to Rigor):
      ```
      Mode: Rigor.
      Pipeline: BRD → PRD → SRS → specs.
      `amble spec generate` will assemble prompt context from SRS Requirements,
      PRD UserStories, and BRD Objectives (in that priority), resolved via the
      cross-graph REFINES_TO chain.
      `intent.md` is no longer the source of truth.
      ```

6. **Commit guidance** — after writing the file, remind the user:
   ```
   `specs/.amble/mode` is project-level state. Commit it so the team shares the mode:
     git add specs/.amble/mode && git commit -m "chore: set AMBLE mode to <mode>"
   ```

## Notes

- Mode switching is reversible and cheap. Documents on disk are never deleted by this command; only the prompt-assembly behavior of `amble spec generate` changes.
- This command does not validate BRD/PRD/SRS quality, run BNF, or render documents. Use `amble brd validate` and `amble brd render` for those.
- If `specs/.amble/` does not exist, run `amble init` first — this command refuses to write into a project that has not been initialized.
