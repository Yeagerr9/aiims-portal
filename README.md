# AIIMS Raipur Staff Compliance Portal

An administrative portal for maintaining staff undertaking records, departmental compliance summaries, spreadsheet imports/exports, and an audit trail.

## Technology

- React 19 and Vite
- Firebase Authentication
- Cloud Firestore
- XLSX import/export

## Local development

```bash
npm ci
npm run dev
npm run lint
npm run build
```

## Firebase configuration and access control

The browser Firebase configuration identifies the Firebase project; its API key is not a substitute for access control. Before operational use, verify all of the following:

1. Firebase Authentication is restricted to approved institutional administrators.
2. Firestore Security Rules enforce authorization for every read, create, update, and delete. Do not rely on hidden UI controls or client-side checks.
3. Only the intended administrator roles can access staff records and audit logs.
4. Firebase App Check, authorized domains, usage monitoring, backups, and recovery arrangements are reviewed and configured as appropriate.
5. Data minimization, retention, audit review, and incident-handling requirements are approved by the institution.

The application currently reads several legacy Firestore collection locations and merges matching records. Review and consolidate these locations only after validating the live database and migration requirements.

## Import and export

- Staff imports use CSV files (maximum 5 MB) with the headers: `First Name`, `Last Name`, `Email`, `Department`, `Phone`, `Position`, and `Status`.
- A starter template is available at `docs/staff-import-template.csv`.
- The application generates XLSX exports; it does not parse uploaded XLS/XLSX workbooks in the browser. This avoids exposing the administrative session to known vulnerabilities in older SheetJS file-reading code.
- Review imported rows before committing large or sensitive datasets. Exports may contain personal information and must be stored and shared only through institutionally approved channels.

## Deployment

Firebase Hosting is configured to publish the Vite build output from `dist`. Review the Firebase project, GitHub Actions secrets, access permissions, and preview/live deployment workflows before merging or publishing changes.
