export const callerLanguages = ['Telugu', 'Hindi', 'English'] as const
export type CallerLanguage = (typeof callerLanguages)[number]
/** The codes the voice service and its providers use. */
export const languageCodes: Record<CallerLanguage, string> = { Telugu: 'te-IN', Hindi: 'hi-IN', English: 'en-IN' }

export const templates = {
  general: {
    label: 'General',
    name: 'Front desk',
    greeting: 'మీకు ఎలా సహాయం చేయగలను?',
    instructions: 'Answer the caller politely. Find out why they are calling and note it for the team.',
    collect: 'Name, reason for calling',
  },
  clinic: {
    label: 'Clinic',
    name: 'Clinic reception',
    greeting: 'ఇది క్లినిక్ రిసెప్షన్. మీకు ఎలా సహాయం చేయగలను?',
    instructions: 'Take appointment requests. Never give medical advice. Say the clinic will confirm the time.',
    collect: 'Patient name, problem, preferred day and time',
  },
  school: {
    label: 'School',
    name: 'Admissions desk',
    greeting: 'ఇది స్కూల్ అడ్మిషన్ డెస్క్. అడ్మిషన్ గురించి తెలుసుకోవాలనుకుంటున్నారా?',
    instructions: 'Answer admission enquiries. Do not promise a seat or a fee. Say the office will call back.',
    collect: 'Parent name, child class, preferred visit day',
  },
  realestate: {
    label: 'Real estate',
    name: 'Property enquiries',
    greeting: 'మీ ప్రాపర్టీ ఎంక్వైరీ గురించి మాట్లాడవచ్చా?',
    instructions: 'Ask about budget, location and timing. Offer to note a site visit request. Never quote availability.',
    collect: 'Name, budget, location, when they want to buy',
  },
} as const

export type TemplateKey = keyof typeof templates
