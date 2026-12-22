const TASK_LABELS = {
  single_choice: 'Single Choice',
  multi_choice: 'Multi-Tag',
  rating: 'Rating (0–10)',
  free_text: 'Free Text',
  bbox: 'Image (Box / Keypoint / Polygon)',
  multi_field: 'Multi-Field',
};

const ALL_TASK_TYPES = ['single_choice', 'multi_choice', 'rating', 'free_text', 'bbox', 'multi_field'];

const TASK_HINTS = {
  single_choice: 'Select one option',
  multi_choice: 'Select all that apply',
  rating: 'Pick score on scale',
  free_text: 'Write structured text',
  bbox: 'Box, keypoint, or polygon',
  multi_field: 'Fill one or more fields below',
};

const ROLE_LABELS = {
  owner: 'Owner',
  co_admin: 'Co-Admin',
  annotator: 'Annotator',
  viewer: 'Viewer',
};

const ROLE_RANK = {
  owner: 3,
  co_admin: 2,
  annotator: 1,
  viewer: 0,
};

const REVIEW_MODE_LABELS = {
  direct: 'Direct',
  qa_review: 'QA Review',
  consensus: 'Dual Consensus',
};

const QA_LABELS = {
  in_review: 'In Review',
  approved: 'Approved',
  rejected: 'Revision',
  agreed: 'Agreed',
  disagreement: 'Disagreement',
};

const TOOL_HINTS = {
  select: 'Drag any box or keypoint to move it, or drag a box corner handle to resize.',
  box: 'Click and drag on the image to draw a bounding box.',
  keypoint: 'Click anywhere on the image to place a labeled keypoint.',
  polygon: 'Click to place polygon vertices, then click "Finish Polygon" (or double-click) to close.',
};

const ICON_PATHS = {
  news: '<path d="M4 5h12v14H6a2 2 0 0 1-2-2V5zm12 3h4v9a2 2 0 0 1-2 2h-2M8 9h5M8 13h5M8 16h3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="7" r="1.4" fill="currentColor"/>',
  star: '<path d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9L12 3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="8.5" cy="9" r="1.5" fill="currentColor"/><path d="M21 15l-5-5L5 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3 10h18M9 10v10" fill="none" stroke="currentColor" stroke-width="1.7"/>',
};

const state = {
  config: null,
  user: null,
  activeView: 'data', // 'data' | 'overview' | 'settings'
  activeDatasetId: null, // null = gallery, number = inside dataset, 'all' = cross-dataset filter
  datasets: [],
  activeDataset: null,
  expandedId: null,
  expandedMemberId: null,
  items: [],
  stats: null,
  globalStats: null,
  users: [],
  columns: { idHeader: 'ID', primaryHeader: 'Title', secondaryHeader: 'Source', extraColumns: [] },
  filters: { status: 'all', reviewer: '', label: '', q: '', qaStatus: '', assignedTo: '' },
  selectedIds: new Set(),
  page: 1,
  pagination: { page: 1, limit: 100, totalFiltered: 0, totalPages: 1 },
  // Notifications & Auth
  notifications: [],
  unreadNotifications: 0,
  inviteToken: null,
  // Multi-photo drawer state
  drawerPhotoIndex: new Map(),
  // Pro Multi-tool image annotator
  bboxItem: null,
  bboxMultiFieldKey: null,
  bboxClasses: [],
  bboxLockedItemId: null,
  imageTool: 'box',
  activePhotoIndex: 0,
  zoom: 1,
  baseImgWidth: 0,
  undoStack: [],
  dragAction: null,
  boxes: [],
  keypoints: [],
  polygons: [],
  activePolyPoints: [],
  bboxActiveClass: null,
  drawing: null,
  // Import modal
  importTab: 'upload',
  importFile: null,
  importBuffer: null,
  importGithubUrl: '',
  importPhotoFiles: [],
  importColumns: [],
  importColumnMap: {},
  // V5: Assignment Board, Releases, API Keys, Audit Log & Settings Rail
  board: {
    datasetId: '',
    data: null,
  },
  releases: [],
  apiKeys: [],
  auditLogs: [],
  settingsTab: 'team',
  releaseTargetDataset: null,
  // Model Benchmarks & Comparison
  models: {
    runs: [],
    filterDatasetId: '',
    compareResult: null,
    diffsOnly: true,
  },
};

const els = {
  brandLink: document.getElementById('brandLink'),
  projectTitle: document.getElementById('projectTitle'),
  mainNav: document.getElementById('mainNav'),
  navDatasetBadge: document.getElementById('navDatasetBadge'),
  userControls: document.getElementById('userControls'),
  reviewerBadge: document.getElementById('reviewerBadge'),
  importMenuWrap: document.getElementById('importMenuWrap'),
  openImportBtn: document.getElementById('openImportBtn'),
  importMenuPopover: document.getElementById('importMenuPopover'),
  exportGroup: document.getElementById('exportGroup'),
  exportMenuBtn: document.getElementById('exportMenuBtn'),
  exportMenuPopover: document.getElementById('exportMenuPopover'),
  exportCsvLink: document.getElementById('exportCsvLink'),
  exportJsonlLink: document.getElementById('exportJsonlLink'),
  exportCocoLink: document.getElementById('exportCocoLink'),
  exportYoloLink: document.getElementById('exportYoloLink'),
  notifBellBtn: document.getElementById('notifBellBtn'),
  notifBadge: document.getElementById('notifBadge'),
  notifPopover: document.getElementById('notifPopover'),
  markAllReadBtn: document.getElementById('markAllReadBtn'),
  notifList: document.getElementById('notifList'),
  logoutBtn: document.getElementById('logoutBtn'),

  loginView: document.getElementById('loginView'),
  standardAuthBox: document.getElementById('standardAuthBox'),
  authTabSignIn: document.getElementById('authTabSignIn'),
  authTabRegister: document.getElementById('authTabRegister'),
  signInPane: document.getElementById('signInPane'),
  registerPane: document.getElementById('registerPane'),
  loginHeading: document.getElementById('loginHeading'),
  loginForm: document.getElementById('loginForm'),
  emailInput: document.getElementById('emailInput'),
  passwordInput: document.getElementById('passwordInput'),
  togglePasswordBtn: document.getElementById('togglePasswordBtn'),
  loginError: document.getElementById('loginError'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
  registerForm: document.getElementById('registerForm'),
  regNameInput: document.getElementById('regNameInput'),
  regEmailInput: document.getElementById('regEmailInput'),
  regPasswordInput: document.getElementById('regPasswordInput'),
  registerError: document.getElementById('registerError'),
  registerSubmitBtn: document.getElementById('registerSubmitBtn'),
  inviteAcceptBox: document.getElementById('inviteAcceptBox'),
  inviteSubtitle: document.getElementById('inviteSubtitle'),
  inviteAcceptForm: document.getElementById('inviteAcceptForm'),
  inviteNameInput: document.getElementById('inviteNameInput'),
  invitePasswordInput: document.getElementById('invitePasswordInput'),
  inviteError: document.getElementById('inviteError'),
  inviteSubmitBtn: document.getElementById('inviteSubmitBtn'),

  workspaceView: document.getElementById('workspaceView'),
  dataView: document.getElementById('dataView'),
  overviewView: document.getElementById('overviewView'),
  boardView: document.getElementById('boardView'),
  settingsView: document.getElementById('settingsView'),

  // Team Board (Daily Work Plan Pano)
  boardSearchInput: document.getElementById('boardSearchInput'),
  boardRefreshBtn: document.getElementById('boardRefreshBtn'),
  boardToast: document.getElementById('boardToast'),
  boardLanes: document.getElementById('boardLanes'),

  // Releases, API & MCP, Audit Log
  settingsMemberSearch: document.getElementById('settingsMemberSearch'),
  settingsAuditTabBtn: document.getElementById('settingsAuditTabBtn'),
  settingsReleasesList: document.getElementById('settingsReleasesList'),
  createApiKeyForm: document.getElementById('createApiKeyForm'),
  newApiKeyName: document.getElementById('newApiKeyName'),
  newApiKeyBox: document.getElementById('newApiKeyBox'),
  newApiKeyValue: document.getElementById('newApiKeyValue'),
  copyApiKeyBtn: document.getElementById('copyApiKeyBtn'),
  apiKeysList: document.getElementById('apiKeysList'),
  mcpConfigCode: document.getElementById('mcpConfigCode'),
  copyMcpConfigBtn: document.getElementById('copyMcpConfigBtn'),
  refreshAuditBtn: document.getElementById('refreshAuditBtn'),
  auditLogList: document.getElementById('auditLogList'),

  // Publish Release Modal
  releaseDialog: document.getElementById('releaseDialog'),
  releaseDialogMeta: document.getElementById('releaseDialogMeta'),
  closeReleaseBtn: document.getElementById('closeReleaseBtn'),
  releaseForm: document.getElementById('releaseForm'),
  releaseMinorBumpBtn: document.getElementById('releaseMinorBumpBtn'),
  releaseMajorBumpBtn: document.getElementById('releaseMajorBumpBtn'),
  releaseVersionInput: document.getElementById('releaseVersionInput'),
  releaseNotesInput: document.getElementById('releaseNotesInput'),
  releaseError: document.getElementById('releaseError'),
  cancelReleaseBtn: document.getElementById('cancelReleaseBtn'),
  confirmReleaseBtn: document.getElementById('confirmReleaseBtn'),
  modelUploadRelease: document.getElementById('modelUploadRelease'),

  // Data Gallery
  datasetsGalleryView: document.getElementById('datasetsGalleryView'),
  dataHeading: document.getElementById('dataHeading'),
  galleryCountPill: document.getElementById('galleryCountPill'),
  gallerySearchInput: document.getElementById('gallerySearchInput'),
  galleryGuidelinesBtn: document.getElementById('galleryGuidelinesBtn'),
  galleryImportBtn: document.getElementById('galleryImportBtn'),
  guidelinesPanel: document.getElementById('guidelinesPanel'),
  galleryToast: document.getElementById('galleryToast'),
  datasetsGrid: document.getElementById('datasetsGrid'),

  // Dataset Detail
  datasetDetailView: document.getElementById('datasetDetailView'),
  backToDatasetsBtn: document.getElementById('backToDatasetsBtn'),
  activeDatasetCrumb: document.getElementById('activeDatasetCrumb'),
  activeDatasetIcon: document.getElementById('activeDatasetIcon'),
  activeDatasetTitle: document.getElementById('activeDatasetTitle'),
  completionPill: document.getElementById('completionPill'),
  activeReleasePill: document.getElementById('activeReleasePill'),
  activeReviewModePill: document.getElementById('activeReviewModePill'),
  attachPhotosInput: document.getElementById('attachPhotosInput'),
  openReleaseBtn: document.getElementById('openReleaseBtn'),
  attachPhotosBtn: document.getElementById('attachPhotosBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  toolbarImportBtn: document.getElementById('toolbarImportBtn'),
  deleteActiveDatasetBtn: document.getElementById('deleteActiveDatasetBtn'),
  searchInput: document.getElementById('searchInput'),
  qaFilterSelect: document.getElementById('qaFilterSelect'),
  reviewerFilterSelect: document.getElementById('reviewerFilterSelect'),
  bulkBar: document.getElementById('bulkBar'),
  bulkCountLabel: document.getElementById('bulkCountLabel'),
  bulkApproveBtn: document.getElementById('bulkApproveBtn'),
  bulkResetBtn: document.getElementById('bulkResetBtn'),
  bulkClearBtn: document.getElementById('bulkClearBtn'),
  selectAllCheckbox: document.getElementById('selectAllCheckbox'),
  activeFilterBar: document.getElementById('activeFilterBar'),
  activeFilterText: document.getElementById('activeFilterText'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  statusToast: document.getElementById('statusToast'),
  colHeadId: document.getElementById('colHeadId'),
  colHeadPrimary: document.getElementById('colHeadPrimary'),
  colHeadSecondary: document.getElementById('colHeadSecondary'),
  listHeader: document.getElementById('listHeader'),
  recordsList: document.getElementById('recordsList'),
  paginationBar: document.getElementById('paginationBar'),
  paginationInfo: document.getElementById('paginationInfo'),
  paginationPageLabel: document.getElementById('paginationPageLabel'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),

  // Overview
  overviewHeading: document.getElementById('overviewHeading'),
  openModelUploadBtn: document.getElementById('openModelUploadBtn'),
  overviewRefreshBtn: document.getElementById('overviewRefreshBtn'),
  ovSecModelsMeta: document.getElementById('ovSecModelsMeta'),
  modelDatasetFilter: document.getElementById('modelDatasetFilter'),
  bestModelSpotlight: document.getElementById('bestModelSpotlight'),
  modelLeaderboardWrap: document.getElementById('modelLeaderboardWrap'),
  modelUploadDialog: document.getElementById('modelUploadDialog'),
  closeModelUploadBtn: document.getElementById('closeModelUploadBtn'),
  cancelModelUploadBtn: document.getElementById('cancelModelUploadBtn'),
  modelUploadForm: document.getElementById('modelUploadForm'),
  modelUploadDataset: document.getElementById('modelUploadDataset'),
  modelRunName: document.getElementById('modelRunName'),
  modelRunNotes: document.getElementById('modelRunNotes'),
  modelFileInput: document.getElementById('modelFileInput'),
  modelPasteInput: document.getElementById('modelPasteInput'),
  modelUploadError: document.getElementById('modelUploadError'),
  confirmModelUploadBtn: document.getElementById('confirmModelUploadBtn'),
  ovHeadlineRatio: document.getElementById('ovHeadlineRatio'),
  ovHeadlinePct: document.getElementById('ovHeadlinePct'),
  ovDatasetsChipBtn: document.getElementById('ovDatasetsChipBtn'),
  ovDatasetsChip: document.getElementById('ovDatasetsChip'),
  ovPendingChip: document.getElementById('ovPendingChip'),
  ovLabeledChip: document.getElementById('ovLabeledChip'),
  ovReviewChipBtn: document.getElementById('ovReviewChipBtn'),
  ovReviewChip: document.getElementById('ovReviewChip'),
  ovDisagreeChipBtn: document.getElementById('ovDisagreeChipBtn'),
  ovDisagreeChip: document.getElementById('ovDisagreeChip'),
  ovMembersChip: document.getElementById('ovMembersChip'),
  ovProgressFill: document.getElementById('ovProgressFill'),
  ovSecDatasetsMeta: document.getElementById('ovSecDatasetsMeta'),
  ovDatasetsList: document.getElementById('ovDatasetsList'),
  ovSecReviewersMeta: document.getElementById('ovSecReviewersMeta'),
  ovReviewerList: document.getElementById('ovReviewerList'),
  ovSecLabelsMeta: document.getElementById('ovSecLabelsMeta'),
  ovLabelList: document.getElementById('ovLabelList'),
  ovSecQualityMeta: document.getElementById('ovSecQualityMeta'),
  ovQualityMetrics: document.getElementById('ovQualityMetrics'),
  ovModalityList: document.getElementById('ovModalityList'),
  ovSecActivityMeta: document.getElementById('ovSecActivityMeta'),
  ovActivityList: document.getElementById('ovActivityList'),

  // Settings
  settingsHeading: document.getElementById('settingsHeading'),
  settingsRolePill: document.getElementById('settingsRolePill'),
  settingsToast: document.getElementById('settingsToast'),
  settingsError: document.getElementById('settingsError'),
  addMemberForm: document.getElementById('addMemberForm'),
  newMemberEmail: document.getElementById('newMemberEmail'),
  newMemberName: document.getElementById('newMemberName'),
  newMemberRole: document.getElementById('newMemberRole'),
  addCoAdminOpt: document.getElementById('addCoAdminOpt'),
  inviteResultBox: document.getElementById('inviteResultBox'),
  inviteLinkInput: document.getElementById('inviteLinkInput'),
  copyInviteLinkBtn: document.getElementById('copyInviteLinkBtn'),
  membersList: document.getElementById('membersList'),
  transferOwnerCard: document.getElementById('transferOwnerCard'),
  transferTargetSelect: document.getElementById('transferTargetSelect'),
  transferOwnerBtn: document.getElementById('transferOwnerBtn'),
  wsSettingsForm: document.getElementById('wsSettingsForm'),
  wsTitleInput: document.getElementById('wsTitleInput'),
  wsLockInput: document.getElementById('wsLockInput'),
  wsGuidelinesInput: document.getElementById('wsGuidelinesInput'),
  wsSaveRow: document.getElementById('wsSaveRow'),
  settingsDatasetsList: document.getElementById('settingsDatasetsList'),

  // Import Modal
  importDialog: document.getElementById('importDialog'),
  closeImportBtn: document.getElementById('closeImportBtn'),
  cancelImportBtn: document.getElementById('cancelImportBtn'),
  tabUploadBtn: document.getElementById('tabUploadBtn'),
  tabGithubBtn: document.getElementById('tabGithubBtn'),
  tabPhotosBtn: document.getElementById('tabPhotosBtn'),
  tabPasteBtn: document.getElementById('tabPasteBtn'),
  uploadPane: document.getElementById('uploadPane'),
  githubPane: document.getElementById('githubPane'),
  githubUrlInput: document.getElementById('githubUrlInput'),
  fetchGithubBtn: document.getElementById('fetchGithubBtn'),
  githubFilesList: document.getElementById('githubFilesList'),
  photosPane: document.getElementById('photosPane'),
  pastePane: document.getElementById('pastePane'),
  dropZone: document.getElementById('dropZone'),
  importFileInput: document.getElementById('importFileInput'),
  dropFileName: document.getElementById('dropFileName'),
  photosDropZone: document.getElementById('photosDropZone'),
  importPhotosInput: document.getElementById('importPhotosInput'),
  photosDropTitle: document.getElementById('photosDropTitle'),
  photosClassesInput: document.getElementById('photosClassesInput'),
  advancedCsvControls: document.getElementById('advancedCsvControls'),
  pasteInput: document.getElementById('pasteInput'),
  parsePasteBtn: document.getElementById('parsePasteBtn'),
  importConfigSection: document.getElementById('importConfigSection'),
  importSummaryBar: document.getElementById('importSummaryBar'),
  importTargetSelect: document.getElementById('importTargetSelect'),
  importReviewModeWrap: document.getElementById('importReviewModeWrap'),
  importReviewMode: document.getElementById('importReviewMode'),
  newDatasetNameWrap: document.getElementById('newDatasetNameWrap'),
  importDatasetName: document.getElementById('importDatasetName'),
  importAccessWrap: document.getElementById('importAccessWrap'),
  importGrantAllAnnotators: document.getElementById('importGrantAllAnnotators'),
  importMemberChecks: document.getElementById('importMemberChecks'),
  importModeWrap: document.getElementById('importModeWrap'),
  importModeSelect: document.getElementById('importModeSelect'),
  mapIdCol: document.getElementById('mapIdCol'),
  mapPrimaryCol: document.getElementById('mapPrimaryCol'),
  mapSecondaryCol: document.getElementById('mapSecondaryCol'),
  labelColsChips: document.getElementById('labelColsChips'),
  labelColsHint: document.getElementById('labelColsHint'),
  customFieldName: document.getElementById('customFieldName'),
  customFieldType: document.getElementById('customFieldType'),
  customFieldOpts: document.getElementById('customFieldOpts'),
  addCustomFieldBtn: document.getElementById('addCustomFieldBtn'),
  importTypeOverride: document.getElementById('importTypeOverride'),
  customOptionsWrap: document.getElementById('customOptionsWrap'),
  importCustomOptions: document.getElementById('importCustomOptions'),
  visibleColsChips: document.getElementById('visibleColsChips'),
  visibleColsHint: document.getElementById('visibleColsHint'),
  importPreviewHead: document.getElementById('importPreviewHead'),
  importPreviewBody: document.getElementById('importPreviewBody'),
  importError: document.getElementById('importError'),
  confirmImportBtn: document.getElementById('confirmImportBtn'),

  // Image Annotator Modal
  bboxDialog: document.getElementById('bboxDialog'),
  bboxMeta: document.getElementById('bboxMeta'),
  bboxTitle: document.getElementById('bboxTitle'),
  bboxUndoBtn: document.getElementById('bboxUndoBtn'),
  zoomOutBtn: document.getElementById('zoomOutBtn'),
  zoomLabel: document.getElementById('zoomLabel'),
  zoomInBtn: document.getElementById('zoomInBtn'),
  zoomResetBtn: document.getElementById('zoomResetBtn'),
  closeBboxBtn: document.getElementById('closeBboxBtn'),
  bboxPhotoStrip: document.getElementById('bboxPhotoStrip'),
  bboxClassChips: document.getElementById('bboxClassChips'),
  addVisualClassForm: document.getElementById('addVisualClassForm'),
  newVisualClassInput: document.getElementById('newVisualClassInput'),
  finishPolyBtn: document.getElementById('finishPolyBtn'),
  toolHintBar: document.getElementById('toolHintBar'),
  bboxStageOuter: document.getElementById('bboxStageOuter'),
  bboxStage: document.getElementById('bboxStage'),
  bboxImg: document.getElementById('bboxImg'),
  bboxSvgLayer: document.getElementById('bboxSvgLayer'),
  bboxOverlay: document.getElementById('bboxOverlay'),
  bboxCount: document.getElementById('bboxCount'),
  bboxCoordsList: document.getElementById('bboxCoordsList'),
  clearBoxesBtn: document.getElementById('clearBoxesBtn'),
  bboxNoteInput: document.getElementById('bboxNoteInput'),
  bboxError: document.getElementById('bboxError'),
  saveBboxBtn: document.getElementById('saveBboxBtn'),

  // Assign Tasks Modal
  assignDialog: document.getElementById('assignDialog'),
  assignDialogMeta: document.getElementById('assignDialogMeta'),
  closeAssignBtn: document.getElementById('closeAssignBtn'),
  assignWorkloadGrid: document.getElementById('assignWorkloadGrid'),
  assignTabRange: document.getElementById('assignTabRange'),
  assignTabSplit: document.getElementById('assignTabSplit'),
  assignRangePane: document.getElementById('assignRangePane'),
  assignSplitPane: document.getElementById('assignSplitPane'),
  assignRangeStart: document.getElementById('assignRangeStart'),
  assignRangeEnd: document.getElementById('assignRangeEnd'),
  assignRangeMember: document.getElementById('assignRangeMember'),
  assignRangeScope: document.getElementById('assignRangeScope'),
  assignRangeSubmitBtn: document.getElementById('assignRangeSubmitBtn'),
  assignSplitMembers: document.getElementById('assignSplitMembers'),
  assignSplitScope: document.getElementById('assignSplitScope'),
  assignSplitSubmitBtn: document.getElementById('assignSplitSubmitBtn'),
  assignError: document.getElementById('assignError'),
};

function makeIconSvg(iconName) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICON_PATHS[iconName] || ICON_PATHS.table;
  return svg;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showError(target, msg) {
  target.textContent = msg;
  target.hidden = !msg;
}

function announce(msg) {
  els.statusToast.textContent = msg;
  els.galleryToast.textContent = msg;
}

function isAdminUser(u = state.user) {
  return u && (u.role === 'owner' || u.role === 'co_admin');
}

function applyUserCapabilitiesUI() {
  const u = state.user;
  if (!u) return;
  els.reviewerBadge.textContent = `${u.username} · ${ROLE_LABELS[u.role] || u.role}`;
  els.importMenuWrap.hidden = !u.canImport;
  els.galleryImportBtn.hidden = !u.canImport;
  els.toolbarImportBtn.hidden = !u.canImport;
  els.openModelUploadBtn.hidden = !(u.canImport || isAdminUser(u));
  els.exportGroup.hidden = !u.canExport;
  updateExportLinks();
}

function updateExportLinks() {
  const qs = typeof state.activeDatasetId === 'number' ? `&datasetId=${state.activeDatasetId}` : '';
  els.exportCsvLink.href = `/api/export?format=csv${qs}`;
  els.exportJsonlLink.href = `/api/export?format=jsonl${qs}`;
  els.exportCocoLink.href = `/api/export?format=coco${qs}`;
  els.exportYoloLink.href = `/api/export?format=yolo${qs}`;
  const showVisionExports = state.activeDataset
    ? Boolean(state.activeDataset.hasImages)
    : state.datasets.some((d) => d.hasImages);
  els.exportCocoLink.hidden = !showVisionExports;
  els.exportYoloLink.hidden = !showVisionExports;
}

async function loadNotifications() {
  if (!state.user) return;
  try {
    const data = await api('/api/notifications');
    state.notifications = data.notifications || [];
    state.unreadNotifications = Number(data.unreadCount || 0);
    renderNotificationsBadge();
    if (!els.notifPopover.hidden) renderNotificationsList();
  } catch {}
}

function renderNotificationsBadge() {
  const n = state.unreadNotifications || 0;
  els.notifBadge.textContent = n > 99 ? '99+' : String(n);
  els.notifBadge.hidden = n <= 0;
}

function renderNotificationsList() {
  els.notifList.replaceChildren();
  if (!state.notifications.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.style.padding = '1rem 0.9rem';
    li.textContent = 'No notifications yet.';
    els.notifList.appendChild(li);
    return;
  }
  for (const n of state.notifications) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `notif-item${n.isRead ? '' : ' unread'}`;
    const title = document.createElement('span');
    title.className = 'notif-item-title';
    title.textContent = n.title;
    const body = document.createElement('span');
    body.className = 'notif-item-body';
    body.textContent = n.body;
    const tm = document.createElement('span');
    tm.className = 'notif-item-time';
    tm.textContent = new Date(n.createdAt).toLocaleString();
    btn.append(title, body, tm);
    btn.addEventListener('click', async () => {
      if (!n.isRead) {
        await api('/api/notifications/read', { method: 'POST', body: JSON.stringify({ notificationId: n.id }) }).catch(() => {});
        await loadNotifications();
      }
      els.notifPopover.hidden = true;
      els.notifBellBtn.setAttribute('aria-expanded', 'false');
      if (n.type === 'chat_mention' || n.type === 'chat_dm') {
        switchView('chat');
      } else if (n.datasetId) {
        await openDataset(n.datasetId);
        if (n.itemId) {
          state.expandedId = n.itemId;
          renderRecordsList();
        }
      }
    });
    li.appendChild(btn);
    els.notifList.appendChild(li);
  }
}

function switchView(view) {
  state.activeView = view;
  els.dataView.hidden = view !== 'data';
  els.overviewView.hidden = view !== 'overview';
  els.boardView.hidden = view !== 'board';
  els.settingsView.hidden = view !== 'settings';
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });

  if (view === 'data') {
    if (state.activeDatasetId === null) {
      showDatasetsGallery();
    } else {
      els.datasetsGalleryView.hidden = true;
      els.datasetDetailView.hidden = false;
    }
  } else if (view === 'overview') {
    loadOverview();
  } else if (view === 'board') {
    loadBoard();
  } else if (view === 'settings') {
    loadSettings();
  }
}

