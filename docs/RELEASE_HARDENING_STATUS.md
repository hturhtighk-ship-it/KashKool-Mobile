# KashKool 1.0 Hardening — Implementation Status

This document tracks work on the hardening/1.0-account-privacy-notifications-ui branch. It distinguishes code changes from checks that still require the real Firebase project or physical devices.

| Priority | Workstream | Branch implementation | Verification still required |
| --- | --- | --- | --- |
| P0 | Privacy & Account Deletion | Added current-password reauthentication, Firestore record/chunk deletion in batches, Firebase Auth deletion, and current-device account-data cleanup. Added warnings about offline copies on other devices. | Production Firebase test account, partial-failure test, approved legal policy, operator/contact/retention/jurisdiction details. |
| P0 | Security Audit | Added SECURITY_AUDIT_1.0.md with source-level controls, findings, and release blockers. | Firebase Console settings, deployed rules, dependency review, and manual penetration/security testing. |
| P1 | Notification Engine V2 | Added a main-process multi-reminder scheduler and preload bridge. Updating one reminder no longer cancels unrelated timers. | Windows tray tests and notifications on a real Windows installation. |
| P1 | Automated UI Testing | Added Playwright Chromium smoke tests for page navigation, onboarding replay, mobile viewport, asset loading, and uncaught page errors. Added a CI job. | CI run must complete successfully; manual visual review remains necessary. |
| P1 | Sync Reliability | Added a durable metadata outbox so pending edits and deletion tombstones survive reloads; added unit tests for acknowledgement and restoration. | Emulator and two-device online/offline tests; real power-loss/browser-kill tests. |
| P1 | Performance Optimization | Re-enabled Chromium background throttling while the Electron window is hidden, and moved reminder ownership into the main process. | Long-session memory/CPU measurements on Windows and a mid-range Android phone. |
| P2 | Interactive Onboarding | The existing seven-step first-run tour and replay control were already present. The new UI smoke test exercises the replay path rather than duplicating the feature. | Human usability review in Arabic and English. |

## Release gate

A passing CI run does not complete manual device verification or provide legal approval. Keep the 1.0 release blocked until the privacy notice is approved and the P0 operational checks in RELEASE_CHECKLIST.md are complete.

## Latest automated verification — 6 December 2026

The hardening branch is covered by draft pull request #12. CI run 47664443880 completed successfully:

- Project checks, unit tests, asset budget, and web bundle: passed.
- Firestore security rules emulator: passed.
- Chromium UI smoke tests: passed.
- Windows x64 installer build: passed.
- Dependency audit report: passed with 0 critical, 0 high, and 11 moderate advisories.
- The dedicated patched-dependency Windows build also completed and produced the audited installer artifact.

The lockfile now resolves `cross-spawn@7.1.2` and `tar@8.1.3`. The remaining moderate npm findings are in the Electron build-tool dependency tree; a forced npm fix was avoided because npm proposed a breaking downgrade of electron-builder.

CI success does not close the manual release gates below. The privacy policy still requires real maintainer/operator details and review, and account deletion, cross-device sync, background reminders, and long-session performance still need hands-on testing with disposable Firebase accounts and physical Windows/Android devices.
