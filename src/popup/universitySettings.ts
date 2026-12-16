/**
 * Settings > General > Your University: the university (grading scale and quick links), the
 * scale itself (editable, since some universities let instructors set the percentages) and
 * Blackboard addresses that are not built in. The walkthrough has the same university picker.
 */
import type { StudentProfile } from '../types';
import { getUniversity, normalizeGradeScale, scaleTargetPresets, universityPresetGroups, GradeRow } from '../core/universities';
import { loadCachedRemoteUniversityCatalog, refreshRemoteUniversityCatalog } from '../core/remoteCatalog';
import { formatScaleSummary, recommendScaleForUniversityQuery, searchUniversities, type UniversitySuggestion } from '../core/universitySearch';
import { parseGradeScaleText } from '../core/gradeScaleParser';
import { profileUniversity, profileGradeScale, profileLowestPass } from '../core/studentProfile';
import { isGenericPlaceholderName } from '../scan/blackboardApi';
import { getProfile, saveProfile, PROFILE_KEY } from '../utils/storage/profile';
import { getStoredSemesters, saveStoredSemesters } from '../utils/storage/semestersStorage';
import { recordLocalTombstone } from '../utils/storage/tombstones';
import { getExtraSites, saveExtraSites, normalizeBlackboardOrigin, isBuiltInBlackboardHost, originPattern } from '../utils/extension/blackboardSites';
import { getSavedUiLanguage } from '../core/i18n';
import { SESSION_STATUS_KEY } from '../utils/extension/sessionStatus';
import { esc } from '../utils/ui/uiCommon';

export interface UniversitySettingsHooks {
  /** The profile changed here or from a sync: re-render marks, and push to the cloud when it changed here */
  onProfileChanged: (profile: StudentProfile | null, fromHere: boolean, previousUniversityId: string) => void;
  toast: (message: string) => void;
}

let cached: StudentProfile | null = null;

export function getCachedProfile(): StudentProfile | null {
  return cached;
}

const LMS_OPTIONS: Array<{ value: NonNullable<StudentProfile['lmsType']>; label: string }> = [
  { value: 'auto', label: 'Auto-detect from Portal (Recommended)' },
  { value: 'blackboard', label: 'Blackboard Learn / Ultra' },
  { value: 'canvas', label: 'Canvas LMS' },
  { value: 'moodle', label: 'Moodle' },
  { value: 'brightspace', label: 'D2L Brightspace' },
  { value: 'custom', label: 'Custom University Portal (Portal Learner)' }
];

function fillLmsSelect(select: HTMLSelectElement | null, profile: StudentProfile | null) {
  if (!select) return;
  if (!select.options.length) {
    select.innerHTML = LMS_OPTIONS.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  }
  select.value = profile?.lmsType || 'auto';
}

