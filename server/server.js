import http from 'node:http';
import path from 'node:path';
import { randomUUID, createHash, verify as verifySignature } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const PROJECT_ID = 'aiims-compliance-portal';
const EMAIL_DOMAIN = '@aiimsraipur.edu.in';
const DEFAULT_ADMIN_EMAIL = 'cybersecurity@aiimsraipur.edu.in';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_JSON_SIZE = 16 * 1024;
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'private-data'));
const SUBMISSIONS_DIR = path.join(DATA_DIR, 'submissions');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.jsonl');
const DEFAULT_ORIGINS = [
  'https://aiims-compliance-portal.web.app',
  'https://aiims-compliance-portal.firebaseapp.com',
];
const ALLOWED_ORIGINS = new Set(
  String(process.env.CORS_ORIGINS || DEFAULT_ORIGINS.join(','))
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let certificateCache = { expiresAt: 0, certs: {} };
let auditQueue = Promise.resolve();
let activeUploads = 0;
const MAX_CONCURRENT_UPLOADS = 3;

function sendJson(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

function applySecurityHeaders(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Vary', 'Origin');
  const origin = request.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    response.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-File-Name, X-Employee-Name, X-Employee-Id, X-Department'
    );
    response.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
    response.setHeader('Access-Control-Max-Age', '600');
  }
}

function decodeHeader(value, label, maxLength) {
  if (typeof value !== 'string' || !value) {
    throw new HttpError(400, label + ' is required.');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw new HttpError(400, label + ' is invalid.');
  }
  decoded = decoded.trim();
  const containsControlCharacter = Array.from(decoded).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (!decoded || decoded.length > maxLength || containsControlCharacter) {
    throw new HttpError(400, label + ' is invalid.');
  }
  return decoded;
}

function getBearerToken(request) {
  const header = request.headers.authorization || '';
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(header);
  if (!match) throw new HttpError(401, 'A valid Firebase sign-in is required.');
  return match[1];
}

async function getGoogleSigningCertificates() {
  if (Date.now() < certificateCache.expiresAt && Object.keys(certificateCache.certs).length) {
    return certificateCache.certs;
  }
  const url = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new HttpError(503, 'Unable to verify the identity token right now.');
  const certs = await response.json();
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 1800;
  certificateCache = {
    certs,
    expiresAt: Date.now() + Math.max(60, Math.min(maxAgeSeconds, 3600)) * 1000,
  };
  return certificateCache.certs;
}

async function verifyFirebaseIdentityToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'The sign-in token is invalid.');
  let header;
  let claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'The sign-in token is invalid.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new HttpError(401, 'The sign-in token is invalid.');
  }
  const now = Math.floor(Date.now() / 1000);
  if (
    claims.iss !== 'https://securetoken.google.com/' + PROJECT_ID
    || claims.aud !== PROJECT_ID
    || typeof claims.sub !== 'string'
    || !claims.sub
    || claims.sub.length > 128
    || !Number.isFinite(claims.exp)
    || claims.exp <= now
    || !Number.isFinite(claims.iat)
    || claims.iat > now + 300
  ) {
    throw new HttpError(401, 'The sign-in token is expired or invalid.');
  }

  const certificates = await getGoogleSigningCertificates();
  const certificate = certificates[header.kid];
  if (!certificate) throw new HttpError(401, 'The sign-in token signing key is not recognised.');
  const signedContent = Buffer.from(parts[0] + '.' + parts[1]);
  const signature = Buffer.from(parts[2], 'base64url');
  if (!verifySignature('RSA-SHA256', signedContent, certificate, signature)) {
    throw new HttpError(401, 'The sign-in token signature is invalid.');
  }

  const email = String(claims.email || '').trim().toLowerCase();
  if (!email || claims.email_verified !== true || !email.endsWith(EMAIL_DOMAIN)) {
    throw new HttpError(403, 'A verified @aiimsraipur.edu.in account is required.');
  }

  return {
    uid: claims.sub,
    email,
    isAdmin: email === ADMIN_EMAIL || (
      claims.admin === true && claims.organization_id === 'aiims_raipur_main_db'
    ),
  };
}

async function authenticate(request, requireAdmin = false) {
  const identity = await verifyFirebaseIdentityToken(getBearerToken(request));
  if (requireAdmin && !identity.isAdmin) {
    throw new HttpError(403, 'Administrator access is required.');
  }
  return identity;
}

async function readRequestBody(request, maxBytes) {
  const chunks = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
    } else if (!tooLarge) {
      chunks.push(chunk);
    }
  }
  if (tooLarge) throw new HttpError(413, 'The request exceeds the permitted size.');
  return Buffer.concat(chunks, total);
}

async function readJson(request, maxBytes = MAX_JSON_SIZE) {
  const body = await readRequestBody(request, maxBytes);
  if (!body.length) return {};
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request body must contain valid JSON.');
  }
}