// =======================================================
// DATASETS ICON GALLERY
// =======================================================
async function showDatasetsGallery() {
  state.activeDatasetId = null;
  state.activeDataset = null;
  state.expandedId = null;
  updateExportLinks();
  els.datasetsGalleryView.hidden = false;
  els.datasetDetailView.hidden = true;
  await loadDatasets();
}

async function loadDatasets() {
  try {
    const data = await api('/api/datasets');
    state.datasets = data.datasets || [];
    state.globalStats = data.stats;
    els.navDatasetBadge.textContent = String(state.datasets.length);
    els.galleryCountPill.textContent = `${state.datasets.length} dataset${state.datasets.length === 1 ? '' : 's'}`;
    renderDatasetsGrid();
  } catch (err) {
    if (err.status === 401) showLogin();
    else announce(err.message);
  }
}

function renderDatasetsGrid() {
  els.datasetsGrid.replaceChildren();
  const q = (els.gallerySearchInput?.value || '').trim().toLowerCase();
  const visibleDatasets = q
    ? state.datasets.filter(
        (ds) =>
          (ds.name || '').toLowerCase().includes(q) ||
          (ds.description || '').toLowerCase().includes(q) ||
          (ds.latestRelease || '').toLowerCase().includes(q)
      )
    : state.datasets;

  for (const ds of visibleDatasets) {
    const pct = ds.total ? Math.round((ds.labeled / ds.total) * 100) : 0;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'dataset-card';

    const top = document.createElement('div');
    top.className = 'ds-card-top';
    const iconBox = document.createElement('span');
    iconBox.className = `ds-icon-badge ds-icon-${ds.icon || 'table'}`;
    iconBox.appendChild(makeIconSvg(ds.icon));

    const topRight = document.createElement('div');
    topRight.className = 'ds-card-top-right';
    if (ds.reviewMode && ds.reviewMode !== 'direct') {
      const mTag = document.createElement('span');
      mTag.className = 'ds-mode-tag';
      mTag.textContent = REVIEW_MODE_LABELS[ds.reviewMode] || ds.reviewMode;
      topRight.appendChild(mTag);
    }
    const pill = document.createElement('span');
    pill.className = `ds-pending-pill${ds.pending === 0 && ds.total > 0 ? ' done' : ''}`;
    pill.textContent = ds.pending === 0 && ds.total > 0 ? 'Complete' : `${ds.pending} pending`;
    topRight.appendChild(pill);

    if (state.user?.canDeleteDataset) {
      const delBtn = document.createElement('span');
      delBtn.className = 'ds-delete-icon';
      delBtn.setAttribute('role', 'button');
      delBtn.setAttribute('tabindex', '0');
      delBtn.title = `Delete ${ds.name}`;
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!window.confirm(`Delete "${ds.name}" and all ${ds.total} record(s)?`)) return;
        try {
          await api(`/api/datasets/${ds.id}`, { method: 'DELETE' });
          await loadDatasets();
          announce(`Deleted dataset "${ds.name}".`);
        } catch (err) {
          announce(err.message);
        }
      });
      topRight.appendChild(delBtn);
    }
    top.append(iconBox, topRight);

    const mid = document.createElement('div');
    const name = document.createElement('h3');
    name.className = 'ds-card-name';
    name.textContent = ds.name;
    const desc = document.createElement('p');
    desc.className = 'ds-card-desc';
    desc.textContent = ds.description || `${ds.total} records`;
    mid.append(name, desc);

    const foot = document.createElement('div');
    foot.className = 'ds-card-foot';
    const statsRow = document.createElement('div');
    statsRow.className = 'ds-card-stats';
    const leftStat = document.createElement('span');
    leftStat.textContent = `${ds.labeled} / ${ds.total} labeled`;
    const rightStat = document.createElement('span');
    rightStat.textContent = `${pct}%`;
    statsRow.append(leftStat, rightStat);

    const track = document.createElement('div');
    track.className = 'progress-bar-track';
    const fill = document.createElement('div');
    fill.className = 'progress-bar-fill';
    fill.style.width = `${pct}%`;
    track.appendChild(fill);
    foot.append(statsRow, track);

    card.append(top, mid, foot);
    card.addEventListener('click', () => openDataset(ds.id));
    els.datasetsGrid.appendChild(card);
  }

  if (state.user?.canImport) {
    const addCard = document.createElement('button');
    addCard.type = 'button';
    addCard.className = 'dataset-card add-card';
    addCard.innerHTML =
      '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>' +
      '<strong>Import New Dataset</strong><span class="hint">CSV, Excel (.xlsx), JSON, or JSONL</span>';
    addCard.addEventListener('click', () => openImportModal('new'));
    els.datasetsGrid.appendChild(addCard);
  }

  if (!state.datasets.length && !state.user?.canImport) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No datasets have been assigned to your account yet. Ask an Owner or Co-Admin in Settings.';
    els.datasetsGrid.appendChild(empty);
  }
}

async function openDataset(datasetId, extraFilters = null) {
  state.activeDatasetId = datasetId; // number or 'all'
  state.expandedId = null;
  state.selectedIds.clear();
  state.page = 1;
  state.filters = {
    status: 'all',
    reviewer: '',
    label: '',
    q: '',
    qaStatus: '',
    assignedTo: '',
    ...(extraFilters || {}),
  };
  syncFilterControls();
  updateExportLinks();

  els.datasetsGalleryView.hidden = true;
  els.datasetDetailView.hidden = false;
  switchView('data');
  await loadItems();
  if (isAdminUser() && !state.users.length) {
    api('/api/users').then((d) => { state.users = d.users || []; renderBulkBar(); }).catch(() => {});
  }
}

// =======================================================
// DATASET DETAIL TABLE & EXPANDABLE ROWS
// =======================================================
function syncFilterControls() {
  document.querySelectorAll('#datasetDetailView .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.status === state.filters.status);
  });
  els.reviewerFilterSelect.value = state.filters.reviewer;
  els.searchInput.value = state.filters.q;
  els.qaFilterSelect.value = state.filters.qaStatus || '';
}

function getEffectiveVisibleCols() {
  const vis = state.columns?.visibleColumns;
  if (state.activeDataset && Array.isArray(vis) && vis.length > 0) {
    return vis;
  }
  return null;
}

function getGridTemplateForCols(visCols) {
  if (!visCols) {
    return '28px 26px 96px minmax(0, 1.8fr) minmax(0, 0.9fr) 185px 104px';
  }
  const primaryCol = state.columns?.mapping?.primaryCol || state.columns?.primaryHeader;
  const colTracks = visCols.map((c, idx) => {
    if (c === primaryCol) return 'minmax(200px, 2fr)';
    if (idx === 0) return 'minmax(92px, 0.7fr)';
    return 'minmax(95px, 0.95fr)';
  });
  return `28px 26px ${colTracks.join(' ')} 175px 104px`;
}

function renderBulkBar() {
  const count = state.selectedIds.size;
  els.bulkBar.hidden = count === 0;
  if (!count) return;
  els.bulkCountLabel.textContent = `${count} selected`;
  const admin = isAdminUser();
  const selectedItems = state.items.filter((it) => state.selectedIds.has(it.id));
  const hasApprovable = selectedItems.some(
    (it) => (it.status === 'pending' && it.metadata?.suggestedAnnotation?.value) || (admin && it.qa_status === 'in_review')
  );
  els.bulkApproveBtn.hidden = !state.user?.canLabel || !hasApprovable;
  els.bulkResetBtn.hidden = !admin;
}

function updateDetailHeader(dataset, cols, stats) {
  state.activeDataset = dataset;
  state.columns = cols || { idHeader: 'ID', primaryHeader: 'Title', secondaryHeader: 'Source', extraColumns: [] };
  updateExportLinks();

  const visCols = getEffectiveVisibleCols();
  const tpl = getGridTemplateForCols(visCols);
  els.listHeader.style.gridTemplateColumns = tpl;
  els.listHeader.replaceChildren();

  const checkCell = document.createElement('span');
  checkCell.className = 'check-cell';
  els.selectAllCheckbox.checked = state.items.length > 0 && state.items.every((it) => state.selectedIds.has(it.id));
  checkCell.appendChild(els.selectAllCheckbox);
  els.listHeader.appendChild(checkCell);

  const addHead = (text) => {
    const sp = document.createElement('span');
    sp.textContent = text;
    els.listHeader.appendChild(sp);
  };
  addHead('');
  if (visCols) {
    for (const c of visCols) addHead(c);
  } else {
    addHead(state.columns.idHeader || 'ID');
    addHead(state.columns.primaryHeader || 'Title');
    addHead(dataset ? state.columns.secondaryHeader || 'Source' : 'Dataset');
  }
  addHead('Label');
  addHead('Reviewer');

  if (dataset) {
    els.activeDatasetCrumb.textContent = dataset.name;
    els.activeDatasetTitle.textContent = dataset.name;
    els.activeDatasetIcon.className = `ds-icon-badge sm ds-icon-${dataset.icon || 'table'}`;
    els.activeDatasetIcon.replaceChildren(makeIconSvg(dataset.icon));
    els.activeDatasetIcon.hidden = false;
    els.deleteActiveDatasetBtn.hidden = !state.user?.canDeleteDataset;
    els.attachPhotosBtn.hidden = !(state.user?.canImport || isAdminUser());
    els.openReleaseBtn.hidden = !isAdminUser();
    if (dataset.latestRelease) {
      els.activeReleasePill.textContent = dataset.latestRelease;
      els.activeReleasePill.hidden = false;
    } else {
      els.activeReleasePill.hidden = true;
    }

    const rm = dataset.reviewMode || 'direct';
    if (rm !== 'direct') {
      els.activeReviewModePill.textContent = REVIEW_MODE_LABELS[rm] || rm;
      els.activeReviewModePill.className = `mode-pill${rm === 'qa_review' ? ' mode-qa' : ''}`;
      els.activeReviewModePill.hidden = false;
      els.qaFilterSelect.hidden = false;
    } else {
      els.activeReviewModePill.hidden = true;
      els.qaFilterSelect.hidden = !state.filters.qaStatus;
    }
  } else {
    els.activeDatasetCrumb.textContent = 'All Accessible Records';
    els.activeDatasetTitle.textContent = 'Filtered Records';
    els.activeDatasetIcon.hidden = true;
    els.deleteActiveDatasetBtn.hidden = true;
    els.attachPhotosBtn.hidden = true;
    els.openReleaseBtn.hidden = true;
    els.activeReleasePill.hidden = true;
    els.activeReviewModePill.hidden = true;
    els.qaFilterSelect.hidden = false;
  }

  if (stats) {
    els.completionPill.textContent = `${stats.labeled} / ${stats.total} labeled`;
    const cur = state.filters.reviewer;
    els.reviewerFilterSelect.replaceChildren();
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'All reviewers';
    els.reviewerFilterSelect.appendChild(defOpt);
    for (const r of stats.byReviewer || []) {
      const opt = document.createElement('option');
      opt.value = r.reviewer;
      opt.textContent = `${r.reviewer} (${r.count})`;
      els.reviewerFilterSelect.appendChild(opt);
    }
    if (stats.externalCount > 0) {
      const extOpt = document.createElement('option');
      extOpt.value = '__external__';
      extOpt.textContent = `External / AI (${stats.externalCount})`;
      els.reviewerFilterSelect.appendChild(extOpt);
    }
    els.reviewerFilterSelect.value = cur;
  }
  renderBulkBar();
}

function updateActiveFilterBanner() {
  const parts = [];
  if (state.filters.status !== 'all') parts.push(state.filters.status === 'labeled' ? 'Labeled only' : 'Pending only');
  if (state.filters.qaStatus) parts.push(`QA: ${QA_LABELS[state.filters.qaStatus] || state.filters.qaStatus}`);
  if (state.filters.assignedTo) parts.push(`Assigned: @${state.filters.assignedTo}`);
  if (state.filters.reviewer) parts.push(`Reviewer: ${state.filters.reviewer === '__external__' ? 'External / AI' : state.filters.reviewer}`);
  if (state.filters.label) parts.push(`Label: ${state.filters.label}`);
  if (state.filters.q) parts.push(`Search: "${state.filters.q}"`);

  if (parts.length) {
    els.activeFilterText.textContent = `${parts.join(' · ')} (${state.items.length} shown)`;
    els.activeFilterBar.hidden = false;
  } else {
    els.activeFilterBar.hidden = true;
  }
}

function renderImageAnnotations(
  svgEl,
  htmlLayerEl,
  { boxes = [], keypoints = [], polygons = [], draftPoly = null, interactive = false, onBoxMoveDown = null, onBoxResizeDown = null, onKeypointMoveDown = null }
) {
  htmlLayerEl.replaceChildren();
  svgEl.replaceChildren();
  svgEl.setAttribute('viewBox', '0 0 1000 1000');
  svgEl.setAttribute('preserveAspectRatio', 'none');
  const ns = 'http://www.w3.org/2000/svg';

  for (const poly of polygons) {
    if (!Array.isArray(poly.points) || poly.points.length < 3) continue;
    const color = poly.color || '#2563eb';
    const el = document.createElementNS(ns, 'polygon');
    el.setAttribute('points', poly.points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' '));
    el.setAttribute('fill', `${color}28`);
    el.setAttribute('stroke', color);
    el.setAttribute('stroke-width', '2.5');
    el.setAttribute('vector-effect', 'non-scaling-stroke');
    svgEl.appendChild(el);

    const first = poly.points[0];
    const tag = document.createElement('span');
    tag.className = 'kp-tag';
    tag.style.left = `${(first.x * 100).toFixed(2)}%`;
    tag.style.top = `${(first.y * 100).toFixed(2)}%`;
    tag.style.backgroundColor = color;
    tag.textContent = poly.label || 'Polygon';
    htmlLayerEl.appendChild(tag);
  }

  if (draftPoly && draftPoly.points.length) {
    const color = draftPoly.color || '#2563eb';
    const pl = document.createElementNS(ns, 'polyline');
    pl.setAttribute('points', draftPoly.points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' '));
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', color);
    pl.setAttribute('stroke-width', '2.5');
    pl.setAttribute('stroke-dasharray', '6 4');
    pl.setAttribute('vector-effect', 'non-scaling-stroke');
    svgEl.appendChild(pl);
    for (const pt of draftPoly.points) {
      const dot = document.createElement('div');
      dot.className = 'kp-marker';
      dot.style.left = `${(pt.x * 100).toFixed(2)}%`;
      dot.style.top = `${(pt.y * 100).toFixed(2)}%`;
      dot.style.backgroundColor = color;
      htmlLayerEl.appendChild(dot);
    }
  }

  for (const b of boxes) {
    const color = b.color || '#2563eb';
    const box = document.createElement('div');
    box.className = `bbox-rect${b.y < 0.08 ? ' tag-inside' : ''}${interactive ? ' interactive' : ''}`;
    box.style.left = `${(b.x * 100).toFixed(3)}%`;
    box.style.top = `${(b.y * 100).toFixed(3)}%`;
    box.style.width = `${(b.w * 100).toFixed(3)}%`;
    box.style.height = `${(b.h * 100).toFixed(3)}%`;
    box.style.borderColor = color;
    box.style.backgroundColor = `${color}22`;

    const tag = document.createElement('span');
    tag.className = 'bbox-tag';
    tag.style.backgroundColor = color;
    tag.textContent = b.label || 'Box';
    box.appendChild(tag);

    if (interactive) {
      box.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('bbox-resize-handle')) return;
        e.stopPropagation();
        if (onBoxMoveDown) onBoxMoveDown(b, e);
      });
      const handle = document.createElement('div');
      handle.className = 'bbox-resize-handle';
      handle.style.borderColor = color;
      handle.title = 'Drag to resize box';
      handle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (onBoxResizeDown) onBoxResizeDown(b, e);
      });
      box.appendChild(handle);
    }
    htmlLayerEl.appendChild(box);
  }

  keypoints.forEach((kp, idx) => {
    const color = kp.color || '#7c3aed';
    const dot = document.createElement('div');
    dot.className = `kp-marker${interactive ? ' interactive' : ''}`;
    dot.style.left = `${(kp.x * 100).toFixed(3)}%`;
    dot.style.top = `${(kp.y * 100).toFixed(3)}%`;
    dot.style.backgroundColor = color;

    const tag = document.createElement('span');
    tag.className = 'kp-tag';
    tag.style.backgroundColor = color;
    tag.textContent = `${kp.label || 'Point'} #${idx + 1}`;
    dot.appendChild(tag);

    if (interactive) {
      dot.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (onKeypointMoveDown) onKeypointMoveDown(kp, e);
      });
    }
    htmlLayerEl.appendChild(dot);
  });
}

function statusToneClass(item) {
  if (!item.annotation) {
    return item.metadata?.suggestedAnnotation ? 'draft' : 'pending';
  }
  if (item.task_type === 'single_choice' && Array.isArray(item.options)) {
    const match = item.options.find((o) => o.id === item.annotation.value?.choice);
    if (match?.tone === 'rose') return 'tone-rose';
    if (match?.tone === 'stone') return 'tone-stone';
    return 'labeled';
  }
  if (item.task_type === 'bbox' || item.task_type === 'rating') return 'tone-accent';
  return 'labeled';
}

function formatSuggestedPreview(sug) {
  if (!sug?.value) return '';
  if (sug.value.fields && typeof sug.value.fields === 'object') {
    return Object.entries(sug.value.fields)
      .filter(([, v]) => v !== '' && v != null)
      .map(([, v]) => (Array.isArray(v) ? v.join(', ') : String(v)))
      .slice(0, 3)
      .join(' · ');
  }
  if (sug.value.choice) return sug.value.choice;
  if (Array.isArray(sug.value.choices)) return sug.value.choices.join(', ');
  if (sug.value.rating != null) return String(sug.value.rating);
  if (sug.value.text) return sug.value.text;
  return '';
}

/**
 * XSS-safe rich text formatter: turns raw <br>, </br>, <p>, HTML entities,
 * and basic Markdown (**bold**, *italic*, `code`, # headings, - bullets) into clean DOM nodes.
 */
