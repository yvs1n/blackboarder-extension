import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  UNIVERSITY_PRESETS, GLOBAL_SCALE_PRESETS, getUniversity, findUniversityByHost, normalizeGradeScale, describeGradeScale, swapUniversityQuickLinks, universityQuickLinks, scaleTargetPresets, universityPresetGroups
} from '../../src/core/universities';
import { applyRemoteCatalogEntries } from '../../src/core/remoteCatalog';
import { checkStoreUpdate } from '../../src/background/autoUpdate';
import { sanitizeProfile, newerProfile, profileUniversity, profileGradeScale, profileLowestPass } from '../../src/core/studentProfile';
import { formatScaleSummary, recommendScaleForUniversityQuery, searchUniversities } from '../../src/core/universitySearch';
import { redactFeedbackText } from '../../src/popup/modules/feedbackModal';
import { normalizeBlackboardOrigin, isBuiltInBlackboardHost, isLikelyBlackboardUrl, resolveBlackboardLaunchUrl, EXTRA_SITES_KEY } from '../../src/utils/extension/blackboardSites';
import { resolveBlackboardOrigin } from '../../src/background/httpScanner';
import { PROFILE_KEY } from '../../src/utils/storage/profile';
import { buildGpaSummary, gradeForPercent, gradeForLetter, UOS_GRADE_SCALE } from '../../src/utils/marks/gpa';
import { buildMarksSummary } from '../../src/utils/marks/marks';
import { gradesHtml } from '../../src/utils/marks/grades';

describe('university presets', () => {
  it('every scale runs from the top letter down to a 0% row, highest first', () => {
    for (const u of UNIVERSITY_PRESETS) {
      const mins = u.gradeScale.map(g => g.min);
      expect([...mins].sort((a, b) => b - a)).toEqual(mins);
      expect(mins[mins.length - 1]).toBe(0);
      expect(u.gradeScale[0].points).toBe(4);
    }
  });

  it('keeps the UOS scale identical to the one the GPA used before presets', () => {
    expect(getUniversity('uos').gradeScale).toEqual(UOS_GRADE_SCALE);
  });

  it('matches the published tables', () => {
    const zu = getUniversity('zu').gradeScale;
    expect(zu.find(g => g.letter === 'A-')).toEqual({ letter: 'A-', min: 87, points: 3.7 });
    expect(zu.find(g => g.letter === 'D+')).toEqual({ letter: 'D+', min: 64, points: 1.3 });
    expect(getUniversity('uaeu').gradeScale.find(g => g.letter === 'B+')).toEqual({ letter: 'B+', min: 85, points: 3.5 });
    expect(getUniversity('aus').gradeScale.some(g => g.letter === 'D+')).toBe(false);
    expect(getUniversity('aus').lowestPass).toBe('C-');
    // AURAK catalog 2023-2024: A from 95, B+ from 86, D from 60
    const aurak = getUniversity('aurak').gradeScale;
    expect(aurak.find(g => g.letter === 'A')?.min).toBe(95);
    expect(aurak.find(g => g.letter === 'B+')).toEqual({ letter: 'B+', min: 86, points: 3.3 });
    expect(aurak.find(g => g.letter === 'D')?.min).toBe(60);
    expect(findUniversityByHost('lms.aurak.ac.ae')?.id).toBe('aurak');

    const buid = getUniversity('buid');
    expect(buid.id).toBe('buid');
    expect(buid.shortName).toBe('BUiD');
    expect(buid.blackboardUrl).toBe('https://blackboard.buid.ac.ae/ultra/course');
    expect(buid.gradeScale.find(g => g.letter === 'A')?.min).toBe(70);
    expect(buid.gradeScale.find(g => g.letter === 'D')?.min).toBe(40);
    expect(findUniversityByHost('blackboard.buid.ac.ae')?.id).toBe('buid');
  });

  it('finds the university from its Blackboard address', () => {
    expect(findUniversityByHost('elearning.sharjah.ac.ae')?.id).toBe('uos');
    expect(findUniversityByHost('lms.uaeu.ac.ae')?.id).toBe('uaeu');
    expect(findUniversityByHost('ilearn.aus.edu')?.id).toBe('aus');
    // aus.edu must not match aud.edu, and a lookalike domain must not match
    expect(findUniversityByHost('blackboard.aud.edu')?.id).toBe('aud');
    expect(findUniversityByHost('notsharjah.ac.ae')).toBeNull();
    expect(findUniversityByHost('example.blackboard.com')).toBeNull();
  });

  it('falls back to the generic preset for an unknown id', () => {
    expect(getUniversity('nope').id).toBe('other');
  });
});

