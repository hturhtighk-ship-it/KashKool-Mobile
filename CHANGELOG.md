# Changelog

## Unreleased — the Store

### Fixed

- Opening the Store no longer repaints the whole application. The Store theme was applied again on every render, which restyled every surface and read like a browser refresh.
- The Store wallet counts every minute the learner earned. The study log keeps only the latest sessions, so minutes that were already spent on a theme used to fall out of the balance and leave a wallet that could never refill.
- Clearing the account clears the Store with it. The old record stayed in memory and was written back to disk on the next render, together with a phantom charge.
- Deleting a local account removes every record of that account, including the Store and the earned minutes.
- A restored or stored Store record is checked against the themes the Store knows and against the themes the account owns. A backup can no longer apply a paid theme that was never bought, nor drop a purchase while keeping the minutes it cost.
- A hidden theme cannot be bought, even through a stale card or a crafted button.
- A theme the learner cannot afford yet explains the missing study time instead of turning into a grey button.
- The light and dark control says that a Store theme keeps its own colours, instead of storing a preference the screen does not follow and that could never be undone.
- The header shows the application name. The brand name and the "Title" field label shared one key, and the field label won.
- The local account list is filled and shown when the account dialog opens, so switching and deleting an account is reachable.
- The classic theme follows the system in automatic mode, like the artwork it paints. A forced dark palette left a light page with the text colour of the dark palette, and the Store heading disappeared into it.

### Changed

- The offline shell invalidates itself. The cache identity carries a stamp of the shell content, so every build that changes the shell installs a new worker and precaches the current files instead of serving the build of the first run for ever.
- A new build announces itself with a small notice. The page is never reloaded by the notice; the reload happens only when the learner asks for it, and only when the page is quiet enough.

## 1.0.0 — release preparation

This entry describes the first stable release candidate line. It does not mean the public GitHub Release has been published.

### Product scope

- Bring daily and weekly schedules, lessons, homework, exams, focus sessions, study systems, progress, notes, resources, flashcards, themes, and the study assistant into one bilingual application.
- Keep cloud accounts and cross-device synchronization optional.
- Retain the Windows desktop tray experience and the installable web application.

### Release foundation

- Align application and lockfile version metadata at `1.0.0`.
- Set a documented Node.js baseline and use lockfile-based dependency installation for Windows packaging.
- Correct service-worker offline behavior: only document navigations fall back to the app shell, cached files are returned exactly, and missing offline assets produce an explicit unavailable response.
- Add focused service-worker tests for installation, activation, offline behavior, caching, and notification interactions.
- Expand project checks to validate release metadata, manifest icons, cache version, and release documentation.
- Add a repeatable release workflow that prepares a draft instead of silently publishing a public release.

### Reliability and data protection hardening

- Add a shared, testable cloud-sync core for account scoping and version comparisons.
- Preserve newer local deletion tombstones during startup reconciliation and manual cloud pulls, instead of restoring stale cloud copies after a reload.
- Make the legacy global custom-theme setting eligible for cross-device sync, and permit its key shape in Firestore rules.
- Tighten Firestore manifests and chunk documents to exact field sets and internally consistent deleted/normal/chunked states.
- Reject timestamps more than five minutes ahead of server time and enforce a strict chunk-index limit.
- Add regression coverage for cloud-sync decisions and Firestore boundary cases.
- Validate backup JSON before mutating application state, preserve collections omitted by older backups, cap restore files at 25 MB, and ask for confirmation before replacing local study data.
- Add privacy-aware issue forms, security reporting guidance, a support guide, and a maintainer-only privacy inventory draft.

### Existing capabilities carried into 1.0

- Study planning and task forecasts.
- Exam readiness and schedule conflict assistance.
- Study-session start from a planned study block.
- Focus intelligence and local learning memory.
- Arabic/English interface and multiple themes.
