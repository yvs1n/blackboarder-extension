export type UniversityLmsType = 'blackboard' | 'canvas' | 'moodle' | 'brightspace';

export interface DirectoryQuickLink {
  id: string;
  title: string;
  url: string;
  category: 'attendance' | 'study_plan' | 'marks' | 'portal' | 'other';
}

export interface PopularLmsUniversity {
  id: string;
  name: string;
  shortName: string;
  lms: UniversityLmsType;
  region: string;
  scaleId: string;
  portalHint?: string;
  domains?: string[];
  portalUrl?: string;
  quickLinks?: DirectoryQuickLink[];
}

/**
 * Curated UAE, Arab world, and flagship global universities organized by LMS platform
 * (used for LMS directories, campus coverage lists, scale preset inference, Admin filters,
 * and dynamic remote catalog updates via /universities.json).
 * Every standard Blackboard, Canvas, Moodle, Brightspace, or custom university portal works even if unlisted.
 */
export const POPULAR_LMS_UNIVERSITIES: PopularLmsUniversity[] = [
  // Blackboard Learn & Ultra (beyond the 8 UAE presets in UNIVERSITY_PRESETS)
  { id: 'kfupm', name: 'King Fahd University of Petroleum & Minerals (KFUPM)', shortName: 'KFUPM', lms: 'blackboard', region: 'Saudi Arabia', scaleId: 'global-high-bar-4' },
  { id: 'ksu', name: 'King Saud University (KSU)', shortName: 'KSU', lms: 'blackboard', region: 'Saudi Arabia', scaleId: 'global-saudi-5', portalHint: 'lms.ksu.edu.sa' },
  { id: 'kau', name: 'King Abdulaziz University (KAU)', shortName: 'KAU', lms: 'blackboard', region: 'Saudi Arabia', scaleId: 'global-saudi-5', portalHint: 'lms.kau.edu.sa' },
  { id: 'kku', name: 'King Khalid University (KKU)', shortName: 'KKU', lms: 'blackboard', region: 'Saudi Arabia', scaleId: 'global-saudi-5' },
  { id: 'iau', name: 'Imam Abdulrahman Bin Faisal University (IAU)', shortName: 'IAU', lms: 'blackboard', region: 'Saudi Arabia', scaleId: 'global-saudi-5' },
  { id: 'qu', name: 'Qatar University (QU)', shortName: 'QU', lms: 'blackboard', region: 'Qatar', scaleId: 'global-half-step-4', portalHint: 'elearning.qu.edu.qa' },
  { id: 'ku', name: 'Khalifa University (KU)', shortName: 'KU', lms: 'blackboard', region: 'UAE', scaleId: 'global-us-plus-minus-90', portalHint: 'lms.ku.ac.ae' },
  { id: 'hct', name: 'Higher Colleges of Technology (HCT)', shortName: 'HCT', lms: 'blackboard', region: 'UAE', scaleId: 'global-half-step-4', portalHint: 'bb.hct.ac.ae' },
  { id: 'ukb', name: 'University of Kalba (UKB)', shortName: 'UKB', lms: 'blackboard', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'ukf', name: 'University of Khorfakkan (UKF)', shortName: 'UKF', lms: 'blackboard', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'uob', name: 'University of Bahrain (UOB)', shortName: 'UOB', lms: 'blackboard', region: 'Bahrain', scaleId: 'global-us-plus-minus-90' },
  { id: 'lau', name: 'Lebanese American University (LAU)', shortName: 'LAU', lms: 'blackboard', region: 'Lebanon', scaleId: 'global-us-plus-minus-90' },
  { id: 'bue', name: 'The British University in Egypt (BUE)', shortName: 'BUE', lms: 'blackboard', region: 'Egypt (Private)', scaleId: 'global-uk-honours' },
  { id: 'msa', name: 'October University for Modern Sciences & Arts (MSA)', shortName: 'MSA', lms: 'blackboard', region: 'Egypt (Private)', scaleId: 'global-uk-honours' },
  // Canvas LMS
  { id: 'uh-gaf', name: 'University of Hertfordshire in Egypt (UH-GAF)', shortName: 'UH-GAF', lms: 'canvas', region: 'Egypt (Private)', scaleId: 'global-uk-honours', portalHint: 'gaf.instructure.com' },
  { id: 'auc', name: 'The American University in Cairo (AUC)', shortName: 'AUC', lms: 'canvas', region: 'Egypt (Private)', scaleId: 'global-us-plus-minus-90', portalHint: 'canvas.aucegypt.edu' },
  { id: 'hbku', name: 'Hamad Bin Khalifa University (HBKU)', shortName: 'HBKU', lms: 'canvas', region: 'Qatar', scaleId: 'global-us-plus-minus-90' },
  { id: 'psu-ksa', name: 'Prince Sultan University (PSU)', shortName: 'PSU', lms: 'canvas', region: 'Saudi Arabia', scaleId: 'global-high-bar-4' },
  { id: 'kaust', name: 'King Abdullah University of Science & Technology (KAUST)', shortName: 'KAUST', lms: 'canvas', region: 'Saudi Arabia', scaleId: 'global-us-4' },
  { id: 'rit-dubai', name: 'RIT Dubai', shortName: 'RIT Dubai', lms: 'canvas', region: 'UAE', scaleId: 'global-us-4' },
  { id: 'hw-dubai', name: 'Heriot-Watt University Dubai', shortName: 'HW Dubai', lms: 'canvas', region: 'UAE', scaleId: 'global-uk-honours', portalHint: 'canvas.hw.ac.uk' },
  { id: 'uob-dubai', name: 'University of Birmingham Dubai', shortName: 'UoB Dubai', lms: 'canvas', region: 'UAE', scaleId: 'global-uk-honours', portalHint: 'canvas.bham.ac.uk' },
  { id: 'mit', name: 'Massachusetts Institute of Technology (MIT)', shortName: 'MIT', lms: 'canvas', region: 'United States', scaleId: 'global-us-4', portalHint: 'canvas.mit.edu' },
  { id: 'stanford', name: 'Stanford University', shortName: 'Stanford', lms: 'canvas', region: 'United States', scaleId: 'global-43', portalHint: 'canvas.stanford.edu' },
  { id: 'harvard', name: 'Harvard University', shortName: 'Harvard', lms: 'canvas', region: 'United States', scaleId: 'global-us-4', portalHint: 'canvas.harvard.edu' },
  { id: 'princeton', name: 'Princeton University', shortName: 'Princeton', lms: 'canvas', region: 'United States', scaleId: 'global-us-4' },
  { id: 'yale', name: 'Yale University', shortName: 'Yale', lms: 'canvas', region: 'United States', scaleId: 'global-us-4' },
  { id: 'upenn', name: 'University of Pennsylvania', shortName: 'UPenn', lms: 'canvas', region: 'United States', scaleId: 'global-us-4' },
  { id: 'gatech', name: 'Georgia Institute of Technology (Georgia Tech)', shortName: 'GT', lms: 'canvas', region: 'United States', scaleId: 'global-flat-4' },
  { id: 'uoft', name: 'University of Toronto', shortName: 'UofT', lms: 'canvas', region: 'Canada', scaleId: 'global-canada-4' },
  { id: 'ubc', name: 'University of British Columbia (UBC)', shortName: 'UBC', lms: 'canvas', region: 'Canada', scaleId: 'global-percent-100' },
  { id: 'oxford', name: 'University of Oxford', shortName: 'Oxford', lms: 'canvas', region: 'United Kingdom', scaleId: 'global-uk-honours' },
  { id: 'usyd', name: 'University of Sydney', shortName: 'USYD', lms: 'canvas', region: 'Australia', scaleId: 'global-australia-wam' },
  { id: 'unimelb', name: 'University of Melbourne', shortName: 'UniMelb', lms: 'canvas', region: 'Australia', scaleId: 'global-percent-100' },
  // Moodle LMS
  {
    id: 'uowd',
    name: 'University of Wollongong in Dubai (UOWD)',
    shortName: 'UOWD',
    lms: 'moodle',
    region: 'UAE',
    scaleId: 'global-australia-wam',
    portalHint: 'moodle.uowplatform.edu.au',
    domains: ['uowplatform.edu.au', 'uowdubai.ac.ae', 'uow.edu.au'],
    portalUrl: 'https://moodle.uowplatform.edu.au/',
    quickLinks: [
      { id: 'ql-uowd-my', title: 'MyUOWD Portal', url: 'https://my.uowdubai.ac.ae/', category: 'portal' },
      { id: 'ql-uowd-sols', title: 'SOLS (Enrolment & Results)', url: 'https://sols.uow.edu.au/', category: 'marks' },
      { id: 'ql-uowd-moodle', title: 'Moodle (Learning Materials)', url: 'https://moodle.uowplatform.edu.au/', category: 'portal' },
      { id: 'ql-uowd-web', title: 'UOWD Official Website', url: 'https://www.uowdubai.ac.ae/', category: 'other' }
    ]
  },
  { id: 'guc', name: 'German University in Cairo (GUC)', shortName: 'GUC', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-german-eq', portalHint: 'cms.guc.edu.eg' },
  { id: 'miu', name: 'Misr International University (MIU)', shortName: 'MIU', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-us-plus-minus-90' },
  { id: 'aast', name: 'Arab Academy (AASTMT)', shortName: 'AAST', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-half-step-4' },
  { id: 'aub', name: 'American University of Beirut (AUB)', shortName: 'AUB', lms: 'moodle', region: 'Lebanon', scaleId: 'global-us-plus-minus-90', portalHint: 'lms.aub.edu.lb' },
  { id: 'squ', name: 'Sultan Qaboos University (SQU)', shortName: 'SQU', lms: 'moodle', region: 'Oman', scaleId: 'global-us-plus-minus-90' },
  { id: 'ajman', name: 'Ajman University', shortName: 'Ajman', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4', portalHint: 'moodle.ajman.ac.ae' },
  { id: 'aau', name: 'Al Ain University (AAU)', shortName: 'AAU', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'cud', name: 'Canadian University Dubai (CUD)', shortName: 'CUD', lms: 'moodle', region: 'UAE', scaleId: 'global-canada-4' },
  { id: 'mdx-dubai', name: 'Middlesex University Dubai', shortName: 'MDX Dubai', lms: 'moodle', region: 'UAE', scaleId: 'global-uk-honours' },
  { id: 'murdoch-dubai', name: 'Murdoch University Dubai', shortName: 'Murdoch Dubai', lms: 'moodle', region: 'UAE', scaleId: 'global-australia-wam' },
  { id: 'suad', name: 'Sorbonne University Abu Dhabi', shortName: 'SUAD', lms: 'moodle', region: 'UAE', scaleId: 'global-europe-ects' },
  { id: 'gmu', name: 'Gulf Medical University (GMU)', shortName: 'GMU', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'bpdc', name: 'BITS Pilani Dubai Campus (BPDC)', shortName: 'BPDC', lms: 'moodle', region: 'UAE', scaleId: 'global-percent-100' },
  { id: 'amity-dubai', name: 'Amity University Dubai', shortName: 'Amity Dubai', lms: 'moodle', region: 'UAE', scaleId: 'global-percent-100' },
  { id: 'fu', name: 'University of Fujairah (UOF)', shortName: 'UOF', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'skyline', name: 'Skyline University College (SUC)', shortName: 'Skyline', lms: 'moodle', region: 'UAE', scaleId: 'global-us-4' },
  { id: 'hbmsu', name: 'Hamdan Bin Mohammed Smart University (HBMSU)', shortName: 'HBMSU', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'just', name: 'Jordan University of Science & Technology (JUST)', shortName: 'JUST', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'psut', name: 'Princess Sumaya University for Technology (PSUT)', shortName: 'PSUT', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'uj', name: 'University of Jordan (UJ)', shortName: 'UJ', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'auk', name: 'American University of Kuwait (AUK)', shortName: 'AUK', lms: 'moodle', region: 'Kuwait', scaleId: 'global-us-plus-minus-90' },
  { id: 'kuwait-u', name: 'Kuwait University (KUW)', shortName: 'KUW', lms: 'moodle', region: 'Kuwait', scaleId: 'global-us-plus-minus-90' },
  { id: 'alfaisal', name: 'Alfaisal University', shortName: 'Alfaisal', lms: 'moodle', region: 'Saudi Arabia', scaleId: 'global-us-4' },
  { id: 'aou', name: 'Arab Open University (AOU)', shortName: 'AOU', lms: 'moodle', region: 'Arab World', scaleId: 'global-half-step-4' },
  { id: 'cambridge', name: 'University of Cambridge', shortName: 'Cambridge', lms: 'moodle', region: 'United Kingdom', scaleId: 'global-uk-honours' },
  // D2L Brightspace
  { id: 'nyuad', name: 'New York University Abu Dhabi (NYUAD)', shortName: 'NYUAD', lms: 'brightspace', region: 'UAE', scaleId: 'global-us-4' },
  { id: 'mbru', name: 'Mohammed Bin Rashid University of Medicine & Health Sciences (MBRU)', shortName: 'MBRU', lms: 'brightspace', region: 'UAE', scaleId: 'global-us-4' },
  { id: 'nyu', name: 'New York University (NYU)', shortName: 'NYU', lms: 'brightspace', region: 'United States', scaleId: 'global-us-4' },
  { id: 'purdue', name: 'Purdue University', shortName: 'Purdue', lms: 'brightspace', region: 'United States', scaleId: 'global-us-4' },
  { id: 'waterloo', name: 'University of Waterloo', shortName: 'Waterloo', lms: 'brightspace', region: 'Canada', scaleId: 'global-percent-100' },
  { id: 'mcgill', name: 'McGill University', shortName: 'McGill', lms: 'brightspace', region: 'Canada', scaleId: 'global-us-4' }
];
