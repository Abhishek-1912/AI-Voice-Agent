export const callerLanguages = ['Telugu', 'Hindi', 'English'] as const
export type CallerLanguage = (typeof callerLanguages)[number]
/** The codes the voice service and its providers use. */
export const languageCodes: Record<CallerLanguage, string> = { Telugu: 'te-IN', Hindi: 'hi-IN', English: 'en-IN' }

/** Starting points for a new AI employee. The first sentence is in the language it will speak. */
export const templates = {
  general: {
    label: 'General',
    name: 'Front desk',
    role: 'Receptionist',
    greeting: { Telugu: 'మీకు ఎలా సహాయం చేయగలను?', Hindi: 'मैं आपकी क्या मदद कर सकती हूँ?', English: 'How can I help you?' },
    instructions: 'Answer the caller politely. Find out why they are calling and note it for the team.',
    collect: 'Name, reason for calling',
  },
  clinic: {
    label: 'Clinic',
    name: 'Clinic reception',
    role: 'Receptionist',
    greeting: {
      Telugu: 'ఇది క్లినిక్ రిసెప్షన్. మీకు ఎలా సహాయం చేయగలను?',
      Hindi: 'यह क्लिनिक का रिसेप्शन है। मैं आपकी क्या मदद कर सकती हूँ?',
      English: 'This is the clinic reception. How can I help you?',
    },
    instructions: 'Take appointment requests. Never give medical advice. Say the clinic will confirm the time.',
    collect: 'Patient name, problem, preferred day and time',
  },
  school: {
    label: 'School',
    name: 'Admissions desk',
    role: 'Admissions assistant',
    greeting: {
      Telugu: 'ఇది స్కూల్ అడ్మిషన్ డెస్క్. అడ్మిషన్ గురించి తెలుసుకోవాలనుకుంటున్నారా?',
      Hindi: 'यह स्कूल का एडमिशन डेस्क है। क्या आप एडमिशन के बारे में जानना चाहते हैं?',
      English: 'This is the school admissions desk. Would you like to know about admission?',
    },
    instructions: 'Answer admission enquiries. Do not promise a seat or a fee. Say the office will call back.',
    collect: 'Parent name, child class, preferred visit day',
  },
  realestate: {
    label: 'Real estate',
    name: 'Property enquiries',
    role: 'Property assistant',
    greeting: {
      Telugu: 'మీ ప్రాపర్టీ ఎంక్వైరీ గురించి మాట్లాడవచ్చా?',
      Hindi: 'क्या हम आपकी प्रॉपर्टी पूछताछ के बारे में बात कर सकते हैं?',
      English: 'May we talk about your property enquiry?',
    },
    instructions: 'Ask about budget, location and timing. Offer to note a site visit request. Never quote availability.',
    collect: 'Name, budget, location, when they want to buy',
  },
} as const

export type TemplateKey = keyof typeof templates