function renderFormattedText(containerEl, raw) {
  containerEl.replaceChildren();
  const normalized = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/<\s*\/?\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/p\s*>\s*<\s*p[^>]*>/gi, '\n\n')
    .replace(/<\s*\/?\s*(p|div|span|b|strong|i|em|u|font|a|table|tr|td|th)[^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const appendInline = (parent, text) => {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
    let last = 0;
    let m;
    while ((m = tokenRegex.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith('**')) {
        const el = document.createElement('strong');
        el.textContent = tok.slice(2, -2);
        parent.appendChild(el);
      } else if (tok.startsWith('`')) {
        const el = document.createElement('code');
        el.textContent = tok.slice(1, -1);
        parent.appendChild(el);
      } else if (tok.startsWith('*')) {
        const el = document.createElement('em');
        el.textContent = tok.slice(1, -1);
        parent.appendChild(el);
      }
      last = m.index + tok.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  };

  const blocks = normalized.split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;

    if (lines.every((l) => /^[-*•]\s+/.test(l))) {
      const ul = document.createElement('ul');
      for (const l of lines) {
        const li = document.createElement('li');
        appendInline(li, l.replace(/^[-*•]\s+/, ''));
        ul.appendChild(li);
      }
      containerEl.appendChild(ul);
    } else if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
      const h = document.createElement('h4');
      appendInline(h, lines[0].replace(/^#{1,3}\s+/, ''));
      containerEl.appendChild(h);
    } else {
      const p = document.createElement('p');
      lines.forEach((line, idx) => {
        if (idx > 0) p.appendChild(document.createElement('br'));
        appendInline(p, line);
      });
      containerEl.appendChild(p);
    }
  }
}

function buildExpandedDrawer(item) {
  const drawer = document.createElement('div');
  drawer.className = 'record-drawer';
  drawer.id = `drawer-${item.id}`;
  const editable = item.canUserLabel !== false;

  // Left: Full content + raw CSV fields + optional image preview
  const left = document.createElement('div');
  const meta = document.createElement('div');
  meta.className = 'drawer-content-meta';
  meta.textContent = [item.external_id, item.dataset_name, item.source, item.date_label].filter(Boolean).join(' · ');

  const title = document.createElement('h3');
  title.className = 'drawer-title';
  title.textContent = item.title;
  left.append(meta, title);

  const textBody = item.full_text || item.excerpt;
  if (textBody && textBody !== item.title) {
    const p = document.createElement('div');
    p.className = 'drawer-fulltext';
    renderFormattedText(p, textBody);
    left.appendChild(p);
  }

    const rawFields = item.metadata?.rawFields;
  if (rawFields && typeof rawFields === 'object') {
    const skip = new Set(['full_text', 'excerpt', 'text', 'body', 'article']);
    const extras = Object.entries(rawFields).filter(([k, v]) => !skip.has(k.toLowerCase()) && v && v.length < 220);
    if (extras.length) {
      const grid = document.createElement('div');
      grid.className = 'raw-fields-grid';
      for (const [k, v] of extras) {
        const chip = document.createElement('span');
        chip.className = 'raw-field-chip';
        const strong = document.createElement('strong');
        strong.textContent = `${k}:`;
        chip.append(strong, document.createTextNode(v));
        grid.appendChild(chip);
      }
      left.appendChild(grid);
    }
  }

  const pc = item.metadata?.parsedCoords;
  if (pc && pc.rawPercent) {
    const cp = document.createElement('div');
    cp.className = 'coords-pill';
    cp.textContent = `${pc.type || 'bbox'} · x:${pc.rawPercent[0]}% y:${pc.rawPercent[1]}% w:${pc.rawPercent[2]}% h:${pc.rawPercent[3]}%`;
    left.appendChild(cp);
  }

  const itemImages = Array.isArray(item.images) && item.images.length
    ? item.images
    : item.image_url
      ? [{ url: item.image_url, name: item.title }]
      : [];

  if (itemImages.length) {
    let activePhotoIdx = Math.min(state.drawerPhotoIndex.get(item.id) || 0, itemImages.length - 1);
    const val = item.task_type === 'multi_field'
      ? (item.annotation?.value?.fields?.__image__ || item.metadata?.suggestedAnnotation?.value?.fields?.__image__ || {})
      : (item.annotation?.value || item.metadata?.suggestedAnnotation?.value || {});

    if (itemImages.length > 1) {
      const strip = document.createElement('div');
      strip.className = 'drawer-photo-strip';
      itemImages.forEach((im, idx) => {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `photo-thumb-btn${idx === activePhotoIdx ? ' active' : ''}`;
        const thumb = document.createElement('img');
        thumb.src = im.url;
        thumb.alt = im.name || `Photo ${idx + 1}`;
        const lbl = document.createElement('span');
        lbl.textContent = `Photo ${idx + 1}`;
        tb.append(thumb, lbl);
        tb.addEventListener('click', () => {
          state.drawerPhotoIndex.set(item.id, idx);
          renderRecordsList();
        });
        strip.appendChild(tb);
      });
      left.appendChild(strip);
    }

    const imgWrap = document.createElement('div');
    imgWrap.className = 'drawer-image-wrap';
    const frame = document.createElement('div');
    frame.className = 'image-fit-frame';
    const img = document.createElement('img');
    img.src = itemImages[activePhotoIdx].url;
    img.alt = itemImages[activePhotoIdx].name || item.title;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'bbox-svg-layer');
    const layer = document.createElement('div');
    layer.className = 'bbox-layer';
    renderImageAnnotations(svg, layer, {
      boxes: (val.boxes || []).filter((b) => (b.photoIndex ?? 0) === activePhotoIdx),
      keypoints: (val.keypoints || []).filter((k) => (k.photoIndex ?? 0) === activePhotoIdx),
      polygons: (val.polygons || []).filter((p) => (p.photoIndex ?? 0) === activePhotoIdx),
    });
    frame.append(img, svg, layer);
    imgWrap.appendChild(frame);
    if (editable) {
      const mfImgDef = item.task_type === 'multi_field' && Array.isArray(item.options)
        ? item.options.find((d) => d.key === '__image__' || d.type === 'bbox')
        : null;
      imgWrap.addEventListener('click', () =>
        mfImgDef ? openBboxModal(item, mfImgDef.key, val, mfImgDef.options, activePhotoIdx) : openBboxModal(item, null, null, null, activePhotoIdx)
      );
    }
    left.appendChild(imgWrap);
  }

  if (editable || isAdminUser()) {
    const photoAct = document.createElement('div');
    photoAct.className = 'drawer-photo-actions';
    const fileIn = document.createElement('input');
    fileIn.type = 'file';
    fileIn.accept = 'image/*';
    fileIn.multiple = true;
    fileIn.hidden = true;
    const addPhBtn = document.createElement('button');
    addPhBtn.type = 'button';
    addPhBtn.className = 'btn-outline btn-sm';
    addPhBtn.textContent = itemImages.length ? '+ Add Photo' : '+ Attach Photo';
    addPhBtn.addEventListener('click', () => { fileIn.value = ''; fileIn.click(); });
    fileIn.addEventListener('change', async () => {
      const files = [...(fileIn.files || [])].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/i.test(f.name));
      if (!files.length) return;
      addPhBtn.disabled = true;
      try {
        const encoded = [];
        for (const file of files) {
          const buf = await file.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          encoded.push({ filename: file.name, contentBase64: btoa(bin) });
        }
        await api(`/api/items/${item.id}/photos`, {
          method: 'POST',
          body: JSON.stringify({ images: encoded }),
        });
        announce(`Attached ${files.length} photo(s) to ${item.external_id}.`);
        await loadItems();
      } catch (err) {
        announce(err.message);
      } finally {
        addPhBtn.disabled = false;
      }
    });
    photoAct.append(fileIn, addPhBtn);
    left.appendChild(photoAct);
  }

  // Right: Annotation Card
  const card = document.createElement('div');
  card.className = 'drawer-ann-card';

  const head = document.createElement('div');
  head.className = 'drawer-ann-head';
  const hTitle = document.createElement('span');
  hTitle.className = 'drawer-ann-title';
  hTitle.textContent = 'Annotation';
  const hHint = document.createElement('span');
  hHint.className = 'drawer-ann-hint';
  hHint.textContent = TASK_HINTS[item.task_type] || '';
  head.append(hTitle, hHint);
  card.appendChild(head);

  if (!editable) {
    const banner = document.createElement('div');
    banner.className = 'readonly-banner';
    banner.textContent =
      state.user?.role === 'viewer' || !state.user?.canLabel
        ? 'View-only role — you do not have labeling permissions.'
        : item.annotation && !state.user?.canEditOthers
          ? `Already labeled by ${item.annotation.reviewer} — editing others' labels is restricted.`
          : `Your role does not have permission to label "${TASK_LABELS[item.task_type] || item.task_type}" records.`;
    card.appendChild(banner);
  }

  if (item.qa_feedback) {
    const fb = document.createElement('div');
    fb.className = 'qa-feedback-banner';
    fb.textContent = `Revision requested: ${item.qa_feedback}`;
    card.appendChild(fb);
  }

  // Dual-Blind Consensus status & disagreement resolution
  if (item.review_mode === 'consensus') {
    const cBox = document.createElement('div');
    cBox.className = 'consensus-box';
    const cTitle = document.createElement('div');
    cTitle.className = 'consensus-title';
    if (item.qa_status === 'agreed') {
      cTitle.textContent = `Dual Consensus · Agreed (${item.submissionCount || 2} reviewers)`;
    } else if (item.qa_status === 'disagreement') {
      cTitle.textContent = `Dual Consensus · Disagreement (${item.submissionCount || 2} votes)`;
    } else if (item.mySubmission) {
      cTitle.textContent = `Dual Consensus · Your vote saved (${item.mySubmission.primaryLabel}) — waiting for 2nd reviewer`;
    } else {
      cTitle.textContent = `Dual Consensus · Blind vote (${item.submissionCount || 0} / 2 submitted)`;
    }
    cBox.appendChild(cTitle);

    if (Array.isArray(item.submissions) && item.submissions.length) {
      const votesWrap = document.createElement('div');
      votesWrap.className = 'consensus-votes';
      for (const sub of item.submissions) {
        const vc = document.createElement('div');
        vc.className = 'consensus-vote-card';
        const vInfo = document.createElement('span');
        vInfo.textContent = `@${sub.reviewer}: ${sub.primaryLabel}`;
        vc.appendChild(vInfo);

        if (isAdminUser() && item.qa_status === 'disagreement') {
          const resBtn = document.createElement('button');
          resBtn.type = 'button';
          resBtn.className = 'btn-primary btn-sm';
          resBtn.textContent = 'Resolve with this';
          resBtn.addEventListener('click', async () => {
            resBtn.disabled = true;
            try {
              await api('/api/submit', {
                method: 'POST',
                body: JSON.stringify({ itemId: item.id, value: sub.value, notes: sub.notes || '', forceResolve: true }),
              });
              announce(`Resolved ${item.external_id} with "${sub.primaryLabel}".`);
              await loadItems();
            } catch (err) {
              announce(err.message);
            } finally {
              resBtn.disabled = false;
            }
          });
          vc.appendChild(resBtn);
        }
        votesWrap.appendChild(vc);
      }
      cBox.appendChild(votesWrap);
    }
    card.appendChild(cBox);
  }

  const suggested = !item.annotation ? item.metadata?.suggestedAnnotation : null;
  if (suggested && editable) {
    const sb = document.createElement('div');
    sb.className = 'suggestion-banner';
    sb.textContent = `Pre-label (${suggested.status || 'needs_review'} · ${suggested.source || 'AI'}): review below and click Save & Next to approve or edit.`;
    card.appendChild(sb);
  }

  const existingVal = item.mySubmission?.value || item.annotation?.value || suggested?.value || {};
  let getValue = () => null;

  if (item.task_type === 'single_choice') {
    const row = document.createElement('div');
    row.className = 'choice-row';
    let selected = existingVal.choice || '';
    const groupName = `choice-${item.id}`;
    const opts = Array.isArray(item.options) ? item.options : [];
    const labels = [];

    for (const opt of opts) {
      const lbl = document.createElement('label');
      lbl.className = `pill-option tone-${opt.tone || 'stone'}${selected === opt.id ? ' selected' : ''}`;
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = groupName;
      radio.value = opt.id;
      radio.checked = selected === opt.id;
      radio.disabled = !editable;
      radio.addEventListener('change', () => {
        selected = opt.id;
        labels.forEach((el) => el.classList.toggle('selected', el === lbl));
      });
      const span = document.createElement('span');
      span.textContent = opt.label;
      lbl.append(radio, span);
      labels.push(lbl);
      row.appendChild(lbl);
    }
    card.appendChild(row);
    getValue = () => (selected ? { choice: selected } : null);
  } else if (item.task_type === 'multi_choice') {
    const row = document.createElement('div');
    row.className = 'choice-row';
    const picked = new Set(Array.isArray(existingVal.choices) ? existingVal.choices : []);
    const opts = Array.isArray(item.options) ? item.options : [];

    for (const opt of opts) {
      const lbl = document.createElement('label');
      lbl.className = `pill-option tone-stone${picked.has(opt.id) ? ' selected' : ''}`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = opt.id;
      cb.checked = picked.has(opt.id);
      cb.disabled = !editable;
      cb.addEventListener('change', () => {
        if (cb.checked) picked.add(opt.id);
        else picked.delete(opt.id);
        lbl.classList.toggle('selected', cb.checked);
      });
      const span = document.createElement('span');
      span.textContent = opt.label;
      lbl.append(cb, span);
      row.appendChild(lbl);
    }
    card.appendChild(row);
    getValue = () => (picked.size ? { choices: [...picked] } : null);
  } else if (item.task_type === 'rating') {
    const min = item.options?.min != null ? Number(item.options.min) : 0;
    const max = item.options?.max != null ? Number(item.options.max) : 10;
    let rating = existingVal.rating != null && Number.isFinite(Number(existingVal.rating)) ? Number(existingVal.rating) : null;

    const wrap = document.createElement('div');
    const grid = document.createElement('div');
    grid.className = 'rating-grid';

    const scoreBadge = document.createElement('span');
    scoreBadge.className = 'rating-live-score';
    scoreBadge.textContent = rating !== null ? `${rating} / ${max}` : '—';

    const btns = [];
    for (let n = min; n <= max; n++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `rating-btn${rating === n ? ' selected' : ''}`;
      b.textContent = String(n);
      b.disabled = !editable;
      b.addEventListener('click', () => {
        rating = n;
        scoreBadge.textContent = `${rating} / ${max}`;
        btns.forEach((btn, i) => btn.classList.toggle('selected', min + i === rating));
      });
      btns.push(b);
      grid.appendChild(b);
    }
    wrap.appendChild(grid);

    const anchors = document.createElement('div');
    anchors.className = 'rating-anchors';
    const leftLbl = document.createElement('span');
    leftLbl.textContent = item.options?.minLabel || String(min);
    const rightLbl = document.createElement('span');
    rightLbl.textContent = item.options?.maxLabel || String(max);
    anchors.append(leftLbl, scoreBadge, rightLbl);
    wrap.appendChild(anchors);
    card.appendChild(wrap);
    getValue = () => (rating !== null && rating >= min && rating <= max ? { rating } : null);
  } else if (item.task_type === 'free_text') {
    const ta = document.createElement('textarea');
    ta.className = 'free-text-input';
    ta.placeholder = item.options?.placeholder || 'Write structured answer...';
    ta.value = existingVal.text || '';
    ta.disabled = !editable;
    card.appendChild(ta);
    getValue = () => {
      const text = ta.value.trim();
      return text ? { text } : null;
    };
  } else if (item.task_type === 'bbox') {
    const boxes = Array.isArray(existingVal.boxes) ? existingVal.boxes : [];
    const kps = Array.isArray(existingVal.keypoints) ? existingVal.keypoints : [];
    const polys = Array.isArray(existingVal.polygons) ? existingVal.polygons : [];
    const total = boxes.length + kps.length + polys.length;

    const summary = document.createElement('div');
    summary.className = 'bbox-summary-box';
    if (total) {
      const parts = [];
      if (boxes.length) parts.push(`${boxes.length} box(es)`);
      if (kps.length) parts.push(`${kps.length} keypoint(s)`);
      if (polys.length) parts.push(`${polys.length} polygon(s)`);
      summary.textContent = `Saved: ${parts.join(' · ')}`;
    } else {
      summary.textContent = 'No boxes, keypoints, or polygons saved yet.';
    }
    card.appendChild(summary);

    if (editable) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn-primary full';
      openBtn.textContent = total ? 'Edit Image Annotations' : 'Open Image Annotator (Box · Keypoint · Polygon)';
      openBtn.addEventListener('click', () => openBboxModal(item));
      card.appendChild(openBtn);
    }
  } else if (item.task_type === 'multi_field') {
    const defs = Array.isArray(item.options) ? item.options : [];
    const draftFields = existingVal.fields && typeof existingVal.fields === 'object' ? { ...existingVal.fields } : {};
    let activeIdx = 0;

    const pagerHead = document.createElement('div');
    pagerHead.className = 'mf-pager-head';
    const tabBar = document.createElement('div');
    tabBar.className = 'mf-step-tabs';
    const arrowWrap = document.createElement('div');
    arrowWrap.className = 'mf-nav-arrows';
    const prevFieldBtn = document.createElement('button');
    prevFieldBtn.type = 'button';
    prevFieldBtn.className = 'mf-arrow-btn';
    prevFieldBtn.setAttribute('aria-label', 'Previous field');
    prevFieldBtn.textContent = '←';
    const nextFieldBtn = document.createElement('button');
    nextFieldBtn.type = 'button';
    nextFieldBtn.className = 'mf-arrow-btn';
    nextFieldBtn.setAttribute('aria-label', 'Next field');
    nextFieldBtn.textContent = '→';
    arrowWrap.append(prevFieldBtn, nextFieldBtn);
    pagerHead.append(tabBar, arrowWrap);

    const activePane = document.createElement('div');
    activePane.className = 'mf-active-pane';

    const isFieldFilled = (def) => {
      const v = draftFields[def.key];
      if (v === undefined || v === null || v === '') return false;
      if (Array.isArray(v)) return v.length > 0;
      if (def.type === 'bbox' && typeof v === 'object') {
        return (v.boxes?.length || 0) + (v.keypoints?.length || 0) + (v.polygons?.length || 0) > 0;
      }
      return true;
    };

    const renderActiveField = () => {
      tabBar.replaceChildren();
      defs.forEach((def, idx) => {
        const tb = document.createElement('button');
        tb.type = 'button';
        const filled = isFieldFilled(def);
        tb.className = `mf-tab-btn${idx === activeIdx ? ' active' : ''}${filled ? ' filled' : ''}`;
        tb.textContent = `${idx + 1}. ${def.label || def.key}${filled ? ' ✓' : ''}`;
        tb.addEventListener('click', () => {
          activeIdx = idx;
          renderActiveField();
        });
        tabBar.appendChild(tb);
      });
      prevFieldBtn.disabled = activeIdx <= 0;
      nextFieldBtn.disabled = activeIdx >= defs.length - 1;

      activePane.replaceChildren();
      const def = defs[activeIdx];
      if (!def) return;

      const lbl = document.createElement('div');
      lbl.className = 'mf-field-label';
      lbl.textContent = `${def.label || def.key} (${activeIdx + 1} / ${defs.length})`;
      activePane.appendChild(lbl);

      const curVal = draftFields[def.key];

      if (def.type === 'single_choice') {
        const row = document.createElement('div');
        row.className = 'choice-row';
        const groupName = `mf-${item.id}-${def.key}`;
        const opts = Array.isArray(def.options) ? def.options : [];
        const lbls = [];
        for (const opt of opts) {
          const pill = document.createElement('label');
          pill.className = `pill-option tone-${opt.tone || 'stone'}${curVal === opt.id ? ' selected' : ''}`;
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = groupName;
          radio.value = opt.id;
          radio.checked = curVal === opt.id;
          radio.disabled = !editable;
          radio.addEventListener('change', () => {
            draftFields[def.key] = opt.id;
            lbls.forEach((el) => el.classList.toggle('selected', el === pill));
            renderActiveField();
          });
          const sp = document.createElement('span');
          sp.textContent = opt.label;
          pill.append(radio, sp);
          lbls.push(pill);
          row.appendChild(pill);
        }
        activePane.appendChild(row);
      } else if (def.type === 'multi_choice') {
        const row = document.createElement('div');
        row.className = 'choice-row';
        const picked = new Set(Array.isArray(curVal) ? curVal : []);
        const opts = Array.isArray(def.options) ? def.options : [];
        for (const opt of opts) {
          const pill = document.createElement('label');
          pill.className = `pill-option tone-stone${picked.has(opt.id) ? ' selected' : ''}`;
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = opt.id;
          cb.checked = picked.has(opt.id);
          cb.disabled = !editable;
          cb.addEventListener('change', () => {
            if (cb.checked) picked.add(opt.id);
            else picked.delete(opt.id);
            draftFields[def.key] = picked.size ? [...picked] : undefined;
            pill.classList.toggle('selected', cb.checked);
            renderActiveField();
          });
          const sp = document.createElement('span');
          sp.textContent = opt.label;
          pill.append(cb, sp);
          row.appendChild(pill);
        }
        activePane.appendChild(row);
      } else if (def.type === 'rating') {
        const min = def.options?.min != null ? Number(def.options.min) : 0;
        const max = def.options?.max != null ? Number(def.options.max) : 10;
        const rating = curVal != null && Number.isFinite(Number(curVal)) ? Number(curVal) : null;
        const grid = document.createElement('div');
        grid.className = 'rating-grid';
        const scoreBadge = document.createElement('span');
        scoreBadge.className = 'rating-live-score';
        scoreBadge.textContent = rating !== null ? `${rating} / ${max}` : '—';
        for (let n = min; n <= max; n++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `rating-btn${rating === n ? ' selected' : ''}`;
          b.textContent = String(n);
          b.disabled = !editable;
          b.addEventListener('click', () => {
            draftFields[def.key] = n;
            renderActiveField();
          });
          grid.appendChild(b);
        }
        const anchors = document.createElement('div');
        anchors.className = 'rating-anchors';
        const l1 = document.createElement('span');
        l1.textContent = def.options?.minLabel || String(min);
        const l2 = document.createElement('span');
        l2.textContent = def.options?.maxLabel || String(max);
        anchors.append(l1, scoreBadge, l2);
        activePane.append(grid, anchors);
      } else if (def.type === 'bbox') {
        const boxVal = curVal && typeof curVal === 'object' ? curVal : {};
        const totalShapes = (boxVal.boxes?.length || 0) + (boxVal.keypoints?.length || 0) + (boxVal.polygons?.length || 0);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-primary full';
        btn.disabled = !editable;
        btn.textContent = totalShapes ? `Edit Visual Shapes (${totalShapes})` : 'Open Image Annotator (Box · Keypoint · Polygon)';
        btn.addEventListener('click', () => openBboxModal(item, def.key, boxVal, def.options));
        activePane.appendChild(btn);
      } else {
        const ta = document.createElement('textarea');
        ta.className = 'note-input';
        ta.placeholder = def.options?.placeholder || `Enter ${def.label}...`;
        ta.value = typeof curVal === 'string' ? curVal : '';
        ta.disabled = !editable;
        ta.addEventListener('input', () => {
          draftFields[def.key] = ta.value.trim() || undefined;
        });
        activePane.appendChild(ta);
      }
    };

    prevFieldBtn.addEventListener('click', () => {
      if (activeIdx > 0) { activeIdx -= 1; renderActiveField(); }
    });
    nextFieldBtn.addEventListener('click', () => {
      if (activeIdx < defs.length - 1) { activeIdx += 1; renderActiveField(); }
    });

    renderActiveField();
    card.append(pagerHead, activePane);
    getValue = () => {
      const cleaned = {};
      for (const [k, v] of Object.entries(draftFields)) {
        if (v !== undefined && v !== null && v !== '') cleaned[k] = v;
      }
      return Object.keys(cleaned).length ? { fields: cleaned } : null;
    };
  }

  if (item.task_type !== 'bbox' && editable) {
    const noteWrap = document.createElement('div');
    noteWrap.className = 'field';
    noteWrap.style.marginBlockEnd = '0';
    const noteLbl = document.createElement('label');
    noteLbl.setAttribute('for', `note-${item.id}`);
    noteLbl.textContent = 'Note';
    const noteInput = document.createElement('textarea');
    noteInput.id = `note-${item.id}`;
    noteInput.className = 'note-input';
    noteInput.placeholder = 'Optional note...';
    noteInput.value = item.annotation?.notes || '';
    noteWrap.append(noteLbl, noteInput);
    card.appendChild(noteWrap);

    const actions = document.createElement('div');
    actions.className = 'drawer-actions';

    const submitHandler = async (advanceNext, btn) => {
      const val = getValue();
      if (!val) {
        announce(`Enter an annotation for ${item.external_id} first.`);
        return;
      }
      btn.disabled = true;
      try {
        const res = await api('/api/submit', {
          method: 'POST',
          body: JSON.stringify({ itemId: item.id, value: val, notes: noteInput.value || '' }),
        });
        const labelTxt = res.item?.annotation?.primaryLabel || (res.item?.qa_status === 'in_review' ? 'Submitted for review' : 'Saved');
        announce(`Saved ${item.external_id} → ${labelTxt}.`);
        if (advanceNext) {
          const curIdx = state.items.findIndex((x) => x.id === item.id);
          const nextPending =
            state.items.slice(curIdx + 1).find((x) => x.status === 'pending' && x.canUserLabel !== false) ||
            state.items.find((x) => x.id !== item.id && x.status === 'pending' && x.canUserLabel !== false) ||
            null;
          state.expandedId = nextPending ? nextPending.id : null;
        }
        await loadItems();
      } catch (err) {
        announce(err.message);
      } finally {
        btn.disabled = false;
      }
    };

    const saveNextBtn = document.createElement('button');
    saveNextBtn.type = 'button';
    saveNextBtn.className = 'btn-primary';
    saveNextBtn.textContent = item.status === 'labeled' ? 'Update & Next' : 'Save & Next';
    saveNextBtn.addEventListener('click', () => submitHandler(true, saveNextBtn));

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn-outline';
    saveBtn.textContent = item.status === 'labeled' ? 'Update' : 'Save';
    saveBtn.addEventListener('click', () => submitHandler(false, saveBtn));

    actions.append(saveNextBtn, saveBtn);
    card.appendChild(actions);
  }

  // QA Approve / Request Revision bar (Owner / Co-Admin only when in_review in qa_review mode)
  if (isAdminUser() && item.review_mode === 'qa_review' && item.qa_status === 'in_review' && item.annotation) {
    const qaBar = document.createElement('div');
    qaBar.className = 'qa-action-bar';
    const qaLbl = document.createElement('div');
    qaLbl.className = 'drawer-ann-title';
    qaLbl.textContent = 'QA Review Decision';
    const qaRow = document.createElement('div');
    qaRow.className = 'qa-action-row';
    const fbInput = document.createElement('input');
    fbInput.type = 'text';
    fbInput.placeholder = 'Optional revision feedback...';

    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'btn-primary btn-sm';
    approveBtn.textContent = 'Approve';
    approveBtn.addEventListener('click', async () => {
      approveBtn.disabled = true;
      try {
        await api('/api/qa', { method: 'POST', body: JSON.stringify({ itemId: item.id, decision: 'approve' }) });
        announce(`Approved ${item.external_id}.`);
        await loadItems();
      } catch (err) {
        announce(err.message);
      } finally {
        approveBtn.disabled = false;
      }
    });

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn-danger btn-sm';
    rejectBtn.textContent = 'Reject';
    rejectBtn.addEventListener('click', async () => {
      rejectBtn.disabled = true;
      try {
        await api('/api/qa', {
          method: 'POST',
          body: JSON.stringify({ itemId: item.id, decision: 'reject', feedback: fbInput.value.trim() }),
        });
        announce(`Requested revision for ${item.external_id}.`);
        await loadItems();
      } catch (err) {
        announce(err.message);
      } finally {
        rejectBtn.disabled = false;
      }
    });

    qaRow.append(fbInput, approveBtn, rejectBtn);
    qaBar.append(qaLbl, qaRow);
    card.appendChild(qaBar);
  }

  if (item.annotation) {
    const metaRow = document.createElement('div');
    metaRow.className = 'ann-footer-meta';
    const badge = document.createElement('span');
    badge.className = 'saved-badge';
    badge.textContent = item.annotation.isExternal
      ? `External / AI (${item.annotation.reviewer})`
      : `Labeled by ${item.annotation.reviewer}`;
    const dt = document.createElement('span');
    dt.textContent = new Date(item.annotation.updatedAt).toLocaleDateString();
    metaRow.append(badge, dt);
    card.appendChild(metaRow);
  }

  if (isAdminUser()) {
    const assignRow = document.createElement('div');
    assignRow.className = 'drawer-assign-row';
    const lbl = document.createElement('label');
    lbl.setAttribute('for', `assign-rec-${item.id}`);
    lbl.textContent = 'Assigned to';
    const sel = document.createElement('select');
    sel.id = `assign-rec-${item.id}`;
    sel.className = 'custom-select select-sm';
    const unOpt = document.createElement('option');
    unOpt.value = '';
    unOpt.textContent = 'Unassigned';
    sel.appendChild(unOpt);
    for (const u of state.users.filter((x) => x.canLabel)) {
      const opt = document.createElement('option');
      opt.value = u.username;
      opt.textContent = `${u.displayName} (@${u.username})`;
      if (item.assigned_to && item.assigned_to.toLowerCase() === u.username.toLowerCase()) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', async () => {
      try {
        await api('/api/assign', {
          method: 'POST',
          body: JSON.stringify({
            itemIds: [item.id],
            assigneeUsername: sel.value,
            datasetId: item.dataset_id,
          }),
        });
        announce(sel.value ? `Assigned ${item.external_id} to @${sel.value}.` : `Unassigned ${item.external_id}.`);
        await loadItems();
      } catch (err) {
        announce(err.message);
      }
    });
    assignRow.append(lbl, sel);
    card.appendChild(assignRow);
  }

  drawer.append(left, card);
  return drawer;
}