describe('grading scale editing', () => {
  it('cleans and sorts a scale and always ends at 0', () => {
    const s = normalizeGradeScale([
      { letter: 'B', min: 80, points: 3 },
      { letter: 'A', min: 90, points: 4 },
      { letter: '', min: 50, points: 1 },
      { letter: 'Z', min: 150, points: 9 }
    ]);
    expect(s).toEqual([
      { letter: 'A', min: 90, points: 4 },
      { letter: 'B', min: 80, points: 3 },
      { letter: 'F', min: 0, points: 0 }
    ]);
    expect(normalizeGradeScale('nope')).toBeNull();
    expect(normalizeGradeScale([])).toBeNull();
  });

  it('describes a scale for the GPA card', () => {
    expect(describeGradeScale(getUniversity('uos').gradeScale)).toBe('A 90+ · B+ 85+ · B 80+ · C+ 75+ · C 70+ · D+ 65+ · D 60+ · F below 60');
  });

  it('grades with the chosen scale', () => {
    const zu = getUniversity('zu').gradeScale;
    expect(gradeForPercent(88, zu)).toEqual({ letter: 'A-', points: 3.7 });
    expect(gradeForPercent(88)).toEqual({ letter: 'B+', points: 3.5 });
  });

  it('builds the GPA with the chosen scale and names it on the card', () => {
    const syllabi = [{ courseName: 'Physics', courseCodePattern: /physics/i, creditHours: 3, components: [] }];
    const task: any = { id: 't', title: 'Quiz 1', type: 'quiz', courseName: 'Physics', weight: 10, submissionStatus: 'graded', score: 88, maxScore: 100 };
    const zu = getUniversity('zu').gradeScale;
    const s = buildGpaSummary([task], syllabi, zu);
    expect(s.courses[0].letter).toBe('A-');
    expect(s.gpa).toBe(3.7);
    const marks = buildMarksSummary([task], syllabi);
    const html = gradesHtml(s, marks, () => '#000', { name: 'ZU', scale: zu, fromSyllabus: false });
    expect(html).toContain('ZU scale: A 90+ · A- 87+');
    expect(html).toContain('A- = 3.7 of 4.0 GPA points');
    expect(gradesHtml(s, marks, () => '#000', { name: 'AUD', scale: zu, fromSyllabus: true })).toContain('Instructors set the percentages');
  });
});

describe('student profile', () => {
  it('treats a student with no profile as UOS', () => {
    expect(profileUniversity(null).id).toBe('uos');
    expect(profileGradeScale(null)).toEqual(UOS_GRADE_SCALE);
  });

  it('uses the student own scale over the university one', () => {
    const p = sanitizeProfile({ universityId: 'zu', gradeScale: [{ letter: 'A', min: 95, points: 4 }], updatedAt: '2026-10-01T00:00:00Z' })!;
    expect(profileGradeScale(p)).toEqual([{ letter: 'A', min: 95, points: 4 }, { letter: 'F', min: 0, points: 0 }]);
  });

  it('drops unknown universities and bad data', () => {
    expect(sanitizeProfile({ universityId: 'hackers', updatedAt: '2026-10-01T00:00:00Z' })).toBeNull();
    expect(sanitizeProfile('x')).toBeNull();
    expect(sanitizeProfile({ universityId: 'aus', updatedAt: 'garbage' })?.updatedAt).toBe(new Date(0).toISOString());
  });

  it('keeps the newer of two copies', () => {
    const a = sanitizeProfile({ universityId: 'uos', updatedAt: '2026-10-01T00:00:00Z' });
    const b = sanitizeProfile({ universityId: 'zu', updatedAt: '2026-10-02T00:00:00Z' });
    expect(newerProfile(a, b)?.universityId).toBe('zu');
    expect(newerProfile(b, a)?.universityId).toBe('zu');
    expect(newerProfile(null, a)?.universityId).toBe('uos');
  });
});