function detectFileType(buffer) {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { contentType: 'application/pdf', extension: '.pdf' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: '.jpg' };
  }
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(pngSignature)) {
    return { contentType: 'image/png', extension: '.png' };
  }
  return null;
}

function safeOriginalFilename(value) {
  const lastSegment = String(value || 'undertaking')
    .replace(/\\/g, '/')
    .split('/')
    .pop();
  const cleaned = Array.from(lastSegment).filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join('').trim().slice(0, 160);
  return cleaned || 'undertaking';
}

function safeDownloadFilename(value) {
  return safeOriginalFilename(value).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'undertaking';
}

function toPublicSubmission(item) {
  return {
    id: item.id,
    name: item.originalFileName,
    originalFileName: item.originalFileName,
    size: item.size,
    contentType: item.contentType,
    submittedAt: item.submittedAt,
    employeeName: item.employeeName,
    employeeEmail: item.employeeEmail,
    employeeId: item.employeeId,
    department: item.department,
    status: item.status,
    adminRemark: item.adminRemark || '',
    reviewedAt: item.reviewedAt || '',
    reviewedBy: item.reviewedBy || '',
  };
}

async function writeJsonAtomically(filename, value) {
  const temporary = filename + '.tmp-' + randomUUID();
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
  await fs.rename(temporary, filename);
  await fs.chmod(filename, 0o600);
}

async function readSubmission(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'The requested submission was not found.');
  try {
    return JSON.parse(await fs.readFile(path.join(SUBMISSIONS_DIR, id + '.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'The requested submission was not found.');
    throw error;
  }
}

async function listSubmissions() {
  const entries = await fs.readdir(SUBMISSIONS_DIR, { withFileTypes: true });
  const records = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^[0-9a-f-]{36}\.json$/i.test(entry.name)) continue;
    try {
      records.push(JSON.parse(await fs.readFile(path.join(SUBMISSIONS_DIR, entry.name), 'utf8')));
    } catch (error) {
      console.error('Skipping unreadable submission metadata file:', entry.name, error.message);
    }
  }
  records.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  return records;
}

function appendAuditEvent(event) {
  auditQueue = auditQueue.then(async () => {
    let previousHash = 'GENESIS';
    try {
      const existing = await fs.readFile(AUDIT_FILE, 'utf8');
      const lastLine = existing.trim().split('\n').filter(Boolean).pop();
      if (lastLine) previousHash = JSON.parse(lastLine).hash || previousHash;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const record = { ...event, previousHash };
    record.hash = createHash('sha256').update(previousHash + JSON.stringify(record)).digest('hex');
    await fs.appendFile(AUDIT_FILE, JSON.stringify(record) + '\n', { mode: 0o600 });
  });
  return auditQueue;
}

async function handleUpload(request, response, identity) {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    throw new HttpError(503, 'The upload service is busy. Please try again shortly.');
  }
  activeUploads += 1;
  try {
    const employeeName = decodeHeader(request.headers['x-employee-name'], 'Employee name', 120);
    const employeeId = decodeHeader(request.headers['x-employee-id'], 'Employee ID', 50);
    const department = decodeHeader(request.headers['x-department'], 'Department', 100);
    const originalFileName = safeOriginalFilename(decodeHeader(request.headers['x-file-name'], 'File name', 240));
    const body = await readRequestBody(request, MAX_FILE_SIZE);
    if (!body.length) throw new HttpError(400, 'The selected file is empty.');
    const detected = detectFileType(body);
    if (!detected) throw new HttpError(415, 'Only genuine PDF, JPG or PNG files are accepted.');
    const declaredType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (declaredType && declaredType !== 'application/octet-stream' && declaredType !== detected.contentType) {
      throw new HttpError(415, 'The file type does not match its content.');
    }

    const id = randomUUID();
    const submittedAt = new Date().toISOString();
    const filePath = path.join(SUBMISSIONS_DIR, id + detected.extension);
    const metadataPath = path.join(SUBMISSIONS_DIR, id + '.json');
    await fs.writeFile(filePath, body, { flag: 'wx', mode: 0o600 });
    const item = {
      id,
      ownerUid: identity.uid,
      employeeEmail: identity.email,
      employeeName,
      employeeId,
      department,
      originalFileName,
      size: body.length,
      contentType: detected.contentType,
      fileExtension: detected.extension,
      submittedAt,
      status: 'Submitted',
      adminRemark: '',
      reviewedAt: '',
      reviewedBy: '',
    };
    try {
      await writeJsonAtomically(metadataPath, item);
      await appendAuditEvent({
        timestamp: submittedAt,
        action: 'SUBMISSION_CREATED',
        submissionId: id,
        actor: identity.email,
      });
    } catch (error) {
      await fs.rm(filePath, { force: true });
      await fs.rm(metadataPath, { force: true });
      throw error;
    }
    sendJson(response, 201, { submission: toPublicSubmission(item) });
  } finally {
    activeUploads -= 1;
  }
}

