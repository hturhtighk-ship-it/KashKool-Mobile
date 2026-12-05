# Changelog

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
