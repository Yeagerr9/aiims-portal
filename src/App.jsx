import { useState, useEffect, useMemo, useRef } from 'react';
import './index.css';
import Confetti from 'react-confetti'; 
import aiimsLogo from './assets/logo.png';

import { initializeApp } from 'firebase/app';
import { 
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail, getIdTokenResult,
  createUserWithEmailAndPassword, sendEmailVerification, reload, getIdToken
} from 'firebase/auth';
import { 
  getFirestore, collection, doc, 
  onSnapshot, query, orderBy, writeBatch
} from 'firebase/firestore';
import { 
  LayoutDashboard, List, Building2, History, Search, Plus, 
  Moon, Sun, LogOut, XCircle, Edit2, Trash2, 
  CheckCircle2, Clock, UserCircle, 
  Download, Upload, Users,
  FileText, Calendar, Mail, Phone, Award,
  Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck, ChevronRight,
  ArrowUpRight, UserPlus, AlertCircle, ClipboardList,
  Settings2, KeyRound, MonitorCog, BadgeCheck, CloudUpload, RefreshCw, Eye
} from 'lucide-react';

// --- Firebase Configuration ---
const firebaseConfig = {
  apiKey: "AIzaSyDThqWllfTOdPTrkw9BKnpZAfTTV_Uzdew",
  authDomain: "aiims-compliance-portal.firebaseapp.com",
  projectId: "aiims-compliance-portal",
  messagingSenderId: "808579792768",
  appId: "1:808579792768:web:d505dfd6d86d3fd6d14b65"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const AIIMS_EMAIL_DOMAIN = 'aiimsraipur.edu.in';

const SUBMISSIONS_API_BASE = String(import.meta.env.VITE_SUBMISSIONS_API_BASE || '').replace(/\/+$/, '');
const submissionsApiIsConfigured = Boolean(SUBMISSIONS_API_BASE);

const toSubmissionViewModel = (item) => ({
  id: item.id,
  fullPath: item.id,
  name: item.originalFileName || item.name || 'undertaking',
  size: item.size || 0,
  contentType: item.contentType || 'application/octet-stream',
  timeCreated: item.submittedAt || '',
  customMetadata: {
    employeeName: item.employeeName || '',
    employeeEmail: item.employeeEmail || '',
    employeeId: item.employeeId || '',
    department: item.department || '',
    status: item.status || 'Submitted',
    adminRemark: item.adminRemark || '',
    reviewedAt: item.reviewedAt || '',
    reviewedBy: item.reviewedBy || '',
  },
});

const requestSubmissionsApi = async (user, path, options = {}) => {
  if (!SUBMISSIONS_API_BASE) {
    throw new Error('The approved private server API has not been configured.');
  }
  if (!user) throw new Error('Please sign in again.');
  const token = await user.getIdToken();
  const response = await fetch(SUBMISSIONS_API_BASE + '/api' + path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: 'Bearer ' + token,
    },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'The private server API request failed (' + response.status + ').');
  }
  return payload;
};

const APP_ID_CANDIDATES = Array.from(new Set(['aiims-default', window.__app_id].filter(Boolean)));
const ORG_ID = "aiims_raipur_main_db"; 
const UNDERTAKINGS_PATHS = [
  ...APP_ID_CANDIDATES.map((id) => ['artifacts', id, 'organization_data', ORG_ID, 'undertakings']),
  ['organization_data', ORG_ID, 'undertakings'],
  ['undertakings'],
];
const AUDIT_LOGS_PATHS = [
  ...APP_ID_CANDIDATES.map((id) => ['artifacts', id, 'organization_data', ORG_ID, 'audit_logs']),
  ['organization_data', ORG_ID, 'audit_logs'],
  ['audit_logs'],
];

