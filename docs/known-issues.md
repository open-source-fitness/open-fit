# Known Issues

These are acknowledged bugs, unfinished pieces, or deliberate exclusions in the OpenFit app.

If you find something that isn't here, please [file an issue](https://github.com/open-source-fitness/open-fit/issues/new?template=bug_report.md)!

*Last Updated: Dec 1, 2026*

## Bugs

- Parallel development can lead to SQLite DB migration conflicts
  - During development, when two features being developed in parallel both extend the DB schema via a migration, when those migrations are applied they create conflicts that can cause other branches and worktrees to fail to create the new table, because two separate migrations from different worktrees are both trying to migrate the DB schema to version X.

We know more bugs are out there, so please [report them](https://github.com/open-source-fitness/open-fit/issues/new?template=bug_report.md) when you find them!

## Unfinished pieces and Technical debt

- Distribution
  - Developer Licenses have been acquired, but deployment to test build platforms like Firebase or Testflight have not begun yet.
- UI
  - Currently the UI is completely AI generated. The [`hallmark` agent skill](https://github.com/Nutlope/hallmark) was used to generate a better UI than standard agentic output, but it still needs more personal touch and crafting for a polished UX.
- Workout and exercise catalog data storage
  - The physical storage methods for workout data and exercise catalog have not been thoroughly investigated for efficiency yet. The current implementation is the MVP version, so it is not necessarily the best solution to keep app size small and performance fast. It is unknown exactly how large the app will be as workout data and saved templates accumulate.
  - These elements need to be audited and compared with alternative options soon after the MVP is finalized.

## Deliberate exclusions

For the time being, the following common features have been excluded from the roadmap to focus on the core feature of the app:
- Workout sharing/collaboration feature
- Height/weight input to cater training suggestions
- AI assistant features

This does not mean the app will never have these features, but for now they are being left out.