describe('quick links when switching university', () => {
  const make = (p: any) => ({ ...p, createdAt: 'now' });
  it('removes untouched UOS links and keeps the student ones', () => {
    const links = [
      ...getUniversity('uos').quickLinks!.map(make),
      { id: 'mine', title: 'My link', url: 'https://example.com', category: 'other', createdAt: 'x' }
    ];
    links[0] = { ...links[0], title: 'Edited attendance' };
    const out = swapUniversityQuickLinks(links, 'uos', 'zu', make);
    expect(out.map(l => l.id)).toEqual(['ql-attendance', 'mine']);
  });

  it('adds the UOS links back when switching to UOS', () => {
    const out = swapUniversityQuickLinks([], 'zu', 'uos', make);
    expect(out).toHaveLength(5);
  });
});

describe('Blackboard addresses', () => {
  it('turns what a student types into an origin', () => {
    expect(normalizeBlackboardOrigin('lms.example.edu/ultra/course')).toBe('https://lms.example.edu');
    expect(normalizeBlackboardOrigin('https://LMS.Example.edu/')).toBe('https://lms.example.edu');
    expect(normalizeBlackboardOrigin('http://lms.example.edu')).toBeNull();
    expect(normalizeBlackboardOrigin('localhost')).toBeNull();
    expect(normalizeBlackboardOrigin('10.0.0.1')).toBeNull();
    expect(normalizeBlackboardOrigin('')).toBeNull();
  });

  it('knows which addresses already work', () => {
    expect(isBuiltInBlackboardHost('elearning.sharjah.ac.ae')).toBe(true);
    expect(isBuiltInBlackboardHost('blackboard.buid.ac.ae')).toBe(true);
    expect(isBuiltInBlackboardHost('zu.blackboard.com')).toBe(true);
    expect(isBuiltInBlackboardHost('learn.uaeu.ac.ae')).toBe(true);
    expect(isBuiltInBlackboardHost('ilearn.aus.edu')).toBe(true);
    expect(isBuiltInBlackboardHost('lms.example.edu')).toBe(false);
  });

  it('recognizes Blackboard portal URLs without matching blackboarder.pages.dev or Banner', () => {
    expect(isLikelyBlackboardUrl('https://blackboard.buid.ac.ae/ultra/course')).toBe(true);
    expect(isLikelyBlackboardUrl('https://lms.custom.edu/ultra/stream')).toBe(true);
    expect(isLikelyBlackboardUrl('https://blackboarder.pages.dev/companion/')).toBe(false);
    expect(isLikelyBlackboardUrl('https://banner.sharjah.ac.ae/StudentExamPage')).toBe(false);
  });

  it('never falls back to University of Sharjah when Other university is chosen without a custom URL', async () => {
    const store: Record<string, any> = {
      [PROFILE_KEY]: { universityId: 'other', source: 'picked', updatedAt: '2026-11-21T00:00:00Z' }
    };
    (globalThis as any).chrome = {
      runtime: { id: 'ext-test' },
      storage: {
        local: {
          get: async (keys: string[]) => {
            const out: Record<string, any> = {};
            for (const k of keys) out[k] = store[k];
            return out;
          }
        }
      }
    };

    expect(await resolveBlackboardOrigin()).toBe('');
    expect(await resolveBlackboardOrigin('https://bb.custom.edu/ultra/stream')).toBe('https://bb.custom.edu');
    expect(await resolveBlackboardLaunchUrl(store[PROFILE_KEY])).toBeNull();

    store[EXTRA_SITES_KEY] = ['https://bb.custom.edu'];
    expect(await resolveBlackboardOrigin()).toBe('https://bb.custom.edu');
    expect(await resolveBlackboardLaunchUrl(store[PROFILE_KEY])).toBe('https://bb.custom.edu/ultra/stream');
    expect(await resolveBlackboardLaunchUrl({ universityId: 'buid', updatedAt: '2026-11-21T00:00:00Z' })).toBe('https://blackboard.buid.ac.ae/ultra/course');

    delete (globalThis as any).chrome;
  });
});