// --- Enhanced Shared UI Components ---
const StatusBadge = ({ status }) => {
  const styles = {
    Accepted: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:bg-emerald-500/5 dark:text-emerald-400",
    Notified: "bg-blue-500/10 text-blue-600 border-blue-500/20 dark:bg-blue-500/5 dark:text-blue-400",
    Pending: "bg-amber-500/10 text-amber-600 border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-400",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${styles[status] || styles.Pending}`}>
      {status === 'Accepted' && <CheckCircle2 className="w-3 h-3" />}
      {status === 'Pending' && <Clock className="w-3 h-3" />}
      {status === 'Notified' && <Mail className="w-3 h-3" />}
      {status}
    </span>
  );
};

const StatCard = ({ icon, label, value, note, tone = 'blue' }) => {
  const IconComponent = icon;
  return (
    <article className={'portal-stat portal-stat-' + tone}>
      <div className="portal-stat-head">
        <span className="portal-stat-icon"><IconComponent className="w-5 h-5" aria-hidden="true" /></span>
        <span className="portal-stat-note">{note}</span>
      </div>
      <p className="portal-stat-value">{value}</p>
      <p className="portal-stat-label">{label}</p>
    </article>
  );
};

const App = () => {
  const [adminUser, setAdminUser] = useState(null);
  const [employeeUser, setEmployeeUser] = useState(null);
  const [employeeAuthMode, setEmployeeAuthMode] = useState('register');
  const [employeeEmail, setEmployeeEmail] = useState('');
  const [employeePassword, setEmployeePassword] = useState('');
  const [employeeName, setEmployeeName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [employeeDepartment, setEmployeeDepartment] = useState('');
  const [employeeFile, setEmployeeFile] = useState(null);
  const [employeeConsent, setEmployeeConsent] = useState(false);
  const [employeeAuthBusy, setEmployeeAuthBusy] = useState(false);
  const [employeeUploadBusy, setEmployeeUploadBusy] = useState(false);
  const [employeeUploadProgress, setEmployeeUploadProgress] = useState(0);
  const [employeeNotice, setEmployeeNotice] = useState('');
  const [employeeError, setEmployeeError] = useState('');
  const [employeeUploads, setEmployeeUploads] = useState([]);
  const [employeeUploadsLoading, setEmployeeUploadsLoading] = useState(false);
  const [employeeUploadRefresh, setEmployeeUploadRefresh] = useState(0);
  const [documentSubmissions, setDocumentSubmissions] = useState([]);
  const [documentSubmissionsLoading, setDocumentSubmissionsLoading] = useState(false);
  const [documentSubmissionsError, setDocumentSubmissionsError] = useState('');
  const [documentSubmissionRefresh, setDocumentSubmissionRefresh] = useState(0);
  const [submissionReviewBusy, setSubmissionReviewBusy] = useState(''); 
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return window.localStorage.getItem('aiims-portal-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [activeView, setActiveView] = useState('dashboard');
  const [isSendingSettingsReset, setIsSendingSettingsReset] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [fontSizePreference, setFontSizePreference] = useState(() => {
    try {
      const saved = window.localStorage.getItem('aiims-portal-font-size');
      return ['standard', 'comfortable', 'large'].includes(saved) ? saved : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [employees, setEmployees] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDept, setFilterDept] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [passwordResetMessage, setPasswordResetMessage] = useState('');
  const [activeUndertakingsPath, setActiveUndertakingsPath] = useState(UNDERTAKINGS_PATHS[0]);
  const [activeAuditLogsPath, setActiveAuditLogsPath] = useState(AUDIT_LOGS_PATHS[0]);
  const [showConfetti, setShowConfetti] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef(null);
  const [formData, setFormData] = useState({ 
    firstName: '', 
    lastName: '', 
    email: '', 
    department: '', 
    phone: '',
    position: '',
    undertakingReceived: false 
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('aiims-portal-theme', darkMode ? 'dark' : 'light');
    } catch (error) {
      console.warn('Unable to persist portal appearance preference:', error);
    }
  }, [darkMode]);

  useEffect(() => {
    const fontScale = {
      standard: '1',
      comfortable: '1.06',
      large: '1.12',
    }[fontSizePreference] || '1.06';

    document.documentElement.style.setProperty('--portal-font-scale', fontScale);
    try {
      window.localStorage.setItem('aiims-portal-font-size', fontSizePreference);
    } catch (error) {
      console.warn('Unable to persist portal font-size preference:', error);
    }
  }, [fontSizePreference]);

  // Theme Constants
  const bgClass = darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900";
  const cardClass = darkMode 
    ? "bg-slate-900 border-slate-800" 
    : "bg-white border-slate-200 shadow-sm";

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user || user.isAnonymous) {
        setAdminUser(null);
        setEmployeeUser(null);
        return;
      }

      try {
        const token = await getIdTokenResult(user, true);
        const normalizedEmail = String(user.email || '').trim().toLowerCase();
        const isExistingCybersecurityAdmin = normalizedEmail === 'cybersecurity@aiimsraipur.edu.in';
        const hasAdminClaims = token.claims.admin === true && token.claims.organization_id === ORG_ID;

        if (isExistingCybersecurityAdmin || hasAdminClaims) {
          setLoginError('');
          setEmployeeUser(null);
          setAdminUser(user);
          return;
        }

        if (normalizedEmail.endsWith('@' + AIIMS_EMAIL_DOMAIN)) {
          setAdminUser(null);
          setEmployeeUser(user);
          return;
        }

        setLoginError('Only authorised AIIMS Raipur administrator accounts or institutional employee email accounts may sign in.');
        setAdminUser(null);
        setEmployeeUser(null);
        await signOut(auth);
      } catch (error) {
        console.error('Unable to verify account permissions:', error);
        setLoginError('Unable to verify account permissions. Please sign in again or contact the portal administrator.');
        setAdminUser(null);
        setEmployeeUser(null);
        await signOut(auth);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!adminUser) {
      setEmployees([]);
      setAuditLogs([]);
      setIsLoadingData(false);
      return undefined;
    }

    setIsLoadingData(true);
    const employeeSnapshots = {};
    const auditSnapshots = {};
    const resolvedEmployeePaths = new Set();
    const resolvedAuditPaths = new Set();
    let writePathsSelected = false;

    const normalizeEmployee = (item) => {
      const status = String(item.status || '').toLowerCase();
      const statusImpliesUndertaking = ['accepted', 'compliant', 'done', 'verified', 'yes', 'true', '1'].includes(status);
      return { ...item, undertakingReceived: item.undertakingReceived ?? statusImpliesUndertaking };
    };

    const flattenAndMerge = (snapshotMap) => {
      const merged = new Map();
      Object.values(snapshotMap).forEach((docs) => {
        docs.forEach((item) => {
          const key = (item.email || item.id || '').toLowerCase();
          if (!key) return;
          const current = merged.get(key);
          const currentDate = new Date(current?.updatedAt || 0).getTime();
          const itemDate = new Date(item.updatedAt || 0).getTime();
          if (!current || itemDate >= currentDate) merged.set(key, item);
        });
      });
      return Array.from(merged.values());
    };

    const chooseWritablePath = (snapshotMap, candidatePaths, fallback) => {
      const available = candidatePaths
        .map((parts) => ({ key: parts.join('|'), count: snapshotMap[parts.join('|')]?.length ?? -1 }))
        .filter((entry) => entry.count >= 0)
        .sort((a, b) => b.count - a.count);
      return available.length ? available[0].key.split('|') : fallback;
    };

    const finishLoadingIfReady = () => {
      if (!writePathsSelected
        && resolvedEmployeePaths.size === UNDERTAKINGS_PATHS.length
        && resolvedAuditPaths.size === AUDIT_LOGS_PATHS.length) {
        writePathsSelected = true;
        setActiveUndertakingsPath(chooseWritablePath(employeeSnapshots, UNDERTAKINGS_PATHS, UNDERTAKINGS_PATHS[0]));
        setActiveAuditLogsPath(chooseWritablePath(auditSnapshots, AUDIT_LOGS_PATHS, AUDIT_LOGS_PATHS[0]));
        setIsLoadingData(false);
      }
    };

    const employeeUnsubs = UNDERTAKINGS_PATHS.map((pathParts) => {
      const pathKey = pathParts.join('|');
      return onSnapshot(
        query(collection(db, ...pathParts)),
        (snap) => {
          employeeSnapshots[pathKey] = snap.docs.map((item) => normalizeEmployee({
            id: item.id,
            ...item.data(),
            __collectionPath: pathKey,
          }));
          resolvedEmployeePaths.add(pathKey);
          setEmployees(flattenAndMerge(employeeSnapshots));
          finishLoadingIfReady();
        },
        (error) => {
          console.error('Unable to read staff records from ' + pathParts.join('/') + ':', error);
          resolvedEmployeePaths.add(pathKey);
          finishLoadingIfReady();
        }
      );
    });

    const auditUnsubs = AUDIT_LOGS_PATHS.map((pathParts) => {
      const pathKey = pathParts.join('|');
      return onSnapshot(
        query(collection(db, ...pathParts), orderBy('timestamp', 'desc')),
        (snap) => {
          auditSnapshots[pathKey] = snap.docs.map((item) => ({
            id: item.id,
            ...item.data(),
            __collectionPath: pathKey,
          }));
          resolvedAuditPaths.add(pathKey);
          const mergedLogs = flattenAndMerge(auditSnapshots).sort(
            (a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0)
          );
          setAuditLogs(mergedLogs);
          finishLoadingIfReady();
        },
        (error) => {
          console.error('Unable to read audit logs from ' + pathParts.join('/') + ':', error);
          resolvedAuditPaths.add(pathKey);
          finishLoadingIfReady();
        }
      );
    });

    return () => {
      employeeUnsubs.forEach((unsubscribe) => unsubscribe());
      auditUnsubs.forEach((unsubscribe) => unsubscribe());
    };
  }, [adminUser]);

  const stats = useMemo(() => {
    const total = employees.length;
    const compliant = employees.filter(e => e.undertakingReceived).length;
    const pending = total - compliant;
    const depts = {};
    
    employees.forEach(e => {
      const d = e.department || 'Unassigned';
      if (!depts[d]) depts[d] = { total: 0, compliant: 0 };
      depts[d].total++;
      if (e.undertakingReceived) depts[d].compliant++;
    });
    
    return { 
      total, 
      compliant, 
      pending,
      percentage: total > 0 ? Math.round((compliant / total) * 100) : 0, 
      departments: depts 
    };
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => {
      const safeEmail = (emp.email || '').toLowerCase();
      const safeName = `${emp.firstName || ''} ${emp.lastName || ''}`.toLowerCase();
      const matchesSearch = safeEmail.includes(searchTerm.toLowerCase()) || safeName.includes(searchTerm.toLowerCase());
      const matchesDept = filterDept === 'all' || emp.department === filterDept;
      const matchesStatus = filterStatus === 'all' || 
                           (filterStatus === 'compliant' && emp.undertakingReceived) ||
                           (filterStatus === 'pending' && !emp.undertakingReceived);
      return matchesSearch && matchesDept && matchesStatus;
    });
  }, [employees, searchTerm, filterDept, filterStatus]);
  const pageTitle = {
    dashboard: 'Dashboard',
    registry: 'Staff Registry',
    departments: 'Departments',
    audit: 'Audit Trail',
    submissions: 'Undertaking Submissions',
    settings: 'Administrator Settings',
  }[activeView] || 'Dashboard';
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const isEmployeeRoute = window.location.pathname.replace(/\/+$/, '') === '/submit-undertaking';
  const activeEmployeeUser = employeeUser || (isEmployeeRoute ? adminUser : null);
  const employeeEmailIsInstitutional = String(activeEmployeeUser?.email || '').trim().toLowerCase().endsWith('@' + AIIMS_EMAIL_DOMAIN);

  const handleSave = async (e) => {
    e.preventDefault();
    const normalizedEmail = String(formData.email || '').trim().toLowerCase();
    if (!normalizedEmail) return;

    const isNew = !employees.some((employee) => (employee.email || '').toLowerCase() === normalizedEmail);
    const targetPath = formData.__collectionPath ? formData.__collectionPath.split('|') : activeUndertakingsPath;
    const targetId = formData.id || normalizedEmail;
    const recordData = Object.fromEntries(Object.entries(formData).filter(([key]) => !['id', 'sourcePath', '__collectionPath'].includes(key)));
    const now = new Date().toISOString();

    try {
      const batch = writeBatch(db);
      const employeeRef = doc(db, ...targetPath, targetId);
      const auditRef = doc(collection(db, ...activeAuditLogsPath));
      batch.set(employeeRef, {
        ...recordData,
        email: normalizedEmail,
        status: formData.undertakingReceived ? 'Accepted' : 'Pending',
        updatedAt: now,
      }, { merge: true });
      batch.set(auditRef, {
        action: isNew ? 'Created' : 'Updated',
        details: (isNew ? 'Added' : 'Updated') + ' record for ' + formData.firstName + ' ' + formData.lastName,
        timestamp: now,
        user: adminUser.email,
      });
      await batch.commit();

      setIsAddModalOpen(false);
      setFormData({ firstName: '', lastName: '', email: '', department: '', phone: '', position: '', undertakingReceived: false });
      if (formData.undertakingReceived && isNew) {
        setShowConfetti(true);
        setTimeout(() => setShowConfetti(false), 3000);
      }
    } catch (error) {
      console.error('Unable to save staff record and audit event:', error);
      alert('Unable to save the staff record. No change was committed: ' + error.message);
    }
  };

  const handleDelete = async (employee, empName) => {
    if (!window.confirm('Are you sure you want to delete ' + empName + '?')) return;
    const targetPath = employee.__collectionPath ? employee.__collectionPath.split('|') : activeUndertakingsPath;

    try {
      const batch = writeBatch(db);
      const employeeRef = doc(db, ...targetPath, employee.id);
      const auditRef = doc(collection(db, ...activeAuditLogsPath));
      batch.delete(employeeRef);
      batch.set(auditRef, {
        action: 'Deleted',
        details: 'Removed record for ' + empName,
        timestamp: new Date().toISOString(),
        user: adminUser.email,
      });
      await batch.commit();
    } catch (error) {
      console.error('Unable to delete staff record and audit event:', error);
      alert('Unable to delete the staff record. No change was committed: ' + error.message);
    }
  };
  const exportToCsv = () => {
    const columns = [
      ['First Name', (employee) => employee.firstName],
      ['Last Name', (employee) => employee.lastName],
      ['Email', (employee) => employee.email],
      ['Department', (employee) => employee.department],
      ['Phone', (employee) => employee.phone || ''],
      ['Position', (employee) => employee.position || ''],
      ['Status', (employee) => employee.undertakingReceived ? 'Compliant' : 'Pending'],
      ['Updated', (employee) => employee.updatedAt ? new Date(employee.updatedAt).toLocaleDateString() : ''],
    ];
    const escapeCell = (value) => {
      let text = String(value ?? '');
      if (/^\s*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const rows = [
      columns.map(([heading]) => escapeCell(heading)).join(','),
      ...employees.map((employee) => columns.map(([, value]) => escapeCell(value(employee))).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'AIIMS_Staff_Records_' + new Date().toISOString().split('T')[0] + '.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };
  const handleImportCsv = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const resetInput = () => { event.target.value = ''; };
    const maxFileBytes = 5 * 1024 * 1024;
    if (file.size > maxFileBytes) {
      alert('The CSV file is larger than the 5 MB import limit.');
      resetInput();
      return;
    }

    const parseCsv = (input) => {
      const source = input.replace(/^\uFEFF/, '');
      const records = [];
      let row = [];
      let field = '';
      let quoted = false;
      let quoteClosed = false;
      for (let i = 0; i < source.length; i += 1) {
        const character = source[i];
        if (quoted) {
          if (character === '"' && source[i + 1] === '"') { field += '"'; i += 1; }
          else if (character === '"') { quoted = false; quoteClosed = true; }
          else field += character;
        } else if (quoteClosed && character !== ',' && character !== '\n' && character !== '\r' && character.trim() !== '') {
          throw new Error('Unexpected character after a quoted CSV field.');
        } else if (character === '"') {
          if (field.length || quoteClosed) throw new Error('Unexpected quotation mark in CSV field.');
          quoted = true;
        } else if (character === ',') {
          row.push(field); field = ''; quoteClosed = false;
        } else if (character === '\n' || character === '\r') {
          if (character === '\r' && source[i + 1] === '\n') i += 1;
          row.push(field);
          if (row.some((cell) => String(cell).trim() !== '')) records.push(row);
          row = []; field = ''; quoteClosed = false;
        } else if (!quoteClosed) {
          field += character;
        }
      }
      if (quoted) throw new Error('The CSV contains an unmatched quotation mark.');
      if (field.length || row.length) {
        row.push(field);
        if (row.some((cell) => String(cell).trim() !== '')) records.push(row);
      }
      return records;
    };
    const normalizeHeader = (value) => String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    const positiveStatuses = ['accepted', 'compliant', 'yes', 'true', '1', 'verified'];
    const negativeStatuses = ['pending', 'notified', 'notaccepted', 'notreceived', 'no', 'false', '0'];

    let committedCount = 0;
    setIsImporting(true);
    try {
      const records = parseCsv(await file.text());
      if (records.length < 2) throw new Error('The CSV must contain a header row and at least one staff record.');
      if (records.length > 10001) throw new Error('The CSV exceeds the 10,000-row import limit. Split it into smaller files.');
      const headers = records[0].map(normalizeHeader);
      if (headers.some((header) => !header)) throw new Error('The CSV contains an empty column heading.');
      if (new Set(headers).size !== headers.length) throw new Error('The CSV contains duplicate column headings.');
      if (!headers.includes('email') && !headers.includes('emailaddress')) throw new Error('A valid Email column is required.');

      const dataRows = records.slice(1);
      const getCellValue = (row, aliases) => {
        const normalizedAliases = aliases.map(normalizeHeader);
        const index = headers.findIndex((header) => normalizedAliases.includes(header));
        return index < 0 ? '' : String(row[index] ?? '').trim();
      };
      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const existingByEmail = new Map(employees.map((employee) => [(employee.email || '').toLowerCase(), employee]));
      const seenEmails = new Set();
      const validRows = [];
      let skippedInvalid = 0;
      let skippedDuplicates = 0;
      let existingUpdates = 0;

      dataRows.forEach((row) => {
        const email = getCellValue(row, ['Email', 'Email Address']).toLowerCase();
        if (row.length > headers.length || email.length > 254 || !emailPattern.test(email)) { skippedInvalid += 1; return; }
        if (seenEmails.has(email)) { skippedDuplicates += 1; return; }
        seenEmails.add(email);
        const existing = existingByEmail.get(email);
        const entry = { email, __targetPath: existing?.__collectionPath || '', __targetId: existing?.id || email };
        const optionalFields = [
          ['firstName', ['First Name', 'FirstName']],
          ['lastName', ['Last Name', 'LastName']],
          ['department', ['Department']],
          ['phone', ['Phone', 'Phone Number']],
          ['position', ['Position', 'Designation']],
        ];
        optionalFields.forEach(([fieldName, aliases]) => {
          const value = getCellValue(row, aliases);
          if (value !== '') entry[fieldName] = value;
        });
        const fieldLimits = { firstName: 100, lastName: 100, department: 150, phone: 40, position: 150 };
        const hasOversizedField = Object.entries(fieldLimits).some(([fieldName, limit]) => (entry[fieldName] || '').length > limit);
        if (hasOversizedField) { skippedInvalid += 1; return; }
        const rawStatus = getCellValue(row, ['Status', 'Undertaking Status', 'Undertaking Received', 'Compliant']).toLowerCase();
        if (rawStatus !== '') {
          if (positiveStatuses.includes(rawStatus)) entry.undertakingReceived = true;
          else if (negativeStatuses.includes(rawStatus)) entry.undertakingReceived = false;
          else { skippedInvalid += 1; return; }
        } else if (!existing) {
          entry.undertakingReceived = false;
        }
        if (!existing && (!entry.firstName || !entry.lastName || !entry.department)) {
          skippedInvalid += 1;
          return;
        }
        if (existing) existingUpdates += 1;
        validRows.push(entry);
      });

      if (!validRows.length) throw new Error('No valid records found. New employees require First Name, Last Name, Department and a valid Email.');
      const previewRows = validRows.slice(0, 5).map((entry, index) => {
        const existing = existingByEmail.get(entry.email);
        const clean = (value) => String(value || '').replace(/\s+/g, ' ').slice(0, 55);
        const name = [entry.firstName || existing?.firstName, entry.lastName || existing?.lastName].filter(Boolean).join(' ');
        const department = entry.department || existing?.department || 'Department unchanged';
        const status = entry.undertakingReceived === undefined
          ? 'Status unchanged'
          : (entry.undertakingReceived ? 'Compliant' : 'Pending');
        return (index + 1) + '. ' + entry.email + ' | ' + clean(name) + ' | ' + clean(department) + ' | ' + status;
      });
      const previewText = previewRows.join('\n') + (validRows.length > previewRows.length ? '\n… and ' + (validRows.length - previewRows.length) + ' more record(s).' : '');
      const proceed = window.confirm(
        'Review import preview (first ' + previewRows.length + ' record(s)):\n' + previewText +
        '\n\nImport ' + validRows.length + ' valid staff record(s)? ' + existingUpdates + ' existing record(s) will be updated. Blank cells preserve existing values. ' +
        skippedInvalid + ' invalid row(s) and ' + skippedDuplicates + ' duplicate email row(s) will be skipped.'
      );
      if (!proceed) return;

      const now = new Date().toISOString();
      const chunkSize = 450;
      const totalChunks = Math.ceil(validRows.length / chunkSize);
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        const chunk = validRows.slice(chunkIndex * chunkSize, (chunkIndex + 1) * chunkSize);
        const batch = writeBatch(db);
        chunk.forEach((entry) => {
          const targetPath = entry.__targetPath ? entry.__targetPath.split('|') : activeUndertakingsPath;
          const targetId = entry.__targetId || entry.email;
          const payload = { ...entry, updatedAt: now };
          delete payload.__targetPath;
          delete payload.__targetId;
          if (Object.prototype.hasOwnProperty.call(entry, 'undertakingReceived')) {
            payload.status = entry.undertakingReceived ? 'Accepted' : 'Pending';
          }
          batch.set(doc(db, ...targetPath, targetId), payload, { merge: true });
        });
        const auditRef = doc(collection(db, ...activeAuditLogsPath));
        batch.set(auditRef, {
          action: 'Imported',
          details: 'Imported batch ' + (chunkIndex + 1) + ' of ' + totalChunks + ' (' + chunk.length + ' staff record(s)).',
          timestamp: now,
          user: adminUser?.email || 'System',
        });
        await batch.commit();
        committedCount += chunk.length;
      }
      alert('Successfully imported ' + committedCount + ' staff record(s). Skipped ' + skippedInvalid + ' invalid and ' + skippedDuplicates + ' duplicate row(s).');
    } catch (error) {
      console.error('CSV import failed:', error);
      const committed = typeof committedCount === 'number' ? committedCount : 0;
      if (committed > 0) {
        alert('Import interrupted: ' + committed + ' record(s) were committed in audited batches. Remaining records were not imported. Correct the problem and re-import the remaining rows.');
      } else {
        alert('CSV import failed. No records were committed: ' + error.message);
      }
    } finally {
      setIsImporting(false);
      resetInput();
    }
  };
  const handleForgotPassword = async () => {
    setLoginError('');
    setPasswordResetMessage('');

    if (!loginEmail.trim()) {
      setLoginError('Please enter your email first, then click "Forgot password".');
      return;
    }

    try {
      await sendPasswordResetEmail(auth, loginEmail.trim());
      setPasswordResetMessage('Password reset email sent. Please check your inbox/spam folder.');
    } catch (error) {
      setLoginError(`Unable to send reset email: ${error.message}`);
    }
  };

  const handleEmployeeRegister = async (event) => {
    event.preventDefault();
    setEmployeeError('');
    setEmployeeNotice('');
    const email = String(employeeEmail || '').trim().toLowerCase();

    if (!email.endsWith('@' + AIIMS_EMAIL_DOMAIN)) {
      setEmployeeError('Please register using your official @aiimsraipur.edu.in email address.');
      return;
    }
    if (!employeeName.trim() || !employeeId.trim() || !employeeDepartment.trim()) {
      setEmployeeError('Please complete your name, employee ID and department.');
      return;
    }
    if (employeePassword.length < 8) {
      setEmployeeError('Please use a password containing at least 8 characters.');
      return;
    }

    setEmployeeAuthBusy(true);
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, employeePassword);
      setEmployeeUser(credential.user);
      await sendEmailVerification(credential.user, { url: window.location.origin + '/submit-undertaking' });
      setEmployeeNotice('Your account has been created. A verification link has been sent to ' + email + '. Verify your email, then return here and refresh verification status.');
    } catch (error) {
      console.error('Employee registration failed:', error);
      setEmployeeError('Unable to create your account. ' + error.message);
    } finally {
      setEmployeeAuthBusy(false);
    }
  };

  const handleEmployeeLogin = async (event) => {
    event.preventDefault();
    setEmployeeError('');
    setEmployeeNotice('');
    const email = String(employeeEmail || '').trim().toLowerCase();
    if (!email.endsWith('@' + AIIMS_EMAIL_DOMAIN)) {
      setEmployeeError('Please use your official @aiimsraipur.edu.in email address.');
      return;
    }

    setEmployeeAuthBusy(true);
    try {
      const credential = await signInWithEmailAndPassword(auth, email, employeePassword);
      setEmployeeUser(credential.user);
      if (!credential.user.emailVerified) {
        setEmployeeNotice('Your email address is not yet verified. Please use the verification email sent to your institutional inbox.');
      }
    } catch (error) {
      console.error('Employee sign-in failed:', error);
      setEmployeeError('Unable to sign in. ' + error.message);
    } finally {
      setEmployeeAuthBusy(false);
    }
  };

  const handleEmployeeResendVerification = async () => {
    if (!employeeUser) return;
    setEmployeeError('');
    setEmployeeNotice('');
    try {
      await sendEmailVerification(employeeUser, { url: window.location.origin + '/submit-undertaking' });
      setEmployeeNotice('A new verification email has been sent to ' + employeeUser.email + '.');
    } catch (error) {
      setEmployeeError('Unable to send verification email. ' + error.message);
    }
  };

  const handleEmployeeRefreshVerification = async () => {
    if (!employeeUser) return;
    setEmployeeError('');
    setEmployeeNotice('');
    try {
      await reload(employeeUser);
      const refreshedUser = auth.currentUser;
      if (refreshedUser?.emailVerified) await getIdToken(refreshedUser, true);
      setEmployeeUser(refreshedUser);
      if (refreshedUser?.emailVerified) {
        setEmployeeNotice('Email verified successfully. You can now submit your undertaking.');
        setEmployeeUploadRefresh((value) => value + 1);
      } else {
        setEmployeeNotice('Verification is not detected yet. Open the link in your institutional email, then try again.');
      }
    } catch (error) {
      setEmployeeError('Unable to refresh email verification status. ' + error.message);
    }
  };

  const handleEmployeePasswordReset = async () => {
    const email = String(employeeEmail || employeeUser?.email || '').trim().toLowerCase();
    if (!email.endsWith('@' + AIIMS_EMAIL_DOMAIN)) {
      setEmployeeError('Enter your institutional email address first.');
      return;
    }
    setEmployeeError('');
    setEmployeeNotice('');
    try {
      await sendPasswordResetEmail(auth, email);
      setEmployeeNotice('Password reset email sent to ' + email + '.');
    } catch (error) {
      setEmployeeError('Unable to send password reset email. ' + error.message);
    }
  };

  useEffect(() => {
    if (!isEmployeeRoute || !activeEmployeeUser || !activeEmployeeUser.emailVerified || !submissionsApiIsConfigured) {
      setEmployeeUploads([]);
      return undefined;
    }
    let cancelled = false;
    const loadEmployeeUploads = async () => {
      setEmployeeUploadsLoading(true);
      try {
        const result = await requestSubmissionsApi(activeEmployeeUser, '/submissions/mine');
        const items = (result.submissions || []).map(toSubmissionViewModel);
        if (!cancelled) setEmployeeUploads(items);
      } catch (error) {
        console.error('Unable to load employee submissions:', error);
        if (!cancelled) setEmployeeError('Unable to load your previous submissions. ' + error.message);
      } finally {
        if (!cancelled) setEmployeeUploadsLoading(false);
      }
    };
    loadEmployeeUploads();
    return () => { cancelled = true; };
  }, [isEmployeeRoute, activeEmployeeUser, activeEmployeeUser?.uid, activeEmployeeUser?.emailVerified, employeeUploadRefresh]);

  const handleEmployeeUpload = async (event) => {
    event.preventDefault();
    setEmployeeError('');
    setEmployeeNotice('');

    if (!submissionsApiIsConfigured) {
      setEmployeeError('The approved private server upload service is not configured yet. Please follow the official submission instructions communicated by AIIMS Raipur.');
      return;
    }
    if (!activeEmployeeUser || !activeEmployeeUser.emailVerified || !employeeEmailIsInstitutional) {
      setEmployeeError('Verify your official institutional email before submitting a document.');
      return;
    }
    if (!employeeName.trim() || !employeeId.trim() || !employeeDepartment.trim()) {
      setEmployeeError('Please complete your name, employee ID and department.');
      return;
    }
    if (!employeeFile) {
      setEmployeeError('Please choose your signed undertaking document.');
      return;
    }
    if (!employeeConsent) {
      setEmployeeError('Please confirm the declaration before submission.');
      return;
    }

    const permittedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!permittedTypes.includes(employeeFile.type)) {
      setEmployeeError('Only PDF, JPG or PNG documents are accepted.');
      return;
    }
    if (!employeeFile.size || employeeFile.size > 10 * 1024 * 1024) {
      setEmployeeError('The file is empty or exceeds the 10 MB upload limit.');
      return;
    }

    setEmployeeUploadBusy(true);
    setEmployeeUploadProgress(0);
    try {
      const token = await activeEmployeeUser.getIdToken();
      const submission = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', SUBMISSIONS_API_BASE + '/api/submissions');
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);
        xhr.setRequestHeader('Content-Type', employeeFile.type);
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(employeeFile.name));
        xhr.setRequestHeader('X-Employee-Name', encodeURIComponent(employeeName.trim().slice(0, 120)));
        xhr.setRequestHeader('X-Employee-Id', encodeURIComponent(employeeId.trim().slice(0, 50)));
        xhr.setRequestHeader('X-Department', encodeURIComponent(employeeDepartment.trim().slice(0, 100)));
        xhr.upload.addEventListener('progress', (progressEvent) => {
          if (progressEvent.lengthComputable) {
            setEmployeeUploadProgress(Math.round((progressEvent.loaded / Math.max(progressEvent.total, 1)) * 100));
          }
        });
        xhr.addEventListener('load', () => {
          let payload = {};
          try { payload = JSON.parse(xhr.responseText || '{}'); } catch { /* handled as an API error below */ }
          if (xhr.status >= 200 && xhr.status < 300 && payload.submission) {
            resolve(payload.submission);
          } else {
            reject(new Error(payload.error || 'The private server rejected the upload (' + xhr.status + ').'));
          }
        });
        xhr.addEventListener('error', () => reject(new Error('Unable to reach the private server. Check the connection or contact the portal administrator.')));
        xhr.addEventListener('abort', () => reject(new Error('The upload was cancelled.')));
        xhr.send(employeeFile);
      });
      const viewModel = toSubmissionViewModel(submission);
      setEmployeeUploads((previous) => [viewModel, ...previous]);
      setEmployeeFile(null);
      setEmployeeConsent(false);
      const input = document.getElementById('employee-undertaking-file');
      if (input) input.value = '';
      setEmployeeNotice('Your undertaking has been received by the private server and is awaiting verification by the authorised administrator.');
      setEmployeeUploadRefresh((value) => value + 1);
    } catch (error) {
      console.error('Undertaking upload failed:', error);
      setEmployeeError('Upload failed. ' + error.message);
    } finally {
      setEmployeeUploadBusy(false);
      setEmployeeUploadProgress(0);
    }
  };

  useEffect(() => {
    if (!adminUser || activeView !== 'submissions') return undefined;
    let cancelled = false;
    const loadAllSubmissions = async () => {
      setDocumentSubmissionsLoading(true);
      setDocumentSubmissionsError('');
      try {
        if (!submissionsApiIsConfigured) {
          throw new Error('The approved private server API URL has not been configured. Online document review is unavailable.');
        }
        const result = await requestSubmissionsApi(adminUser, '/admin/submissions');
        const rows = (result.submissions || []).map((item) => {
          const row = toSubmissionViewModel(item);
          row.matchingStaff = employees.find((person) =>
            String(person.email || '').trim().toLowerCase() === String(row.customMetadata.employeeEmail || '').trim().toLowerCase()
          );
          return row;
        });
        if (!cancelled) setDocumentSubmissions(rows);
      } catch (error) {
        console.error('Unable to load undertaking submissions:', error);
        if (!cancelled) {
          setDocumentSubmissionsError('Unable to load document submissions. ' + error.message);
          setDocumentSubmissions([]);
        }
      } finally {
        if (!cancelled) setDocumentSubmissionsLoading(false);
      }
    };
    loadAllSubmissions();
    return () => { cancelled = true; };
  }, [adminUser, activeView, employees, documentSubmissionRefresh]);

  const handleAdminPreviewSubmission = async (submission) => {
    const previewWindow = window.open('about:blank', '_blank');
    if (previewWindow) previewWindow.opener = null;
    try {
      const token = await adminUser.getIdToken();
      const response = await fetch(SUBMISSIONS_API_BASE + '/api/submissions/' + encodeURIComponent(submission.id) + '/file', {
        headers: { Authorization: 'Bearer ' + token },
        cache: 'no-store',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Unable to retrieve this document (' + response.status + ').');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      if (previewWindow) {
        previewWindow.location.href = url;
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = submission.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (error) {
      if (previewWindow) previewWindow.close();
      console.error('Unable to open undertaking document:', error);
      setDocumentSubmissionsError('Unable to open this document. ' + error.message);
    }
  };

  const handleAdminReviewSubmission = async (submission, nextStatus) => {
    const defaultRemark = nextStatus === 'Accepted' ? 'Document verified and accepted.' : '';
    const remark = window.prompt(
      nextStatus === 'Accepted'
        ? 'Optional verification remark:'
        : 'Enter the reason for requesting a corrected undertaking:',
      defaultRemark
    );
    if (remark === null) return;
    if (nextStatus === 'Rejected' && !remark.trim()) {
      window.alert('A reason is required when requesting a corrected document.');
      return;
    }

    setSubmissionReviewBusy(submission.fullPath);
    setDocumentSubmissionsError('');
    try {
      await requestSubmissionsApi(adminUser, '/admin/submissions/' + encodeURIComponent(submission.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, remark: remark.trim().slice(0, 500) }),
      });
      setDocumentSubmissionRefresh((value) => value + 1);
    } catch (error) {
      console.error('Unable to update undertaking review status:', error);
      setDocumentSubmissionsError('Unable to update the review status. ' + error.message);
    } finally {
      setSubmissionReviewBusy('');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setEmployeeUser(null);
    setAdminUser(null);
    window.location.assign(isEmployeeRoute ? '/submit-undertaking' : '/');
  };

  const handleAdminPasswordReset = async () => {
    const email = String(adminUser?.email || '').trim();
    if (!email) return;

    setSettingsNotice('');
    setSettingsError('');
    setIsSendingSettingsReset(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setSettingsNotice('Password reset email sent to ' + email + '. Please check the inbox and spam folder.');
    } catch (error) {
      console.error('Unable to send administrator password reset:', error);
      setSettingsError('Unable to send the password reset email. ' + error.message);
    } finally {
      setIsSendingSettingsReset(false);
    }
  };

  if (isEmployeeRoute) {
    const employeeFormUser = activeEmployeeUser;
    const emailVerified = Boolean(employeeFormUser?.emailVerified);
    return (
      <div className="employee-portal-page">
        <header className="employee-portal-header">
          <a href="/" className="employee-brand">
            <span className="employee-brand-logo"><img src={aiimsLogo} alt="AIIMS Raipur" /></span>
            <span><strong>AIIMS Raipur</strong><small>Staff Undertaking Portal</small></span>
          </a>
          <a className="employee-admin-link" href="/">Administrator portal <ArrowUpRight className="w-4 h-4" /></a>
        </header>
        <main className="employee-portal-main">
          <section className="employee-hero">
            <span className="employee-hero-kicker"><ShieldCheck className="w-4 h-4" /> OFFICIAL STAFF SERVICE</span>
            <h1>Undertaking submission</h1>
            <p>Submit your signed undertaking document securely. Return to this page to check its verification status.</p>
          </section>

          {!employeeFormUser ? (
            <section className="employee-panel">
              <div className="employee-panel-heading">
                <span className="employee-panel-icon"><UserCircle className="w-5 h-5" /></span>
                <div>
                  <span className="employee-overline">EMPLOYEE ACCESS</span>
                  <h2>{employeeAuthMode === 'register' ? 'Create your submission account' : 'Sign in to your account'}</h2>
                  <p>Use your official @aiimsraipur.edu.in email address.</p>
                </div>
              </div>
              <div className="employee-auth-tabs">
                <button type="button" className={employeeAuthMode === 'register' ? 'selected' : ''} onClick={() => { setEmployeeAuthMode('register'); setEmployeeError(''); setEmployeeNotice(''); }}>New employee</button>
                <button type="button" className={employeeAuthMode === 'login' ? 'selected' : ''} onClick={() => { setEmployeeAuthMode('login'); setEmployeeError(''); setEmployeeNotice(''); }}>Already registered</button>
              </div>
              <form className="employee-form" onSubmit={employeeAuthMode === 'register' ? handleEmployeeRegister : handleEmployeeLogin}>
                <label>
                  <span>Official institutional email</span>
                  <input type="email" autoComplete="email" placeholder="name@aiimsraipur.edu.in" value={employeeEmail} onChange={(event) => setEmployeeEmail(event.target.value)} required />
                </label>
                {employeeAuthMode === 'register' && (
                  <>
                    <label><span>Employee name</span><input type="text" autoComplete="name" value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} placeholder="Enter your full name" maxLength={120} required /></label>
                    <div className="employee-form-two">
                      <label><span>Employee ID</span><input type="text" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} placeholder="Employee ID" maxLength={50} required /></label>
                      <label><span>Department</span><input type="text" value={employeeDepartment} onChange={(event) => setEmployeeDepartment(event.target.value)} placeholder="Department" maxLength={100} required /></label>
                    </div>
                  </>
                )}
                <label>
                  <span>Password</span>
                  <input type="password" autoComplete={employeeAuthMode === 'register' ? 'new-password' : 'current-password'} value={employeePassword} onChange={(event) => setEmployeePassword(event.target.value)} minLength={8} required />
                  {employeeAuthMode === 'register' && <small>Use at least 8 characters. Keep your password confidential.</small>}
                </label>
                <button type="submit" className="employee-primary-button" disabled={employeeAuthBusy}>
                  {employeeAuthBusy ? 'Please wait…' : employeeAuthMode === 'register' ? 'Create account and verify email' : 'Sign in'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </form>
              {employeeAuthMode === 'login' && <button type="button" className="employee-muted-link" onClick={handleEmployeePasswordReset}>Forgot password?</button>}
              {employeeError && <p className="employee-feedback error" role="alert">{employeeError}</p>}
              {employeeNotice && <p className="employee-feedback success" role="status">{employeeNotice}</p>}
              <div className="employee-privacy-note"><ShieldCheck className="w-4 h-4" /> Your document is private and visible only to you and authorised portal administrators.</div>
            </section>
          ) : (
            <>
              <section className="employee-panel employee-account-panel">
                <div className="employee-panel-heading">
                  <span className="employee-panel-icon"><UserCircle className="w-5 h-5" /></span>
                  <div>
                    <span className="employee-overline">SIGNED-IN EMPLOYEE</span>
                    <h2>{employeeFormUser.email}</h2>
                    <p>{employeeName || 'Employee'} · {employeeId || 'Employee ID not entered'} · {employeeDepartment || 'Department not entered'}</p>
                  </div>
                  <button type="button" className="employee-signout" onClick={handleSignOut}><LogOut className="w-4 h-4" /> Sign out</button>
                </div>
              </section>
              {!emailVerified ? (
                <section className="employee-verification-card">
                  <span className="employee-verification-icon"><Mail className="w-6 h-6" /></span>
                  <div>
                    <h2>Verify your institutional email</h2>
                    <p>We have not yet received email verification for {employeeFormUser.email}. Open the verification link sent to your inbox before uploading a document.</p>
                    <div className="employee-verification-actions">
                      <button type="button" className="employee-primary-button" onClick={handleEmployeeRefreshVerification}>I have verified — refresh status</button>
                      <button type="button" className="employee-secondary-button" onClick={handleEmployeeResendVerification}>Resend verification email</button>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="employee-panel">
                  <div className="employee-panel-heading">
                    <span className="employee-panel-icon upload"><Upload className="w-5 h-5" /></span>
                    <div>
                      <span className="employee-overline">DOCUMENT SUBMISSION</span>
                      <h2>Upload signed undertaking</h2>
                      <p>Check your details and upload a clear, complete copy of the signed undertaking.</p>
                    </div>
                  </div>
                  {!submissionsApiIsConfigured && <p className="employee-feedback error" role="status">The private server upload service has not yet been connected. Online submissions are temporarily unavailable. Please follow the official submission instructions communicated by AIIMS Raipur.</p>}
                  <form className="employee-form" onSubmit={handleEmployeeUpload}>
                    <div className="employee-form-two">
                      <label><span>Employee name</span><input type="text" value={employeeName} onChange={(event) => setEmployeeName(event.target.value)} maxLength={120} required /></label>
                      <label><span>Employee ID</span><input type="text" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} maxLength={50} required /></label>
                    </div>
                    <label><span>Department</span><input type="text" value={employeeDepartment} onChange={(event) => setEmployeeDepartment(event.target.value)} maxLength={100} required /></label>
                    <div className="employee-file-drop">
                      <input id="employee-undertaking-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setEmployeeFile(event.target.files?.[0] || null)} />
                      <label htmlFor="employee-undertaking-file">
                        <CloudUpload className="w-8 h-8" />
                        <strong>{employeeFile ? employeeFile.name : 'Choose your undertaking document'}</strong>
                        <span>PDF, JPG or PNG · Maximum file size 10 MB</span>
                        <em>Browse files</em>
                      </label>
                    </div>
                    {employeeUploadBusy && (
                      <div className="employee-upload-progress">
                        <div><span>Uploading document…</span><strong>{employeeUploadProgress}%</strong></div>
                        <div className="employee-progress-track"><span style={{ width: employeeUploadProgress + '%' }} /></div>
                      </div>
                    )}
                    <label className="employee-consent">
                      <input type="checkbox" checked={employeeConsent} onChange={(event) => setEmployeeConsent(event.target.checked)} />
                      <span>I confirm that this is my signed undertaking and the information entered above is correct. I understand that the submission will be verified by the authorised AIIMS Raipur administrator.</span>
                    </label>
                    <button type="submit" className="employee-primary-button" disabled={employeeUploadBusy || !submissionsApiIsConfigured}>
                      {employeeUploadBusy ? 'Uploading…' : submissionsApiIsConfigured ? 'Submit undertaking' : 'Online submission unavailable'}
                      <Upload className="w-4 h-4" />
                    </button>
                  </form>
                </section>
              )}
              {employeeError && <p className="employee-feedback error" role="alert">{employeeError}</p>}
              {employeeNotice && <p className="employee-feedback success" role="status">{employeeNotice}</p>}
              {emailVerified && (
                <section className="employee-panel">
                  <div className="employee-panel-heading employee-history-heading">
                    <div>
                      <span className="employee-overline">SUBMISSION HISTORY</span>
                      <h2>Your submitted documents</h2>
                      <p>Track the review status of each undertaking you have uploaded.</p>
                    </div>
                    <button type="button" className="employee-secondary-button" onClick={() => setEmployeeUploadRefresh((value) => value + 1)} disabled={employeeUploadsLoading}>
                      <RefreshCw className="w-4 h-4" /> Refresh
                    </button>
                  </div>
                  {!submissionsApiIsConfigured ? (
                    <div className="employee-history-empty"><FileText className="w-7 h-7" /><strong>Online submission service not connected</strong><span>Your submission history will appear here after the approved private server service is deployed.</span></div>
                  ) : employeeUploadsLoading ? (
                    <p className="employee-history-empty">Loading your submissions…</p>
                  ) : employeeUploads.length ? (
                    <div className="employee-submission-list">
                      {employeeUploads.map((item) => (
                        <article className="employee-submission-row" key={item.fullPath}>
                          <span className="employee-file-icon"><FileText className="w-5 h-5" /></span>
                          <div className="employee-submission-info">
                            <strong>{item.customMetadata.employeeName || item.name}</strong>
                            <span>{item.name} · {item.timeCreated ? new Date(item.timeCreated).toLocaleString('en-IN') : 'Date not available'}</span>
                            {item.customMetadata.adminRemark && <small>Administrator remark: {item.customMetadata.adminRemark}</small>}
                          </div>
                          <span className={'employee-status-pill status-' + String(item.customMetadata.status || 'Submitted').toLowerCase()}>{item.customMetadata.status || 'Submitted'}</span>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="employee-history-empty"><FileText className="w-7 h-7" /><strong>No undertaking submitted yet</strong><span>Your document status will appear here after submission.</span></div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
        <footer className="employee-portal-footer">All India Institute of Medical Sciences, Raipur · Staff Undertaking Management</footer>
      </div>
    );
  }

  if (!adminUser) {
    return (
      <div className="portal-login-bg relative overflow-hidden">
        {/* Animated Background */}
        <div className="absolute inset-0 overflow-hidden">
          <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl animate-pulse" />
          <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-emerald-600/10 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
        </div>

        <div className="portal-login-card relative">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-20 h-20 mb-4 rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 shadow-xl shadow-blue-600/20">
              <img src={aiimsLogo} className="w-12 h-12 object-contain" alt="AIIMS" />
            </div>
            <h1 className="text-3xl font-bold mb-2 bg-gradient-to-r from-blue-600 to-blue-700 bg-clip-text text-transparent">
              AIIMS Raipur
            </h1>
            <p className="text-sm opacity-60">Staff Compliance Portal</p>
          </div>

          <form onSubmit={async (e) => { 
            e.preventDefault(); 
            try {
              setLoginError('');
              setPasswordResetMessage('');
              await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
            } catch (error) {
              setLoginError('Login failed: ' + error.message);
            }
          }} className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2 opacity-60">Email Address</label>
              <input 
                type="email" 
                placeholder="admin@aiims.edu" 
                className={`w-full p-4 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                value={loginEmail} 
                onChange={e => setLoginEmail(e.target.value)} 
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2 opacity-60">Password</label>
              <input 
                type="password" 
                placeholder="••••••••" 
                className={`w-full p-4 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-300'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                value={loginPassword} 
                onChange={e => setLoginPassword(e.target.value)} 
                required
              />
            </div>
            <button className="w-full py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-xl font-bold hover:shadow-lg hover:shadow-blue-600/30 transition-all duration-300 hover:scale-[1.02]">
              Sign In Securely
            </button>
            <button
              type="button"
              onClick={handleForgotPassword}
              className="w-full text-sm text-blue-600 hover:text-blue-500 font-semibold"
            >
              Forgot password?
            </button>
            {loginError && <p className="text-sm text-red-500">{loginError}</p>}
            {passwordResetMessage && <p className="text-sm text-emerald-500">{passwordResetMessage}</p>}
          </form>

          <div className="employee-entry-link">
            <span>Employee?</span>
            <a href="/submit-undertaking">Submit your undertaking document <ArrowUpRight className="w-3.5 h-3.5" /></a>
          </div>
          <div className="mt-6 text-center text-xs opacity-40">
            <p>© 2026 AIIMS Raipur. All rights reserved.</p>
          </div>
        </div>
      </div>
    );
  }

  if (isLoadingData) {
    return (
      <div className={`flex items-center justify-center min-h-screen ${bgClass}`}>
        <p className="text-sm opacity-60">Loading staff records...</p>
      </div>
    );
  }

  return (
    <div className={'portal-shell ' + (darkMode ? 'portal-dark dark ' : '') + (sidebarCollapsed ? 'sidebar-collapsed ' : '') + (mobileNavOpen ? 'mobile-nav-open' : '')}>
      {showConfetti && <Confetti recycle={false} numberOfPieces={500} />}

      {mobileNavOpen && (
        <button
          type="button"
          className="portal-mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside className="portal-sidebar">
        <div className="portal-brand">
          <div className="portal-brand-mark">
            <img src={aiimsLogo} alt="AIIMS Raipur emblem" />
          </div>
          <div className="portal-brand-copy">
            <strong>AIIMS Raipur</strong>
            <span>Staff Compliance Portal</span>
          </div>
        </div>

        <button
          type="button"
          className="portal-sidebar-account"
          onClick={() => {
            setSettingsNotice('');
            setSettingsError('');
            setActiveView('settings');
            setMobileNavOpen(false);
          }}
          aria-label="Open administrator settings"
          title="Open administrator settings"
        >
          <span className="portal-account-avatar">
            {String(adminUser.email || 'A').slice(0, 1).toUpperCase()}
          </span>
          <span className="portal-account-copy">
            <strong title={adminUser.email}>{adminUser.email}</strong>
            <span>Administrator · Account settings</span>
          </span>
          <span className="portal-account-status" title="Signed in" />
          <Settings2 className="portal-account-settings-icon w-4 h-4" aria-hidden="true" />
        </button>

        <div className="portal-nav-caption">WORKSPACE</div>
        <nav className="portal-nav" aria-label="Main navigation">
          {[
            { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard', badge: null },
            { id: 'registry', icon: List, label: 'Staff Registry', badge: stats.total },
            { id: 'departments', icon: Building2, label: 'Departments', badge: Object.keys(stats.departments).length },
            { id: 'audit', icon: History, label: 'Audit Trail', badge: null },
            { id: 'submissions', icon: FileText, label: 'Submissions', badge: documentSubmissions.filter((item) => (item.customMetadata.status || 'Submitted') === 'Submitted').length },
            { id: 'settings', icon: Settings2, label: 'Settings', badge: null },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileNavOpen(false);
              }}
              className={'portal-nav-item ' + (activeView === item.id ? 'active' : '')}
              aria-current={activeView === item.id ? 'page' : undefined}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <span className="portal-nav-leading">
                <item.icon className="w-[18px] h-[18px]" aria-hidden="true" />
                <span className="portal-nav-label">{item.label}</span>
              </span>
              {item.badge !== null && (
                <span className="portal-nav-badge">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="portal-sidebar-bottom">
          <div className="portal-secure-note">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <div className="portal-secure-copy">
              <strong>Institutional workspace</strong>
              <span>Authorized access only</span>
            </div>
          </div>
          <div className="portal-sidebar-actions">
            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="portal-sidebar-action"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="portal-sidebar-action portal-signout"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </div>
          <div className="portal-sidebar-footer-text">AIIMS RAIPUR <span>•</span> INTERNAL PORTAL</div>
        </div>
      </aside>

      <main className="portal-main">
        <header className="portal-topbar">
          <div className="portal-topbar-left">
            <button
              type="button"
              className="portal-mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              className="portal-collapse-button"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-[18px] h-[18px]" />}
            </button>
            <div className="portal-topbar-heading">
              <div className="portal-breadcrumb">
                <span>AIIMS RAIPUR</span>
                <ChevronRight className="w-3 h-3" />
                <strong>{pageTitle}</strong>
              </div>
              <h2>{pageTitle}</h2>
            </div>
          </div>
          <div className="portal-topbar-right">
            <div className="portal-date-stamp">
              <span>Today</span>
              <strong>{todayLabel}</strong>
            </div>
            <div className="portal-topbar-user">
              <span className="portal-topbar-avatar">{String(adminUser.email || 'A').slice(0, 1).toUpperCase()}</span>
              <span className="portal-topbar-user-copy">
                <strong>{adminUser.email}</strong>
                <small>Administrator</small>
              </span>
            </div>
          </div>
        </header>

        <div className="portal-content">
          {activeView === 'dashboard' && (
            <div className="portal-view-stack">
              <section className="portal-welcome">
                <div className="portal-welcome-grid">
                  <div className="portal-welcome-copy">
                    <span className="portal-welcome-eyebrow">
                      <ShieldCheck className="w-4 h-4" />
                      AIIMS RAIPUR <span> / </span> ADMINISTRATIVE WORKSPACE
                    </span>
                    <h1>Staff compliance overview</h1>
                    <p>Monitor undertaking submissions and review staff records across institutional departments.</p>
                  </div>
                  <div className="portal-welcome-action">
                    <div className="portal-welcome-date">
                      <span>REPORTING DATE</span>
                      <strong>{todayLabel}</strong>
                    </div>
                    <button
                      type="button"
                      className="portal-button portal-button-light"
                      onClick={() => setActiveView('registry')}
                    >
                      Open staff registry <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="portal-welcome-foot">
                  <span><span className="portal-welcome-dot" /> Live institutional records</span>
                  <span>Staff undertaking management</span>
                </div>
              </section>

              <section className="portal-stats-grid" aria-label="Compliance summary">
                <StatCard icon={Users} label="Total staff" value={stats.total.toLocaleString('en-IN')} note="Registered personnel" tone="blue" />
                <StatCard icon={CheckCircle2} label="Compliant" value={stats.compliant.toLocaleString('en-IN')} note="Verified undertakings" tone="green" />
                <StatCard icon={Clock} label="Pending" value={stats.pending.toLocaleString('en-IN')} note="Awaiting submission" tone="amber" />
                <StatCard icon={Award} label="Compliance rate" value={stats.percentage + '%'} note="Overall completion" tone="violet" />
              </section>

              <section className="portal-dashboard-primary">
                <article className="portal-panel portal-compliance-panel">
                  <div className="portal-panel-heading">
                    <div>
                      <span className="portal-overline">COMPLIANCE STATUS</span>
                      <h3>Undertaking completion</h3>
                      <p>Current status across all registered staff records.</p>
                    </div>
                    <span className="portal-panel-chip">Institution-wide</span>
                  </div>
                  <div className="portal-compliance-content">
                    <div className="portal-compliance-gauge" style={{ '--progress': stats.percentage + '%' }}>
                      <div className="portal-compliance-gauge-inner">
                        <strong>{stats.percentage}%</strong>
                        <span>complete</span>
                      </div>
                    </div>
                    <div className="portal-compliance-breakdown">
                      <div className="portal-breakdown-item">
                        <div className="portal-breakdown-label">
                          <span className="portal-legend-dot portal-dot-green" />
                          <span>Submitted and verified</span>
                          <strong>{stats.compliant.toLocaleString('en-IN')}</strong>
                        </div>
                        <div className="portal-progress-track">
                          <span className="portal-progress-green" style={{ width: stats.total ? (stats.compliant / stats.total * 100) + '%' : '0%' }} />
                        </div>
                      </div>
                      <div className="portal-breakdown-item">
                        <div className="portal-breakdown-label">
                          <span className="portal-legend-dot portal-dot-amber" />
                          <span>Awaiting submission</span>
                          <strong>{stats.pending.toLocaleString('en-IN')}</strong>
                        </div>
                        <div className="portal-progress-track">
                          <span className="portal-progress-amber" style={{ width: stats.total ? (stats.pending / stats.total * 100) + '%' : '0%' }} />
                        </div>
                      </div>
                      <div className="portal-compliance-footnote">
                        <span>{stats.total.toLocaleString('en-IN')} total staff records</span>
                        <span>{stats.percentage}% complete</span>
                      </div>
                    </div>
                  </div>
                  <div className="portal-panel-footer">
                    <button
                      type="button"
                      className="portal-text-link"
                      onClick={() => {
                        setFilterStatus('compliant');
                        setFilterDept('all');
                        setSearchTerm('');
                        setActiveView('registry');
                      }}
                    >
                      View compliant staff <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="portal-text-link"
                      onClick={() => {
                        setFilterStatus('pending');
                        setFilterDept('all');
                        setSearchTerm('');
                        setActiveView('registry');
                      }}
                    >
                      Review pending <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </article>

                <article className="portal-panel portal-priority-panel">
                  <div className="portal-priority-icon"><AlertCircle className="w-5 h-5" /></div>
                  <span className="portal-overline">ACTION REQUIRED</span>
                  <h3>{stats.pending.toLocaleString('en-IN')} staff records pending</h3>
                  <p>These records are currently marked as awaiting undertaking submission. Review the pending list to follow up with the concerned departments.</p>
                  <div className="portal-priority-divider" />
                  <div className="portal-priority-meta">
                    <span>Pending share</span>
                    <strong>{stats.total ? Math.round((stats.pending / stats.total) * 100) : 0}% of records</strong>
                  </div>
                  <div className="portal-progress-track portal-priority-track">
                    <span style={{ width: (stats.total ? (stats.pending / stats.total * 100) : 0) + '%' }} />
                  </div>
                  <div className="portal-priority-actions">
                    <button
                      type="button"
                      className="portal-button portal-button-primary"
                      onClick={() => {
                        setFilterStatus('pending');
                        setFilterDept('all');
                        setSearchTerm('');
                        setActiveView('registry');
                      }}
                    >
                      Review pending staff <ArrowUpRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="portal-button portal-button-secondary"
                      onClick={() => {
                        setFormData({ firstName: '', lastName: '', email: '', department: '', phone: '', position: '', undertakingReceived: false });
                        setIsAddModalOpen(true);
                      }}
                    >
                      <UserPlus className="w-4 h-4" /> Add staff record
                    </button>
                  </div>
                </article>
              </section>

              <section className="portal-dashboard-secondary">
                <article className="portal-panel portal-activity-panel">
                  <div className="portal-panel-heading">
                    <div>
                      <span className="portal-overline">AUDIT & ACTIVITY</span>
                      <h3>Recent activity</h3>
                      <p>Latest recorded changes to staff compliance records.</p>
                    </div>
                    <button type="button" className="portal-text-link" onClick={() => setActiveView('audit')}>
                      View audit trail <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  {auditLogs.length ? (
                    <div className="portal-activity-list">
                      {auditLogs.slice(0, 5).map((log, i) => (
                        <div className="portal-activity-row" key={log.id || i}>
                          <span className={'portal-activity-icon ' + (log.action === 'Created' ? 'activity-created' : log.action === 'Deleted' ? 'activity-deleted' : 'activity-updated')}>
                            {log.action === 'Created' ? <Plus className="w-4 h-4" /> : log.action === 'Deleted' ? <Trash2 className="w-4 h-4" /> : <Edit2 className="w-4 h-4" />}
                          </span>
                          <div className="portal-activity-body">
                            <strong>{log.details || 'Staff record updated'}</strong>
                            <span>{log.user || 'Administrator'} <span>•</span> {log.timestamp ? new Date(log.timestamp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Date not available'}</span>
                          </div>
                          <span className={'portal-activity-tag ' + (log.action === 'Created' ? 'tag-created' : log.action === 'Deleted' ? 'tag-deleted' : 'tag-updated')}>{log.action || 'Updated'}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="portal-empty-state">
                      <ClipboardList className="w-8 h-8" />
                      <strong>No activity recorded yet</strong>
                      <span>Staff record updates will appear here.</span>
                    </div>
                  )}
                </article>

                <article className="portal-panel portal-department-snapshot">
                  <div className="portal-panel-heading">
                    <div>
                      <span className="portal-overline">DEPARTMENT SNAPSHOT</span>
                      <h3>Department overview</h3>
                      <p>Departments with the highest staff counts.</p>
                    </div>
                    <button type="button" className="portal-icon-link" onClick={() => setActiveView('departments')} aria-label="View all departments">
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                  {Object.entries(stats.departments).length ? (
                    <div className="portal-department-list">
                      {Object.entries(stats.departments)
                        .sort((a, b) => b[1].total - a[1].total)
                        .slice(0, 5)
                        .map(([name, data]) => {
                          const percentage = data.total ? Math.round((data.compliant / data.total) * 100) : 0;
                          return (
                            <button
                              type="button"
                              className="portal-department-row"
                              key={name}
                              onClick={() => {
                                setFilterDept(name);
                                setFilterStatus('all');
                                setSearchTerm('');
                                setActiveView('registry');
                              }}
                            >
                              <span className="portal-department-row-name">{name}</span>
                              <span className="portal-department-row-track"><span style={{ width: percentage + '%' }} /></span>
                              <strong>{percentage}%</strong>
                            </button>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="portal-empty-state compact">
                      <Building2 className="w-7 h-7" />
                      <strong>No department data available</strong>
                    </div>
                  )}
                  <button type="button" className="portal-text-link portal-department-all" onClick={() => setActiveView('departments')}>
                    Explore all departments <ChevronRight className="w-4 h-4" />
                  </button>
                </article>
              </section>
            </div>
          )}

          {activeView === 'registry' && (
            <div className="portal-view-stack">
              <div className="portal-page-heading">
                <div>
                  <span className="portal-overline">STAFF MANAGEMENT</span>
                  <h1>Staff Registry</h1>
                  <p>Search, review and maintain institutional staff undertaking records.</p>
                </div>
                <div className="portal-page-actions">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={handleImportCsv}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isImporting}
                    className="portal-button portal-button-secondary"
                  >
                    <Upload className="w-4 h-4" /> {isImporting ? 'Importing…' : 'Import CSV'}
                  </button>
                  <button type="button" onClick={exportToCsv} className="portal-button portal-button-secondary">
                    <Download className="w-4 h-4" /> Export CSV
                  </button>
                </div>
              </div>

              <div className="portal-registry-summary">
                <div>
                  <strong>{filteredEmployees.length.toLocaleString('en-IN')}</strong>
                  <span>records shown</span>
                </div>
                <span className="portal-summary-divider" />
                <div>
                  <strong>{stats.total.toLocaleString('en-IN')}</strong>
                  <span>total staff</span>
                </div>
                <span className="portal-summary-divider" />
                <div>
                  <strong>{stats.pending.toLocaleString('en-IN')}</strong>
                  <span>pending undertakings</span>
                </div>
              </div>

              <section className="portal-table-card">
                <div className="portal-table-toolbar">
                  <div className="portal-search-wrap">
                    <Search className="w-4 h-4" />
                    <input
                      className="portal-field portal-search-field"
                      placeholder="Search by name or email address…"
                      aria-label="Search staff records"
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                    />
                  </div>
                  <div className="portal-filter-controls">
                    <select
                      className="portal-field portal-select-field"
                      aria-label="Filter by department"
                      value={filterDept}
                      onChange={e => setFilterDept(e.target.value)}
                    >
                      <option value="all">All departments</option>
                      {Object.keys(stats.departments).sort().map(dept => (
                        <option key={dept} value={dept}>{dept}</option>
                      ))}
                    </select>
                    <select
                      className="portal-field portal-select-field"
                      aria-label="Filter by undertaking status"
                      value={filterStatus}
                      onChange={e => setFilterStatus(e.target.value)}
                    >
                      <option value="all">All statuses</option>
                      <option value="compliant">Compliant</option>
                      <option value="pending">Pending</option>
                    </select>
                    <button
                      type="button"
                      className="portal-button portal-button-primary"
                      onClick={() => {
                        setFormData({ firstName: '', lastName: '', email: '', department: '', phone: '', position: '', undertakingReceived: false });
                        setIsAddModalOpen(true);
                      }}
                    >
                      <Plus className="w-4 h-4" /> Add staff
                    </button>
                  </div>
                </div>

                <div className="portal-table-heading">
                  <div>
                    <h3>Institutional staff records</h3>
                    <p>Showing {filteredEmployees.length.toLocaleString('en-IN')} of {stats.total.toLocaleString('en-IN')} records</p>
                  </div>
                  <span className="portal-table-live"><span /> Record list</span>
                </div>

                <div className="portal-table-wrap">
                  <table className="portal-table">
                    <thead>
                      <tr>
                        <th>Staff member</th>
                        <th>Contact details</th>
                        <th>Department</th>
                        <th>Undertaking status</th>
                        <th>Last updated</th>
                        <th className="text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEmployees.length ? filteredEmployees.map(emp => (
                        <tr key={emp.id}>
                          <td>
                            <div className="portal-person-cell">
                              <span className="portal-person-avatar">{String(emp.firstName || '').slice(0, 1)}{String(emp.lastName || '').slice(0, 1)}</span>
                              <span>
                                <strong>{emp.firstName || ''} {emp.lastName || ''}</strong>
                                <small>{emp.position || 'Staff member'}</small>
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="portal-contact-cell">
                              <span><Mail className="w-3.5 h-3.5" /> {emp.email}</span>
                              {emp.phone && <span><Phone className="w-3.5 h-3.5" /> {emp.phone}</span>}
                            </div>
                          </td>
                          <td><span className="portal-dept-chip">{emp.department || 'Unassigned'}</span></td>
                          <td><StatusBadge status={emp.undertakingReceived ? 'Accepted' : 'Pending'} /></td>
                          <td className="portal-date-cell">{emp.updatedAt ? new Date(emp.updatedAt).toLocaleDateString('en-IN') : '—'}</td>
                          <td>
                            <div className="portal-row-actions">
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(emp);
                                  setIsAddModalOpen(true);
                                }}
                                className="portal-row-action edit"
                                title="Edit staff record"
                                aria-label={'Edit ' + (emp.firstName || emp.email)}
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(emp, (emp.firstName || '') + ' ' + (emp.lastName || ''))}
                                className="portal-row-action delete"
                                title="Delete staff record"
                                aria-label={'Delete ' + (emp.firstName || emp.email)}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )) : (
                        <tr>
                          <td colSpan={6}>
                            <div className="portal-empty-state">
                              <Search className="w-8 h-8" />
                              <strong>No matching staff records</strong>
                              <span>Try changing the search term or filters.</span>
                              <button type="button" className="portal-text-link" onClick={() => {
                                setSearchTerm('');
                                setFilterDept('all');
                                setFilterStatus('all');
                              }}>Clear all filters <ChevronRight className="w-4 h-4" /></button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="portal-table-footer">
                  <span>Staff registry</span>
                  <span>{filteredEmployees.length.toLocaleString('en-IN')} visible records</span>
                </div>
              </section>
            </div>
          )}

          {activeView === 'departments' && (
            <div className="portal-view-stack">
              <div className="portal-page-heading">
                <div>
                  <span className="portal-overline">INSTITUTIONAL BREAKDOWN</span>
                  <h1>Departments</h1>
                  <p>Review undertaking completion across the departments represented in the staff registry.</p>
                </div>
                <span className="portal-heading-count">{Object.keys(stats.departments).length} departments</span>
              </div>

              <div className="portal-department-summary-grid">
                <div className="portal-summary-card">
                  <span className="portal-summary-card-icon blue"><Building2 className="w-5 h-5" /></span>
                  <span><small>Departments represented</small><strong>{Object.keys(stats.departments).length}</strong></span>
                </div>
                <div className="portal-summary-card">
                  <span className="portal-summary-card-icon green"><Users className="w-5 h-5" /></span>
                  <span><small>Staff registered</small><strong>{stats.total.toLocaleString('en-IN')}</strong></span>
                </div>
                <div className="portal-summary-card">
                  <span className="portal-summary-card-icon amber"><Clock className="w-5 h-5" /></span>
                  <span><small>Pending undertakings</small><strong>{stats.pending.toLocaleString('en-IN')}</strong></span>
                </div>
              </div>

              {Object.entries(stats.departments).length ? (
                <div className="portal-departments-grid">
                  {Object.entries(stats.departments)
                    .sort((a, b) => a[0].localeCompare(b[0]))
                    .map(([name, data]) => {
                      const percentage = data.total ? Math.round((data.compliant / data.total) * 100) : 0;
                      return (
                        <article className="portal-department-card" key={name}>
                          <div className="portal-department-card-top">
                            <span className="portal-department-card-icon"><Building2 className="w-5 h-5" /></span>
                            <span className={'portal-department-percent ' + (percentage >= 80 ? 'good' : percentage >= 50 ? 'medium' : 'low')}>{percentage}%</span>
                          </div>
                          <h3>{name}</h3>
                          <p>{data.total.toLocaleString('en-IN')} registered staff</p>
                          <div className="portal-department-card-metrics">
                            <div><strong>{data.compliant.toLocaleString('en-IN')}</strong><span>Compliant</span></div>
                            <div><strong>{(data.total - data.compliant).toLocaleString('en-IN')}</strong><span>Pending</span></div>
                          </div>
                          <div className="portal-progress-track">
                            <span className="portal-progress-green" style={{ width: percentage + '%' }} />
                          </div>
                          <button
                            type="button"
                            className="portal-text-link"
                            onClick={() => {
                              setFilterDept(name);
                              setFilterStatus('all');
                              setSearchTerm('');
                              setActiveView('registry');
                            }}
                          >
                            View department staff <ArrowUpRight className="w-4 h-4" />
                          </button>
                        </article>
                      );
                    })}
                </div>
              ) : (
                <div className="portal-panel"><div className="portal-empty-state"><Building2 className="w-8 h-8" /><strong>No departments available</strong><span>Department summaries will appear when staff records are available.</span></div></div>
              )}
            </div>
          )}

          {activeView === 'audit' && (
            <div className="portal-view-stack">
              <div className="portal-page-heading">
                <div>
                  <span className="portal-overline">RECORD HISTORY</span>
                  <h1>Audit Trail</h1>
                  <p>Chronological activity recorded by the staff compliance portal.</p>
                </div>
                <span className="portal-heading-count">{auditLogs.length.toLocaleString('en-IN')} events</span>
              </div>

              <section className="portal-audit-panel">
                <div className="portal-table-heading">
                  <div>
                    <h3>Recorded activity</h3>
                    <p>Recent additions, updates and undertaking status changes.</p>
                  </div>
                  <span className="portal-table-live"><span /> Audit history</span>
                </div>
                {auditLogs.length ? (
                  <div className="portal-audit-list">
                    {auditLogs.map((log, i) => (
                      <article className="portal-audit-row" key={log.id || i}>
                        <span className={'portal-audit-icon ' + (log.action === 'Created' ? 'activity-created' : log.action === 'Deleted' ? 'activity-deleted' : 'activity-updated')}>
                          {log.action === 'Created' ? <Plus className="w-4 h-4" /> : log.action === 'Deleted' ? <Trash2 className="w-4 h-4" /> : <Edit2 className="w-4 h-4" />}
                        </span>
                        <div className="portal-audit-content">
                          <div className="portal-audit-title">
                            <strong>{log.details || 'Staff record updated'}</strong>
                            <span className={'portal-activity-tag ' + (log.action === 'Created' ? 'tag-created' : log.action === 'Deleted' ? 'tag-deleted' : 'tag-updated')}>{log.action || 'Updated'}</span>
                          </div>
                          <div className="portal-audit-meta">
                            <span><UserCircle className="w-3.5 h-3.5" /> {log.user || 'Administrator'}</span>
                            <span><Calendar className="w-3.5 h-3.5" /> {log.timestamp ? new Date(log.timestamp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Date not available'}</span>
                            <span><Clock className="w-3.5 h-3.5" /> {log.timestamp ? new Date(log.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="portal-empty-state">
                    <ClipboardList className="w-8 h-8" />
                    <strong>No audit events available</strong>
                    <span>Changes to staff records will be listed here when recorded.</span>
                  </div>
                )}
              </section>
            </div>
          )}
          {activeView === 'submissions' && (
            <div className="portal-view-stack">
              <div className="portal-page-heading">
                <div>
                  <span className="portal-overline">EMPLOYEE DOCUMENT REVIEW</span>
                  <h1>Undertaking Submissions</h1>
                  <p>Review uploaded documents, verify the employee against the staff registry and record the decision.</p>
                </div>
                <button type="button" className="portal-button portal-button-secondary" onClick={() => setDocumentSubmissionRefresh((value) => value + 1)} disabled={documentSubmissionsLoading}>
                  <RefreshCw className="w-4 h-4" /> Refresh submissions
                </button>
              </div>
              <div className="portal-submission-review-note">
                <ShieldCheck className="w-5 h-5" />
                <div><strong>Verification required before acceptance</strong><span>Compare the employee's institutional email and employee ID with the approved staff records before accepting a document. An email-domain match alone does not confirm employment.</span></div>
              </div>
              {documentSubmissionsError && <p className="employee-feedback error" role="alert">{documentSubmissionsError}</p>}
              {documentSubmissionsLoading ? (
                <section className="portal-table-card"><div className="portal-empty-state"><RefreshCw className="w-7 h-7" /><strong>Loading document submissions…</strong></div></section>
              ) : documentSubmissions.length ? (
                <section className="portal-table-card">
                  <div className="portal-table-heading">
                    <div><h3>Received undertaking documents</h3><p>{documentSubmissions.length.toLocaleString('en-IN')} document(s) held on the private server.</p></div>
                    <span className="portal-table-live"><span /> Private server storage</span>
                  </div>
                  <div className="portal-table-wrap">
                    <table className="portal-table portal-submissions-table">
                      <thead><tr><th>Employee details</th><th>Document</th><th>Registry match</th><th>Status</th><th>Submitted</th><th>Actions</th></tr></thead>
                      <tbody>
                        {documentSubmissions.map((submission) => {
                          const metadata = submission.customMetadata || {};
                          const status = metadata.status || 'Submitted';
                          return (
                            <tr key={submission.fullPath}>
                              <td>
                                <div className="portal-person-cell">
                                  <span className="portal-person-avatar">{String(metadata.employeeName || 'E').trim().slice(0, 1).toUpperCase()}</span>
                                  <span><strong>{metadata.employeeName || 'Name not provided'}</strong><small>{metadata.employeeEmail || 'Email unavailable'} · ID: {metadata.employeeId || '—'}</small><small>{metadata.department || 'Department not provided'}</small></span>
                                </div>
                              </td>
                              <td><div className="portal-contact-cell"><strong>{submission.name}</strong><span>{submission.contentType || 'Unknown type'} · {(submission.size / (1024 * 1024)).toFixed(2)} MB</span></div></td>
                              <td>
                                {submission.matchingStaff ? (
                                  <span className="portal-registry-match"><CheckCircle2 className="w-3.5 h-3.5" /> Email found in registry</span>
                                ) : (
                                  <span className="portal-registry-unmatched"><AlertCircle className="w-3.5 h-3.5" /> No email match</span>
                                )}
                              </td>
                              <td><span className={'employee-status-pill status-' + status.toLowerCase()}>{status}</span>{metadata.adminRemark && <small className="portal-review-remark">{metadata.adminRemark}</small>}</td>
                              <td className="portal-date-cell">{submission.timeCreated ? new Date(submission.timeCreated).toLocaleString('en-IN') : '—'}</td>
                              <td>
                                <div className="portal-row-actions portal-submission-actions">
                                  <button type="button" className="portal-row-action edit" title="Preview document" aria-label="Preview document" onClick={() => handleAdminPreviewSubmission(submission)}><Eye className="w-4 h-4" /></button>
                                  {status === 'Submitted' && (
                                    <>
                                      <button type="button" className="portal-row-action approve" title="Accept after verification" aria-label="Accept undertaking" disabled={submissionReviewBusy === submission.fullPath || !submission.matchingStaff} onClick={() => handleAdminReviewSubmission(submission, 'Accepted')}><CheckCircle2 className="w-4 h-4" /></button>
                                      <button type="button" className="portal-row-action delete" title="Request correction" aria-label="Request corrected undertaking" disabled={submissionReviewBusy === submission.fullPath} onClick={() => handleAdminReviewSubmission(submission, 'Rejected')}><XCircle className="w-4 h-4" /></button>
                                    </>
                                  )}
                                  {submissionReviewBusy === submission.fullPath && <span className="portal-date-cell">Saving…</span>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="portal-table-footer"><span>Private employee submissions</span><span>Access is authenticated and role-restricted by the API</span></div>
                </section>
              ) : (
                <section className="portal-table-card"><div className="portal-empty-state"><FileText className="w-8 h-8" /><strong>No undertaking documents received</strong><span>Employee submissions will appear here after they verify their institutional email and upload a document.</span></div></section>
              )}
            </div>
          )}

          {activeView === 'settings' && (
            <div className="portal-view-stack">
              <div className="portal-page-heading">
                <div>
                  <span className="portal-overline">ACCOUNT & PREFERENCES</span>
                  <h1>Administrator Settings</h1>
                  <p>Manage your portal account preferences and sign-in options.</p>
                </div>
                <span className="portal-heading-count"><ShieldCheck className="inline w-3.5 h-3.5 mr-1" /> Authorized session</span>
              </div>

              <div className="portal-settings-grid">
                <section className="portal-settings-card">
                  <div className="portal-settings-card-heading">
                    <span className="portal-settings-icon"><UserCircle className="w-5 h-5" /></span>
                    <div>
                      <span className="portal-overline">SIGNED-IN PROFILE</span>
                      <h3>Administrator account</h3>
                      <p>Account currently authenticated with the portal.</p>
                    </div>
                  </div>
                  <div className="portal-settings-profile">
                    <span className="portal-settings-avatar">{String(adminUser.email || 'A').slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong>{adminUser.email}</strong>
                      <span>AIIMS Raipur · Portal administrator</span>
                    </div>
                    <span className="portal-settings-active"><span /> Active</span>
                  </div>
                  <div className="portal-settings-detail-list">
                    <div><span>Email address</span><strong>{adminUser.email || 'Not available'}</strong></div>
                    <div><span>Email verification</span><strong className={adminUser.emailVerified ? 'settings-verified' : 'settings-unverified'}>
                      {adminUser.emailVerified ? 'Verified' : 'Not marked as verified'}
                    </strong></div>
                    <div><span>Session status</span><strong className="settings-verified">Signed in</strong></div>
                  </div>
                </section>

                <section className="portal-settings-card">
                  <div className="portal-settings-card-heading">
                    <span className="portal-settings-icon security"><KeyRound className="w-5 h-5" /></span>
                    <div>
                      <span className="portal-overline">SIGN-IN & SECURITY</span>
                      <h3>Password management</h3>
                      <p>Request a secure password reset link for your account.</p>
                    </div>
                  </div>
                  <div className="portal-settings-info">
                    <ShieldCheck className="w-5 h-5" />
                    <p>The portal does not view or store your password. Password changes are completed through the official Firebase password-reset email.</p>
                  </div>
                  <button
                    type="button"
                    className="portal-button portal-button-primary portal-settings-reset"
                    onClick={handleAdminPasswordReset}
                    disabled={isSendingSettingsReset || !adminUser.email}
                  >
                    <KeyRound className="w-4 h-4" />
                    {isSendingSettingsReset ? 'Sending reset email…' : 'Send password reset email'}
                  </button>
                  {settingsNotice && <p className="portal-settings-message success" role="status">{settingsNotice}</p>}
                  {settingsError && <p className="portal-settings-message error" role="alert">{settingsError}</p>}
                </section>

                <section className="portal-settings-card">
                  <div className="portal-settings-card-heading">
                    <span className="portal-settings-icon appearance"><MonitorCog className="w-5 h-5" /></span>
                    <div>
                      <span className="portal-overline">DISPLAY PREFERENCES</span>
                      <h3>Appearance</h3>
                      <p>Choose the display mode for your portal workspace.</p>
                    </div>
                  </div>
                  <div className="portal-settings-theme-row">
                    <div className="portal-settings-theme-preview">
                      <span className={darkMode ? 'theme-preview-dark' : 'theme-preview-light'}>
                        <span />
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                    <div className="portal-settings-theme-copy">
                      <strong>{darkMode ? 'Dark appearance' : 'Light appearance'}</strong>
                      <span>{darkMode ? 'A darker interface for low-light environments.' : 'A bright, high-contrast interface for everyday use.'}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={darkMode}
                      aria-label="Toggle dark appearance"
                      className={'portal-theme-switch ' + (darkMode ? 'is-on' : '')}
                      onClick={() => setDarkMode(!darkMode)}
                    >
                      <span />
                    </button>
                  </div>
                  <p className="portal-settings-footnote">Your appearance preference is saved in this browser and will be restored on your next visit.</p>
                  <div className="portal-font-setting">
                    <div className="portal-font-setting-heading">
                      <div>
                        <strong>Interface text size</strong>
                        <span>Increase smaller labels and text for easier reading.</span>
                      </div>
                      <span className="portal-font-sample" aria-hidden="true">Aa</span>
                    </div>
                    <div className="portal-font-options" role="group" aria-label="Interface text size">
                      {[
                        { id: 'standard', label: 'Standard', sample: 'Aa' },
                        { id: 'comfortable', label: 'Comfortable', sample: 'Aa' },
                        { id: 'large', label: 'Large', sample: 'Aa' },
                      ].map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          className={'portal-font-option ' + (fontSizePreference === option.id ? 'selected' : '')}
                          aria-pressed={fontSizePreference === option.id}
                          onClick={() => setFontSizePreference(option.id)}
                        >
                          <span className={'portal-font-option-sample sample-' + option.id}>{option.sample}</span>
                          <span>{option.label}</span>
                        </button>
                      ))}
                    </div>
                    <p className="portal-settings-footnote">This setting is saved in this browser and applies across the portal. Comfortable is the default.</p>
                  </div>
                </section>

                <section className="portal-settings-card">
                  <div className="portal-settings-card-heading">
                    <span className="portal-settings-icon portal"><BadgeCheck className="w-5 h-5" /></span>
                    <div>
                      <span className="portal-overline">PORTAL INFORMATION</span>
                      <h3>Institutional workspace</h3>
                      <p>Application and access information.</p>
                    </div>
                  </div>
                  <div className="portal-settings-detail-list">
                    <div><span>Portal</span><strong>AIIMS Raipur Staff Compliance Portal</strong></div>
                    <div><span>Access level</span><strong>Administrator</strong></div>
                    <div><span>Data connection</span><strong>Live portal records</strong></div>
                  </div>
                  <div className="portal-settings-shortcut">
                    <span>Need to review staff compliance?</span>
                    <button type="button" className="portal-text-link" onClick={() => setActiveView('registry')}>
                      Open Staff Registry <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </main>
      {/* Enhanced Add/Edit Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className={`w-full max-w-2xl p-8 rounded-3xl border ${cardClass} shadow-2xl animate-in zoom-in-95 duration-200`}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold">
                {employees.find(e => e.email === formData.email) ? 'Edit Staff Record' : 'Add New Staff'}
              </h3>
              <button 
                onClick={() => setIsAddModalOpen(false)}
                className="p-2 hover:bg-slate-800 rounded-lg transition-all"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2 opacity-60">First Name *</label>
                  <input 
                    className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                    placeholder="John" 
                    value={formData.firstName} 
                    onChange={e => setFormData({ ...formData, firstName: e.target.value })} 
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 opacity-60">Last Name *</label>
                  <input 
                    className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                    placeholder="Doe" 
                    value={formData.lastName} 
                    onChange={e => setFormData({ ...formData, lastName: e.target.value })} 
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2 opacity-60">Email Address *</label>
                <input 
                  type="email"
                  className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                  placeholder="john.doe@aiims.edu" 
                  value={formData.email} 
                  onChange={e => setFormData({ ...formData, email: e.target.value })} 
                  required
                  disabled={!!employees.find(e => e.email === formData.email)}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2 opacity-60">Department *</label>
                  <input 
                    className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                    placeholder="Cardiology" 
                    value={formData.department} 
                    onChange={e => setFormData({ ...formData, department: e.target.value })} 
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 opacity-60">Position</label>
                  <input 
                    className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                    placeholder="Senior Consultant" 
                    value={formData.position} 
                    onChange={e => setFormData({ ...formData, position: e.target.value })} 
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2 opacity-60">Phone Number</label>
                <input 
                  type="tel"
                  className={`w-full p-3 rounded-xl border ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200'} focus:ring-2 focus:ring-blue-600 focus:border-transparent outline-none transition-all`}
                  placeholder="+91 98765 43210" 
                  value={formData.phone} 
                  onChange={e => setFormData({ ...formData, phone: e.target.value })} 
                />
              </div>

              <div className={`flex items-center gap-3 p-4 rounded-xl border ${darkMode ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
                <input 
                  type="checkbox" 
                  id="undertaking"
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-600"
                  checked={formData.undertakingReceived} 
                  onChange={e => setFormData({ ...formData, undertakingReceived: e.target.checked })} 
                />
                <label htmlFor="undertaking" className="text-sm font-medium cursor-pointer">
                  Undertaking Document Received and Verified
                </label>
              </div>

              <div className="flex gap-3 pt-4">
                <button 
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className={`flex-1 py-3 rounded-xl font-bold transition-all ${
                    darkMode ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'
                  }`}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="flex-1 py-3 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-xl font-bold hover:shadow-lg hover:shadow-blue-600/30 transition-all hover:scale-[1.02]"
                >
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