function fillUniversitySelect(select: HTMLSelectElement | null, profile: StudentProfile | null, rebuild = false) {
  if (!select) return;
  if (!select.options.length || rebuild) {
    select.innerHTML = universityPresetGroups()
      .map(g => `<optgroup label="${esc(g.label)}">${g.items.map(u => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.shortName)})</option>`).join('')}</optgroup>`)
      .join('');
  }
  select.value = profileUniversity(profile).id;
}

function renderScaleEditor(profile: StudentProfile | null) {
  const box = document.getElementById('grade-scale-editor');
  if (!box) return;
  const scale = profileGradeScale(profile);
  box.innerHTML = scale.map((g, i) => `
    <div class="grade-scale-row" data-index="${i}">
      <input type="text" class="form-input grade-scale-letter" value="${esc(g.letter)}" maxlength="6" aria-label="Letter">
      <input type="number" class="form-input grade-scale-min" value="${g.min}" min="0" max="100" step="0.5" aria-label="Lowest percentage for ${esc(g.letter)}" ${g.min === 0 ? 'disabled' : ''}>
      <span class="grade-scale-unit">%+</span>
      <input type="number" class="form-input grade-scale-points" value="${g.points}" min="0" max="100" step="any" aria-label="Grade points for ${esc(g.letter)}">
      <span class="grade-scale-unit">pts</span>
      <button type="button" class="grade-scale-remove" aria-label="Remove ${esc(g.letter)}" ${g.min === 0 ? 'disabled' : ''}>✕</button>
    </div>`).join('');
  const uni = profileUniversity(profile);
  const isPg = profile?.studyLevel === 'postgraduate';
  const lowestPass = profileLowestPass(profile);
  const isAr = getSavedUiLanguage() === 'ar';
  const isDetected = Boolean(profile?.gradeScale && profile.gradeScaleSource === 'detected');
  const summaryText = document.getElementById('grade-scale-summary-text');
  if (summaryText) {
    const top = scale[0];
    summaryText.textContent = isDetected
      ? (isAr ? `سلم مكتشف تلقائياً من المنصة (${scale.length} تقديرات، ${top?.letter || 'A'} من ${top?.min ?? 90}%)` : `Auto-detected LMS scale (${scale.length} grades, ${top?.letter || 'A'} from ${top?.min ?? 90}%)`)
      : profile?.gradeScale
        ? (isAr ? `سلم مخصص (${scale.length} تقديرات، ${top?.letter || 'A'} من ${top?.min ?? 90}%)` : `Custom scale (${scale.length} grades, ${top?.letter || 'A'} from ${top?.min ?? 90}%)`)
        : (isAr ? `سلم ${uni.name}${isPg ? ' (دراسات عليا)' : ''} (${top?.letter || 'A'} من ${top?.min ?? 90}%)` : `${uni.name}${isPg ? ' (Postgraduate)' : ''} scale (${top?.letter || 'A'} from ${top?.min ?? 90}%)`);
  }
  const note = document.getElementById('grade-scale-note');
  if (note) {
    note.textContent = isDetected
      ? (isAr ? 'تم جلبه تلقائياً من نظام درجات المنصة. عدّل أي سطر أو الصق سلمك للتخصيص.' : 'Auto-detected from your LMS grading scheme. Edit any row or paste a scale to customize.')
      : profile?.gradeScale
        ? (isAr ? 'سلمك المخصص. اضغط "استخدام سلم الجامعة" للعودة إلى السلم الرسمي.' : 'Your own scale. Use University Scale goes back to the published one.')
        : uni.cutoffsFromSyllabus
          ? (isAr ? `الحد الأدنى للنجاح: ${lowestPass}. يمكنك التعديل بما يوافق خطة المساق.` : `${uni.shortName === 'Other' ? 'This is a standard 4.0 scale.' : `${uni.shortName} grade bands:`} Lowest pass: ${lowestPass}. Edit to match your syllabus.`)
          : (isAr ? `السلم الرسمي لـ ${uni.name}${isPg ? ' (دراسات عليا)' : ''}. الحد الأدنى للنجاح: ${lowestPass}.` : `${uni.name}${isPg ? ' Postgraduate' : ''}'s published scale. Lowest pass: ${lowestPass}.`);
  }
}

function readScaleEditor(): GradeRow[] | null {
  const rows = Array.from(document.querySelectorAll<HTMLDivElement>('#grade-scale-editor .grade-scale-row')).map(row => ({
    letter: (row.querySelector<HTMLInputElement>('.grade-scale-letter')?.value || '').trim(),
    min: Number(row.querySelector<HTMLInputElement>('.grade-scale-min')?.value),
    points: Number(row.querySelector<HTMLInputElement>('.grade-scale-points')?.value)
  }));
  return normalizeGradeScale(rows);
}

