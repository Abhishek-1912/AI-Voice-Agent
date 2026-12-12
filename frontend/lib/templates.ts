export const callerLanguages = ['Telugu', 'Hindi', 'English'] as const

export const templates = {
  general: {
    label: 'General',
    name: 'Front desk',
    greeting: 'నమస్కారం, నేను AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీకు ఎలా సహాయం చేయగలను?',
    instructions: 'Answer the caller politely. Find out why they are calling and note it for the team.',
    collect: 'Name, reason for calling',
  },
  clinic: {
    label: 'Clinic',
    name: 'Clinic reception',
    greeting: 'నమస్కారం, నేను క్లినిక్ AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీకు ఎలా సహాయం చేయగలను?',
    instructions: 'Take appointment requests. Never give medical advice. Say the clinic will confirm the time.',
    collect: 'Patient name, problem, preferred day and time',
  },
  school: {
    label: 'School',
    name: 'Admissions desk',
    greeting: 'నమస్కారం, నేను స్కూల్ AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. అడ్మిషన్ గురించి తెలుసుకోవాలనుకుంటున్నారా?',
    instructions: 'Answer admission enquiries. Do not promise a seat or a fee. Say the office will call back.',
    collect: 'Parent name, child class, preferred visit day',
  },
  realestate: {
    label: 'Real estate',
    name: 'Property enquiries',
    greeting: 'నమస్కారం, నేను AI అసిస్టెంట్‌ని. ఈ కాల్ రికార్డ్ కావచ్చు. మీ ప్రాపర్టీ ఎంక్వైరీ గురించి మాట్లాడవచ్చా?',
    instructions: 'Ask about budget, location and timing. Offer to note a site visit request. Never quote availability.',
    collect: 'Name, budget, location, when they want to buy',
  },
} as const

export type TemplateKey = keyof typeof templates