describe('postgraduate grading scales and studyLevel sync', () => {
  it('switches university scale and pass mark for postgraduate studyLevel while keeping custom scale overrides', () => {
    const buidPg = sanitizeProfile({ universityId: 'buid', studyLevel: 'postgraduate', updatedAt: '2026-11-21T00:00:00Z' })!;
    expect(buidPg.studyLevel).toBe('postgraduate');
    expect(profileLowestPass(buidPg)).toBe('C');
    const buidPgScale = profileGradeScale(buidPg);
    expect(buidPgScale.map(g => g.letter)).toEqual(['A', 'B', 'C', 'F']);
    expect(buidPgScale.find(g => g.letter === 'C')?.min).toBe(50);

    const uosPg = sanitizeProfile({ universityId: 'uos', studyLevel: 'postgraduate', updatedAt: '2026-11-21T00:00:00Z' })!;
    expect(profileLowestPass(uosPg)).toBe('C+');
    expect(profileGradeScale(uosPg).map(g => g.letter)).toEqual(['A', 'B+', 'B', 'C+', 'F']);

    const otherPg = sanitizeProfile({ universityId: 'other', studyLevel: 'postgraduate', updatedAt: '2026-11-21T00:00:00Z' })!;
    expect(profileLowestPass(otherPg)).toBe('C');
    expect(profileGradeScale(otherPg).some(g => g.letter === 'D')).toBe(false);

    const customPg = sanitizeProfile({
      universityId: 'buid',
      studyLevel: 'postgraduate',
      gradeScale: [{ letter: 'A', min: 80, points: 4 }, { letter: 'F', min: 0, points: 0 }],
      updatedAt: '2026-11-21T00:00:00Z'
    })!;
    expect(profileGradeScale(customPg).find(g => g.letter === 'A')?.min).toBe(80);
    expect(newerProfile({ universityId: 'buid', studyLevel: 'postgraduate', updatedAt: '2026-11-20T00:00:00Z' }, { universityId: 'buid', updatedAt: '2026-11-21T00:00:00Z' })?.studyLevel).toBe('postgraduate');
  });
});