async function renderSites() {
  const list = document.getElementById('blackboard-sites-list');
  if (!list) return;
  const sites = await getExtraSites();
  if (!sites.length) {
    list.innerHTML = '';
    return;
  }
  const rows = await Promise.all(sites.map(async origin => {
    let allowed = false;
    try { allowed = await chrome.permissions.contains({ origins: [originPattern(origin)] }); } catch {}
    return `<div class="blackboard-site-row">
      <span class="blackboard-site-host">${esc(origin.replace(/^https:\/\//, ''))}</span>
      <span class="blackboard-site-state">${allowed ? 'Allowed' : 'Not allowed yet'}</span>
      ${allowed ? '' : `<button type="button" class="btn-secondary blackboard-site-allow" data-origin="${esc(origin)}">Allow</button>`}
      <button type="button" class="grade-scale-remove blackboard-site-remove" data-origin="${esc(origin)}" aria-label="Remove ${esc(origin)}">✕</button>
    </div>`;
  }));
  list.innerHTML = rows.join('');
}

async function addSite(input: string, hooks: UniversitySettingsHooks) {
  const origin = normalizeBlackboardOrigin(input);
  if (!origin) {
    hooks.toast('Enter your Blackboard address, for example lms.youruniversity.edu');
    return;
  }
  if (isBuiltInBlackboardHost(new URL(origin).hostname)) {
    hooks.toast('That address already works without adding it.');
    return;
  }
  // Runs straight from the click: the browser only asks for permission during a user action
  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins: [originPattern(origin)] });
  } catch {}
  await saveExtraSites([...(await getExtraSites()), origin]);
  try { await chrome.storage?.local?.remove?.(SESSION_STATUS_KEY); } catch {}
  await renderSites();
  hooks.toast(granted
    ? 'Added. Reload your portal tab and Courseboarder will scan it.'
    : 'Saved, but the browser did not allow it. Press Allow to try again.');
}

function refresh(rebuildCatalogSelects = false) {
  const badge = document.querySelector<HTMLElement>('.brand-badge');
  if (badge) {
    if (!cached?.universityId || cached.universityId === 'other') {
      badge.textContent = '';
      badge.hidden = true;
      badge.classList.add('hidden');
    } else {
      const uni = profileUniversity(cached);
      const label = (uni.shortName && uni.shortName !== 'Other') ? uni.shortName : '';
      badge.textContent = label;
      badge.hidden = !label;
      badge.classList.toggle('hidden', !label);
    }
  }
  fillLmsSelect(document.getElementById('setting-lms') as HTMLSelectElement | null, cached);
  fillLmsSelect(document.getElementById('wt-lms') as HTMLSelectElement | null, cached);
  fillUniversitySelect(document.getElementById('setting-university') as HTMLSelectElement | null, cached, rebuildCatalogSelects);
  fillUniversitySelect(document.getElementById('wt-university') as HTMLSelectElement | null, cached, rebuildCatalogSelects);
  const isPg = cached?.studyLevel === 'postgraduate';
  for (const id of ['setting-postgraduate', 'wt-postgraduate']) {
    const cb = document.getElementById(id) as HTMLInputElement | null;
    if (cb) cb.checked = isPg;
  }
  renderScaleEditor(cached);
  const note = document.getElementById('university-detect-note');
  const wtRec = document.getElementById('wt-scale-recommendation');
  const isAr = getSavedUiLanguage() === 'ar';
  if (wtRec) {
    const uni = profileUniversity(cached);
    wtRec.innerHTML = isAr
      ? `السلم الموصى به: <strong>${esc(formatScaleSummary(uni.id))}</strong>`
      : `Recommended scale: <strong>${esc(formatScaleSummary(uni.id))}</strong>`;
  }
  if (note) {
    note.textContent = cached?.source === 'detected'
      ? (isAr ? 'تم التعرف من عنوان بلاك بورد الخاص بك. يمكنك تغييره إذا لزم.' : 'Found from your Blackboard address. Change it if it is wrong.')
      : cached ? '' : (isAr ? 'لم تُحدد بعد. اختر جامعتك أو افحص أي صفحة بلاك بورد.' : 'Not set yet. Pick yours, or scan any Blackboard page and it is filled in.');
  }
  renderStudentIdentity(cached);
  renderAcademicBaseline(cached);
  if (profileUniversity(cached).id === 'other') {
    getExtraSites().then(sites => {
      const details = document.getElementById('details-custom-blackboard') as HTMLDetailsElement | null;
      if (details && sites.length === 0) details.open = true;
    }).catch(() => {});
  }
}

