# Review rules

## How this file is read

- `/code-review` reads `REVIEW.md` from origin's default branch only. An edit counts after it merges there.
- This file lives on the base branch and is never edited in the pull request it judges. Change a rule in its own pull request.
- If git does not know origin's default branch, the review skips this file and says so. Fix: `git remote set-head origin --auto`.

## Flag

- A color, spacing, type, radius, shadow or motion value that bypasses the project's token source (`decisions/decisions.md` names the source).
- An interactive element this change adds or edits that lacks any of: default, hover, focus, active, disabled.
- A keyboard path that no longer works, or focus that is not visible.
- Motion with no reduced-motion path.
- Placeholder or invented content in a shipped surface.
- A secret, key or token in the diff.

## Skip

- Generated files, lockfiles and build output.
- Formatting that a tool in this repo already enforces.

## Project rules

<!-- Add rules this repo needs, one per line. Each names what to flag and why. -->