function renderRecordsList() {
  els.recordsList.replaceChildren();
  updateActiveFilterBanner();
  renderBulkBar();

  if (!state.items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No records match the current filters.';
    els.recordsList.appendChild(empty);
    return;
  }

  for (const item of state.items) {
    const isExpanded = state.expandedId === item.id;
    const rowWrap = document.createElement('div');
    rowWrap.className = `record-item${isExpanded ? ' expanded' : ''}`;
    rowWrap.setAttribute('role', 'listitem');

    const summaryBtn = document.createElement('div');
    summaryBtn.className = 'record-summary';
    summaryBtn.setAttribute('role', 'button');
    summaryBtn.setAttribute('tabindex', '0');
    summaryBtn.setAttribute('aria-expanded', String(isExpanded));
    summaryBtn.setAttribute('aria-controls', `drawer-${item.id}`);

    const cbCell = document.createElement('span');
    cbCell.className = 'check-cell';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.selectedIds.has(item.id);
    cb.setAttribute('aria-label', `Select ${item.external_id}`);
    cb.addEventListener('click', (e) => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedIds.add(item.id);
      else state.selectedIds.delete(item.id);
      els.selectAllCheckbox.checked = state.items.length > 0 && state.items.every((it) => state.selectedIds.has(it.id));
      renderBulkBar();
    });
    cbCell.appendChild(cb);

    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('viewBox', '0 0 20 20');
    chev.setAttribute('class', 'chevron');
    chev.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M7.5 5l5 5-5 5');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    chev.appendChild(path);

    const visCols = getEffectiveVisibleCols();
    summaryBtn.style.gridTemplateColumns = getGridTemplateForCols(visCols);
    summaryBtn.append(cbCell, chev);

    if (visCols) {
      const rf = item.metadata?.rawFields || {};
      const primaryCol = state.columns?.mapping?.primaryCol || state.columns?.primaryHeader;
      const idCol = state.columns?.mapping?.idCol || state.columns?.idHeader;
      visCols.forEach((colName, idx) => {
        const cell = document.createElement('span');
        if (colName === idCol || idx === 0) {
          cell.className = 'id-code';
          cell.textContent = rf[colName] || item.external_id;
        } else if (colName === primaryCol) {
          cell.className = 'row-primary';
          cell.textContent = rf[colName] || item.title;
        } else {
          cell.className = 'row-secondary';
          cell.textContent = rf[colName] || '—';
        }
        summaryBtn.appendChild(cell);
      });
    } else {
      const idSpan = document.createElement('span');
      idSpan.className = 'id-code';
      idSpan.textContent = item.external_id;

      const primarySpan = document.createElement('span');
      primarySpan.className = 'row-primary';
      primarySpan.textContent = item.title;
      if (item.images?.length > 1) {
        const pBadge = document.createElement('span');
        pBadge.className = 'assignee-pill';
        pBadge.textContent = `${item.images.length} photos`;
        primarySpan.appendChild(pBadge);
      }

      const secondarySpan = document.createElement('span');
      secondarySpan.className = 'row-secondary';
      secondarySpan.textContent = state.activeDataset ? (item.source || item.date_label || '—') : item.dataset_name;

      summaryBtn.append(idSpan, primarySpan, secondarySpan);
    }

    const labelCell = document.createElement('span');
    labelCell.style.display = 'inline-flex';
    labelCell.style.alignItems = 'center';
    labelCell.style.minWidth = '0';
    const statusChip = document.createElement('span');
    statusChip.className = `status-chip ${statusToneClass(item)}`;
    if (item.annotation) {
      statusChip.textContent = item.annotation.primaryLabel;
    } else if (item.review_mode === 'consensus' && item.submissionCount > 0) {
      statusChip.textContent = item.qa_status === 'disagreement' ? 'Disagreement' : `${item.submissionCount}/2 votes`;
    } else if (item.metadata?.suggestedAnnotation) {
      const sugTxt = formatSuggestedPreview(item.metadata.suggestedAnnotation);
      statusChip.textContent = sugTxt ? `Review: ${sugTxt}` : 'Needs review';
    } else {
      statusChip.textContent = 'Pending';
    }
    labelCell.appendChild(statusChip);

    if (item.qa_status && item.qa_status !== 'none' && (item.review_mode !== 'direct' || item.qa_status === 'rejected' || item.qa_status === 'disagreement')) {
      const qb = document.createElement('span');
      qb.className = `qa-badge qa-${item.qa_status}`;
      qb.textContent = QA_LABELS[item.qa_status] || item.qa_status;
      labelCell.appendChild(qb);
    }

    const revSpan = document.createElement('span');
    revSpan.className = 'reviewer-cell reviewer-stack';
    if (item.annotation) {
      const mainRev = document.createElement('span');
      mainRev.textContent = item.annotation.isExternal ? `AI · ${item.annotation.reviewer}` : item.annotation.reviewer;
      revSpan.appendChild(mainRev);
      if (item.assigned_to) {
        const subAsg = document.createElement('span');
        subAsg.className = 'reviewer-assigned-sub';
        subAsg.textContent = `→ ${item.assigned_to}`;
        revSpan.appendChild(subAsg);
      }
    } else if (item.assigned_to) {
      const subAsg = document.createElement('span');
      subAsg.className = 'reviewer-assigned-sub';
      subAsg.textContent = `→ ${item.assigned_to}`;
      revSpan.appendChild(subAsg);
    } else {
      revSpan.textContent = '—';
    }

    summaryBtn.append(labelCell, revSpan);
    const toggleExpand = () => {
      state.expandedId = isExpanded ? null : item.id;
      renderRecordsList();
    };
    summaryBtn.addEventListener('click', toggleExpand);
    summaryBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(); }
    });

    rowWrap.appendChild(summaryBtn);
    if (isExpanded) rowWrap.appendChild(buildExpandedDrawer(item));
    els.recordsList.appendChild(rowWrap);
  }
}

function renderPagination() {
  const p = state.pagination;
  if (!p || p.totalPages <= 1) {
    els.paginationBar.hidden = true;
    return;
  }
  const from = (p.page - 1) * p.limit + 1;
  const to = Math.min(p.totalFiltered, p.page * p.limit);
  els.paginationInfo.textContent = `Showing ${from}–${to} of ${p.totalFiltered.toLocaleString()} records`;
  els.paginationPageLabel.textContent = `Page ${p.page} / ${p.totalPages}`;
  els.prevPageBtn.disabled = p.page <= 1;
  els.nextPageBtn.disabled = p.page >= p.totalPages;
  els.paginationBar.hidden = false;
}

async function loadItems() {
  const params = new URLSearchParams();
  if (typeof state.activeDatasetId === 'number') params.set('datasetId', String(state.activeDatasetId));
  if (state.filters.status) params.set('status', state.filters.status);
  if (state.filters.qaStatus) params.set('qaStatus', state.filters.qaStatus);
  if (state.filters.assignedTo) params.set('assignedTo', state.filters.assignedTo);
  if (state.filters.reviewer) params.set('reviewer', state.filters.reviewer);
  if (state.filters.label) params.set('label', state.filters.label);
  if (state.filters.q) params.set('q', state.filters.q);
  params.set('page', String(state.page || 1));
  params.set('limit', '100');

  try {
    const data = await api(`/api/items?${params.toString()}`);
    state.items = data.items || [];
    state.pagination = data.pagination || { page: 1, limit: 100, totalFiltered: state.items.length, totalPages: 1 };
    state.page = state.pagination.page;
    state.stats = data.stats;
    state.globalStats = data.globalStats || data.stats;
    updateDetailHeader(data.dataset, data.columns, data.stats);
    renderRecordsList();
    renderPagination();
    loadNotifications();
  } catch (err) {
    if (err.status === 401) showLogin();
    else announce(err.message);
  }
}

// =======================================================
// RICH COLLAPSIBLE OVERVIEW (SAFARI-SAFE BARS!)
// =======================================================
function renderSafariSafeBarList(ulEl, rows, { renderName, getCount, totalForPct, emptyMsg, onClick }) {
  ulEl.replaceChildren();
  if (!rows?.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = emptyMsg;
    ulEl.appendChild(li);
    return;
  }

  const maxCount = Math.max(1, ...rows.map(getCount));
  for (const row of rows) {
    const count = getCount(row);
    const pct = totalForPct ? Math.round((count / totalForPct) * 100) : 0;
    const widthPct = Math.max(4, Math.round((count / maxCount) * 100));

    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bar-row-btn';

    const top = document.createElement('div');
    top.className = 'bar-top';

    const nameWrap = document.createElement('span');
    nameWrap.className = 'bar-name-wrap';
    renderName(nameWrap, row);

    const countSpan = document.createElement('span');
    countSpan.className = 'bar-count';
    countSpan.textContent = `${count} (${pct}%)`;

    top.append(nameWrap, countSpan);

    const track = document.createElement('div');
    track.className = 'bar-track';
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = `${widthPct}%`;
    track.appendChild(fill);

    btn.append(top, track);
    if (onClick) btn.addEventListener('click', () => onClick(row));
    li.appendChild(btn);
    ulEl.appendChild(li);
  }
}

async function loadOverview() {
  try {
    const [stats, modelsData] = await Promise.all([
      api('/api/stats'),
      api('/api/models').catch(() => ({ runs: [] })),
    ]);
    state.globalStats = stats;
    state.models.runs = modelsData.runs || [];
    renderOverview(stats);
    renderModelBenchmarks();
  } catch (err) {
    if (err.status === 401) showLogin();
  }
}

const FORMAT_LABELS = {
  yolo_csv: 'YOLO results.csv',
  hf_json: 'HuggingFace JSON',
  sklearn_json: 'sklearn Report',
  metrics_csv: 'Metrics CSV',
  metrics_json: 'Metrics JSON',
  predictions: 'Predictions Eval',
};

function renderBestModelSpotlight(run) {
  els.bestModelSpotlight.replaceChildren();
  if (!run) {
    els.bestModelSpotlight.hidden = true;
    return;
  }
  els.bestModelSpotlight.hidden = false;
  const m = run.metrics || {};

  const head = document.createElement('div');
  head.className = 'best-model-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'best-model-title-wrap';
  const badge = document.createElement('span');
  badge.className = 'best-rank-badge';
  badge.textContent = '#1 Best Model';
  const title = document.createElement('strong');
  title.textContent = run.name;
  titleWrap.append(badge, title);

  const meta = document.createElement('span');
  meta.className = 'best-model-meta';
  meta.textContent = [
    run.releaseVersion ? `${run.datasetName} (${run.releaseVersion})` : run.datasetName,
    FORMAT_LABELS[run.sourceFormat] || run.modelFamily,
    m.bestEpoch != null && m.epochs != null ? `Best ep ${m.bestEpoch}/${m.epochs}` : m.epochs != null ? `${m.epochs} epochs` : '',
    run.notes,
  ]
    .filter(Boolean)
    .join(' · ');
  head.append(titleWrap, meta);
  els.bestModelSpotlight.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'best-metrics-grid';
  const tiles = [];
  if (m.mAP50_95 != null) tiles.push({ label: 'mAP50-95', val: `${m.mAP50_95}%` });
  if (m.mAP50 != null) tiles.push({ label: 'mAP50', val: `${m.mAP50}%` });
  if (m.macroF1 != null) tiles.push({ label: 'Macro F1', val: `${m.macroF1}%` });
  if (m.accuracy != null) tiles.push({ label: 'Accuracy', val: `${m.accuracy}%` });
  if (m.precision != null) tiles.push({ label: 'Precision', val: `${m.precision}%` });
  if (m.recall != null) tiles.push({ label: 'Recall', val: `${m.recall}%` });
  if (m.valLoss != null) tiles.push({ label: 'Val Loss', val: String(m.valLoss) });
  if (m.mae != null) tiles.push({ label: 'MAE', val: String(m.mae) });
  if (m.rmse != null) tiles.push({ label: 'RMSE', val: String(m.rmse) });
  if (m.mIoU != null) tiles.push({ label: 'Mean IoU', val: `${m.mIoU}%` });
  if (!tiles.length) {
    tiles.push({ label: run.primaryMetric.label, val: run.primaryMetric.display });
    if (run.secondaryMetric?.display && run.secondaryMetric.display !== '—') {
      tiles.push({ label: run.secondaryMetric.label, val: run.secondaryMetric.display });
    }
  }

  for (const t of tiles) {
    const box = document.createElement('div');
    box.className = 'best-metric-tile';
    const l = document.createElement('span');
    l.className = 'best-metric-label';
    l.textContent = t.label;
    const v = document.createElement('span');
    v.className = 'best-metric-val';
    v.textContent = t.val;
    box.append(l, v);
    grid.appendChild(box);
  }
  els.bestModelSpotlight.appendChild(grid);

  if (Array.isArray(m.perClass) && m.perClass.length) {
    const pcRow = document.createElement('div');
    pcRow.className = 'best-perclass-row';
    for (const c of m.perClass) {
      const chip = document.createElement('span');
      chip.className = 'best-class-chip';
      chip.textContent = `${c.label}: F1 ${c.f1 != null ? `${c.f1}%` : '—'} (P ${c.precision ?? '—'}% · R ${c.recall ?? '—'}%)`;
      pcRow.appendChild(chip);
    }
    els.bestModelSpotlight.appendChild(pcRow);
  }
}

function renderModelBenchmarks() {
  const allRuns = state.models.runs || [];
  const dsList = state.globalStats?.datasets || state.datasets || [];

  const curFilter = state.models.filterDatasetId;
  els.modelDatasetFilter.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = 'All datasets';
  els.modelDatasetFilter.appendChild(allOpt);
  for (const ds of dsList) {
    const opt = document.createElement('option');
    opt.value = String(ds.id);
    opt.textContent = ds.name;
    els.modelDatasetFilter.appendChild(opt);
  }
  els.modelDatasetFilter.value = curFilter;

  const filtered = curFilter ? allRuns.filter((r) => String(r.datasetId) === String(curFilter)) : allRuns;
  els.ovSecModelsMeta.textContent = `${filtered.length} run${filtered.length === 1 ? '' : 's'}`;

  renderBestModelSpotlight(filtered[0] || null);

  els.modelLeaderboardWrap.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No model runs uploaded yet.';
    els.modelLeaderboardWrap.appendChild(empty);
    return;
  }

  const tbl = document.createElement('table');
  tbl.className = 'model-table';
  tbl.innerHTML =
    '<thead><tr><th>#</th><th>Model</th><th>Dataset</th><th>Primary</th><th>Secondary</th><th>Prec / Rec</th><th>Val Loss</th><th>Format</th><th></th></tr></thead>';
  const tbody = document.createElement('tbody');

  filtered.forEach((r, idx) => {
    const tr = document.createElement('tr');
    const m = r.metrics || {};

    const tdRank = document.createElement('td');
    tdRank.className = 'id-code';
    tdRank.textContent = `#${idx + 1}`;

    const tdName = document.createElement('td');
    const strong = document.createElement('strong');
    strong.textContent = r.name;
    tdName.appendChild(strong);
    if (idx === 0) {
      const tag = document.createElement('span');
      tag.className = 'best-tag';
      tag.textContent = 'Best';
      tdName.appendChild(tag);
    }

    const tdDs = document.createElement('td');
    tdDs.textContent = r.datasetName;
    if (r.releaseVersion) {
      const rv = document.createElement('span');
      rv.className = 'release-chip';
      rv.style.marginLeft = '0.4rem';
      rv.textContent = r.releaseVersion;
      tdDs.appendChild(rv);
    }

    const tdPrim = document.createElement('td');
    tdPrim.className = 'metric-strong';
    tdPrim.textContent = `${r.primaryMetric.label} ${r.primaryMetric.display}`;

    const tdSec = document.createElement('td');
    tdSec.textContent = r.secondaryMetric?.display && r.secondaryMetric.display !== '—'
      ? `${r.secondaryMetric.label} ${r.secondaryMetric.display}`
      : '—';

    const tdPR = document.createElement('td');
    tdPR.className = 'id-code';
    tdPR.textContent = m.precision != null && m.recall != null ? `${m.precision}% / ${m.recall}%` : '—';

    const tdLoss = document.createElement('td');
    tdLoss.className = 'id-code';
    tdLoss.textContent = m.valLoss != null ? String(m.valLoss) : '—';

    const tdFmt = document.createElement('td');
    tdFmt.className = 'hint';
    tdFmt.textContent = FORMAT_LABELS[r.sourceFormat] || r.sourceFormat || '—';

    const tdAct = document.createElement('td');
    if (isAdminUser()) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-danger btn-sm';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        if (!window.confirm(`Delete model run "${r.name}"?`)) return;
        await api(`/api/models/${r.id}`, { method: 'DELETE' });
        await loadOverview();
      });
      tdAct.appendChild(del);
    }

    tr.append(tdRank, tdName, tdDs, tdPrim, tdSec, tdPR, tdLoss, tdFmt, tdAct);
    tbody.appendChild(tr);
  });

  tbl.appendChild(tbody);
  els.modelLeaderboardWrap.appendChild(tbl);
}

function renderOverview(stats) {
  if (!stats) return;
  const pct = stats.total ? Math.round((stats.labeled / stats.total) * 100) : 0;

  els.ovHeadlineRatio.textContent = `${stats.labeled} / ${stats.total}`;
  els.ovHeadlinePct.textContent = `${pct}%`;
  els.ovDatasetsChip.textContent = `${stats.datasetCount} dataset${stats.datasetCount === 1 ? '' : 's'}`;
  els.ovPendingChip.textContent = `${stats.pending} pending`;
  els.ovLabeledChip.textContent = `${stats.labeled} labeled`;
  els.ovMembersChip.textContent = `${stats.memberCount} members`;
  els.ovProgressFill.style.width = `${pct}%`;

  const inRev = stats.quality?.inReviewCount || 0;
  const disag = stats.quality?.disagreementCount || 0;
  els.ovReviewChipBtn.hidden = inRev <= 0;
  els.ovReviewChip.textContent = `${inRev} in review`;
  els.ovDisagreeChipBtn.hidden = disag <= 0;
  els.ovDisagreeChip.textContent = `${disag} disagreement${disag === 1 ? '' : 's'}`;

  // Section 1: Datasets Progress
  els.ovSecDatasetsMeta.textContent = `${stats.datasets?.length || 0} accessible dataset(s)`;
  els.ovDatasetsList.replaceChildren();
  for (const ds of stats.datasets || []) {
    const dPct = ds.total ? Math.round((ds.labeled / ds.total) * 100) : 0;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'ov-ds-tile';

    const top = document.createElement('div');
    top.className = 'ov-ds-top';
    const left = document.createElement('span');
    left.className = 'bar-name-wrap';
    const ic = document.createElement('span');
    ic.className = `ds-icon-badge sm ds-icon-${ds.icon || 'table'}`;
    ic.appendChild(makeIconSvg(ds.icon));
    const nm = document.createElement('span');
    nm.className = 'ov-ds-name';
    nm.textContent = ds.name;
    left.append(ic, nm);
    if (ds.latestRelease) {
      const rc = document.createElement('span');
      rc.className = 'release-chip';
      rc.textContent = ds.latestRelease;
      left.appendChild(rc);
    }

    const cnt = document.createElement('span');
    cnt.className = 'bar-count';
    cnt.textContent = `${ds.labeled}/${ds.total} (${dPct}%)`;
    top.append(left, cnt);

    const track = document.createElement('div');
    track.className = 'bar-track';
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = `${dPct}%`;
    track.appendChild(fill);

    tile.append(top, track);
    tile.addEventListener('click', () => openDataset(ds.id));
    els.ovDatasetsList.appendChild(tile);
  }

  // Section 2: Team Performance
  els.ovSecReviewersMeta.textContent = `${stats.byReviewer?.length || 0} active contributor(s)`;
  renderSafariSafeBarList(els.ovReviewerList, stats.byReviewer, {
    renderName: (wrap, r) => {
      const n = document.createElement('span');
      n.textContent = r.reviewer;
      const badge = document.createElement('span');
      badge.className = `role-badge role-${r.role}`;
      badge.textContent = ROLE_LABELS[r.role] || r.role;
      wrap.append(n, badge);
    },
    getCount: (r) => r.count,
    totalForPct: stats.labeled,
    emptyMsg: 'No completed annotations yet.',
    onClick: (r) => openDataset('all', { status: 'labeled', reviewer: r.reviewer, label: '', q: '' }),
  });

  // Section 3: Label Distribution
  els.ovSecLabelsMeta.textContent = `${stats.byLabel?.length || 0} unique label(s)`;
  renderSafariSafeBarList(els.ovLabelList, stats.byLabel, {
    renderName: (wrap, l) => { wrap.textContent = l.label; },
    getCount: (l) => l.count,
    totalForPct: stats.labeled,
    emptyMsg: 'No labels recorded yet.',
    onClick: (l) => openDataset('all', { status: 'labeled', reviewer: '', label: l.label, q: '' }),
  });

  // Section 4: Modality Coverage & Quality Metrics
  const q = stats.quality || {};
  els.ovQualityMetrics.replaceChildren();
  const qTiles = [
    { label: 'Team Agreement (IAA)', val: q.agreementPct != null ? `${q.agreementPct}%` : '—' },
    { label: 'QA / Disagreements', val: `${q.inReviewCount || 0} in review · ${q.disagreementCount || 0} split` },
    { label: 'Notes coverage', val: `${q.notesPct || 0}% (${q.notesCount || 0})` },
    { label: 'Avg Rating (0–10)', val: q.avgRating != null ? `${q.avgRating} / 10` : '—' },
    { label: 'Image Shapes', val: `${q.totalBoxes || 0} box · ${q.totalKeypoints || 0} kp · ${q.totalPolygons || 0} poly` },
    { label: 'External / AI Labels', val: String(stats.externalCount || 0) },
  ];
  for (const t of qTiles) {
    const box = document.createElement('div');
    box.className = 'q-tile';
    const lbl = document.createElement('span');
    lbl.className = 'q-label';
    lbl.textContent = t.label;
    const val = document.createElement('strong');
    val.className = 'q-val';
    val.textContent = t.val;
    box.append(lbl, val);
    els.ovQualityMetrics.appendChild(box);
  }

  renderSafariSafeBarList(els.ovModalityList, stats.byModality, {
    renderName: (wrap, m) => {
      wrap.textContent = `${TASK_LABELS[m.taskType] || m.taskType} — ${m.labeled}/${m.total} labeled`;
    },
    getCount: (m) => m.total,
    totalForPct: stats.total,
    emptyMsg: 'No records loaded.',
    onClick: null,
  });

  // Section 5: Recent Activity
  els.ovSecActivityMeta.textContent = `${stats.recentActivity?.length || 0} recent item(s)`;
  els.ovActivityList.replaceChildren();
  if (!stats.recentActivity?.length) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = 'No annotations yet.';
    els.ovActivityList.appendChild(li);
  } else {
    for (const act of stats.recentActivity) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'activity-btn';

      const left = document.createElement('span');
      left.className = 'activity-left';
      const title = document.createElement('span');
      title.className = 'activity-title';
      title.textContent = `${act.external_id} · ${act.title}`;
      const meta = document.createElement('span');
      meta.className = 'activity-meta';
      meta.textContent = `${act.datasetName} · ${act.reviewer} · ${new Date(act.updatedAt).toLocaleString()}`;
      left.append(title, meta);

      const chip = document.createElement('span');
      chip.className = 'status-chip labeled';
      chip.textContent = act.primaryLabel;

      btn.append(left, chip);
      btn.addEventListener('click', async () => {
        await openDataset(act.datasetId);
        state.expandedId = act.id;
        renderRecordsList();
      });
      li.appendChild(btn);
      els.ovActivityList.appendChild(li);
    }
  }
}

// =======================================================
// SETTINGS: ROLES, PERMISSIONS, OWNERSHIP TRANSFER & DATASETS
// =======================================================
async function loadSettings() {
  showError(els.settingsError, '');
  els.settingsToast.textContent = '';
  try {
    const [data, relData, keyData] = await Promise.all([
      api('/api/settings'),
      api('/api/releases').catch(() => ({ releases: [] })),
      api('/api/api-keys').catch(() => ({ keys: [] })),
    ]);
    state.user = data.currentUser;
    state.users = data.users || [];
    state.datasets = data.datasets || [];
    state.config = data.settings;
    state.releases = relData.releases || [];
    state.apiKeys = keyData.keys || [];
    applyUserCapabilitiesUI();
    renderSettingsPage(data);
    renderSettingsReleases();
    renderApiKeysAndMcp();
    els.settingsAuditTabBtn.hidden = !isAdminUser(state.user);
    if (isAdminUser(state.user)) {
      loadAuditLogs();
    } else if (state.settingsTab === 'audit') {
      setSettingsTab('team');
    }
    setSettingsTab(state.settingsTab);
  } catch (err) {
    if (err.status === 401) showLogin();
    else showError(els.settingsError, err.message);
  }
}

function summarizeUserPerms(u) {
  if (u.role === 'owner' || u.role === 'co_admin') return ['Full workspace access'];
  const tags = [];
  if (u.canLabel) tags.push('Can label');
  else tags.push('View-only');
  if (u.canEditOthers) tags.push('Edit others');
  if (u.canImport) tags.push('Import');
  if (u.canDeleteDataset) tags.push('Delete dataset');
  if (u.allowedDatasets.includes('*')) tags.push('All datasets');
  else tags.push(`${u.allowedDatasets.length} dataset(s)`);
  if (u.canLabel) {
    if (u.allowedTaskTypes.includes('*')) tags.push('All formats');
    else tags.push(`${u.allowedTaskTypes.length} format(s)`);
  }
  return tags;
}