async function handleFileRead(response, item) {
  const filePath = path.join(SUBMISSIONS_DIR, item.id + item.fileExtension);
  let stats;
  try {
    stats = await fs.stat(filePath);
  } catch {
    throw new HttpError(404, 'The document file is not available.');
  }
  response.writeHead(200, {
    'Content-Type': item.contentType,
    'Content-Length': stats.size,
    'Content-Disposition': 'inline; filename="' + safeDownloadFilename(item.originalFileName) + '"; filename*=UTF-8\'\'' + encodeURIComponent(item.originalFileName),
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
  });
  await pipeline(createReadStream(filePath), response);
}

async function ensureDataDirectories() {
  const publicDirectories = [
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), 'dist'),
  ];
  for (const publicDirectory of publicDirectories) {
    const relative = path.relative(publicDirectory, DATA_DIR);
    if (relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
      throw new Error('DATA_DIR must be outside public and dist directories.');
    }
  }
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.mkdir(SUBMISSIONS_DIR, { recursive: true, mode: 0o700 });
  await fs.chmod(DATA_DIR, 0o700);
  await fs.chmod(SUBMISSIONS_DIR, 0o700);
}

async function route(request, response) {
  applySecurityHeaders(request, response);
  const origin = request.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    throw new HttpError(403, 'This website origin is not permitted.');
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'Content-Length': '0', 'Cache-Control': 'no-store' });
    response.end();
    return;
  }

  const parsedUrl = new URL(request.url, 'http://localhost');
  const pathname = parsedUrl.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
  if (pathname === '/health' && request.method === 'GET') {
    sendJson(response, 200, { status: 'ok', service: 'aiims-undertaking-api' });
    return;
  }

  if (pathname === '/submissions' && request.method === 'POST') {
    const identity = await authenticate(request);
    await handleUpload(request, response, identity);
    return;
  }

  if (pathname === '/submissions/mine' && request.method === 'GET') {
    const identity = await authenticate(request);
    const records = await listSubmissions();
    const own = records.filter((item) => item.ownerUid === identity.uid);
    sendJson(response, 200, { submissions: own.map(toPublicSubmission) });
    return;
  }

  if (pathname === '/admin/submissions' && request.method === 'GET') {
    await authenticate(request, true);
    const records = await listSubmissions();
    sendJson(response, 200, { submissions: records.map(toPublicSubmission) });
    return;
  }

  const fileMatch = /^\/submissions\/([0-9a-f-]{36})\/file$/i.exec(pathname);
  if (fileMatch && request.method === 'GET') {
    const identity = await authenticate(request);
    const item = await readSubmission(fileMatch[1]);
    if (!identity.isAdmin && item.ownerUid !== identity.uid) {
      throw new HttpError(403, 'You are not authorised to access this document.');
    }
    await handleFileRead(response, item);
    return;
  }

  const reviewMatch = /^\/admin\/submissions\/([0-9a-f-]{36})$/i.exec(pathname);
  if (reviewMatch && request.method === 'PATCH') {
    const identity = await authenticate(request, true);
    const body = await readJson(request);
    const status = String(body.status || '');
    const remark = String(body.remark || '').trim().slice(0, 500);
    if (!['Accepted', 'Rejected'].includes(status)) {
      throw new HttpError(400, 'The review status must be Accepted or Rejected.');
    }
    if (status === 'Rejected' && !remark) {
      throw new HttpError(400, 'A reason is required when requesting a corrected document.');
    }
    const item = await readSubmission(reviewMatch[1]);
    if (item.status !== 'Submitted') {
      throw new HttpError(409, 'This submission has already been reviewed.');
    }
    item.status = status;
    item.adminRemark = remark;
    item.reviewedAt = new Date().toISOString();
    item.reviewedBy = identity.email;
    await writeJsonAtomically(path.join(SUBMISSIONS_DIR, item.id + '.json'), item);
    await appendAuditEvent({
      timestamp: item.reviewedAt,
      action: status === 'Accepted' ? 'SUBMISSION_ACCEPTED' : 'SUBMISSION_RETURNED',
      submissionId: item.id,
      actor: identity.email,
      remark,
    });
    sendJson(response, 200, { submission: toPublicSubmission(item) });
    return;
  }

  throw new HttpError(404, 'The requested API route was not found.');
}

async function main() {
  await ensureDataDirectories();
  const server = http.createServer((request, response) => {
    route(request, response).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      const status = error instanceof HttpError ? error.status : 500;
      if (!(error instanceof HttpError)) {
        console.error('Undertaking API request failed:', error);
      }
      sendJson(response, status, {
        error: error instanceof HttpError ? error.message : 'The request could not be completed.',
      });
    });
  });

  server.requestTimeout = 120000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.listen(PORT, HOST, () => {
    console.log('AIIMS Undertaking API listening on ' + HOST + ':' + PORT);
    console.log('Private submission data directory: ' + DATA_DIR);
    console.log('Allowed website origins: ' + Array.from(ALLOWED_ORIGINS).join(', '));
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error) => {
  console.error('Unable to start AIIMS Undertaking API:', error);
  process.exit(1);
});
