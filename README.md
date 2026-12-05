# KashKool

**A bilingual study workspace for planning, focus, and progress.**

KashKool brings a student's weekly schedule, lessons, homework, exams, focus sessions, study systems, notes, flashcards, progress, themes, and study assistant into one place. Account-based cloud sync is optional.

- Arabic and English interface.
- Daily and weekly planning with homework and exam tracking.
- Focus timer and recorded study sessions.
- Study systems, notes, resources, and flashcards.
- Progress summaries and the local study assistant.
- Theme studio, installable web app, and Windows desktop build.
- Optional Firebase account and cross-device sync.

## Documentation

- [الدليل العربي](README_AR.md)
- [Release checklist](RELEASE_CHECKLIST.md)
- [Changelog](CHANGELOG.md)
- [Support](SUPPORT.md)
- [Security reporting](SECURITY.md)
- [Privacy policy maintainer draft — not a user-facing policy](docs/PRIVACY_POLICY_DRAFT.md)

## Development

Requirements: Node.js **22 or newer** and npm.

```bash
npm ci
npm run check
npm test
npm run perf
npm run web:build
```

Firestore rules tests require Java 21 and the emulator test tools:

```bash
npm install --no-save --package-lock=false @firebase/rules-unit-testing@6.0.0 firebase-tools@15.38.1
npm run test:rules
```

The normal Windows installer is built with `BUILD_WINDOWS.bat`, or directly with:

```bash
npm ci
npm run check
npm run dist:win
```

## Release status

The `1.0.0` version line is being prepared on the `release/1.0.0-foundation` branch. A version number in source code is not proof that a public release has shipped. The `v1.0.0` tag and public release should only be created after the automated checks and the manual acceptance checklist have passed. The repository still needs a maintainer-selected license, an approved public privacy notice and terms, an account/data deletion process, and a confirmed support contact.

The tag workflow creates a **draft GitHub Release** with the Windows installer, a web bundle, and SHA-256 checksums. A maintainer must review and publish that draft deliberately.

## Platform notes

- Windows notifications are owned by the Electron main process while the desktop app remains running in the tray.
- Browser/PWA notifications depend on browser permission and service-worker support. A browser-closed push service requires a configured push subscription and server sender; do not assume that a page timer can wake a fully closed browser.
- Firebase Web configuration is public client configuration, not a server secret. Authentication and Firestore Security Rules are the access-control boundary.
- The Windows installer is not currently configured with a publisher code-signing certificate. Windows may show a publisher/SmartScreen warning until a signed release is configured.