function renderSettingsPage(data) {
  const me = state.user;
  const admin = isAdminUser(me);
  const isOwner = me?.role === 'owner';

  els.settingsRolePill.textContent = `Signed in as ${me.username} (${ROLE_LABELS[me.role]})`;
  els.addMemberForm.hidden = !admin;
  els.addCoAdminOpt.hidden = !isOwner;

  // Transfer Ownership (Owner only)
  const otherMembers = state.users.filter((u) => u.id !== me.id);
  els.transferOwnerCard.hidden = !isOwner || !otherMembers.length;
  els.transferTargetSelect.replaceChildren();
  for (const u of otherMembers) {
    const opt = document.createElement('option');
    opt.value = String(u.id);
    opt.textContent = `${u.displayName} (@${u.username}) — currently ${ROLE_LABELS[u.role]}`;
    els.transferTargetSelect.appendChild(opt);
  }

  // Workspace Settings form
  els.wsTitleInput.value = data.settings?.projectTitle || 'Dataview';
  els.wsLockInput.value = String(data.settings?.lockMinutes || 15);
  els.wsGuidelinesInput.value = data.settings?.guidelines || '';
  els.wsTitleInput.disabled = !admin;
  els.wsLockInput.disabled = !admin;
  els.wsGuidelinesInput.disabled = !admin;
  els.wsSaveRow.hidden = !admin;

  // Render Team & Granular Permissions
  els.membersList.replaceChildren();
  const mq = (els.settingsMemberSearch?.value || '').trim().toLowerCase();
  const visibleMembers = mq
    ? state.users.filter(
        (m) =>
          (m.displayName || '').toLowerCase().includes(mq) ||
          (m.username || '').toLowerCase().includes(mq) ||
          (m.email || '').toLowerCase().includes(mq) ||
          (ROLE_LABELS[m.role] || m.role).toLowerCase().includes(mq)
      )
    : state.users;
  for (const member of visibleMembers) {
    const item = document.createElement('div');
    item.className = 'member-item';
    const isExpanded = state.expandedMemberId === member.id;
    const canEditMember = admin && member.role !== 'owner' && (isOwner || member.role !== 'co_admin');

    const summary = document.createElement('button');
    summary.type = 'button';
    summary.className = 'member-summary';

    const left = document.createElement('span');
    left.className = 'member-left';
    const name = document.createElement('strong');
    name.textContent = `${member.displayName}`;
    const emailSub = document.createElement('span');
    emailSub.className = 'member-email-sub';
    emailSub.textContent = member.email || `@${member.username}`;
    const role = document.createElement('span');
    role.className = `role-badge role-${member.role}`;
    role.textContent = ROLE_LABELS[member.role] || member.role;
    left.append(name, emailSub, role);
    if (member.hasPendingInvite) {
      const pBadge = document.createElement('span');
      pBadge.className = 'pending-invite-badge';
      pBadge.textContent = 'Invite pending';
      left.appendChild(pBadge);
    }

    const tagsWrap = document.createElement('span');
    tagsWrap.className = 'member-perm-tags';
    for (const t of summarizeUserPerms(member)) {
      const tg = document.createElement('span');
      tg.className = 'perm-tag';
      tg.textContent = t;
      tagsWrap.appendChild(tg);
    }

    summary.append(left, tagsWrap);
    summary.addEventListener('click', () => {
      if (!canEditMember) return;
      state.expandedMemberId = isExpanded ? null : member.id;
      renderSettingsPage(data);
    });
    if (!canEditMember) summary.style.cursor = 'default';
    item.appendChild(summary);

    if (isExpanded && canEditMember) {
      const editor = document.createElement('div');
      editor.className = 'member-editor';

      const grid = document.createElement('div');
      grid.className = 'perm-grid';

      // Group 1: Role & Capabilities
      const g1 = document.createElement('div');
      g1.className = 'perm-group';
      g1.innerHTML = '<h4>Role &amp; Capabilities</h4>';
      const roleSel = document.createElement('select');
      roleSel.className = 'custom-select';
      roleSel.style.width = '100%';
      roleSel.style.marginBottom = '0.65rem';
      const roles = isOwner ? ['co_admin', 'annotator', 'viewer'] : ['annotator', 'viewer'];
      for (const r of roles) {
        const opt = document.createElement('option');
        opt.value = r;
        opt.textContent = ROLE_LABELS[r];
        if (member.role === r) opt.selected = true;
        roleSel.appendChild(opt);
      }
      g1.appendChild(roleSel);

      const capChecks = document.createElement('div');
      capChecks.className = 'check-list';
      const makeCheck = (label, checked) => {
        const lbl = document.createElement('label');
        lbl.className = 'check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        const sp = document.createElement('span');
        sp.textContent = label;
        lbl.append(cb, sp);
        return { lbl, cb };
      };
      const cLabel = makeCheck('Can label records', member.canLabel);
      const cEditOthers = makeCheck("Can edit others' labels", member.canEditOthers);
      const cImport = makeCheck('Can import / create datasets', member.canImport);
      const cDeleteDs = makeCheck('Can delete datasets', member.canDeleteDataset);
      const cExport = makeCheck('Can export CSV / JSONL', member.canExport);
      capChecks.append(cLabel.lbl, cEditOthers.lbl, cImport.lbl, cDeleteDs.lbl, cExport.lbl);
      g1.appendChild(capChecks);

      // Group 2: Dataset Visibility
      const g2 = document.createElement('div');
      g2.className = 'perm-group';
      g2.innerHTML = '<h4>Allowed Datasets</h4>';
      const dsChecks = document.createElement('div');
      dsChecks.className = 'check-list';
      const allDsChecked = member.allowedDatasets.includes('*');
      const allDs = makeCheck('All datasets', allDsChecked);
      dsChecks.appendChild(allDs.lbl);

      const dsBoxes = [];
      for (const ds of state.datasets) {
        const isAllowed = allDsChecked || member.allowedDatasets.map(Number).includes(ds.id);
        const box = makeCheck(ds.name, isAllowed);
        box.cb.disabled = allDsChecked;
        dsBoxes.push({ id: ds.id, cb: box.cb });
        dsChecks.appendChild(box.lbl);
      }
      allDs.cb.addEventListener('change', () => {
        dsBoxes.forEach((b) => {
          b.cb.disabled = allDs.cb.checked;
          if (allDs.cb.checked) b.cb.checked = true;
        });
      });
      g2.appendChild(dsChecks);

      // Group 3: Allowed Labeling Types
      const g3 = document.createElement('div');
      g3.className = 'perm-group';
      g3.innerHTML = '<h4>Allowed Labeling Formats</h4>';
      const ttChecks = document.createElement('div');
      ttChecks.className = 'check-list';
      const allTtChecked = member.allowedTaskTypes.includes('*');
      const allTt = makeCheck('All labeling formats', allTtChecked);
      ttChecks.appendChild(allTt.lbl);

      const ttBoxes = [];
      for (const tt of ALL_TASK_TYPES) {
        const isAllowed = allTtChecked || member.allowedTaskTypes.includes(tt);
        const box = makeCheck(TASK_LABELS[tt], isAllowed);
        box.cb.disabled = allTtChecked;
        ttBoxes.push({ tt, cb: box.cb });
        ttChecks.appendChild(box.lbl);
      }
      allTt.cb.addEventListener('change', () => {
        ttBoxes.forEach((b) => {
          b.cb.disabled = allTt.cb.checked;
          if (allTt.cb.checked) b.cb.checked = true;
        });
      });
      g3.appendChild(ttChecks);

      grid.append(g1, g2, g3);
      editor.appendChild(grid);

      const btnRow = document.createElement('div');
      btnRow.className = 'settings-actions-row';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-primary btn-sm';
      saveBtn.textContent = 'Save Permissions';
      saveBtn.addEventListener('click', async () => {
        showError(els.settingsError, '');
        try {
          await api(`/api/users/${member.id}/permissions`, {
            method: 'PATCH',
            body: JSON.stringify({
              role: roleSel.value,
              canLabel: cLabel.cb.checked,
              canEditOthers: cEditOthers.cb.checked,
              canImport: cImport.cb.checked,
              canDeleteDataset: cDeleteDs.cb.checked,
              canExport: cExport.cb.checked,
              allowedDatasets: allDs.cb.checked ? ['*'] : dsBoxes.filter((b) => b.cb.checked).map((b) => b.id),
              allowedTaskTypes: allTt.cb.checked ? ['*'] : ttBoxes.filter((b) => b.cb.checked).map((b) => b.tt),
            }),
          });
          state.expandedMemberId = null;
          await loadSettings();
          els.settingsToast.textContent = `Updated permissions for @${member.username}.`;
        } catch (err) {
          showError(els.settingsError, err.message);
        }
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-danger btn-sm';
      removeBtn.textContent = 'Remove Member';
      removeBtn.addEventListener('click', async () => {
        if (!window.confirm(`Remove @${member.username} from the workspace?`)) return;
        try {
          await api(`/api/users/${member.id}`, { method: 'DELETE' });
          state.expandedMemberId = null;
          await loadSettings();
          els.settingsToast.textContent = `Removed @${member.username}.`;
        } catch (err) {
          showError(els.settingsError, err.message);
        }
      });

      btnRow.append(saveBtn);
      if (member.inviteToken) {
        const copyInvBtn = document.createElement('button');
        copyInvBtn.type = 'button';
        copyInvBtn.className = 'btn-outline btn-sm';
        copyInvBtn.textContent = 'Copy Invite Link';
        copyInvBtn.addEventListener('click', () => {
          const fullUrl = `${window.location.origin}/?invite=${member.inviteToken}`;
          navigator.clipboard?.writeText(fullUrl).catch(() => {});
          els.inviteLinkInput.value = fullUrl;
          els.inviteResultBox.hidden = false;
          els.settingsToast.textContent = `Copied invite link for ${member.email}.`;
        });
        btnRow.appendChild(copyInvBtn);
      }
      btnRow.append(removeBtn);
      editor.appendChild(btnRow);
      item.appendChild(editor);
    }

    els.membersList.appendChild(item);
  }

  // Manage Datasets list in Settings
  els.settingsDatasetsList.replaceChildren();
  for (const ds of state.datasets) {
    const row = document.createElement('div');
    row.className = 'settings-ds-row';
    const left = document.createElement('div');
    left.className = 'settings-ds-left';
    const ic = document.createElement('span');
    ic.className = `ds-icon-badge sm ds-icon-${ds.icon || 'table'}`;
    ic.appendChild(makeIconSvg(ds.icon));
    const info = document.createElement('div');
    const nm = document.createElement('strong');
    nm.textContent = ds.name;
    const sub = document.createElement('div');
    sub.className = 'hint';
    sub.textContent = `${ds.labeled} / ${ds.total} labeled${ds.latestRelease ? ` · Latest ${ds.latestRelease}` : ''}`;
    info.append(nm, sub);
    left.append(ic, info);
    row.appendChild(left);

    if (admin) {
      const actions = document.createElement('div');
      actions.className = 'settings-actions-row';

      const modeSel = document.createElement('select');
      modeSel.className = 'custom-select select-sm';
      modeSel.setAttribute('aria-label', `Review workflow for ${ds.name}`);
      for (const [val, lbl] of Object.entries(REVIEW_MODE_LABELS)) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        if ((ds.reviewMode || 'direct') === val) opt.selected = true;
        modeSel.appendChild(opt);
      }
      modeSel.addEventListener('change', async () => {
        try {
          await api(`/api/datasets/${ds.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ reviewMode: modeSel.value }),
          });
          await loadSettings();
          els.settingsToast.textContent = `Set "${ds.name}" workflow to ${REVIEW_MODE_LABELS[modeSel.value]}.`;
        } catch (err) {
          showError(els.settingsError, err.message);
        }
      });

      const renBtn = document.createElement('button');
      renBtn.type = 'button';
      renBtn.className = 'btn-outline btn-sm';
      renBtn.textContent = 'Rename';
      renBtn.addEventListener('click', async () => {
        const next = window.prompt('Dataset name:', ds.name);
        if (!next || !next.trim()) return;
        await api(`/api/datasets/${ds.id}`, { method: 'PATCH', body: JSON.stringify({ name: next.trim() }) });
        await loadSettings();
        els.settingsToast.textContent = `Renamed dataset to "${next.trim()}".`;
      });

      const relBtn = document.createElement('button');
      relBtn.type = 'button';
      relBtn.className = 'btn-outline btn-sm';
      relBtn.textContent = 'Publish Release';
      relBtn.addEventListener('click', () => openReleaseModal(ds));

      actions.append(modeSel, relBtn, renBtn);

      if (state.user?.canDeleteDataset) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-danger btn-sm';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          if (!window.confirm(`Delete "${ds.name}" and all ${ds.total} record(s)?`)) return;
          await api(`/api/datasets/${ds.id}`, { method: 'DELETE' });
          await loadSettings();
          els.settingsToast.textContent = `Deleted dataset "${ds.name}".`;
        });
        actions.append(delBtn);
      }

      row.appendChild(actions);
    }
    els.settingsDatasetsList.appendChild(row);
  }
}

// =======================================================
// PRO MULTI-PHOTO IMAGE ANNOTATOR (MOVE/EDIT + BOX + KEYPOINT + POLYGON + ZOOM + UNDO)
// =======================================================
function pushUndoSnapshot() {
  state.undoStack.push({
    boxes: state.boxes.map((b) => ({ ...b })),
    keypoints: state.keypoints.map((k) => ({ ...k })),
    polygons: state.polygons.map((p) => ({ ...p, points: (p.points || []).map((pt) => ({ ...pt })) })),
  });
  if (state.undoStack.length > 40) state.undoStack.shift();
  els.bboxUndoBtn.disabled = state.undoStack.length === 0;
}

function undoBboxChange() {
  const snap = state.undoStack.pop();
  if (!snap) return;
  state.boxes = snap.boxes;
  state.keypoints = snap.keypoints;
  state.polygons = snap.polygons;
  state.activePolyPoints = [];
  els.bboxUndoBtn.disabled = state.undoStack.length === 0;
  renderBboxModalUI();
}

function setCanvasZoom(nextZoom) {
  const clamped = Math.max(0.5, Math.min(3, Math.round(nextZoom * 100) / 100));
  state.zoom = clamped;
  els.zoomLabel.textContent = `${Math.round(clamped * 100)}%`;
  const zoomed = clamped > 1.01;
  els.bboxStageOuter.classList.toggle('zoomed', zoomed);
  if (clamped === 1) {
    els.bboxImg.style.width = '';
    els.bboxImg.style.maxWidth = '100%';
    els.bboxImg.style.maxHeight = '60vh';
  } else {
    const baseW = state.baseImgWidth || els.bboxImg.getBoundingClientRect().width || 560;
    els.bboxImg.style.maxWidth = 'none';
    els.bboxImg.style.maxHeight = 'none';
    els.bboxImg.style.width = `${Math.round(baseW * clamped)}px`;
  }
}

function getBboxItemImages() {
  if (!state.bboxItem) return [];
  if (Array.isArray(state.bboxItem.images) && state.bboxItem.images.length) return state.bboxItem.images;
  if (state.bboxItem.image_url) return [{ url: state.bboxItem.image_url, name: state.bboxItem.title }];
  return [];
}

function renderBboxPhotoStrip() {
  const imgs = getBboxItemImages();
  els.bboxPhotoStrip.replaceChildren();
  if (imgs.length <= 1) {
    els.bboxPhotoStrip.hidden = true;
    return;
  }
  els.bboxPhotoStrip.hidden = false;
  imgs.forEach((im, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `photo-thumb-btn${idx === state.activePhotoIndex ? ' active' : ''}`;
    const thumb = document.createElement('img');
    thumb.src = im.url;
    thumb.alt = im.name || `Photo ${idx + 1}`;
    const countOnPhoto =
      state.boxes.filter((b) => (b.photoIndex ?? 0) === idx).length +
      state.keypoints.filter((k) => (k.photoIndex ?? 0) === idx).length +
      state.polygons.filter((p) => (p.photoIndex ?? 0) === idx).length;
    const lbl = document.createElement('span');
    lbl.textContent = countOnPhoto ? `Photo ${idx + 1} (${countOnPhoto})` : `Photo ${idx + 1}`;
    btn.append(thumb, lbl);
    btn.addEventListener('click', () => {
      state.activePhotoIndex = idx;
      state.activePolyPoints = [];
      state.baseImgWidth = 0;
      els.bboxImg.src = im.url;
      setCanvasZoom(1);
      renderBboxPhotoStrip();
      renderBboxModalUI();
    });
    els.bboxPhotoStrip.appendChild(btn);
  });
}

function setImageTool(tool) {
  state.imageTool = tool;
  state.drawing = null;
  state.dragAction = null;
  if (tool !== 'polygon') state.activePolyPoints = [];
  document.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  els.bboxStage.classList.toggle('tool-select', tool === 'select');
  els.toolHintBar.textContent = TOOL_HINTS[tool] || '';
  renderBboxModalUI();
}

function renderBboxModalUI(previewBox = null) {
  const pIdx = state.activePhotoIndex || 0;
  const activeBoxes = state.boxes.filter((b) => (b.photoIndex ?? 0) === pIdx);
  const activeKeypoints = state.keypoints.filter((k) => (k.photoIndex ?? 0) === pIdx);
  const activePolygons = state.polygons.filter((p) => (p.photoIndex ?? 0) === pIdx);
  const boxesToRender = previewBox ? [...activeBoxes, previewBox] : activeBoxes;
  const isSelectMode = state.imageTool === 'select';

  renderImageAnnotations(els.bboxSvgLayer, els.bboxOverlay, {
    boxes: boxesToRender,
    keypoints: activeKeypoints,
    polygons: activePolygons,
    draftPoly: state.activePolyPoints.length
      ? { color: state.bboxActiveClass?.color || '#2563eb', points: state.activePolyPoints }
      : null,
    interactive: isSelectMode,
    onBoxMoveDown: (boxObj, e) => {
      pushUndoSnapshot();
      const pt = getNormalizedPoint(e);
      state.dragAction = {
        kind: 'move_box',
        target: boxObj,
        offsetX: pt.x - boxObj.x,
        offsetY: pt.y - boxObj.y,
      };
      try { els.bboxStage.setPointerCapture(e.pointerId); } catch {}
    },
    onBoxResizeDown: (boxObj, e) => {
      pushUndoSnapshot();
      state.dragAction = {
        kind: 'resize_box',
        target: boxObj,
      };
      try { els.bboxStage.setPointerCapture(e.pointerId); } catch {}
    },
    onKeypointMoveDown: (kpObj, e) => {
      pushUndoSnapshot();
      state.dragAction = {
        kind: 'move_kp',
        target: kpObj,
      };
      try { els.bboxStage.setPointerCapture(e.pointerId); } catch {}
    },
  });

  els.finishPolyBtn.hidden = state.activePolyPoints.length < 3;
  const totalOnPhoto = activeBoxes.length + activeKeypoints.length + activePolygons.length;
  const totalAll = state.boxes.length + state.keypoints.length + state.polygons.length;
  els.bboxCount.textContent = getBboxItemImages().length > 1 ? `${totalOnPhoto} / ${totalAll}` : String(totalAll);
  els.bboxCoordsList.replaceChildren();

  if (!totalOnPhoto) {
    const li = document.createElement('li');
    li.className = 'hint';
    li.textContent = 'Draw a box, place a keypoint, or outline a polygon on this photo.';
    els.bboxCoordsList.appendChild(li);
    return;
  }

  const addListRow = (kind, label, color, coordText, onRemove) => {
    const li = document.createElement('li');
    li.className = 'coord-item';
    const info = document.createElement('div');
    const kindTag = document.createElement('span');
    kindTag.className = 'coord-kind';
    kindTag.textContent = kind;
    const lbl = document.createElement('strong');
    lbl.style.color = color || '#2563eb';
    lbl.textContent = label;
    const nums = document.createElement('span');
    nums.className = 'coord-nums';
    nums.textContent = coordText;
    info.append(kindTag, lbl, nums);

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'coord-remove';
    rm.textContent = '×';
    rm.addEventListener('click', onRemove);
    li.append(info, rm);
    els.bboxCoordsList.appendChild(li);
  };

  activeBoxes.forEach((b) =>
    addListRow('BOX', b.label, b.color, `x:${b.x.toFixed(3)} y:${b.y.toFixed(3)} w:${b.w.toFixed(3)} h:${b.h.toFixed(3)}`, () => {
      pushUndoSnapshot();
      const idx = state.boxes.indexOf(b);
      if (idx !== -1) state.boxes.splice(idx, 1);
      renderBboxPhotoStrip();
      renderBboxModalUI();
    })
  );
  activeKeypoints.forEach((kp, idx) =>
    addListRow('KP', `${kp.label} #${idx + 1}`, kp.color, `x:${kp.x.toFixed(3)} y:${kp.y.toFixed(3)}`, () => {
      pushUndoSnapshot();
      const ridx = state.keypoints.indexOf(kp);
      if (ridx !== -1) state.keypoints.splice(ridx, 1);
      renderBboxPhotoStrip();
      renderBboxModalUI();
    })
  );
  activePolygons.forEach((poly) =>
    addListRow('POLY', poly.label, poly.color, `${poly.points.length} vertices`, () => {
      pushUndoSnapshot();
      const ridx = state.polygons.indexOf(poly);
      if (ridx !== -1) state.polygons.splice(ridx, 1);
      renderBboxPhotoStrip();
      renderBboxModalUI();
    })
  );
}

function finishActivePolygon() {
  if (state.activePolyPoints.length < 3 || !state.bboxActiveClass) return;
  pushUndoSnapshot();
  state.polygons.push({
    label: state.bboxActiveClass.label,
    color: state.bboxActiveClass.color || '#2563eb',
    photoIndex: state.activePhotoIndex || 0,
    points: state.activePolyPoints.map((p) => ({ x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) })),
  });
  state.activePolyPoints = [];
  showError(els.bboxError, '');
  renderBboxPhotoStrip();
  renderBboxModalUI();
}

const CLASS_PALETTE = ['#3A4B41', '#A64B3C', '#916525', '#2D5B42', '#564258', '#2E5E6E', '#8A4F34', '#4B5D4A'];

function renderBboxClassChips() {
  els.bboxClassChips.replaceChildren();
  const classes = state.bboxClasses || [];
  if (!classes.some((c) => c.id === state.bboxActiveClass?.id)) {
    state.bboxActiveClass = classes[0] || null;
  }

  for (const cls of classes) {
    const isSel = cls.id === state.bboxActiveClass?.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `bbox-chip${isSel ? ' active' : ''}`;
    btn.style.borderColor = isSel ? cls.color : 'transparent';

    const sw = document.createElement('span');
    sw.className = 'bbox-swatch';
    sw.style.background = cls.color || '#2563eb';
    const txt = document.createElement('span');
    txt.textContent = cls.label;
    btn.append(sw, txt);

    if (classes.length > 1) {
      const rm = document.createElement('span');
      rm.className = 'bbox-chip-rm';
      rm.title = `Remove "${cls.label}" from dataset`;
      rm.textContent = '×';
      rm.addEventListener('click', async (e) => {
        e.stopPropagation();
        const next = state.bboxClasses.filter((c) => c.id !== cls.id);
        await persistDatasetVisualClasses(next);
      });
      btn.appendChild(rm);
    }

    btn.addEventListener('click', () => {
      state.bboxActiveClass = cls;
      renderBboxClassChips();
    });
    els.bboxClassChips.appendChild(btn);
  }
}

async function persistDatasetVisualClasses(nextClasses) {
  if (!state.bboxItem?.dataset_id || !nextClasses.length) return;
  try {
    const res = await api(`/api/datasets/${state.bboxItem.dataset_id}/classes`, {
      method: 'POST',
      body: JSON.stringify({ classes: nextClasses }),
    });
    state.bboxClasses = res.classes || nextClasses;
    for (const it of state.items) {
      if (it.dataset_id !== state.bboxItem.dataset_id) continue;
      if (it.task_type === 'bbox') it.options = state.bboxClasses;
      else if (it.task_type === 'multi_field' && Array.isArray(it.options)) {
        it.options = it.options.map((d) => (d.key === '__image__' || d.type === 'bbox' ? { ...d, options: state.bboxClasses } : d));
      }
    }
    renderBboxClassChips();
  } catch (err) {
    showError(els.bboxError, err.message);
  }
}

function openBboxModal(item, multiFieldKey = null, existingShapes = null, customClasses = null, initialPhotoIdx = 0) {
  state.bboxItem = item;
  state.bboxMultiFieldKey = multiFieldKey;
  state.bboxLockedItemId = null;
  const imgs = getBboxItemImages();
  state.activePhotoIndex = Math.max(0, Math.min(initialPhotoIdx || 0, Math.max(0, imgs.length - 1)));
  state.undoStack = [];
  els.bboxUndoBtn.disabled = true;
  state.dragAction = null;
  state.baseImgWidth = 0;

  const val = existingShapes || item.annotation?.value || item.metadata?.suggestedAnnotation?.value || {};
  state.boxes = (val.boxes || []).map((b) => ({ photoIndex: 0, ...b }));
  state.keypoints = (val.keypoints || []).map((k) => ({ photoIndex: 0, ...k }));
  state.polygons = (val.polygons || []).map((p) => ({ photoIndex: 0, ...p, points: (p.points || []).map((pt) => ({ ...pt })) }));
  state.activePolyPoints = [];

  const classes =
    Array.isArray(customClasses) && customClasses.length
      ? customClasses
      : Array.isArray(item.options) && item.options.length && item.task_type === 'bbox'
        ? item.options
        : [{ id: 'Object', label: 'Object', color: '#2563eb' }];
  state.bboxClasses = classes.map((c) => ({ ...c }));
  state.bboxActiveClass = state.bboxClasses[0];

  els.bboxMeta.textContent = [item.external_id, item.source, item.date_label].filter(Boolean).join(' · ');
  els.bboxTitle.textContent = item.title;
  els.bboxImg.src = imgs[state.activePhotoIndex]?.url || item.image_url;
  els.bboxImg.onload = () => {
    if (state.zoom === 1) state.baseImgWidth = els.bboxImg.getBoundingClientRect().width;
  };
  els.bboxNoteInput.value = item.annotation?.notes || '';
  els.newVisualClassInput.value = '';
  showError(els.bboxError, '');
  setCanvasZoom(1);

  if (item.status === 'pending') {
    api('/api/claim', { method: 'POST', body: JSON.stringify({ itemId: item.id }) })
      .then(() => { state.bboxLockedItemId = item.id; })
      .catch((err) => showError(els.bboxError, err.message));
  }

  renderBboxClassChips();
  renderBboxPhotoStrip();
  setImageTool('box');
  els.bboxDialog.showModal();
}

els.bboxUndoBtn.addEventListener('click', undoBboxChange);
els.zoomInBtn.addEventListener('click', () => {
  if (!state.baseImgWidth && state.zoom === 1) state.baseImgWidth = els.bboxImg.getBoundingClientRect().width;
  setCanvasZoom(state.zoom + 0.25);
});
els.zoomOutBtn.addEventListener('click', () => {
  if (!state.baseImgWidth && state.zoom === 1) state.baseImgWidth = els.bboxImg.getBoundingClientRect().width;
  setCanvasZoom(state.zoom - 0.25);
});
els.zoomResetBtn.addEventListener('click', () => setCanvasZoom(1));

document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();

  // Ctrl/Cmd + Z -> Undo inside Image Annotator
  if (els.bboxDialog.open && mod && key === 'z') {
    e.preventDefault();
    undoBboxChange();
    return;
  }

  // Ctrl/Cmd + S -> Save active annotation (Image Annotator OR expanded Data record drawer)
  if (mod && key === 's') {
    if (els.bboxDialog.open) {
      e.preventDefault();
      els.saveBboxBtn.click();
      return;
    }
    if (state.activeView === 'data' && state.expandedId != null) {
      const saveBtn =
        els.recordsList.querySelector('.record-drawer .btn-primary[type="submit"]') ||
        els.recordsList.querySelector('.record-drawer .btn-primary');
      if (saveBtn && !saveBtn.disabled) {
        e.preventDefault();
        saveBtn.click();
        return;
      }
    }
    return;
  }

  // Escape -> close menus or collapse open drawer
  if (key === 'escape') {
    closeTopbarMenus();
    if (!els.notifPopover.hidden) els.notifPopover.hidden = true;
    return;
  }

  // ArrowUp / ArrowDown -> step between records when not typing in an input
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;
  const anyDialogOpen = document.querySelector('dialog[open]');
  if (!typing && !anyDialogOpen && state.activeView === 'data' && state.activeDatasetId !== null && state.items.length) {
    if (key === 'arrowdown' || key === 'arrowup') {
      e.preventDefault();
      const idx = state.items.findIndex((it) => it.id === state.expandedId);
      const nextIdx =
        key === 'arrowdown'
          ? idx < 0 ? 0 : Math.min(state.items.length - 1, idx + 1)
          : idx <= 0 ? 0 : idx - 1;
      state.expandedId = state.items[nextIdx].id;
      renderRecordsList();
    }
  }
});

els.addVisualClassForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const label = els.newVisualClassInput.value.trim();
  if (!label) return;
  if (state.bboxClasses.some((c) => c.label.toLowerCase() === label.toLowerCase())) {
    els.newVisualClassInput.value = '';
    return;
  }
  const color = CLASS_PALETTE[state.bboxClasses.length % CLASS_PALETTE.length];
  const next = [...state.bboxClasses, { id: label, label, color }];
  els.newVisualClassInput.value = '';
  await persistDatasetVisualClasses(next);
  state.bboxActiveClass = state.bboxClasses[state.bboxClasses.length - 1];
  renderBboxClassChips();
});

