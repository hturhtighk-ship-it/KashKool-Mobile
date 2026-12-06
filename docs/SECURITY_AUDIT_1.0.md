# KashKool 1.0 — Security Audit (Source Review)

**Status:** Source-level review; not a penetration test, not a Firebase-console audit, and not proof that production rules match this repository.

## Scope reviewed

- Firestore rules and the existing emulator rule tests.
- Firebase Authentication and the client-side account/sync implementation.
- Electron main/preload process boundaries and local static-file server.
- Service worker, reminder scheduling, and build/test workflow.
- Account deletion flow added on the hardening branch.

## Controls observed in source

1. Firestore access is deny-by-default outside /kashkoolUsers/{uid}/records/{recordId}. The signed-in UID must match the owner path. Manifest and chunk documents have strict allow-lists and bounded field sizes.
2. Rule tests exercise unauthenticated access, cross-account reads/writes/deletes, malformed payloads, chunk boundaries, and accepted owner operations.
3. Electron BrowserWindow enables contextIsolation, disables nodeIntegration, and uses sandboxing. IPC handlers verify that the sender origin is the app's local origin.
4. The Electron local server permits only GET/HEAD, confines resolved paths to the app directory, and checks real paths to prevent symlink escapes.
5. The Firebase Web API configuration in the client is public application configuration, not a service-account credential. Security depends on Authentication, Firestore Rules, and production project configuration; do not add private service-account keys to this repository or the browser build.
6. The account deletion action reauthenticates the current user, deletes that UID's Firestore records in bounded batches, then deletes the Authentication identity. It only removes account-scoped local data from the device performing the action.

## Findings and required follow-up

| Priority | Finding | Required action |
| --- | --- | --- |
| P0 | Local study data and sync metadata live in browser/Electron localStorage. They are not encrypted by this application at rest. | Explain the local-storage model in the final privacy/security notice; protect the device account and OS profile. Do not store passwords or access tokens in app-owned localStorage. |
| P0 | The username-only identity is implemented as a synthetic email address and has no normal email password recovery. | Provide a safe recovery/support policy before public launch, or clearly disclose that lost passwords cannot currently be recovered. |
| P0 | The repository privacy notice is still a maintainer draft with missing operator, contact, retention, processor, jurisdiction, and age-policy decisions. | Keep public registration/release blocked until real maintainer details are supplied and the policy is reviewed. |
| P0 | The client cannot remotely erase another device's offline localStorage, browser profile, or exported backup. | Disclose this limitation in the deletion confirmation and final policy; test signed-in and offline devices separately. |
| P1 | Firebase Console settings are outside this repository. This review cannot verify Authentication providers, authorized domains, Firestore region, App Check, quotas, logs, backups, or deployed rule version. | Verify these settings in the actual Firebase project. Enable App Check where compatible and monitor abuse/quota use before broad public exposure. |
| P1 | A client-side deletion flow cannot guarantee provider backup erasure or legal retention timelines. | Confirm Firebase/provider backup retention and define deletion/backup handling in the approved notice. |
| P1 | There is no server-side Push sender/subscription lifecycle in this source. A Service Worker push handler alone does not prove push delivery after the browser is fully closed. | Do not advertise closed-browser push until a trusted sender, subscription storage, authorization, cleanup, and end-to-end tests exist. |

## Operational verification still required

- Deploy firestore.rules to the intended Firebase project and compare the deployed rules with this file.
- Run npm run test:rules against the emulator and perform a disposable two-account production smoke test.
- Verify Firebase App Check and API restrictions, authorized domains, project data region, logging/retention, and backup controls in the console.
- Test account deletion with one disposable account containing both ordinary manifests and multi-part chunk records.
- Check the release bundle for accidental private keys, credentials, user data, debug dumps, or local paths.
- Perform a separate dependency vulnerability review and a manual Electron/Android test. The review above does not replace either.

## Conclusion

The repository has useful baseline isolation and Firestore ownership controls, but KashKool is **not yet cleared for a public 1.0 release**. The remaining P0 policy/operator decisions and production Firebase verification are release blockers. UI and unit tests are supporting evidence, not a security certification.

## Dependency audit follow-up — 6 December 2026

The release branch now pins the vulnerable transitive build-tool dependencies to patched versions:

- `cross-spawn@7.1.2` replaces the critical affected version.
- `tar@8.1.3` is enforced through the root npm override so all resolved copies use the patched release.

The branch's CI dependency audit reports **0 critical, 0 high, and 11 moderate advisories**. The remaining moderate findings are in the Electron packaging/build dependency tree, including electron-builder and transitive packages such as `@electron/asar`, `@electron/universal`, `glob`, and `minimatch`.

npm's suggested forced remediation would select `electron-builder@25.1.0`, a breaking downgrade from the pinned 26.x toolchain. That forced downgrade was deliberately not applied. Keep the remaining moderate findings documented and revisit them when a compatible upstream release is available; do not claim a clean dependency audit.

The updated Windows x64 installer was built successfully in CI with the patched lockfile. This confirms the build path, not a code-signing certificate, security certification, or production Firebase review.
