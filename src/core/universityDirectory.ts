export type UniversityLmsType = 'blackboard' | 'canvas' | 'moodle' | 'brightspace';

export interface PopularLmsUniversity {
  id: string;
  name: string;
  shortName: string;
  lms: UniversityLmsType;
  region: string;
  scaleId: string;
  portalHint?: string;
}

/**
 * Curated well-known Arab world and flagship global universities organized by LMS platform
 * (used for LMS directories, campus coverage lists, scale preset inference, and Admin filters).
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
  { id: 'ku', name: 'Khalifa University (KU)', shortName: 'KU', lms: 'blackboard', region: 'UAE', scaleId: 'global-us-plus-minus-90' },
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
  { id: 'hw-dubai', name: 'Heriot-Watt University Dubai', shortName: 'HW Dubai', lms: 'canvas', region: 'UAE', scaleId: 'global-uk-honours' },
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
  { id: 'usyd', name: 'University of Sydney', shortName: 'USYD', lms: 'canvas', region: 'Australia', scaleId: 'global-australia-7' },
  { id: 'unimelb', name: 'University of Melbourne', shortName: 'UniMelb', lms: 'canvas', region: 'Australia', scaleId: 'global-percent-100' },
  // Moodle LMS
  { id: 'guc', name: 'German University in Cairo (GUC)', shortName: 'GUC', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-german-eq', portalHint: 'cms.guc.edu.eg' },
  { id: 'miu', name: 'Misr International University (MIU)', shortName: 'MIU', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-us-plus-minus-90' },
  { id: 'aast', name: 'Arab Academy (AASTMT)', shortName: 'AAST', lms: 'moodle', region: 'Egypt (Private)', scaleId: 'global-half-step-4' },
  { id: 'aub', name: 'American University of Beirut (AUB)', shortName: 'AUB', lms: 'moodle', region: 'Lebanon', scaleId: 'global-us-plus-minus-90', portalHint: 'lms.aub.edu.lb' },
  { id: 'squ', name: 'Sultan Qaboos University (SQU)', shortName: 'SQU', lms: 'moodle', region: 'Oman', scaleId: 'global-us-plus-minus-90' },
  { id: 'ajman', name: 'Ajman University', shortName: 'Ajman', lms: 'moodle', region: 'UAE', scaleId: 'global-half-step-4' },
  { id: 'mdx-dubai', name: 'Middlesex University Dubai', shortName: 'MDX Dubai', lms: 'moodle', region: 'UAE', scaleId: 'global-uk-honours' },
  { id: 'suad', name: 'Sorbonne University Abu Dhabi', shortName: 'SUAD', lms: 'moodle', region: 'UAE', scaleId: 'global-europe-ects' },
  { id: 'just', name: 'Jordan University of Science & Technology (JUST)', shortName: 'JUST', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'psut', name: 'Princess Sumaya University for Technology (PSUT)', shortName: 'PSUT', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'uj', name: 'University of Jordan (UJ)', shortName: 'UJ', lms: 'moodle', region: 'Jordan', scaleId: 'global-us-plus-minus-90' },
  { id: 'auk', name: 'American University of Kuwait (AUK)', shortName: 'AUK', lms: 'moodle', region: 'Kuwait', scaleId: 'global-us-plus-minus-90' },
  { id: 'kuwait-u', name: 'Kuwait University (KU)', shortName: 'KUW', lms: 'moodle', region: 'Kuwait', scaleId: 'global-us-plus-minus-90' },
  { id: 'alfaisal', name: 'Alfaisal University', shortName: 'Alfaisal', lms: 'moodle', region: 'Saudi Arabia', scaleId: 'global-us-4' },
  { id: 'aou', name: 'Arab Open University (AOU)', shortName: 'AOU', lms: 'moodle', region: 'Arab World', scaleId: 'global-half-step-4' },
  { id: 'cambridge', name: 'University of Cambridge', shortName: 'Cambridge', lms: 'moodle', region: 'United Kingdom', scaleId: 'global-uk-honours' },
  // D2L Brightspace
  { id: 'nyuad', name: 'New York University Abu Dhabi (NYUAD)', shortName: 'NYUAD', lms: 'brightspace', region: 'UAE', scaleId: 'global-us-4' },
  { id: 'nyu', name: 'New York University (NYU)', shortName: 'NYU', lms: 'brightspace', region: 'United States', scaleId: 'global-us-4' },
  { id: 'purdue', name: 'Purdue University', shortName: 'Purdue', lms: 'brightspace', region: 'United States', scaleId: 'global-us-4' },
  { id: 'waterloo', name: 'University of Waterloo', shortName: 'Waterloo', lms: 'brightspace', region: 'Canada', scaleId: 'global-percent-100' },
  { id: 'mcgill', name: 'McGill University', shortName: 'McGill', lms: 'brightspace', region: 'Canada', scaleId: 'global-us-4' }
];