describe('universal grading scale archetypes and popular campus directory', () => {
  it('covers 15 global archetypes including Saudi 5.0, UK Honours, German/GUC, UOWD WAM, Australia 7.0, 4.3, Flat 4.0, and Percentage', () => {
    expect(GLOBAL_SCALE_PRESETS.length).toBe(15);
    for (const preset of GLOBAL_SCALE_PRESETS) {
      const mins = preset.gradeScale.map(g => g.min);
      expect([...mins].sort((a, b) => b - a)).toEqual(mins);
      expect(mins[mins.length - 1]).toBe(0);
    }
    const saudi = getUniversity('global-saudi-5');
    expect(saudi.gradeScale[0]).toEqual({ letter: 'A+', min: 95, points: 5 });
    expect(saudi.gradeScale.find(g => g.letter === 'F')).toEqual({ letter: 'F', min: 0, points: 1 });
    expect(gradeForPercent(96, saudi.gradeScale).points).toBe(5);

    const guc = getUniversity('global-german-eq');
    expect(gradeForPercent(94, guc.gradeScale).letter).toBe('A+');
    expect(gradeForPercent(52, guc.gradeScale).letter).toBe('C-');

    const au7 = getUniversity('global-australia-7');
    expect(gradeForPercent(85, au7.gradeScale)).toEqual({ letter: 'HD', points: 7 });

    const pct = getUniversity('global-percent-100');
    expect(scaleTargetPresets(pct.gradeScale).topPoints).toBe(100);
    expect(scaleTargetPresets(saudi.gradeScale).chips).toEqual([4.0, 4.3, 4.6, 5]);
  });

  it('resolves popular LMS universities by id and portalHint hostname and preserves gradeScaleSource + high GPA caps', () => {
    const uhGaf = getUniversity('uh-gaf');
    expect(uhGaf.id).toBe('uh-gaf');
    expect(uhGaf.lms).toBe('canvas');
    expect(uhGaf.gradeScale.find(g => g.letter === '1st')?.min).toBe(70);
    expect(findUniversityByHost('gaf.instructure.com')?.id).toBe('uh-gaf');
    expect(findUniversityByHost('lms.aub.edu.lb')?.id).toBe('aub');
    expect(findUniversityByHost('elearning.qu.edu.qa')?.id).toBe('qu');

    const groups = universityPresetGroups();
    expect(groups.length).toBe(4);

    const saudiProf = sanitizeProfile({
      universityId: 'ksu',
      priorGpa: 4.85,
      targetTermGpa: 4.9,
      targetCgpa: 4.8,
      gradeScale: [{ letter: 'A+', min: 95, points: 5 }, { letter: 'F', min: 0, points: 1 }],
      gradeScaleSource: 'custom',
      updatedAt: '2026-12-15T12:00:00Z'
    })!;
    expect(saudiProf.universityId).toBe('ksu');
    expect(saudiProf.priorGpa).toBe(4.85);
    expect(saudiProf.targetTermGpa).toBe(4.9);
    expect(saudiProf.gradeScaleSource).toBe('custom');
  });

  it('searches catalog universities, infers scales from typed names, and redacts sensitive feedback text', () => {
    const uosMatches = searchUniversities('sharjah');
    expect(uosMatches.some(m => m.id === 'uos' && m.presetId === 'uos')).toBe(true);

    const hertsMatches = searchUniversities('hertfordshire');
    expect(hertsMatches[0]?.id).toBe('uh-gaf');
    expect(hertsMatches[0]?.presetId).toBe('global-uk-honours');
    expect(hertsMatches[0]?.lms).toBe('canvas');

    const riyadhInferred = recommendScaleForUniversityQuery('King Faisal University Saudi');
    expect(riyadhInferred.presetId).toBe('global-saudi-5');
    expect(riyadhInferred.matchKind).toBe('region_inferred');
    expect(formatScaleSummary('global-saudi-5')).toContain('5');

    const torontoInferred = recommendScaleForUniversityQuery('Toronto Metropolitan University Canada');
    expect(torontoInferred.presetId).toBe('global-canada-4');

    const redacted = redactFeedbackText('Key CBD-ABC123456789 email test@university.edu ID U24104829 token sk-or-v1-secret123');
    expect(redacted).toBe('Key [SYNC-KEY] email [EMAIL] ID [STUDENT-ID] token [API-KEY]');
  });

  it('includes UOWD with WAM calculation, PS/TF grade aliases, UAE coverage, and live remote catalog merging', () => {
    const uowd = getUniversity('uowd');
    expect(uowd.name).toContain('Wollongong');
    expect(uowd.lms).toBe('moodle');
    expect(uowd.lowestPass).toBe('P');
    expect(findUniversityByHost('moodle.uowplatform.edu.au')?.id).toBe('uowd');
    expect(findUniversityByHost('my.uowdubai.ac.ae')?.id).toBe('uowd');
    expect(findUniversityByHost('sols.uow.edu.au')?.id).toBe('uowd');

    const uowdLinks = universityQuickLinks('uowd', '2026-12-16T00:00:00Z');
    expect(uowdLinks.some(l => l.url === 'https://my.uowdubai.ac.ae/')).toBe(true);
    expect(uowdLinks.some(l => l.url === 'https://sols.uow.edu.au/')).toBe(true);
    expect(uowdLinks.some(l => l.url === 'https://moodle.uowplatform.edu.au/')).toBe(true);
    expect(uowdLinks.some(l => l.url === 'https://www.uowdubai.ac.ae/')).toBe(true);

    // Weighted Average Mark (WAM) uses exact percentage weighted by credit hours
    const syllabi = [
      { courseName: 'CSIT115', courseCodePattern: /csit115/i, creditHours: 6, components: [] },
      { courseName: 'CSIT121', courseCodePattern: /csit121/i, creditHours: 6, components: [] }
    ];
    const tasks: any[] = [
      { id: 'u1', title: 'Exam', type: 'exam', courseName: 'CSIT115', weight: 100, submissionStatus: 'graded', score: 88, maxScore: 100 },
      { id: 'u2', title: 'Exam', type: 'exam', courseName: 'CSIT121', weight: 100, submissionStatus: 'graded', score: 76, maxScore: 100 }
    ];
    const wamSummary = buildGpaSummary(tasks, syllabi, uowd.gradeScale);
    expect(wamSummary.courses[0].letter).toBe('HD');
    expect(wamSummary.courses[1].letter).toBe('D');
    expect(wamSummary.gpa).toBe(82);

    expect(gradeForLetter('PS', uowd.gradeScale)?.points).toBe(50);
    expect(gradeForLetter('TF', uowd.gradeScale)?.points).toBe(0);

    // UAE institutions (Birmingham Dubai, Heriot-Watt, HCT, CUD, MBRU, etc.)
    expect(getUniversity('uob-dubai').lms).toBe('canvas');
    expect(getUniversity('hw-dubai').lms).toBe('canvas');
    expect(getUniversity('hct').lms).toBe('blackboard');
    expect(getUniversity('cud').lms).toBe('moodle');
    expect(getUniversity('mbru').lms).toBe('brightspace');

    // Remote external catalog adds new campuses seamlessly at runtime
    applyRemoteCatalogEntries({
      directory: [
        {
          id: 'test-remote-uni',
          name: 'Future Remote University UAE',
          shortName: 'FRU',
          lms: 'canvas',
          region: 'UAE',
          scaleId: 'global-us-4',
          portalHint: 'canvas.futureremote.ac.ae'
        }
      ]
    });
    expect(getUniversity('test-remote-uni').shortName).toBe('FRU');
    expect(findUniversityByHost('canvas.futureremote.ac.ae')?.id).toBe('test-remote-uni');
    expect(searchUniversities('Future Remote')[0]?.id).toBe('test-remote-uni');
  });
});

describe('Chrome Web Store requestUpdateCheck bridge', () => {
  afterEach(() => {
    delete (globalThis as any).chrome;
    vi.restoreAllMocks();
  });

  it('invokes chrome.runtime.requestUpdateCheck and handles update_available and no_update cleanly', async () => {
    (globalThis as any).chrome = {
      runtime: {
        lastError: undefined,
        requestUpdateCheck: (cb: (status: string, details?: { version?: string }) => void) => {
          cb('update_available', { version: '2.1.2' });
        }
      },
      storage: { local: { set: async () => {} } }
    };
    const found = await checkStoreUpdate();
    expect(found).toEqual({ status: 'update_available', version: '2.1.2' });

    (globalThis as any).chrome.runtime.requestUpdateCheck = () => Promise.resolve({ status: 'no_update' });
    const latest = await checkStoreUpdate();
    expect(latest).toEqual({ status: 'no_update', version: undefined });

    delete (globalThis as any).chrome.runtime.requestUpdateCheck;
    const unsupported = await checkStoreUpdate();
    expect(unsupported).toEqual({ status: 'unsupported' });
  });
});