function getNormalizedPoint(evt) {
  const rect = els.bboxStage.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (evt.clientY - rect.top) / rect.height)),
  };
}

document.querySelectorAll('[data-tool]').forEach((btn) => btn.addEventListener('click', () => setImageTool(btn.dataset.tool)));
els.finishPolyBtn.addEventListener('click', finishActivePolygon);

els.bboxStage.addEventListener('pointerdown', (e) => {
  if (!state.bboxItem || !state.bboxActiveClass || state.imageTool === 'select') return;
  const pt = getNormalizedPoint(e);
  if (state.imageTool === 'keypoint') {
    pushUndoSnapshot();
    state.keypoints.push({
      label: state.bboxActiveClass.label,
      color: state.bboxActiveClass.color || '#7c3aed',
      photoIndex: state.activePhotoIndex || 0,
      x: Number(pt.x.toFixed(4)),
      y: Number(pt.y.toFixed(4)),
    });
    showError(els.bboxError, '');
    renderBboxPhotoStrip();
    renderBboxModalUI();
    return;
  }
  if (state.imageTool === 'polygon') {
    if (state.activePolyPoints.length >= 3) {
      const first = state.activePolyPoints[0];
      if (Math.hypot(pt.x - first.x, pt.y - first.y) < 0.025) {
        finishActivePolygon();
        return;
      }
    }
    state.activePolyPoints.push(pt);
    renderBboxModalUI();
    return;
  }
  els.bboxStage.setPointerCapture(e.pointerId);
  state.drawing = { startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
});

els.bboxStage.addEventListener('dblclick', () => {
  if (state.imageTool === 'polygon' && state.activePolyPoints.length >= 3) finishActivePolygon();
});

els.bboxStage.addEventListener('pointermove', (e) => {
  if (state.dragAction) {
    const pt = getNormalizedPoint(e);
    const act = state.dragAction;
    if (act.kind === 'move_box') {
      const b = act.target;
      b.x = Number(Math.max(0, Math.min(1 - b.w, pt.x - act.offsetX)).toFixed(4));
      b.y = Number(Math.max(0, Math.min(1 - b.h, pt.y - act.offsetY)).toFixed(4));
      renderBboxModalUI();
    } else if (act.kind === 'resize_box') {
      const b = act.target;
      b.w = Number(Math.max(0.02, Math.min(1 - b.x, pt.x - b.x)).toFixed(4));
      b.h = Number(Math.max(0.02, Math.min(1 - b.y, pt.y - b.y)).toFixed(4));
      renderBboxModalUI();
    } else if (act.kind === 'move_kp') {
      act.target.x = Number(pt.x.toFixed(4));
      act.target.y = Number(pt.y.toFixed(4));
      renderBboxModalUI();
    }
    return;
  }
  if (!state.drawing || state.imageTool !== 'box') return;
  const pt = getNormalizedPoint(e);
  state.drawing.curX = pt.x;
  state.drawing.curY = pt.y;
  renderBboxModalUI({
    label: state.bboxActiveClass.label,
    color: state.bboxActiveClass.color || '#2563eb',
    photoIndex: state.activePhotoIndex || 0,
    x: Math.min(state.drawing.startX, state.drawing.curX),
    y: Math.min(state.drawing.startY, state.drawing.curY),
    w: Math.abs(state.drawing.curX - state.drawing.startX),
    h: Math.abs(state.drawing.curY - state.drawing.startY),
  });
});

els.bboxStage.addEventListener('pointerup', () => {
  if (state.dragAction) {
    state.dragAction = null;
    return;
  }
  if (!state.drawing || state.imageTool !== 'box') return;
  const d = state.drawing;
  state.drawing = null;
  const w = Math.abs(d.curX - d.startX);
  const h = Math.abs(d.curY - d.startY);
  if (w > 0.015 && h > 0.015) {
    pushUndoSnapshot();
    state.boxes.push({
      label: state.bboxActiveClass.label,
      color: state.bboxActiveClass.color || '#2563eb',
      photoIndex: state.activePhotoIndex || 0,
      x: Number(Math.min(d.startX, d.curX).toFixed(4)),
      y: Number(Math.min(d.startY, d.curY).toFixed(4)),
      w: Number(w.toFixed(4)),
      h: Number(h.toFixed(4)),
    });
    showError(els.bboxError, '');
    renderBboxPhotoStrip();
  }
  renderBboxModalUI();
});

els.bboxStage.addEventListener('pointercancel', () => { state.drawing = null; state.dragAction = null; renderBboxModalUI(); });
els.clearBoxesBtn.addEventListener('click', () => {
  pushUndoSnapshot();
  const pIdx = state.activePhotoIndex || 0;
  state.boxes = state.boxes.filter((b) => (b.photoIndex ?? 0) !== pIdx);
  state.keypoints = state.keypoints.filter((k) => (k.photoIndex ?? 0) !== pIdx);
  state.polygons = state.polygons.filter((p) => (p.photoIndex ?? 0) !== pIdx);
  state.activePolyPoints = [];
  renderBboxPhotoStrip();
  renderBboxModalUI();
});

els.saveBboxBtn.addEventListener('click', async () => {
  if (!state.bboxItem) return;
  const total = state.boxes.length + state.keypoints.length + state.polygons.length;
  if (!total) {
    showError(els.bboxError, 'Add at least one box, keypoint, or polygon before saving.');
    return;
  }
  els.saveBboxBtn.disabled = true;
  try {
    const shapesPayload = { boxes: state.boxes, keypoints: state.keypoints, polygons: state.polygons };
    let finalValue = shapesPayload;
    if (state.bboxMultiFieldKey && state.bboxItem.task_type === 'multi_field') {
      const prevFields = { ...(state.bboxItem.annotation?.value?.fields || {}) };
      prevFields[state.bboxMultiFieldKey] = shapesPayload;
      finalValue = { fields: prevFields };
    }
    await api('/api/submit', {
      method: 'POST',
      body: JSON.stringify({
        itemId: state.bboxItem.id,
        value: finalValue,
        notes: els.bboxNoteInput.value || '',
      }),
    });
    const extId = state.bboxItem.external_id;
    state.bboxLockedItemId = null;
    els.bboxDialog.close();
    announce(`Saved ${total} image annotation(s) for ${extId}.`);
    await loadItems();
  } catch (err) {
    showError(els.bboxError, err.message);
  } finally {
    els.saveBboxBtn.disabled = false;
  }
});

els.closeBboxBtn.addEventListener('click', () => els.bboxDialog.close());
els.bboxDialog.addEventListener('close', () => {
  state.drawing = null;
  state.activePolyPoints = [];
  if (state.bboxLockedItemId) {
    const idToRelease = state.bboxLockedItemId;
    state.bboxLockedItemId = null;
    api('/api/skip', { method: 'POST', body: JSON.stringify({ itemId: idToRelease }) }).catch(() => {});
  }
});

// =======================================================
// IMPORT MODAL (CREATE NEW DATASET OR APPEND TO EXISTING)
// =======================================================
function setImportTab(tab) {
  state.importTab = tab;
  els.tabUploadBtn.classList.toggle('active', tab === 'upload');
  els.tabGithubBtn.classList.toggle('active', tab === 'github');
  els.tabPhotosBtn.classList.toggle('active', tab === 'photos');
  els.tabPasteBtn.classList.toggle('active', tab === 'paste');
  els.uploadPane.hidden = tab !== 'upload';
  els.githubPane.hidden = tab !== 'github';
  els.photosPane.hidden = tab !== 'photos';
  els.pastePane.hidden = tab !== 'paste';
  els.advancedCsvControls.hidden = tab === 'photos';
  if (tab === 'photos') {
    els.importConfigSection.hidden = true;
    els.confirmImportBtn.disabled = !state.importPhotoFiles.length;
    els.confirmImportBtn.textContent = state.importPhotoFiles.length
      ? `Upload ${state.importPhotoFiles.length} Photo${state.importPhotoFiles.length === 1 ? '' : 's'}`
      : 'Upload Photos';
  }
  showError(els.importError, '');
}

function syncImportTargetUI() {
  const isNew = els.importTargetSelect.value === 'new';
  els.newDatasetNameWrap.hidden = !isNew;
  els.importAccessWrap.hidden = !isNew;
  els.importReviewModeWrap.hidden = !isNew;
  els.importModeWrap.hidden = isNew;
}

async function populateImportMembers() {
  els.importMemberChecks.replaceChildren();
  try {
    const data = await api('/api/users');
    state.users = data.users || [];
  } catch {
    return;
  }
  const nonAdmins = state.users.filter((u) => u.role !== 'owner' && u.role !== 'co_admin');
  if (!nonAdmins.length) {
    const sp = document.createElement('span');
    sp.className = 'hint';
    sp.textContent = 'All Owners and Co-Admins automatically have access.';
    els.importMemberChecks.appendChild(sp);
    return;
  }
  const allAnn = els.importGrantAllAnnotators.checked;
  for (const u of nonAdmins) {
    const lbl = document.createElement('label');
    lbl.className = 'check-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.grantUserId = String(u.id);
    cb.dataset.canLabel = u.canLabel ? '1' : '0';
    cb.checked = allAnn && u.canLabel;
    const sp = document.createElement('span');
    sp.textContent = `${u.displayName} (${ROLE_LABELS[u.role] || u.role})`;
    lbl.append(cb, sp);
    els.importMemberChecks.appendChild(lbl);
  }
}

function openImportModal(defaultTarget = null) {
  state.importFile = null;
  state.importBuffer = null;
  state.importGithubUrl = '';
  state.importPhotoFiles = [];
  state.importColumns = [];
  state.importColumnMap = {};
  els.importFileInput.value = '';
  els.githubUrlInput.value = '';
  els.githubFilesList.replaceChildren();
  els.githubFilesList.hidden = true;
  els.importPhotosInput.value = '';
  els.pasteInput.value = '';
  els.dropFileName.textContent = 'Choose or drop CSV, Excel, JSON, JSONL';
  els.photosDropTitle.textContent = 'Choose or drop photos (JPG, PNG, WebP)';
  els.photosClassesInput.value = '';
  els.importConfigSection.hidden = true;
  els.importTypeOverride.value = '';
  els.importCustomOptions.value = '';
  els.customOptionsWrap.hidden = true;
  els.confirmImportBtn.disabled = true;
  els.confirmImportBtn.textContent = 'Import Records';
  els.importGrantAllAnnotators.checked = true;
  setImportTab('upload');
  showError(els.importError, '');

  els.importTargetSelect.replaceChildren();
  const newOpt = document.createElement('option');
  newOpt.value = 'new';
  newOpt.textContent = '+ Create new dataset';
  els.importTargetSelect.appendChild(newOpt);
  for (const ds of state.datasets) {
    const opt = document.createElement('option');
    opt.value = String(ds.id);
    opt.textContent = `Existing: ${ds.name}`;
    els.importTargetSelect.appendChild(opt);
  }
  if (defaultTarget === 'new') {
    els.importTargetSelect.value = 'new';
  } else if (typeof state.activeDatasetId === 'number') {
    els.importTargetSelect.value = String(state.activeDatasetId);
  } else {
    els.importTargetSelect.value = 'new';
  }
  els.importDatasetName.value = '';
  syncImportTargetUI();
  populateImportMembers();
  els.importDialog.showModal();
}

function populateColumnMapperSelects(columns, mapping) {
  const fill = (sel, selected, allowNone) => {
    sel.replaceChildren();
    if (allowNone) {
      const none = document.createElement('option');
      none.value = '__none__';
      none.textContent = '— None —';
      if (!selected) none.selected = true;
      sel.appendChild(none);
    }
    for (const c of columns) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      if (c === selected) opt.selected = true;
      sel.appendChild(opt);
    }
  };
  fill(els.mapIdCol, mapping.idCol || '', true);
  fill(els.mapPrimaryCol, mapping.primaryCol || '', false);
  fill(els.mapSecondaryCol, mapping.secondaryCol || '', true);
}

function renderLabelColsChips(columns, selectedLabelCols, profiles = []) {
  const profMap = new Map((profiles || []).map((p) => [p.key, p]));
  const activeSet = new Set(selectedLabelCols || []);
  const customFields = state.importColumnMap.customFields || [];
  els.labelColsChips.replaceChildren();
  const totalSelected = activeSet.size + customFields.length;
  els.labelColsHint.textContent =
    totalSelected >= 2
      ? `${totalSelected} fields selected → Multi-Field form`
      : totalSelected === 1
        ? '1 field selected (click more to enable Multi-Field)'
        : 'None selected (defaults to Free Text)';

  for (const c of columns) {
    const p = profMap.get(c);
    const active = activeSet.has(c);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `col-toggle-chip${active ? ' label-active' : ''}`;
    const hint = p && p.summary ? ` · ${p.summary}` : '';
    btn.title = `${c}${hint}`;
    btn.textContent = active ? `✓ ${c}${hint}` : `${c}${hint}`;
    btn.addEventListener('click', () => {
      if (activeSet.has(c)) activeSet.delete(c);
      else activeSet.add(c);
      state.importColumnMap.labelCols = columns.filter((col) => activeSet.has(col));
      runImportPreview();
    });
    els.labelColsChips.appendChild(btn);
  }

  // Render custom user-added fields as removable green chips
  customFields.forEach((cf, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'col-toggle-chip label-active';
    btn.textContent = `✓ ${cf.label} (${TASK_LABELS[cf.type] || cf.type}) ×`;
    btn.addEventListener('click', () => {
      state.importColumnMap.customFields.splice(idx, 1);
      runImportPreview();
    });
    els.labelColsChips.appendChild(btn);
  });
}

function renderVisibleColsChips(columns, selectedCols, profiles = []) {
  const profMap = new Map((profiles || []).map((p) => [p.key, p]));
  const activeSet = new Set(selectedCols || []);
  els.visibleColsChips.replaceChildren();
  els.visibleColsHint.textContent = `${activeSet.size} of ${columns.length} columns shown in table`;

  for (const c of columns) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `col-toggle-chip${activeSet.has(c) ? ' active' : ''}`;
    const p = profMap.get(c);
    btn.title = p ? `${c}: ${p.summary}` : c;
    btn.textContent = activeSet.has(c) ? `✓ ${c}` : c;
    btn.addEventListener('click', () => {
      if (activeSet.has(c)) {
        if (activeSet.size <= 1) return;
        activeSet.delete(c);
      } else {
        activeSet.add(c);
      }
      state.importColumnMap.visibleColumns = columns.filter((col) => activeSet.has(col));
      runImportPreview();
    });
    els.visibleColsChips.appendChild(btn);
  }
}

function renderImportPreview(res) {
  const cols = res.columns || [];
  const profiles = res.columnProfiles || [];
  const mapping = res.displayColumns?.mapping || {};
  const visCols = res.displayColumns?.visibleColumns || [];
  const activeLabelCols = Array.isArray(mapping.labelCols) ? mapping.labelCols : mapping.labelCol ? [mapping.labelCol] : [];
  state.importColumns = cols;
  if (mapping) {
    populateColumnMapperSelects(cols, mapping);
    renderLabelColsChips(cols, activeLabelCols, profiles);
    renderVisibleColsChips(cols, visCols, profiles);
  }

  const extraNote = res.suggestedCount ? ` · ${res.suggestedCount} needs_review pre-label(s)` : '';
  const detectedLabelInfo = activeLabelCols.length ? ` · Labelable: ${activeLabelCols.join(', ')}` : '';
  els.importSummaryBar.textContent = `Found ${res.rowCount.toLocaleString()} record(s) · ${cols.length} column(s)${detectedLabelInfo}${extraNote}`;

  const headTr = document.createElement('tr');
  for (const c of visCols) {
    const th = document.createElement('th');
    th.textContent = c;
    headTr.appendChild(th);
  }
  const thLbl = document.createElement('th');
  thLbl.textContent = activeLabelCols.length > 1 ? `Labels (${activeLabelCols.length} fields)` : (activeLabelCols[0] || 'Format');
  headTr.appendChild(thLbl);
  els.importPreviewHead.replaceChildren(headTr);

  els.importPreviewBody.replaceChildren();
  for (const row of res.preview || []) {
    const tr = document.createElement('tr');
    const rf = row.rawFields || {};
    visCols.forEach((c, idx) => {
      const td = document.createElement('td');
      if (idx === 0) td.className = 'id-code';
      const val = rf[c] ?? (idx === 0 ? row.external_id : c === mapping.primaryCol ? row.title : '');
      td.textContent = String(val).length > 80 ? `${String(val).slice(0, 80)}…` : String(val);
      tr.appendChild(td);
    });
    const tdWidget = document.createElement('td');
    tdWidget.textContent = row.suggestedLabel
      ? `${row.suggestedLabel} (${TASK_LABELS[row.task_type] || row.task_type})`
      : TASK_LABELS[row.task_type] || row.task_type;
    tr.appendChild(tdWidget);
    els.importPreviewBody.appendChild(tr);
  }
  els.importConfigSection.hidden = false;
  els.confirmImportBtn.disabled = false;
  els.confirmImportBtn.textContent = `Import ${res.rowCount.toLocaleString()} Record${res.rowCount === 1 ? '' : 's'}`;
}

function getSelectedGrantUserIds() {
  return [...els.importMemberChecks.querySelectorAll('input[data-grant-user-id]:checked')]
    .map((cb) => Number(cb.dataset.grantUserId))
    .filter(Number.isFinite);
}

