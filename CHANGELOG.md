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

### Existing capabilities carried into 1.0

- Study planning and task forecasts.
- Exam readiness and schedule conflict assistance.
- Study-session start from a planned study block.
- Focus intelligence and local learning memory.
- Arabic/English interface and multiple themes.