async function renderArchivedSemestersManager() {
  const container = document.getElementById('archived-semesters-list');
  if (!container) return;
  const list = await getStoredSemesters();
  const isAr = getSavedUiLanguage() === 'ar';
  if (!list.length) {
    container.innerHTML = `<span style="font-size: 11px; color: var(--text-muted);">${isAr ? 'لا توجد فصول مؤرشفة بعد. يمكنك الأرشفة في نهاية الفصل من تبويب الدرجات.' : 'No semesters archived yet. Archive at the end of a semester from the Courses tab.'}</span>`;
    return;
  }
  container.innerHTML = list.map(s => {
    const termGpa = s.termGpa !== undefined ? s.termGpa.toFixed(2) : '-';
    return `<div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; background: var(--surface-hover); border: 1px solid var(--surface-border); font-size: 11px;">
      <div style="min-width: 0; flex: 1;">
        <span style="font-weight: 600; color: var(--text-main);">${esc(s.name)}</span>
        <span style="color: var(--text-muted); margin-inline-start: 6px;">${s.gradedCredits} ${isAr ? 'ساعة' : 'cr'} · ${isAr ? 'المعدل الفصلي' : 'Term GPA'} ${termGpa}</span>
      </div>
      <button type="button" class="btn-xs-manage-links btn-delete-archived-semester" data-sem-id="${esc(s.id)}" style="font-size: 10px; padding: 2px 6px; min-height: 22px; color: var(--text-muted);" title="${isAr ? 'حذف السجل المؤرشف' : 'Delete archived record'}">${isAr ? 'حذف' : 'Delete'}</button>
    </div>`;
  }).join('');
}

function renderAcademicBaseline(profile: StudentProfile | null) {
  const priorCreditsEl = document.getElementById('setting-prior-credits') as HTMLInputElement | null;
  const priorGpaEl = document.getElementById('setting-prior-gpa') as HTMLInputElement | null;
  const targetCreditsEl = document.getElementById('setting-target-credits') as HTMLInputElement | null;
  const targetTermGpaEl = document.getElementById('setting-target-term-gpa') as HTMLInputElement | null;

  const presets = scaleTargetPresets(profileGradeScale(profile));
  if (priorCreditsEl && document.activeElement !== priorCreditsEl) {
    priorCreditsEl.value = profile?.priorCredits !== undefined ? String(profile.priorCredits) : '';
  }
  if (priorGpaEl) {
    priorGpaEl.max = String(presets.topPoints);
    if (document.activeElement !== priorGpaEl) {
      priorGpaEl.value = profile?.priorGpa !== undefined ? String(profile.priorGpa) : '';
    }
  }
  if (targetCreditsEl && document.activeElement !== targetCreditsEl) {
    targetCreditsEl.value = profile?.targetCredits !== undefined ? String(profile.targetCredits) : '';
  }
  if (targetTermGpaEl) {
    targetTermGpaEl.min = String(presets.minFloor);
    targetTermGpaEl.max = String(presets.topPoints);
    targetTermGpaEl.step = String(presets.step);
    if (document.activeElement !== targetTermGpaEl) {
      targetTermGpaEl.value = profile?.targetTermGpa !== undefined ? String(profile.targetTermGpa) : '';
    }
  }

  renderArchivedSemestersManager();
}

