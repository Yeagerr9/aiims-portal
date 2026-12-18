# AIIMS Raipur Staff Compliance Portal

An administrative portal for maintaining staff undertaking records, departmental compliance summaries, CSV imports/exports, and an append-only audit trail.

## Technology

- React 19 and Vite
- Firebase Authentication with institutional administrator claims
- Cloud Firestore with repository-managed security rules
- Browser-native CSV import/export (no spreadsheet parser dependency)

## Local development

```bash
npm ci
npm run dev
npm run lint
npm run build
```

## Firebase authentication and access control

The browser Firebase configuration identifies the Firebase project; its API key is not a substitute for access control. This portal only grants application access when the signed-in user's Firebase ID token contains both:

- `admin: true`
- `organization_id: "aiims_raipur_main_db"`

These claims must be assigned only by a trusted server or administrator environment using the Firebase Admin SDK. Never allow a user to set their own claims from the browser. For an existing administrator, an authorized operator can preserve existing claims and add the required values:

```js
const user = await admin.auth().getUser(uid);
await admin.auth().setCustomUserClaims(uid, {
  ...user.customClaims,
  admin: true,
  organization_id: 'aiims_raipur_main_db',
});
```

After claims are updated, the user must sign out and sign in again (or refresh the ID token) before the portal recognises the role. Remove these claims promptly when access is revoked.

### Firestore rules

The repository includes `firestore.rules`, and `firebase.json` points to it. The rules:

- Require the administrator and institution claims for all staff data access.
- Permit staff record read/write only in the three explicitly supported legacy collection layouts.
- Permit audit-log reads and creates only; audit-log update/delete are denied.
- Deny access to every other collection by default.

Review the live Firebase project and the actual data paths before deploying. Deploy the rules separately after institutional approval:

```bash
firebase deploy --only firestore:rules --project aiims-compliance-portal
```

This deployment is not performed automatically by the Hosting workflows. Verify rules with an authorized administrator and a non-admin test account before production use. Also review Firebase App Check, authorized domains, usage monitoring, backups, recovery, data retention, and incident handling.

The application reads the configured direct collection paths and chooses a writable source only after all configured path listeners have resolved. It no longer uses broad collection-group reads. Do not consolidate legacy collections without a separately planned and verified migration.

## Import and export

- Staff imports and exports use CSV.
- Imports are limited to 5 MB and 10,000 data rows.
- The Email column is required. New staff rows also require First Name, Last Name, and Department.
- Blank optional cells preserve existing record values. Duplicate emails and invalid rows are skipped and counted.
- The application previews import counts before writing. Each committed batch includes its audit event in the same Firestore write batch, and interrupted imports report how many records were committed.
- The export escapes formula-leading values to reduce spreadsheet formula-injection risk.
- A starter template is available at `docs/staff-import-template.csv`.

CSV exports can contain personal information. Store and share them only through institutionally approved channels.

## Validation and dependency maintenance

The GitHub Actions validation workflow runs `npm ci`, reports npm audit findings, and validates lint/build against the committed lockfile. The dependency lockfile is reviewed and committed with code changes; CI is read-only. A passing build does not replace dependency or runtime security review.

## Deployment

Pull requests deploy to a Firebase Hosting preview. Merging to `main` does **not** automatically publish to the live Hosting site. Live release is a separate, manually dispatched GitHub Actions workflow and is restricted to the `main` branch. The workflow requires the exact confirmation value `DEPLOY` and uses the GitHub `production` environment; configure required reviewers for that environment in repository settings where available.

Before a live release, an authorized operator must:
1. Assign the required Firebase custom claims to approved administrator accounts using the Firebase Admin SDK.
2. Review the actual production Firestore data paths and deploy `firestore.rules`.
3. Test permitted access with an approved administrator and denied access with a non-admin account.
4. Confirm recovery/backup arrangements and obtain the required institutional release approval.

The Hosting deployment workflow does not deploy Firestore rules or provision custom claims. Do not run the live deployment until these checks are complete.