async function sendImportRequest(previewOnly) {
  showError(els.importError, '');
  const overrideTaskType = els.importTypeOverride.value;
  const customOptions = els.importCustomOptions.value.trim();
  const targetVal = els.importTargetSelect.value;
  const datasetId = targetVal === 'new' ? null : Number(targetVal);
  const datasetName = els.importDatasetName.value.trim();
  const reviewMode = els.importReviewMode?.value || 'direct';
  const mode = els.importModeSelect.value;
  const grantAllAnnotators = els.importGrantAllAnnotators.checked;
  const grantUserIds = getSelectedGrantUserIds();
  const columnMap = state.importColumnMap;

  // Auto-name dataset cleanly if user left Dataset Name blank (never block import!)
  if (state.importTab === 'photos') {
    if (!state.importPhotoFiles.length) return null;
    const encoded = [];
    for (const file of state.importPhotoFiles) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      encoded.push({ filename: file.name, contentBase64: btoa(bin) });
    }
    return api('/api/upload-images', {
      method: 'POST',
      body: JSON.stringify({
        datasetId,
        datasetName: datasetName || `Photos ${new Date().toISOString().slice(0, 10)}`,
        reviewMode,
        customClasses: els.photosClassesInput.value.trim(),
        grantAllAnnotators,
        grantUserIds,
        images: encoded,
      }),
    });
  }

  if (state.importTab === 'github') {
    const url = state.importGithubUrl || els.githubUrlInput.value.trim();
    if (!url) {
      showError(els.importError, 'Enter a public GitHub URL.');
      return null;
    }
    return api('/api/import-github', {
      method: 'POST',
      body: JSON.stringify({
        url,
        datasetId,
        datasetName,
        reviewMode,
        mode,
        overrideTaskType,
        customOptions: customOptions || null,
        columnMap,
        grantAllAnnotators,
        grantUserIds,
        previewOnly,
      }),
    });
  }

  if (state.importTab === 'paste') {
    const text = els.pasteInput.value.trim();
    if (!text) {
      showError(els.importError, 'Paste CSV or JSON text first.');
      return null;
    }
    const isJson = text.startsWith('[') || text.startsWith('{');
    return api('/api/import', {
      method: 'POST',
      body: JSON.stringify({
        filename: isJson ? 'pasted.json' : 'pasted.csv',
        contentText: text,
        datasetId,
        datasetName,
        reviewMode,
        mode,
        overrideTaskType,
        customOptions: customOptions || null,
        columnMap,
        grantAllAnnotators,
        grantUserIds,
        previewOnly,
      }),
    });
  }

  if (!state.importFile || !state.importBuffer) return null;
  const qs = new URLSearchParams({
    filename: state.importFile.name,
    mode,
    reviewMode,
    preview: previewOnly ? '1' : '0',
    grantAllAnnotators: grantAllAnnotators ? '1' : '0',
    grantUserIds: JSON.stringify(grantUserIds),
  });
  if (datasetId) qs.set('datasetId', String(datasetId));
  if (datasetName) qs.set('datasetName', datasetName);
  if (overrideTaskType) qs.set('overrideTaskType', overrideTaskType);
  if (customOptions) qs.set('customOptions', customOptions);
  if (Object.keys(columnMap).length) qs.set('columnMap', JSON.stringify(columnMap));

  const res = await fetch(`/api/import-raw?${qs.toString()}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: state.importBuffer,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Import failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function runImportPreview() {
  els.confirmImportBtn.disabled = true;
  try {
    const res = await sendImportRequest(true);
    if (res) renderImportPreview(res);
  } catch (err) {
    if (err.status === 401) {
      showLogin();
      return;
    }
    els.importConfigSection.hidden = true;
    showError(els.importError, err.message);
  }
}

async function handleSelectedFile(file, fromDrop = false) {
  if (!file) return;
  state.importFile = file;
  state.importBuffer = null;
  els.dropFileName.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
  if (!els.importDatasetName.value) {
    els.importDatasetName.value = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
  }
  showError(els.importError, '');
  try {
    state.importBuffer = await file.arrayBuffer();
    if (!state.importBuffer || state.importBuffer.byteLength === 0) throw new Error('File is empty.');
    await runImportPreview();
  } catch (err) {
    els.importConfigSection.hidden = true;
    showError(
      els.importError,
      fromDrop
        ? 'Safari blocks reading files dragged directly from the Downloads popover. Click the dropzone above to choose the file from Finder, or use "Paste CSV / JSON".'
        : err?.message || 'Could not read file.'
    );
  }
}

els.tabUploadBtn.addEventListener('click', () => setImportTab('upload'));
els.tabGithubBtn.addEventListener('click', () => setImportTab('github'));
els.tabPhotosBtn.addEventListener('click', () => setImportTab('photos'));
els.tabPasteBtn.addEventListener('click', () => setImportTab('paste'));

async function fetchFromGithubUrl(targetUrl) {
  showError(els.importError, '');
  els.githubFilesList.replaceChildren();
  els.githubFilesList.hidden = true;
  const url = String(targetUrl || els.githubUrlInput.value || '').trim();
  if (!url) {
    showError(els.importError, 'Enter a public GitHub URL.');
    return;
  }
  els.fetchGithubBtn.disabled = true;
  try {
    state.importGithubUrl = url;
    state.importColumnMap = {};
    const res = await sendImportRequest(true);
    if (!res) return;
    if (res.isDirectory) {
      els.importConfigSection.hidden = true;
      els.githubFilesList.hidden = false;
      const allEntries = [
        ...(res.folders || []).map((f) => ({ kind: 'dir', name: `${f.name}/`, url: f.url })),
        ...(res.files || []).map((f) => ({ kind: 'file', name: f.name, url: f.downloadUrl, size: f.size })),
      ];
      if (!allEntries.length) {
        const empty = document.createElement('div');
        empty.className = 'hint';
        empty.style.padding = '0.65rem 0.8rem';
        empty.textContent = 'No CSV, Excel, JSON, or JSONL files found in this folder.';
        els.githubFilesList.appendChild(empty);
      } else {
        for (const entry of allEntries) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'github-file-btn';
          const left = document.createElement('span');
          left.textContent = entry.kind === 'dir' ? `📁 ${entry.name}` : entry.name;
          const right = document.createElement('span');
          right.className = 'hint';
          right.textContent = entry.kind === 'dir' ? 'Open' : `${Math.max(1, Math.round((entry.size || 0) / 1024))} KB`;
          btn.append(left, right);
          btn.addEventListener('click', () => {
            els.githubUrlInput.value = entry.url;
            if (entry.kind === 'file' && !els.importDatasetName.value) {
              els.importDatasetName.value = entry.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
            }
            fetchFromGithubUrl(entry.url);
          });
          els.githubFilesList.appendChild(btn);
        }
      }
      return;
    }
    if (!els.importDatasetName.value) {
      const base = url.split('/').pop()?.split('?')[0] || '';
      if (base) els.importDatasetName.value = decodeURIComponent(base).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    }
    renderImportPreview(res);
  } catch (err) {
    showError(els.importError, err.message);
  } finally {
    els.fetchGithubBtn.disabled = false;
  }
}

els.fetchGithubBtn.addEventListener('click', () => fetchFromGithubUrl());
els.githubUrlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); fetchFromGithubUrl(); }
});

function handleSelectedPhotos(fileList) {
  const imgs = [...(fileList || [])].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/i.test(f.name));
  if (!imgs.length) {
    showError(els.importError, 'Please choose image files (.jpg, .png, .webp, .svg).');
    return;
  }
  state.importPhotoFiles = imgs;
  showError(els.importError, '');
  els.photosDropTitle.textContent = `${imgs.length} photo${imgs.length === 1 ? '' : 's'} ready: ${imgs.slice(0, 3).map((f) => f.name).join(', ')}${imgs.length > 3 ? '…' : ''}`;
  els.confirmImportBtn.disabled = false;
  els.confirmImportBtn.textContent = `Upload ${imgs.length} Photo${imgs.length === 1 ? '' : 's'}`;
}

els.photosDropZone.addEventListener('click', () => els.importPhotosInput.click());
els.photosDropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.importPhotosInput.click(); }
});
els.importPhotosInput.addEventListener('change', () => handleSelectedPhotos(els.importPhotosInput.files));
els.photosDropZone.addEventListener('dragover', (e) => { e.preventDefault(); els.photosDropZone.classList.add('dragover'); });
els.photosDropZone.addEventListener('dragleave', () => els.photosDropZone.classList.remove('dragover'));
els.photosDropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.photosDropZone.classList.remove('dragover');
  handleSelectedPhotos(e.dataTransfer?.files);
});
els.parsePasteBtn.addEventListener('click', () => {
  state.importColumnMap = {};
  runImportPreview();
});
els.importTargetSelect.addEventListener('change', syncImportTargetUI);

els.importGrantAllAnnotators.addEventListener('change', () => {
  const checked = els.importGrantAllAnnotators.checked;
  els.importMemberChecks.querySelectorAll('input[data-grant-user-id]').forEach((cb) => {
    if (cb.dataset.canLabel === '1') cb.checked = checked;
  });
});

for (const [sel, key] of [
  [els.mapIdCol, 'idCol'],
  [els.mapPrimaryCol, 'primaryCol'],
  [els.mapSecondaryCol, 'secondaryCol'],
]) {
  sel.addEventListener('change', () => {
    state.importColumnMap[key] = sel.value;
    runImportPreview();
  });
}

els.addCustomFieldBtn.addEventListener('click', () => {
  const name = els.customFieldName.value.trim();
  if (!name) return;
  const type = els.customFieldType.value;
  const rawOpts = els.customFieldOpts.value.trim();
  const tones = ['mint', 'stone', 'rose'];
  let options = {};
  if (type === 'single_choice' || type === 'multi_choice') {
    const parts = (rawOpts || 'Yes, No').split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    options = parts.map((label, i) => ({
      id: label,
      label,
      ...(type === 'single_choice' ? { tone: tones[i % tones.length] } : {}),
    }));
  } else if (type === 'rating') {
    const m = rawOpts.match(/^(\d+)\s*[-:]\s*(\d+)$/);
    const min = m ? Number(m[1]) : 0;
    const max = m ? Number(m[2]) : 10;
    options = { min, max, minLabel: `${min} · Low`, maxLabel: `${max} · High` };
  } else {
    options = { placeholder: `Enter ${name}...` };
  }
  if (!Array.isArray(state.importColumnMap.customFields)) state.importColumnMap.customFields = [];
  state.importColumnMap.customFields.push({
    key: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    label: name,
    type,
    options,
  });
  els.customFieldName.value = '';
  els.customFieldOpts.value = '';
  runImportPreview();
});

els.deleteActiveDatasetBtn.addEventListener('click', async () => {
  if (!state.activeDataset) return;
  if (!window.confirm(`Delete "${state.activeDataset.name}" and all its records?`)) return;
  try {
    await api(`/api/datasets/${state.activeDataset.id}`, { method: 'DELETE' });
    await showDatasetsGallery();
    announce('Dataset deleted.');
  } catch (err) {
    announce(err.message);
  }
});

els.dropZone.addEventListener('click', () => els.importFileInput.click());
els.dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.importFileInput.click(); }
});
els.importFileInput.addEventListener('change', () => {
  if (els.importFileInput.files?.[0]) handleSelectedFile(els.importFileInput.files[0], false);
});
els.dropZone.addEventListener('dragover', (e) => { e.preventDefault(); els.dropZone.classList.add('dragover'); });
els.dropZone.addEventListener('dragleave', () => els.dropZone.classList.remove('dragover'));
els.dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.dropZone.classList.remove('dragover');
  if (e.dataTransfer?.files?.[0]) handleSelectedFile(e.dataTransfer.files[0], true);
});

els.importTypeOverride.addEventListener('change', () => {
  const val = els.importTypeOverride.value;
  els.customOptionsWrap.hidden = !val || val === 'free_text';
  if (val === 'rating' && !els.importCustomOptions.value) els.importCustomOptions.value = '0-10';
  if (state.importBuffer || (state.importTab === 'paste' && els.pasteInput.value.trim())) runImportPreview();
});

els.confirmImportBtn.addEventListener('click', async () => {
  els.confirmImportBtn.disabled = true;
  try {
    const res = await sendImportRequest(false);
    if (!res) return;
    els.importDialog.close();
    await loadDatasets();
    if (res.dataset?.id) {
      await openDataset(res.dataset.id);
    }
    announce(`Imported ${res.inserted} record(s) into "${res.dataset?.name || 'dataset'}".`);
  } catch (err) {
    if (err.status === 401) {
      showLogin();
      return;
    }
    showError(els.importError, err.message);
    els.confirmImportBtn.disabled = false;
  }
});

function closeDialogSafely(dlg) {
  try {
    if (dlg.open) dlg.close();
  } catch {}
  dlg.removeAttribute('open');
}

function closeTopbarMenus() {
  els.importMenuPopover.hidden = true;
  els.openImportBtn.setAttribute('aria-expanded', 'false');
  els.exportMenuPopover.hidden = true;
  els.exportMenuBtn.setAttribute('aria-expanded', 'false');
}

els.openImportBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = els.importMenuPopover.hidden;
  closeTopbarMenus();
  els.notifPopover.hidden = true;
  els.importMenuPopover.hidden = !willOpen;
  els.openImportBtn.setAttribute('aria-expanded', String(willOpen));
});

els.exportMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = els.exportMenuPopover.hidden;
  closeTopbarMenus();
  els.notifPopover.hidden = true;
  els.exportMenuPopover.hidden = !willOpen;
  els.exportMenuBtn.setAttribute('aria-expanded', String(willOpen));
});

document.querySelectorAll('[data-import-open]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.importOpen;
    closeTopbarMenus();
    openImportModal();
    setImportTab(tab);
  });
});

els.exportMenuPopover.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => closeTopbarMenus());
});

els.galleryImportBtn.addEventListener('click', () => openImportModal('new'));
els.toolbarImportBtn.addEventListener('click', () => openImportModal());
els.closeImportBtn.addEventListener('click', () => closeDialogSafely(els.importDialog));
els.cancelImportBtn.addEventListener('click', () => closeDialogSafely(els.importDialog));
els.closeAssignBtn.addEventListener('click', () => closeDialogSafely(els.assignDialog));

for (const dlg of [els.importDialog, els.bboxDialog, els.assignDialog, els.modelUploadDialog]) {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialogSafely(dlg); });
}

// =======================================================
// NOTIFICATIONS, ATTACH PHOTOS, TASK ASSIGNMENT MODAL & BULK ACTIONS
// =======================================================
els.notifBellBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  closeTopbarMenus();
  const willOpen = els.notifPopover.hidden;
  els.notifPopover.hidden = !willOpen;
  els.notifBellBtn.setAttribute('aria-expanded', String(willOpen));
  if (willOpen) {
    await loadNotifications();
    renderNotificationsList();
  }
});

document.addEventListener('click', (e) => {
  if (!els.notifPopover.hidden && !e.target.closest('.notif-wrap')) {
    els.notifPopover.hidden = true;
    els.notifBellBtn.setAttribute('aria-expanded', 'false');
  }
  if (!e.target.closest('.menu-wrap')) {
    closeTopbarMenus();
  }
});

els.markAllReadBtn.addEventListener('click', async () => {
  await api('/api/notifications/read', { method: 'POST', body: '{}' }).catch(() => {});
  await loadNotifications();
  renderNotificationsList();
});

els.attachPhotosBtn.addEventListener('click', () => {
  if (typeof state.activeDatasetId !== 'number') return;
  els.attachPhotosInput.value = '';
  els.attachPhotosInput.click();
});

els.attachPhotosInput.addEventListener('change', async () => {
  const files = [...(els.attachPhotosInput.files || [])].filter(
    (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/i.test(f.name)
  );
  if (!files.length || typeof state.activeDatasetId !== 'number') return;
  els.attachPhotosBtn.disabled = true;
  announce(`Uploading & matching ${files.length} photo(s)...`);
  try {
    const encoded = [];
    for (const file of files) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      encoded.push({ filename: file.name, contentBase64: btoa(bin) });
    }
    const res = await api(`/api/datasets/${state.activeDatasetId}/attach-photos`, {
      method: 'POST',
      body: JSON.stringify({ images: encoded }),
    });
    if (res.addedAsNewItems > 0) {
      announce(`Added ${res.addedAsNewItems} photo(s) as new visual record(s).`);
    } else {
      const unmatchedNote = res.unmatchedFiles?.length ? ` (${res.unmatchedFiles.length} unmatched)` : '';
      announce(`Attached ${res.attachedPhotos} photo(s) across ${res.matchedItems} matching record(s)${unmatchedNote}.`);
    }
    await loadItems();
  } catch (err) {
    announce(err.message);
  } finally {
    els.attachPhotosBtn.disabled = false;
  }
});

function setAssignTab(tab) {
  const isRange = tab === 'range';
  els.assignTabRange.classList.toggle('active', isRange);
  els.assignTabSplit.classList.toggle('active', !isRange);
  els.assignRangePane.hidden = !isRange;
  els.assignSplitPane.hidden = isRange;
  showError(els.assignError, '');
}

els.assignTabRange.addEventListener('click', () => setAssignTab('range'));
els.assignTabSplit.addEventListener('click', () => setAssignTab('split'));

async function openAssignModal() {
  if (typeof state.activeDatasetId !== 'number') return;
  showError(els.assignError, '');
  setAssignTab('range');
  try {
    const data = await api(`/api/datasets/${state.activeDatasetId}/assignments`);
    const s = data.summary || {};
    const eligible = data.eligible || [];
    els.assignDialogMeta.textContent = `${data.dataset?.name || 'Dataset'} · ${s.total || 0} total rows`;

    els.assignWorkloadGrid.replaceChildren();
    const tiles = [
      { label: 'Total', val: String(s.total || 0) },
      { label: 'Pending', val: String(s.pendingCount || 0) },
      { label: 'AI / Imported', val: String(s.externalAiCount || 0) },
      { label: 'Unassigned', val: String(s.unassignedCount || 0) },
      ...(s.byAssignee || []).map((a) => ({ label: `@${a.username}`, val: String(a.count) })),
    ];
    for (const t of tiles) {
      const box = document.createElement('div');
      box.className = 'assign-stat-box';
      const l = document.createElement('span');
      l.className = 'assign-stat-label';
      l.textContent = t.label;
      const v = document.createElement('strong');
      v.className = 'assign-stat-val';
      v.textContent = t.val;
      box.append(l, v);
      els.assignWorkloadGrid.appendChild(box);
    }

    els.assignRangeStart.value = '1';
    els.assignRangeEnd.value = String(Math.min(300, Math.max(1, s.total || 1)));

    els.assignRangeMember.replaceChildren();
    const unOpt = document.createElement('option');
    unOpt.value = '';
    unOpt.textContent = 'Unassign (clear)';
    els.assignRangeMember.appendChild(unOpt);
    for (const u of eligible) {
      const opt = document.createElement('option');
      opt.value = u.username;
      opt.textContent = `${u.displayName} (@${u.username})`;
      els.assignRangeMember.appendChild(opt);
    }
    if (eligible.length) els.assignRangeMember.value = eligible[0].username;

    els.assignSplitMembers.replaceChildren();
    for (const u of eligible) {
      const lbl = document.createElement('label');
      lbl.className = 'check-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = u.username;
      cb.checked = true;
      const sp = document.createElement('span');
      sp.textContent = `${u.displayName} (@${u.username})`;
      lbl.append(cb, sp);
      els.assignSplitMembers.appendChild(lbl);
    }

    els.assignDialog.showModal();
  } catch (err) {
    announce(err.message);
  }
}

// Old row-level assign modal replaced by flexible text-based Team Board

els.assignRangeSubmitBtn.addEventListener('click', async () => {
  if (typeof state.activeDatasetId !== 'number') return;
  showError(els.assignError, '');
  els.assignRangeSubmitBtn.disabled = true;
  try {
    const res = await api('/api/assign', {
      method: 'POST',
      body: JSON.stringify({
        datasetId: state.activeDatasetId,
        rangeStart: Number(els.assignRangeStart.value),
        rangeEnd: Number(els.assignRangeEnd.value),
        assigneeUsername: els.assignRangeMember.value,
        scope: els.assignRangeScope.value,
      }),
    });
    closeDialogSafely(els.assignDialog);
    announce(
      res.assignedCount
        ? (res.assignee ? `Assigned ${res.assignedCount} record(s) to @${res.assignee}.` : `Unassigned ${res.assignedCount} record(s).`)
        : 'No records matched that range and filter.'
    );
    await loadItems();
  } catch (err) {
    showError(els.assignError, err.message);
  } finally {
    els.assignRangeSubmitBtn.disabled = false;
  }
});

els.assignSplitSubmitBtn.addEventListener('click', async () => {
  if (typeof state.activeDatasetId !== 'number') return;
  showError(els.assignError, '');
  const assignees = [...els.assignSplitMembers.querySelectorAll('input:checked')].map((cb) => cb.value);
  if (!assignees.length) {
    showError(els.assignError, 'Select at least one team member.');
    return;
  }
  els.assignSplitSubmitBtn.disabled = true;
  try {
    const res = await api('/api/assign', {
      method: 'POST',
      body: JSON.stringify({
        datasetId: state.activeDatasetId,
        autoSplit: true,
        assignees,
        scope: els.assignSplitScope.value,
      }),
    });
    closeDialogSafely(els.assignDialog);
    const parts = Object.entries(res.breakdown || {}).map(([u, c]) => `${u}: ${c}`).join(', ');
    announce(res.assignedCount ? `Split ${res.assignedCount} record(s) (${parts}).` : 'No matching records to split.');
    await loadItems();
  } catch (err) {
    showError(els.assignError, err.message);
  } finally {
    els.assignSplitSubmitBtn.disabled = false;
  }
});

els.qaFilterSelect.addEventListener('change', () => {
  state.filters.qaStatus = els.qaFilterSelect.value;
  state.page = 1;
  syncFilterControls();
  loadItems();
});

els.selectAllCheckbox.addEventListener('change', () => {
  if (els.selectAllCheckbox.checked) {
    for (const it of state.items) state.selectedIds.add(it.id);
  } else {
    for (const it of state.items) state.selectedIds.delete(it.id);
  }
  renderRecordsList();
});

els.bulkClearBtn.addEventListener('click', () => {
  state.selectedIds.clear();
  els.selectAllCheckbox.checked = false;
  renderRecordsList();
});

els.bulkApproveBtn.addEventListener('click', async () => {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  els.bulkApproveBtn.disabled = true;
  try {
    const res = await api('/api/bulk', {
      method: 'POST',
      body: JSON.stringify({ action: 'approve_suggestions', itemIds: ids }),
    });
    state.selectedIds.clear();
    announce(`Approved ${res.affected} record(s).`);
    await loadItems();
  } catch (err) {
    announce(err.message);
  } finally {
    els.bulkApproveBtn.disabled = false;
  }
});

els.bulkResetBtn.addEventListener('click', async () => {
  const ids = [...state.selectedIds];
  if (!ids.length) return;
  if (!window.confirm(`Reset ${ids.length} selected record(s) back to Pending?`)) return;
  els.bulkResetBtn.disabled = true;
  try {
    const res = await api('/api/bulk', {
      method: 'POST',
      body: JSON.stringify({ action: 'reset_pending', itemIds: ids }),
    });
    state.selectedIds.clear();
    announce(`Reset ${res.affected} record(s) to Pending.`);
    await loadItems();
  } catch (err) {
    announce(err.message);
  } finally {
    els.bulkResetBtn.disabled = false;
  }
});

// =======================================================
// AUTH, REGISTER, INVITE ACCEPTANCE & GLOBAL NAVIGATION
// =======================================================
function setAuthTab(tab) {
  const isSignIn = tab === 'signin';
  els.authTabSignIn.classList.toggle('active', isSignIn);
  els.authTabRegister.classList.toggle('active', !isSignIn);
  els.signInPane.hidden = !isSignIn;
  els.registerPane.hidden = isSignIn;
  showError(els.loginError, '');
  showError(els.registerError, '');
}

els.authTabSignIn.addEventListener('click', () => setAuthTab('signin'));
els.authTabRegister.addEventListener('click', () => setAuthTab('register'));

function showWorkspace(user) {
  state.user = user;
  state.inviteToken = null;
  if (window.location.search.includes('invite=')) {
    window.history.replaceState({}, '', '/');
  }
  applyUserCapabilitiesUI();
  els.mainNav.hidden = false;
  els.userControls.hidden = false;
  els.loginView.hidden = true;
  els.workspaceView.hidden = false;
  state.activeDatasetId = null;
  loadNotifications();
  switchView('data');
}

function showLogin() {
  closeDialogSafely(els.importDialog);
  closeDialogSafely(els.bboxDialog);
  closeDialogSafely(els.assignDialog);
  closeDialogSafely(els.modelUploadDialog);
  closeDialogSafely(els.releaseDialog);
  closeTopbarMenus();
  state.user = null;
  els.mainNav.hidden = true;
  els.userControls.hidden = true;
  els.notifPopover.hidden = true;
  els.workspaceView.hidden = true;
  els.loginView.hidden = false;
  els.standardAuthBox.hidden = Boolean(state.inviteToken);
  els.inviteAcceptBox.hidden = !state.inviteToken;
  if (!state.inviteToken) els.loginHeading.focus();
}

els.brandLink.addEventListener('click', (e) => {
  e.preventDefault();
  if (state.user) {
    state.activeDatasetId = null;
    switchView('data');
  }
});

document.querySelectorAll('.nav-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    if (tab.dataset.view === 'data') {
      state.activeDatasetId = null;
    }
    switchView(tab.dataset.view);
  });
});

els.backToDatasetsBtn.addEventListener('click', showDatasetsGallery);

els.overviewRefreshBtn.addEventListener('click', loadOverview);
els.ovDatasetsChipBtn.addEventListener('click', () => {
  state.activeDatasetId = null;
  switchView('data');
});

document.querySelectorAll('[data-kpi-status]').forEach((chip) => {
  chip.addEventListener('click', () => {
    openDataset('all', { status: chip.dataset.kpiStatus });
  });
});

els.ovReviewChipBtn.addEventListener('click', () => {
  openDataset('all', { status: 'all', qaStatus: 'in_review' });
});

els.ovDisagreeChipBtn.addEventListener('click', () => {
  openDataset('all', { status: 'all', qaStatus: 'disagreement' });
});

els.addMemberForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.settingsError, '');
  const email = els.newMemberEmail.value.trim();
  const displayName = els.newMemberName.value.trim();
  if (!email) return;
  try {
    const res = await api('/api/users', {
      method: 'POST',
      body: JSON.stringify({ email, displayName, role: els.newMemberRole.value }),
    });
    els.newMemberEmail.value = '';
    els.newMemberName.value = '';
    await loadSettings();
    if (res.inviteLink) {
      els.inviteLinkInput.value = `${window.location.origin}${res.inviteLink}`;
      els.inviteResultBox.hidden = false;
    }
    els.settingsToast.textContent = `Invite created for ${email}. Share the link below so they can set their password.`;
  } catch (err) {
    showError(els.settingsError, err.message);
  }
});

els.copyInviteLinkBtn.addEventListener('click', () => {
  const url = els.inviteLinkInput.value;
  if (!url) return;
  navigator.clipboard?.writeText(url).catch(() => {});
  els.inviteLinkInput.select();
  els.settingsToast.textContent = 'Invite link copied to clipboard.';
});

els.transferOwnerBtn.addEventListener('click', async () => {
  const targetId = Number(els.transferTargetSelect.value);
  if (!targetId) return;
  const targetUser = state.users.find((u) => u.id === targetId);
  if (!window.confirm(`Transfer Owner role to @${targetUser?.username}? You will become Co-Admin.`)) return;
  showError(els.settingsError, '');
  try {
    await api('/api/users/transfer-ownership', {
      method: 'POST',
      body: JSON.stringify({ targetUserId: targetId }),
    });
    await loadSettings();
    els.settingsToast.textContent = `Ownership transferred to @${targetUser?.username}.`;
  } catch (err) {
    showError(els.settingsError, err.message);
  }
});

els.wsSettingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.settingsError, '');
  try {
    const res = await api('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        projectTitle: els.wsTitleInput.value.trim(),
        lockMinutes: Number(els.wsLockInput.value) || 15,
        guidelines: els.wsGuidelinesInput.value.trim(),
      }),
    });
    state.config = res.settings;
    els.projectTitle.textContent = res.settings.projectTitle;
    els.guidelinesPanel.textContent = res.settings.guidelines;
    document.title = res.settings.projectTitle;
    els.settingsToast.textContent = 'Workspace settings saved.';
  } catch (err) {
    showError(els.settingsError, err.message);
  }
});

els.togglePasswordBtn.addEventListener('click', () => {
  const visible = els.passwordInput.type === 'text';
  els.passwordInput.type = visible ? 'password' : 'text';
  els.togglePasswordBtn.setAttribute('aria-pressed', String(!visible));
  els.togglePasswordBtn.textContent = visible ? 'Show' : 'Hide';
});

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.loginError, '');
  const email = els.emailInput.value.trim();
  const password = els.passwordInput.value;
  if (!email) {
    showError(els.loginError, 'Enter your email address.');
    els.emailInput.focus();
    return;
  }
  els.loginSubmitBtn.disabled = true;
  try {
    const res = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    els.passwordInput.value = '';
    showWorkspace(res.user);
  } catch (err) {
    showError(els.loginError, err.message);
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
});

els.registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.registerError, '');
  const displayName = els.regNameInput.value.trim();
  const email = els.regEmailInput.value.trim();
  const password = els.regPasswordInput.value;
  if (!email || password.length < 6) {
    showError(els.registerError, 'Enter a valid email and a password of at least 6 characters.');
    return;
  }
  els.registerSubmitBtn.disabled = true;
  try {
    const res = await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({ displayName, email, password }),
    });
    els.regPasswordInput.value = '';
    showWorkspace(res.user);
  } catch (err) {
    showError(els.registerError, err.message);
  } finally {
    els.registerSubmitBtn.disabled = false;
  }
});

els.inviteAcceptForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.inviteError, '');
  const password = els.invitePasswordInput.value;
  if (password.length < 6) {
    showError(els.inviteError, 'Choose a password of at least 6 characters.');
    return;
  }
  els.inviteSubmitBtn.disabled = true;
  try {
    const res = await api('/api/accept-invite', {
      method: 'POST',
      body: JSON.stringify({
        token: state.inviteToken,
        displayName: els.inviteNameInput.value.trim(),
        password,
      }),
    });
    els.invitePasswordInput.value = '';
    showWorkspace(res.user);
  } catch (err) {
    showError(els.inviteError, err.message);
  } finally {
    els.inviteSubmitBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST', body: '{}' }).catch(() => {});
  showLogin();
});

els.refreshBtn.addEventListener('click', () => { loadItems(); announce('Refreshed.'); });

els.galleryGuidelinesBtn.addEventListener('click', () => {
  const open = !els.guidelinesPanel.hidden;
  els.guidelinesPanel.hidden = open;
  els.galleryGuidelinesBtn.setAttribute('aria-expanded', String(!open));
});

document.querySelectorAll('#datasetDetailView .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.filters.status = btn.dataset.status;
    state.page = 1;
    if (state.filters.status === 'pending') { state.filters.reviewer = ''; state.filters.label = ''; }
    syncFilterControls();
    loadItems();
  });
});

els.reviewerFilterSelect.addEventListener('change', () => {
  state.filters.reviewer = els.reviewerFilterSelect.value;
  state.page = 1;
  if (state.filters.reviewer && state.filters.status === 'pending') state.filters.status = 'labeled';
  syncFilterControls();
  loadItems();
});

let searchTimer = null;
els.searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.q = els.searchInput.value.trim();
    state.page = 1;
    loadItems();
  }, 180);
});

els.clearFiltersBtn.addEventListener('click', () => {
  state.filters = { status: 'all', reviewer: '', label: '', q: '', qaStatus: '', assignedTo: '' };
  state.page = 1;
  state.expandedId = null;
  syncFilterControls();
  loadItems();
});

els.prevPageBtn.addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    state.expandedId = null;
    loadItems();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

els.nextPageBtn.addEventListener('click', () => {
  if (state.page < (state.pagination?.totalPages || 1)) {
    state.page += 1;
    state.expandedId = null;
    loadItems();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});

// =======================================================
// V5: TEXT-BASED TEAM BOARD, RELEASES, API KEYS, MCP & AUDIT LOG
// =======================================================
async function loadBoard() {
  els.boardToast.textContent = '';
  try {
    const data = await api('/api/board/tasks');
    state.board.data = data;
    renderBoard(data);
  } catch (err) {
    if (err.status === 401) showLogin();
    else els.boardToast.textContent = err.message;
  }
}

function renderBoard(data) {
  if (!data) return;
  const admin = isAdminUser();
  const me = state.user?.username || '';
  const dsList = data.datasets || [];

  els.boardLanes.replaceChildren();

  // Show current user's card first so they can write their daily plan immediately
  const bq = (els.boardSearchInput?.value || '').trim().toLowerCase();
  const lanes = [...(data.lanes || [])]
    .filter((lane) => {
      if (!bq) return true;
      return (
        (lane.user.displayName || '').toLowerCase().includes(bq) ||
        (lane.user.username || '').toLowerCase().includes(bq) ||
        lane.tasks.some(
          (t) =>
            (t.text || '').toLowerCase().includes(bq) ||
            (t.datasetName || '').toLowerCase().includes(bq)
        )
      );
    })
    .sort((a, b) => {
      if (a.user.username === me) return -1;
      if (b.user.username === me) return 1;
      return 0;
    });

  for (const lane of lanes) {
    const isMe = lane.user.username === me;
    const canEdit = admin || isMe;

    const card = document.createElement('article');
    card.className = 'board-member-card';

    const head = document.createElement('div');
    head.className = `board-member-head${isMe ? ' is-me' : ''}`;
    const nameWrap = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'board-member-name';
    nameEl.textContent = `${lane.user.displayName}${isMe ? ' (You)' : ''}`;
    const roleEl = document.createElement('div');
    roleEl.className = 'board-member-role';
    roleEl.textContent = `@${lane.user.username} · ${ROLE_LABELS[lane.user.role] || lane.user.role}`;
    nameWrap.append(nameEl, roleEl);

    const openCnt = lane.tasks.filter((t) => !t.isDone).length;
    const doneCnt = lane.tasks.length - openCnt;
    const cntEl = document.createElement('span');
    cntEl.className = 'board-lane-counts';
    cntEl.textContent = `${openCnt} active · ${doneCnt} done`;
    head.append(nameWrap, cntEl);

    const ul = document.createElement('ul');
    ul.className = 'board-task-list';

    if (!lane.tasks.length) {
      const emp = document.createElement('li');
      emp.className = 'hint';
      emp.textContent = 'No tasks written yet.';
      ul.appendChild(emp);
    } else {
      for (const t of lane.tasks) {
        const li = document.createElement('li');
        li.className = `board-task-item${t.isDone ? ' is-done' : ''}`;

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(t.isDone);
        cb.disabled = !canEdit;
        cb.setAttribute('aria-label', `Mark "${t.text}" done`);
        cb.addEventListener('change', async () => {
          try {
            await api(`/api/board/tasks/${t.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ isDone: cb.checked }),
            });
            await loadBoard();
          } catch (err) {
            els.boardToast.textContent = err.message;
          }
        });

        const body = document.createElement('div');
        body.className = 'board-task-body';
        const txt = document.createElement('div');
        txt.className = 'board-task-text';
        txt.textContent = t.text;
        body.appendChild(txt);

        if (t.datasetName || (t.createdBy && t.createdBy !== lane.user.username)) {
          const meta = document.createElement('div');
          meta.className = 'board-task-meta';
          if (t.datasetName && t.datasetId) {
            const dsBtn = document.createElement('button');
            dsBtn.type = 'button';
            dsBtn.className = 'board-task-ds';
            dsBtn.textContent = t.datasetName;
            dsBtn.addEventListener('click', () => {
              switchView('data');
              openDataset(t.datasetId);
            });
            meta.appendChild(dsBtn);
          }
          if (t.createdBy && t.createdBy !== lane.user.username) {
            const by = document.createElement('span');
            by.className = 'hint';
            by.textContent = `by @${t.createdBy}`;
            meta.appendChild(by);
          }
          body.appendChild(meta);
        }

        li.append(cb, body);

        if (canEdit) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'board-task-del';
          del.title = 'Remove task';
          del.textContent = '×';
          del.addEventListener('click', async () => {
            try {
              await api(`/api/board/tasks/${t.id}`, { method: 'DELETE' });
              await loadBoard();
            } catch (err) {
              els.boardToast.textContent = err.message;
            }
          });
          li.appendChild(del);
        }

        ul.appendChild(li);
      }
    }

    card.append(head, ul);

    if (canEdit) {
      const form = document.createElement('form');
      form.className = 'board-add-form';

      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 220;
      input.placeholder = isMe ? 'Write your plan for today...' : `Add task for @${lane.user.username}...`;
      input.required = true;

      const row = document.createElement('div');
      row.className = 'board-add-row';

      const dsSel = document.createElement('select');
      dsSel.className = 'custom-select';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = 'General (no dataset)';
      dsSel.appendChild(noneOpt);
      for (const ds of dsList) {
        const opt = document.createElement('option');
        opt.value = String(ds.id);
        opt.textContent = ds.name;
        dsSel.appendChild(opt);
      }

      const addBtn = document.createElement('button');
      addBtn.type = 'submit';
      addBtn.className = 'btn-primary btn-sm';
      addBtn.textContent = 'Add';

      row.append(dsSel, addBtn);
      form.append(input, row);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        addBtn.disabled = true;
        try {
          await api('/api/board/tasks', {
            method: 'POST',
            body: JSON.stringify({
              assigneeUsername: lane.user.username,
              text,
              datasetId: dsSel.value ? Number(dsSel.value) : null,
            }),
          });
          await loadBoard();
        } catch (err) {
          els.boardToast.textContent = err.message;
        } finally {
          addBtn.disabled = false;
        }
      });

      card.appendChild(form);
    }

    els.boardLanes.appendChild(card);
  }
}