export function renderStudentIdentity(profile: StudentProfile | null): void {
  const group = document.getElementById('group-student-identity');
  const nameEl = document.getElementById('setting-student-name');
  const idEl = document.getElementById('setting-student-id');
  if (profile && (profile.studentName || profile.studentId)) {
    if (group) group.style.display = 'block';
    if (nameEl) nameEl.textContent = profile.studentName || 'Student';
    if (idEl) idEl.textContent = profile.studentId ? `ID: ${profile.studentId}` : '';
  } else {
    if (group) group.style.display = 'none';
  }

  const card = document.getElementById('student-profile-card');
  const cName = document.getElementById('student-profile-name');
  const cId = document.getElementById('student-profile-id');
  const cUni = document.getElementById('student-profile-uni');
  const cAvatar = document.getElementById('student-profile-avatar');
  if (card && profile && (profile.studentName || profile.studentId)) {
    card.style.display = 'flex';
    const name = profile.studentName || 'Student';
    if (cName) cName.textContent = name;
    if (cId) cId.textContent = profile.studentId ? `ID: ${profile.studentId}` : '';
    if (cUni) {
      const uni = profileUniversity(profile);
      const sub = [uni.shortName !== 'Other' ? uni.name : 'University', profile.major].filter(Boolean).join(' • ');
      cUni.textContent = sub;
    }
    if (cAvatar) cAvatar.textContent = name.charAt(0).toUpperCase();
  } else if (card) {
    card.style.display = 'none';
  }
}

async function update(hooks: UniversitySettingsHooks, next: Omit<StudentProfile, 'updatedAt'>) {
  const before = profileUniversity(cached).id;
  const merged: Omit<StudentProfile, 'updatedAt'> = {
    studyLevel: cached?.studyLevel,
    studentId: cached?.studentId,
    studentEmail: cached?.studentEmail,
    college: cached?.college,
    major: cached?.major,
    priorCredits: cached?.priorCredits,
    priorGpa: cached?.priorGpa,
    targetCredits: cached?.targetCredits,
    targetTermGpa: cached?.targetTermGpa,
    targetCgpa: cached?.targetCgpa,
    targetGpaMode: cached?.targetGpaMode,
    currentSemesterName: cached?.currentSemesterName,
    ...next
  };
  cached = await saveProfile(merged);
  if (before !== profileUniversity(cached).id) {
    try { await chrome.storage?.local?.remove?.(SESSION_STATUS_KEY); } catch {}
  }
  refresh();
  hooks.onProfileChanged(cached, true, before);
}

