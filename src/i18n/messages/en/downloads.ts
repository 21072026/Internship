const messages = {
  // Sheet names and column headers of the files people download from the admin
  // screens. Server-side only. A sheet name has at most 31 characters and none
  // of : \ / ? * [ ] (scripts/test/export-files.test.mjs).
  fileText: {
    sheets: {
      candidates: 'Candidates',
      destinations: 'Destinations',
      surveys: 'Surveys',
      health: 'Programme health',
      funnel: 'Funnel',
      conversion: 'Conversion',
      timeToHire: 'Time to hire',
      trials: 'Trial to paid',
      trialSources: 'Trial by source',
      capacity: 'Capacity',
      dropReasons: 'Drop reasons',
      trends: 'Trends',
      mentors: 'Mentors',
      cohorts: 'Cohorts',
      sources: 'Sources',
    },
    person: {
      lastContact: 'Last contact (UTC)',
      name: 'Name',
      email: 'Email',
      phone: 'Phone',
      whatsapp: 'WhatsApp',
      city: 'City',
      university: 'University',
      department: 'Department',
      graduation: 'Graduation',
      skills: 'Skills',
      stage: 'Stage',
      company: 'Company',
      project: 'Project',
      mentor: 'Mentor',
    },
    dropReasons: {
      stage: 'Stage',
      reason: 'Reason',
      count: 'Count',
    },
    invitation: {
      note: 'Note',
      expires: 'Expires (UTC)',
      revoked: 'Revoked (UTC)',
    },
    subscriber: {
      role: 'Role',
      language: 'Language',
      signedUp: 'Signed up (UTC)',
      consent: 'Consent (UTC)',
      confirmed: 'Confirmed (UTC)',
      withdrawn: 'Unsubscribed (UTC)',
      source: 'Source',
      campaign: 'Campaign',
    },
    account: {
      role: 'Role',
      lastSignIn: 'Last sign-in (UTC)',
    },
    aiCall: {
      time: 'Time (UTC)',
      result: 'Result',
      model: 'Model',
      tokensIn: 'Tokens in',
      tokensOut: 'Tokens out',
      cost: 'Cost (USD)',
      duration: 'Response time (ms)',
      flags: 'Flags',
      ok: 'Answered',
    },
  },
};

export default messages;
