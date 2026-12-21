# AIIMS Undertaking API

This is a self-hosted Node.js API for the employee undertaking portal. It does not use Firebase Cloud Storage, Firebase Functions, or a paid Firebase plan. It verifies Firebase Authentication ID tokens using Google's published signing certificates and stores documents on a private server filesystem.

## Requirements

- Node.js 22 or later
- An AIIMS-approved Linux/Windows Server host with adequate private disk space
- HTTPS termination through the institution's approved reverse proxy or web gateway
- Firewall access restricted to the approved portal origins and administrator network as required by institutional policy

The API has no third-party npm runtime dependencies.

## Configuration

Set the following environment variables in the service manager (never commit secrets or production paths):

| Variable | Required | Purpose |
| --- | --- | --- |
| PORT | No | API listener port; default 8080 |
| HOST | No | Listener address; default 127.0.0.1 |
| DATA_DIR | Yes in production | Absolute path on a private data volume, outside every web root |
| CORS_ORIGINS | Yes in production | Comma-separated exact HTTPS origins permitted to call this API |
| ADMIN_EMAIL | No | Administrator email allowlist; default cybersecurity@aiimsraipur.edu.in |

Example (illustrative only; replace the path and origins with approved values):

~~~bash
PORT=8080
HOST=127.0.0.1
DATA_DIR=/srv/aiims-undertaking/private-data
CORS_ORIGINS=https://aiims-compliance-portal.web.app,https://aiims-compliance-portal.firebaseapp.com
ADMIN_EMAIL=cybersecurity@aiimsraipur.edu.in
cd server && npm start
~~~

Do not use the example storage path until the server administrator has approved and provisioned it. The process creates the data directory with restrictive permissions, but the underlying volume must also have institutional access controls, encryption at rest, backups, monitoring, and a records-retention schedule.

## API routes

All routes are prefixed with /api when called from the browser.

- GET /api/health — basic service health; does not reveal server paths.
- POST /api/submissions — verified institutional employee upload. The raw request body is the file; employee details and original filename are sent in X-Employee-Name, X-Employee-Id, X-Department, and X-File-Name headers. PDF/JPEG/PNG signatures are checked server-side; maximum size is 10 MB.
- GET /api/submissions/mine — list only the signed-in employee's submissions.
- GET /api/submissions/{id}/file — private document preview for its owner or an administrator.
- GET /api/admin/submissions — administrator-only submission list.
- PATCH /api/admin/submissions/{id} — administrator-only review. JSON body: {"status":"Accepted","remark":"..."} or {"status":"Rejected","remark":"reason"}.

Authentication is a Firebase ID token in the Authorization: Bearer header. The API checks the signature, issuer, audience, expiry, verified institutional email domain, and administrator claims/allowlist. Employee-provided identity fields are declarations and must be checked against official HR/staff records before acceptance.

## Reverse proxy and deployment

1. Obtain approval for the host, storage location, document retention, backups, access controls, and network exposure.
2. Install Node.js 22 on the approved server and deploy this repository's server/ directory (including server/package.json) through the institution's approved change process.
3. Configure a dedicated non-privileged OS service account. Set DATA_DIR to a private volume outside the web root and ensure the process cannot write to application code or other server areas.
4. Run the service behind the approved HTTPS reverse proxy. Proxy /api/ to http://127.0.0.1:8080/api/ (or configure the listener and proxy path consistently). Do not expose the Node listener directly to the public internet.
5. Set CORS_ORIGINS to the exact production website origin(s). Do not use *.
6. Configure the GitHub repository variable VITE_SUBMISSIONS_API_BASE to the HTTPS origin of the approved API service, for example https://api.example.aiimsraipur.edu.in. The example hostname is not a real AIIMS endpoint.
7. Deploy the Firebase Hosting website after the variable is configured. A missing API URL intentionally disables the employee upload button.
8. Test with a verified employee account and the administrator account. Confirm that employees cannot list or preview other employees' submissions and non-admin accounts cannot use review routes.
9. Verify backups and perform a restore test before accepting real documents. Establish monitoring, incident response, retention, and secure disposal procedures.

The application frontend can be hosted on Firebase's Spark plan; the separate server and its storage remain subject to AIIMS infrastructure, security, and operational approvals. This code addition does not create or provision a server, DNS record, certificate, reverse proxy, firewall rule, or production storage volume.