export async function initUniversitySettings(hooks: UniversitySettingsHooks): Promise<void> {
  await loadCachedRemoteUniversityCatalog().catch(() => {});
  cached = await getProfile();
  refresh(true);
  renderSites().catch(() => {});
  refreshRemoteUniversityCatalog().then(async changed => {
    if (changed) {
      cached = await getProfile();
      refresh(true);
      hooks.onProfileChanged(cached, false, profileUniversity(cached).id);
    }
  }).catch(() => {});

  const toggleBtn = document.getElementById('btn-toggle-grade-scale');
  const collapsible = document.getElementById('grade-scale-collapsible');
  toggleBtn?.addEventListener('click', () => {
    if (!collapsible) return;
    const isHidden = collapsible.style.display === 'none';
    collapsible.style.display = isHidden ? 'block' : 'none';
    toggleBtn.textContent = isHidden ? 'Hide Scale' : 'Edit Scale';
  });

  for (const id of ['setting-lms', 'wt-lms']) {
    document.getElementById(id)?.addEventListener('change', e => {
      const val = (e.target as HTMLSelectElement).value as NonNullable<StudentProfile['lmsType']>;
      update(hooks, {
        universityId: profileUniversity(cached).id,
        lmsType: val || 'auto',
        gradeScale: cached?.gradeScale,
        source: cached?.source || 'picked'
      }).catch(() => {});
    });
  }

  for (const id of ['setting-university', 'wt-university']) {
    document.getElementById(id)?.addEventListener('change', e => {
      // A new university starts from its own scale
      const universityId = getUniversity((e.target as HTMLSelectElement).value).id;
      update(hooks, { universityId, lmsType: cached?.lmsType, gradeScale: undefined, gradeScaleSource: undefined, source: 'picked' }).catch(() => {});
    });
  }

  initOnboardingUniversityAutocomplete(hooks);

  for (const id of ['setting-postgraduate', 'wt-postgraduate']) {
    document.getElementById(id)?.addEventListener('change', e => {
      const checked = (e.target as HTMLInputElement).checked;
      update(hooks, {
        universityId: profileUniversity(cached).id,
        studyLevel: checked ? 'postgraduate' : 'undergraduate',
        gradeScale: undefined,
        gradeScaleSource: undefined,
        source: cached?.source || 'picked'
      }).catch(() => {});
    });
  }

  const editor = document.getElementById('grade-scale-editor');
  editor?.addEventListener('change', () => {
    const scale = readScaleEditor();
    if (!scale) return;
    update(hooks, { universityId: profileUniversity(cached).id, gradeScale: scale, gradeScaleSource: 'custom', source: cached?.source || 'picked' }).catch(() => {});
  });
  editor?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest('.grade-scale-remove') as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    btn.closest('.grade-scale-row')?.remove();
    editor.dispatchEvent(new Event('change'));
  });
  document.getElementById('btn-grade-row-add')?.addEventListener('click', () => {
    const scale = profileGradeScale(cached);
    const lowest = scale.filter(g => g.min > 0).pop();
    const row: GradeRow = {
      letter: 'D-',
      min: Math.max(1, (lowest?.min ?? 60) - 3),
      points: Math.max(0, Math.round(((lowest?.points ?? 1) - 0.3) * 10) / 10)
    };
    update(hooks, { universityId: profileUniversity(cached).id, gradeScale: [...scale, row], gradeScaleSource: 'custom', source: cached?.source || 'picked' }).catch(() => {});
  });
  const pasteBox = document.getElementById('grade-scale-paste-box');
  const pasteInput = document.getElementById('grade-scale-paste-input') as HTMLTextAreaElement | null;
  document.getElementById('btn-grade-scale-paste')?.addEventListener('click', () => {
    if (!pasteBox) return;
    pasteBox.style.display = pasteBox.style.display === 'none' ? 'block' : 'none';
    if (pasteBox.style.display === 'block') pasteInput?.focus();
  });
  document.getElementById('btn-grade-scale-paste-cancel')?.addEventListener('click', () => {
    if (pasteBox) pasteBox.style.display = 'none';
  });
  document.getElementById('btn-grade-scale-paste-apply')?.addEventListener('click', () => {
    const parsed = parseGradeScaleText(pasteInput?.value || '');
    if (!parsed) {
      hooks.toast('Could not parse scale. Include at least 3 rows like "A 90-100 4.0" or "B+ 85 3.5".');
      return;
    }
    if (pasteBox) pasteBox.style.display = 'none';
    if (pasteInput) pasteInput.value = '';
    update(hooks, { universityId: profileUniversity(cached).id, gradeScale: parsed, gradeScaleSource: 'custom', source: cached?.source || 'picked' }).catch(() => {});
    hooks.toast(`Applied custom scale (${parsed.length} grade bands).`);
  });
  document.getElementById('btn-grade-scale-reset')?.addEventListener('click', () => {
    update(hooks, { universityId: profileUniversity(cached).id, gradeScale: undefined, gradeScaleSource: undefined, source: cached?.source || 'picked' }).catch(() => {});
  });

  document.getElementById('btn-edit-student-name')?.addEventListener('click', () => {
    const currentName = cached?.studentName || '';
    const input = window.prompt('Enter your full name:', currentName);
    if (input === null) return;
    const trimmed = input.trim();
    if (!trimmed || isGenericPlaceholderName(trimmed)) {
      update(hooks, {
        universityId: profileUniversity(cached).id,
        gradeScale: cached?.gradeScale,
        source: cached?.source || 'picked',
        studentId: cached?.studentId,
        studentEmail: cached?.studentEmail,
        college: cached?.college,
        major: cached?.major
      }).catch(() => {});
      return;
    }
    update(hooks, {
      universityId: profileUniversity(cached).id,
      gradeScale: cached?.gradeScale,
      source: cached?.source || 'picked',
      studentName: trimmed,
      studentId: cached?.studentId,
      studentEmail: cached?.studentEmail,
      college: cached?.college,
      major: cached?.major
    }).catch(() => {});
  });

  const urlInput = document.getElementById('setting-blackboard-url') as HTMLInputElement | null;
  document.getElementById('btn-add-blackboard-site')?.addEventListener('click', () => {
    addSite(urlInput?.value || '', hooks).then(() => { if (urlInput) urlInput.value = ''; }).catch(() => {});
  });
  document.getElementById('blackboard-sites-list')?.addEventListener('click', async e => {
    const target = e.target as HTMLElement;
    const origin = (target.closest('[data-origin]') as HTMLElement | null)?.dataset.origin;
    if (!origin) return;
    if (target.closest('.blackboard-site-allow')) {
      try { await chrome.permissions.request({ origins: [originPattern(origin)] }); } catch {}
    } else if (target.closest('.blackboard-site-remove')) {
      await saveExtraSites((await getExtraSites()).filter(o => o !== origin));
      try { await chrome.permissions.remove({ origins: [originPattern(origin)] }); } catch {}
    }
    renderSites().catch(() => {});
  });

  document.getElementById('btn-save-academic-baseline')?.addEventListener('click', () => {
    const priorCreditsEl = document.getElementById('setting-prior-credits') as HTMLInputElement | null;
    const priorGpaEl = document.getElementById('setting-prior-gpa') as HTMLInputElement | null;
    const targetCreditsEl = document.getElementById('setting-target-credits') as HTMLInputElement | null;
    const targetTermGpaEl = document.getElementById('setting-target-term-gpa') as HTMLInputElement | null;

    const priorCreditsVal = priorCreditsEl?.value.trim() ? parseFloat(priorCreditsEl.value) : undefined;
    const priorGpaVal = priorGpaEl?.value.trim() ? parseFloat(priorGpaEl.value) : undefined;
    const targetCreditsVal = targetCreditsEl?.value.trim() ? parseInt(targetCreditsEl.value, 10) : undefined;
    const targetTermGpaVal = targetTermGpaEl?.value.trim() ? parseFloat(targetTermGpaEl.value) : undefined;

    update(hooks, {
      universityId: profileUniversity(cached).id,
      gradeScale: cached?.gradeScale,
      source: cached?.source || 'picked',
      studentName: cached?.studentName,
      studentId: cached?.studentId,
      studentEmail: cached?.studentEmail,
      college: cached?.college,
      major: cached?.major,
      priorCredits: typeof priorCreditsVal === 'number' && !isNaN(priorCreditsVal) ? priorCreditsVal : undefined,
      priorGpa: typeof priorGpaVal === 'number' && !isNaN(priorGpaVal) ? priorGpaVal : undefined,
      targetCredits: typeof targetCreditsVal === 'number' && !isNaN(targetCreditsVal) ? targetCreditsVal : undefined,
      targetTermGpa: typeof targetTermGpaVal === 'number' && !isNaN(targetTermGpaVal) ? targetTermGpaVal : undefined
    }).then(() => {
      hooks.toast('Academic baseline saved.');
    }).catch(() => {});
  });

  document.getElementById('archived-semesters-list')?.addEventListener('click', async e => {
    const btn = (e.target as HTMLElement).closest('.btn-delete-archived-semester') as HTMLElement | null;
    if (!btn || !btn.dataset.semId) return;
    const semId = btn.dataset.semId;
    if (!confirm('Are you sure you want to delete this archived semester record?')) return;
    await recordLocalTombstone(`sem_${semId}`);
    const current = await getStoredSemesters();
    const next = current.filter(s => s.id !== semId);
    await saveStoredSemesters(next);
    await renderArchivedSemestersManager();
    hooks.toast('Archived semester removed.');
    hooks.onProfileChanged(cached, true, profileUniversity(cached).id);
  });

  // A scan or a sync can change the profile while the popup is open
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'local' || !changes[PROFILE_KEY]) return;
    const before = profileUniversity(cached).id;
    getProfile().then(p => {
      if (JSON.stringify(p) === JSON.stringify(cached)) return;
      cached = p;
      refresh();
      hooks.onProfileChanged(cached, false, before);
    }).catch(() => {});
  });
}

