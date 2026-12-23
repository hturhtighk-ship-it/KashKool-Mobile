# Security Policy

## Reporting a vulnerability

Please do **not** publish exploitable details, private study records, account identifiers, passwords, authentication tokens, or backup files in a public issue.

Open the repository's **Security** tab and use **Report a vulnerability** when GitHub offers private vulnerability reporting. If that option is unavailable, ask the repository maintainer to enable a private reporting channel before sharing technical details. Do not post the exploit publicly while waiting for a private channel.

## Useful report details

- The affected KashKool version or exact commit.
- Platform and runtime (Windows desktop, Android/PWA, browser).
- A minimal reproduction that uses dummy data only.
- The impact and the component involved (authentication, Firestore rules, sync, local storage, Electron IPC, installer, or release pipeline).
- Redacted logs, with all identifiers and tokens removed.

## Supported release status

KashKool 1.0.0 is being prepared on a release branch and has not been published as a public release yet. Until the first stable release is approved, do not assume that a draft tag or pull request is a supported public build.

The maintainer should update this section with the supported-version window and a private response channel before the first public release.
