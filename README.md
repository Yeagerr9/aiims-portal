# AIIMS Raipur Staff Compliance Portal

An administrative portal for maintaining staff undertaking records, departmental compliance summaries, CSV imports/exports, and an append-only audit trail.

## Technology

- React 19 and Vite
- Firebase Authentication with institutional administrator claims
- Cloud Firestore with repository-managed security rules
- Self-hosted Node.js undertaking API with private server-side file storage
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

A push to `main` runs validation and publishes the website to Firebase Hosting. The release workflow does not configure or deploy Firebase Cloud Storage, Firestore rules, or Firebase Authentication settings. It therefore does not require a Firebase Blaze upgrade.

The production workflow leaves existing Firestore rules and staff records untouched. It also does not create or provision the private server, storage volume, DNS record, TLS certificate, reverse proxy, or firewall rules.

Employee name, employee ID and department are submitted declarations, not proof of employment. The administrator must compare the institutional email and employee ID against approved staff/HR records before accepting a document.

## Employee undertaking submissions

The employee-facing page is available at `/submit-undertaking`. Employees register or sign in with an `@aiimsraipur.edu.in` account, verify that email, enter their name/employee ID/department, and upload a signed PDF, JPG or PNG document (maximum 10 MB).

Undertaking documents are sent to a separately hosted Node.js API in the institutionally approved server environment. The API verifies Firebase ID token signatures and claims, checks the verified institutional email domain, validates file signatures and size, and stores files under a private server-side data directory outside the website's public web root. Employees can list and preview only their own documents. The authorised administrator can list and review submissions through the portal. Review events are written to a hash-linked JSONL audit file.

The employee API does not read or write Firestore. Existing Firestore collections, staff records and `firestore.rules` are unchanged. The server does not expose a public file URL and does not provide a client delete endpoint.

### Server setup and production readiness

See [server/README.md](server/README.md) for Node.js API setup, environment variables, HTTPS reverse-proxy configuration, access-control checks, and deployment steps.

Configure the GitHub Actions repository variable `VITE_SUBMISSIONS_API_BASE` with the HTTPS origin of the approved private API server. When this value is absent, the website intentionally disables online uploads and displays a notice; it does not fall back to Firebase Storage.

Before accepting real employee documents, AIIMS must approve the hosting server, private storage volume, access model, retention period, encryption, backups and restore procedures, monitoring, TLS configuration, firewall access, and incident-response arrangements. Employee-declared name, employee ID and department are not proof of employment; administrators must validate them against approved HR/staff records.
