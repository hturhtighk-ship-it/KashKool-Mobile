# KashKool Privacy Notice — maintainer draft (not approved for publication)

> This is an engineering inventory, not a legally reviewed privacy policy. Do not publish it as the final user-facing notice until every maintainer decision below has been completed and the text has been reviewed for the jurisdictions where KashKool will be offered.

## Current data handling visible in the application

- KashKool stores study data and application preferences locally in browser storage. The Windows desktop build uses the Chromium profile belonging to the local application.
- Users can optionally create or sign into a cloud account. The application currently uses Firebase Authentication and Firestore in the Firebase project configured in the release source.
- The cloud sync code writes selected KashKool local-storage records into a user-specific Firestore path. The application includes subjects, timetable entries, homework, links/resources, notes, exams, focus and learning records, flashcards, settings, and other account-scoped application records where those keys are included by the sync scope.
- Firebase Authentication handles password authentication. KashKool does not intentionally place the password in its own local-storage records. The authentication provider processes authentication credentials under its own terms and privacy documentation.
- Local export/restore is available. Backup files may contain personal study information and should be treated as private.
- The app loads Firebase browser SDK files from Google's Firebase CDN when cloud accounts are initialized.
- The current username-only account flow does not offer email-based password recovery.
- The account dialog now includes a self-service deletion flow. It reauthenticates with the current password, deletes the account's Firestore records in batches, and then deletes the Firebase Authentication user. If remote deletion fails part-way through, the app attempts to reconnect the still-valid account so local data can be uploaded again.
- Account deletion clears this device's account-scoped localStorage data and account metadata. It cannot remotely erase offline copies, exported backups, or browser profiles on another device; those devices must reconnect and have their local data removed through a separately verified process.

## Maintainer decisions required before publication

1. Identify the legal operator and provide a real contact address for privacy requests and support.
2. Confirm the hosting provider, Firebase project owner, enabled Firebase products, configured data region, and all third-party processors.
3. Confirm whether Analytics, crash reporting, advertising, telemetry, or other tracking is enabled in the hosting project or deployment layer. Do not infer this from client source alone.
4. Define the exact categories of personal data, purpose, lawful basis, retention period, and deletion/backup lifecycle.
5. Decide the minimum-age policy and any parental/guardian requirements for the intended audience.
6. Provide a practical process for access, correction, export, account deletion, and data deletion requests.
7. Explain local-only data versus cloud-synced data, cross-device sync, and what happens after logout or uninstall.
8. Link the final policy from the application before collecting account registrations.

## Do not publish until verified

The inventory above is based on source-code inspection. It does not prove which Firebase console settings, hosting settings, external processors, or production retention controls are active. The maintainer must verify those operational settings directly and replace this draft with an approved public policy.


## Additional release conditions after account-deletion implementation

- Verify the deletion flow against the production Firebase project and a disposable test account. Confirm that all documents in the per-user records collection (including chunk documents) are removed before the Firebase Authentication identity is deleted.
- Verify failure recovery by simulating a Firestore permission/network failure part-way through deletion. Do not claim that deletion has completed when any remote or offline copy remains.
- Decide and disclose the handling of backups, cached browser data, logs, abuse-prevention records, and Firebase-managed backups. The app cannot promise immediate erasure from provider backup systems without confirming those provider retention controls.
- The public policy must be completed by the project operator, reviewed for the countries where the service is offered, and linked in the app before public account registration. This repository draft is not legal advice and is not an approved policy.