els.boardRefreshBtn.addEventListener('click', () => loadBoard());
els.boardSearchInput.addEventListener('input', () => {
  if (state.board.data) renderBoard(state.board.data);
});
els.gallerySearchInput.addEventListener('input', () => renderDatasetsGrid());
els.settingsMemberSearch.addEventListener('input', () => {
  renderSettingsPage({ settings: state.config, users: state.users, datasets: state.datasets, currentUser: state.user });
});

// --- DATASET RELEASES MODAL & SETTINGS LIST ---
function computeNextReleaseVersions(latestVersion) {
  if (!latestVersion) return { minor: 'v1.0', major: 'v1.0' };
  const m = /^v(\d+)\.(\d+)/.exec(String(latestVersion));
  if (!m) return { minor: 'v1.1', major: 'v2.0' };
  const maj = Number(m[1]);
  const min = Number(m[2]);
  return { minor: `v${maj}.${min + 1}`, major: `v${maj + 1}.0` };
}

function openReleaseModal(dataset) {
  if (!dataset || !isAdminUser()) return;
  state.releaseTargetDataset = dataset;
  showError(els.releaseError, '');
  const next = computeNextReleaseVersions(dataset.latestRelease);
  els.releaseDialogMeta.textContent = `${dataset.name} · Current: ${dataset.latestRelease || 'None'}`;
  els.releaseMinorBumpBtn.textContent = `Minor (${next.minor})`;
  els.releaseMinorBumpBtn.dataset.ver = next.minor;
  els.releaseMajorBumpBtn.textContent = `Major (${next.major})`;
  els.releaseMajorBumpBtn.dataset.ver = next.major;
  els.releaseVersionInput.value = next.minor;
  els.releaseNotesInput.value = '';
  els.releaseDialog.showModal();
}

els.openReleaseBtn.addEventListener('click', () => {
  if (state.activeDataset) openReleaseModal(state.activeDataset);
});
els.closeReleaseBtn.addEventListener('click', () => closeDialogSafely(els.releaseDialog));
els.cancelReleaseBtn.addEventListener('click', () => closeDialogSafely(els.releaseDialog));
els.releaseMinorBumpBtn.addEventListener('click', () => {
  els.releaseVersionInput.value = els.releaseMinorBumpBtn.dataset.ver || 'v1.0';
});
els.releaseMajorBumpBtn.addEventListener('click', () => {
  els.releaseVersionInput.value = els.releaseMajorBumpBtn.dataset.ver || 'v2.0';
});

els.releaseForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.releaseError, '');
  const ds = state.releaseTargetDataset;
  if (!ds) return;
  els.confirmReleaseBtn.disabled = true;
  try {
    const res = await api(`/api/datasets/${ds.id}/releases`, {
      method: 'POST',
      body: JSON.stringify({
        version: els.releaseVersionInput.value.trim(),
        notes: els.releaseNotesInput.value.trim(),
      }),
    });
    closeDialogSafely(els.releaseDialog);
    if (state.activeDataset && state.activeDataset.id === ds.id) {
      state.activeDataset.latestRelease = res.release.version;
      els.activeReleasePill.textContent = res.release.version;
      els.activeReleasePill.hidden = false;
      announce(`Published ${ds.name} ${res.release.version}.`);
    }
    if (state.activeView === 'settings') await loadSettings();
    if (state.activeView === 'overview') await loadOverview();
  } catch (err) {
    showError(els.releaseError, err.message);
  } finally {
    els.confirmReleaseBtn.disabled = false;
  }
});

function renderSettingsReleases() {
  els.settingsReleasesList.replaceChildren();
  const list = state.releases || [];
  if (!list.length) {
    const emp = document.createElement('div');
    emp.className = 'hint';
    emp.textContent = 'No dataset releases published yet.';
    els.settingsReleasesList.appendChild(emp);
    return;
  }
  for (const r of list) {
    const row = document.createElement('div');
    row.className = 'release-row';

    const main = document.createElement('div');
    main.className = 'release-row-main';
    const head = document.createElement('div');
    head.className = 'release-row-head';
    const chip = document.createElement('span');
    chip.className = 'release-chip';
    chip.textContent = r.version;
    const name = document.createElement('strong');
    name.textContent = r.datasetName;
    head.append(chip, name);

    const meta = document.createElement('div');
    meta.className = 'release-row-meta';
    const dt = new Date(r.createdAt).toLocaleString();
    meta.textContent = `${r.labeledItems}/${r.totalItems} labeled · by @${r.createdBy} · ${dt}${r.notes ? ` · ${r.notes}` : ''}`;
    main.append(head, meta);

    const acts = document.createElement('div');
    acts.className = 'release-row-actions';
    const csvA = document.createElement('a');
    csvA.href = `/api/releases/${r.id}/export?format=csv`;
    csvA.className = 'btn-outline btn-sm';
    csvA.textContent = 'CSV';
    const jsonlA = document.createElement('a');
    jsonlA.href = `/api/releases/${r.id}/export?format=jsonl`;
    jsonlA.className = 'btn-outline btn-sm';
    jsonlA.textContent = 'JSONL';
    acts.append(csvA, jsonlA);

    row.append(main, acts);
    els.settingsReleasesList.appendChild(row);
  }
}

// --- SETTINGS LEFT-RAIL NAVIGATION ---
function setSettingsTab(tab) {
  state.settingsTab = tab || 'team';
  document.querySelectorAll('.settings-rail-btn').forEach((btn) => {
    const active = btn.dataset.settingsTab === state.settingsTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.settings-pane').forEach((pane) => {
    pane.hidden = pane.id !== `settingsPane-${state.settingsTab}`;
  });
}

document.querySelectorAll('.settings-rail-btn').forEach((btn) => {
  btn.addEventListener('click', () => setSettingsTab(btn.dataset.settingsTab));
});

// --- API KEYS & MCP SERVER CONFIG ---
function renderApiKeysAndMcp(latestRawKey = '') {
  els.apiKeysList.replaceChildren();
  const keys = state.apiKeys || [];
  if (!keys.length) {
    const emp = document.createElement('div');
    emp.className = 'hint';
    emp.textContent = 'No active API keys yet.';
    els.apiKeysList.appendChild(emp);
  } else {
    for (const k of keys) {
      const row = document.createElement('div');
      row.className = 'api-key-row';
      const main = document.createElement('div');
      main.className = 'api-key-main';
      const title = document.createElement('strong');
      title.textContent = `${k.name} `;
      const code = document.createElement('code');
      code.textContent = k.keyPrefix;
      title.appendChild(code);
      const meta = document.createElement('div');
      meta.className = 'api-key-meta';
      const lastUsed = k.lastUsedAt ? `Last used ${new Date(k.lastUsedAt).toLocaleString()}` : 'Never used';
      meta.textContent = `@${k.username} · ${lastUsed}`;
      main.append(title, meta);

      const revBtn = document.createElement('button');
      revBtn.type = 'button';
      revBtn.className = 'btn-danger btn-sm';
      revBtn.textContent = 'Revoke';
      revBtn.addEventListener('click', async () => {
        if (!window.confirm(`Revoke API key "${k.name}"?`)) return;
        await api(`/api/api-keys/${k.id}`, { method: 'DELETE' });
        await loadSettings();
        els.settingsToast.textContent = `Revoked API key "${k.name}".`;
      });

      row.append(main, revBtn);
      els.apiKeysList.appendChild(row);
    }
  }

  const origin = window.location.origin;
  const mcpSnippet = {
    mcpServers: {
      dataview: {
        command: 'node',
        args: ['mcp/dataview-mcp.mjs'],
        env: {
          DATAVIEW_URL: origin,
          DATAVIEW_API_KEY: latestRawKey || '<PASTE_YOUR_DV_LIVE_KEY>',
        },
      },
    },
  };
  els.mcpConfigCode.textContent = JSON.stringify(mcpSnippet, null, 2);
}

els.createApiKeyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.settingsError, '');
  const name = els.newApiKeyName.value.trim();
  if (!name) return;
  try {
    const res = await api('/api/api-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    els.newApiKeyName.value = '';
    els.newApiKeyValue.value = res.key;
    els.newApiKeyBox.hidden = false;
    const keyData = await api('/api/api-keys');
    state.apiKeys = keyData.keys || [];
    renderApiKeysAndMcp(res.key);
    els.settingsToast.textContent = `Created API key "${name}".`;
  } catch (err) {
    showError(els.settingsError, err.message);
  }
});

els.copyApiKeyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.newApiKeyValue.value);
    els.copyApiKeyBtn.textContent = 'Copied';
    setTimeout(() => { els.copyApiKeyBtn.textContent = 'Copy Key'; }, 1500);
  } catch {}
});

els.copyMcpConfigBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.mcpConfigCode.textContent);
    els.copyMcpConfigBtn.textContent = 'Copied';
    setTimeout(() => { els.copyMcpConfigBtn.textContent = 'Copy JSON'; }, 1500);
  } catch {}
});

// --- AUDIT LOG ---
async function loadAuditLogs() {
  try {
    const data = await api('/api/audit-logs?limit=120');
    state.auditLogs = data.logs || [];
    renderAuditLogs();
  } catch {}
}

function renderAuditLogs() {
  els.auditLogList.replaceChildren();
  const logs = state.auditLogs || [];
  if (!logs.length) {
    const emp = document.createElement('div');
    emp.className = 'hint';
    emp.textContent = 'No audit events recorded yet.';
    els.auditLogList.appendChild(emp);
    return;
  }
  const tbl = document.createElement('table');
  tbl.className = 'audit-table';
  tbl.innerHTML = '<thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>';
  const tbody = document.createElement('tbody');
  for (const log of logs) {
    const tr = document.createElement('tr');
    const tdTime = document.createElement('td');
    tdTime.className = 'id-code';
    tdTime.textContent = new Date(log.created_at).toLocaleString();
    const tdActor = document.createElement('td');
    tdActor.textContent = `@${log.actor || log.actor_username || 'system'}`;
    const tdAct = document.createElement('td');
    const tag = document.createElement('span');
    tag.className = 'audit-action-tag';
    tag.textContent = log.action;
    tdAct.appendChild(tag);
    const tdTarget = document.createElement('td');
    tdTarget.textContent = log.target || '—';
    const tdDet = document.createElement('td');
    tdDet.className = 'hint';
    tdDet.textContent = log.details || '—';
    tr.append(tdTime, tdActor, tdAct, tdTarget, tdDet);
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  els.auditLogList.appendChild(tbl);
}

els.refreshAuditBtn.addEventListener('click', () => loadAuditLogs());

// Populate release dropdown inside Model Upload dialog when dataset changes
async function populateModelUploadReleases(datasetId) {
  els.modelUploadRelease.replaceChildren();
  const baseOpt = document.createElement('option');
  baseOpt.value = '';
  baseOpt.textContent = 'Unversioned / latest';
  els.modelUploadRelease.appendChild(baseOpt);
  if (!datasetId) return;
  try {
    const data = await api(`/api/releases?datasetId=${encodeURIComponent(datasetId)}`);
    for (const r of data.releases || []) {
      const opt = document.createElement('option');
      opt.value = String(r.id);
      opt.textContent = `${r.version} (${r.labeledItems}/${r.totalItems} labeled)`;
      els.modelUploadRelease.appendChild(opt);
    }
  } catch {}
}

els.modelUploadDataset.addEventListener('change', () => {
  populateModelUploadReleases(els.modelUploadDataset.value);
});

// =======================================================
// MODEL BENCHMARKS EVENTS
// =======================================================
els.modelDatasetFilter.addEventListener('change', () => {
  state.models.filterDatasetId = els.modelDatasetFilter.value;
  renderModelBenchmarks();
});

els.openModelUploadBtn.addEventListener('click', () => {
  showError(els.modelUploadError, '');
  els.modelRunName.value = '';
  els.modelRunNotes.value = '';
  els.modelFileInput.value = '';
  els.modelPasteInput.value = '';
  els.modelUploadDataset.replaceChildren();
  const dsList = state.globalStats?.datasets || state.datasets || [];
  for (const ds of dsList) {
    const opt = document.createElement('option');
    opt.value = String(ds.id);
    opt.textContent = `${ds.name} (${ds.labeled} labeled)`;
    els.modelUploadDataset.appendChild(opt);
  }
  if (state.models.filterDatasetId) els.modelUploadDataset.value = state.models.filterDatasetId;
  populateModelUploadReleases(els.modelUploadDataset.value);
  els.modelUploadDialog.showModal();
});

els.closeModelUploadBtn.addEventListener('click', () => closeDialogSafely(els.modelUploadDialog));
els.cancelModelUploadBtn.addEventListener('click', () => closeDialogSafely(els.modelUploadDialog));

els.modelUploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(els.modelUploadError, '');
  const datasetId = Number(els.modelUploadDataset.value);
  const name = els.modelRunName.value.trim();
  const notes = els.modelRunNotes.value.trim();
  if (!datasetId || !name) {
    showError(els.modelUploadError, 'Select a dataset and enter a model run name.');
    return;
  }
  const payload = {
    datasetId,
    releaseId: els.modelUploadRelease.value ? Number(els.modelUploadRelease.value) : null,
    name,
    notes,
  };
  const file = els.modelFileInput.files?.[0];
  if (file) {
    payload.filename = file.name;
    const buf = await file.arrayBuffer();
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      payload.contentBase64 = btoa(bin);
    } else {
      payload.contentText = new TextDecoder('utf-8').decode(buf);
    }
  } else {
    const txt = els.modelPasteInput.value.trim();
    if (!txt) {
      showError(els.modelUploadError, 'Choose a predictions file or paste CSV / JSON predictions.');
      return;
    }
    payload.filename = txt.startsWith('[') || txt.startsWith('{') ? 'predictions.json' : 'predictions.csv';
    payload.contentText = txt;
  }

  els.confirmModelUploadBtn.disabled = true;
  try {
    await api('/api/models', { method: 'POST', body: JSON.stringify(payload) });
    closeDialogSafely(els.modelUploadDialog);
    await loadOverview();
  } catch (err) {
    showError(els.modelUploadError, err.message);
  } finally {
    els.confirmModelUploadBtn.disabled = false;
  }
});

async function boot() {
  state.config = await api('/api/config');
  els.projectTitle.textContent = state.config.projectTitle || 'Dataview';
  document.title = state.config.projectTitle || 'Dataview';
  els.guidelinesPanel.textContent = state.config.guidelines;

  const urlParams = new URLSearchParams(window.location.search);
  const inviteParam = urlParams.get('invite');
  if (inviteParam) {
    try {
      const inv = await api(`/api/invite?token=${encodeURIComponent(inviteParam)}`);
      if (inv.valid) {
        state.inviteToken = inviteParam;
        els.inviteSubtitle.textContent = `Invited as ${inv.email} (${ROLE_LABELS[inv.role] || inv.role}). Set your personal password below.`;
        els.inviteNameInput.value = inv.displayName || '';
        showLogin();
        return;
      }
    } catch {
      state.inviteToken = null;
    }
  }

  const me = await api('/api/me');
  if (me.authenticated && me.user) {
    showWorkspace(me.user);
  } else {
    showLogin();
    if (state.config && state.config.hasUsers === false) {
      setAuthTab('register');
    }
  }
}

boot();