function initOnboardingUniversityAutocomplete(hooks: UniversitySettingsHooks): void {
  const input = document.getElementById('wt-university-search') as HTMLInputElement | null;
  const listEl = document.getElementById('wt-university-suggestions');
  const recEl = document.getElementById('wt-scale-recommendation');
  if (!input || !listEl) return;

  const applySuggestion = (sug: UniversitySuggestion, typedLabel?: string) => {
    input.value = typedLabel || sug.name;
    listEl.hidden = true;
    listEl.innerHTML = '';
    const isAr = getSavedUiLanguage() === 'ar';
    if (recEl) {
      recEl.innerHTML = sug.matchKind === 'region_inferred'
        ? (isAr
          ? `السلم المقترح لـ <strong>${esc(typedLabel || sug.name)}</strong>: <strong>${esc(sug.scaleLabel)}</strong>`
          : `Suggested scale for <strong>${esc(typedLabel || sug.name)}</strong>: <strong>${esc(sug.scaleLabel)}</strong>`)
        : (isAr
          ? `السلم الموصى به لـ <strong>${esc(sug.shortName)}</strong>: <strong>${esc(sug.scaleLabel)}</strong>`
          : `Recommended scale for <strong>${esc(sug.shortName)}</strong>: <strong>${esc(sug.scaleLabel)}</strong>`);
    }
    update(hooks, {
      universityId: sug.presetId,
      lmsType: sug.lms || cached?.lmsType || 'auto',
      gradeScale: undefined,
      gradeScaleSource: undefined,
      source: 'picked',
    }).catch(() => {});
  };

  const renderSuggestions = (query: string) => {
    const matches = searchUniversities(query, 8);
    if (!matches.length) {
      const inferred = recommendScaleForUniversityQuery(query);
      listEl.innerHTML = `<button type="button" class="wt-uni-suggestion-btn" data-use-inferred="1">
        <span class="wt-uni-sug-title">Use "${esc(query.trim())}"</span>
        <span class="wt-uni-sug-meta">Suggested scale: ${esc(inferred.scaleLabel)}</span>
      </button>`;
      listEl.hidden = false;
      return;
    }
    listEl.innerHTML = matches.map((m, idx) => `
      <button type="button" class="wt-uni-suggestion-btn" role="option" data-sug-idx="${idx}">
        <span class="wt-uni-sug-title">${esc(m.name)} (${esc(m.shortName)})</span>
        <span class="wt-uni-sug-meta">${esc(m.region)}${m.lms ? ` · ${esc(m.lms.toUpperCase())}` : ''} · ${esc(m.scaleLabel)}</span>
      </button>
    `).join('');
    listEl.hidden = false;
  };

  input.addEventListener('focus', () => renderSuggestions(input.value));
  input.addEventListener('input', () => renderSuggestions(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      listEl.hidden = true;
      return;
    }
    if (e.key === 'Enter' && input.value.trim()) {
      e.preventDefault();
      applySuggestion(recommendScaleForUniversityQuery(input.value), input.value.trim());
    }
  });

  listEl.addEventListener('mousedown', (e) => {
    // Prevent input blur before click finishes
    e.preventDefault();
  });
  listEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.wt-uni-suggestion-btn');
    if (!btn) return;
    if (btn.dataset.useInferred === '1') {
      applySuggestion(recommendScaleForUniversityQuery(input.value), input.value.trim());
      return;
    }
    const idx = parseInt(btn.dataset.sugIdx || '0', 10);
    const matches = searchUniversities(input.value, 8);
    const chosen = matches[idx];
    if (chosen) applySuggestion(chosen);
  });

  document.addEventListener('click', (e) => {
    if (e.target !== input && !listEl.contains(e.target as Node)) {
      listEl.hidden = true;
    }
  });
}
