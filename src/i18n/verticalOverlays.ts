// Per-vertical terminology overlays (#2354, epic #2348).
//
// coreCRM serves several products from one dictionary. A MARKETING tenant should
// not read "candidate" and "mentee" where it means "lead" — so a vertical may
// override individual dictionary strings through an overlay that is deep-merged
// onto the base translation.
//
// THE NO-OP RULE: INTERNSHIP overrides nothing. Its overlay is empty in every
// locale, so getDictionary(locale, 'INTERNSHIP') deep-merges nothing and returns
// output byte-identical to getDictionary(locale). Today every tenant is
// INTERNSHIP, so the whole overlay layer is invisible for the live product — and
// the many e2e specs that assert exact strings keep passing because they run on
// INTERNSHIP/default orgs.
//
// Overlays are PARTIAL and only ever REPLACE a leaf string that already exists;
// they never add keys (check-i18n enforces both — a typo'd overlay key that
// matches nothing is a silent no-op, so it is a build error instead). It covers
// every string a MARKETING tenant can reach that the base phrases in internship
// words — and only those; a namespace MARKETING cannot render is argued into
// LEAK_EXEMPT in scripts/check-i18n.ts instead of being dressed here.
//
// How far it has got is measured, not guessed (#2558): scripts/check-i18n.ts
// counts the MARKETING-resolved values that still contain an internship word
// and pins that count — now at zero — so a new un-overlaid "mentor" string a
// MARKETING tenant can reach fails the check.
// E-mails read this same overlay through src/i18n/emailDictionary.ts, keyed on
// the recipient's org; there is no second terminology layer for mail.
//
// THE PRODUCT NAME IS NEVER WRITTEN HERE (#2936). A sentence that names the
// product says `{product}` — the same token, with the same meaning, the base
// dictionary already uses — and applyVerticalOverlay() fills it while merging,
// from the caller's brand: a page passes the request brand's name, a mail the
// recipient organization's, llms.txt the host's (src/lib/hostBrand.ts). The
// name is therefore data (an organization's brand, else the vertical default)
// and one overlay serves every tenant of a vertical.

import type { Locale } from './config';
import type { Dictionary } from './dictionaries';
import type { VerticalKey } from '@/lib/verticals';

// The default vertical, inlined as a literal (not imported as a value) so this
// module has NO runtime imports and can therefore be loaded by the plain node
// runner that scripts/check-i18n.ts uses — which is what lets that guard
// validate the overlays. Kept in sync with DEFAULT_VERTICAL in src/lib/verticals.ts
// by the vertical-overlays unit spec, which imports both.
const DEFAULT_VERTICAL: VerticalKey = 'INTERNSHIP';

// A recursively-optional view of the dictionary: an overlay may carry any
// subtree down to a replaced leaf string, and nothing it omits.
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends string ? T[K] : DeepPartial<T[K]>;
};

type LocaleOverlay = DeepPartial<Dictionary>;

// One entry per vertical. INTERNSHIP is present and empty ON PURPOSE — the
// emptiness is the no-op guarantee, and a test asserts it stays empty.
const OVERLAYS: Record<VerticalKey, Record<Locale, LocaleOverlay>> = {
  INTERNSHIP: { en: {}, tr: {}, de: {} },
  MARKETING: {
    en: {
      // The log lines every vertical writes: a pairing is a deal here.
      activityActions: {
        'mentorship.autolink_skipped': 'No deal created from an invitation',
        'mentorship.mentor_corrected': 'Wrong owner corrected',
        'mentorship.transferred': 'Moved to another rep',
        'relation.created': 'Deal opened',
        'relation.updated': 'Deal changed',
        'relation.extended': 'Deal extended',
        'relation.member_added': 'Person added to a deal',
        'relation.member_removed': 'Person removed from a deal',
        'relation.lifecycle_change': 'Deal paused, closed or resumed',
      },
      personMail: {
        retention: {
          body: 'It has been more than {months} months since you agreed to us storing your data (profile and activity history). To keep it, please confirm below. If you don\'t, an administrator will review your record for deletion.',
        },
      },
      adminTier: {
        noScope: 'No company has been assigned to you yet. Ask an organization admin.',
        closedScoped: 'It covers the whole organization, and your account covers only the companies assigned to you.',
        closedUnassigned: 'It opens once a company is assigned to you.',
      },
      adminRoles: {
        subtitle: 'Who may do what across the organisation. Org admins manage everything, area admins only the companies granted to them, observers read without changing anything.',
        noGrants: 'No scope yet — this admin can open nothing until a company is granted.',
        addScope: 'Grant a company…',
        tiers: {
          PROGRAM_ADMIN: 'Area admin',
        },
        errors: {
          not_program_admin: 'Scopes apply to area admins only.',
          empty_grant: 'Choose a company.',
          outside_org: 'That company is not in this organisation.',
        },
      },
      apiErrors: {
        codes: {
          already_mentored: 'This person already has an active owner.',
        },
      },
      chatInteraction: {
        statusPairs: 'Active leads ({count}):',
        statusCount: 'Active leads in your organisation: {count}.',
        bookNotYours: 'Booking from chat needs an active lead on your side.',
      },
      adminErrors: {
        active_mentees: 'Hand over this person\'s active leads first. Nothing was changed.',
        promotion_conflict: 'An assignment changed in the meantime. Reload the page and try again.',
        mentor_inactive: 'The chosen sales rep is not active.',
        mentee_inactive: 'The chosen lead is not active.',
        role_not_convertible: 'Only sales rep and lead accounts can be converted.',
        anonymize_mentee_only: 'Only lead records can be anonymized.',
      },
      interest: { roles: { MENTOR: 'Advisor' } },
      // The executive dashboard (#3706): the third score counts records that first
      // reached the tenant's own finished stage — a won deal here, not a placement.
      executive: {
        // Three, not four: the Capability block is not shown without `mentorship`.
        subtitle: 'Three scores from 0 to 100, each one plain arithmetic over your own records.',
        scores: { placement: { name: 'Won deals' } },
        forecast: { title: 'Wins by the horizon' },
      },
      // The mentor shell's first-run tour (#2067). A MARKETING MENTOR is a sales
      // rep and is sent to /sales, so this is a safety net, not a screen.
      tourCopy: { tours: { 'admin-first-run': { steps: {
        candidates: { title: 'Leads', body: 'Every lead with its owner and stage. Give the ones nobody looks after to a rep here.' },
        settings: { body: 'Your sales team, deadlines, e-mails and branding live here. You can come back to them at any time.' },
      } }, 'mentor-first-run': { steps: {
        mentees: { title: 'Your leads', body: 'The leads you look after, with their stage and when you last spoke.' },
        board: { body: 'Your leads by stage. Move a card on when something changes.' },
      } } } },
      // The webhook picker's family heading (#1998), in the sales word.
      integrations: { familyMentorship: 'Customer journeys', apiLocked: 'Your plan does not include the public API and webhooks. Existing webhooks keep firing and you can still pause or delete them and revoke keys.' },
      // #1745: the plan-wall prompt, in sales words (the active-pair cap is
      // the internship meter; a MARKETING org sees it only if its plan has one).
      upgrade: {
        limitBody: 'You are using {usage} of {limit} active records on the {plan} plan.',
        reassurance: 'Existing leads and accounts are unaffected — only adding a new active record is held.',
      },
      // Document requirements: the role picker names the seats, not the enum.
      documentRequirements: { search: 'Search leads', roles: { MENTEE: 'Lead', MENTOR: 'Sales rep', COMPANY: 'Account' }, reviewerRoles: {
          MENTOR: 'Sales rep',
          ADMIN: 'Admin',
        } },
      // The follow-up panel (#2563) in the rep's words (#2875): the sales
      // example the base dictionary used to carry, and who reads the note.
      followUp: {
        notePlaceholder: 'e.g. Call about pricing',
        visibility: 'Only the owner of this record and the admins see this note; the contact never does. On the day, the owner gets one reminder.',
        aiHint: 'Three suggestions from the activity log and the stage (uses one AI credit). Pick one, edit it, save.',
        aiEmpty: 'No activity logged yet — add one first.',
      },
      // The ROI screen's donated-time inputs (#1895), in the rep wording.
      roi: {
        screen: {
          mentorHours: 'Unbilled rep hours to price',
          hints: {
            mentorHourValue: 'Prices donated rep time so a volunteer-run programme does not look free.',
            mentorHours: 'Leave at 0 unless your organisation counts donated rep time as a cost.',
          },
        },
        categories: {
          MENTOR_TIME: 'Sales rep time',
        },
        steps: {
          mentorTimeCost: 'Unbilled sales rep time',
        },
        assumptions: {
          mentorHourValue: 'Value of one sales rep hour',
        },
      },
      // #1376: the MARKETING home title comes from the root layout's own
      // branch; these keep the internship copy out of the resolved dictionary.
      seo: {
        homeTitle: '{product} — Marketing CRM for sales teams',
        homeDescription: 'The CRM for small sales teams: leads from form, import or phone, one shared pipeline, reminders for the next step and reports on what was won.',
        pricingTitle: 'Pricing for sales teams',
        pricingDescription: 'Plans for sales teams, billed per user. No hidden add-ons — and if you would rather run it yourself, the code is open source.',
        featuresDescription: 'Every feature of the sales CRM: lead capture and import, deal board, tasks and reminders, e-mail, meetings, reports and roles for the whole team.',
        applyAsMentorTitle: 'Apply',
        applyAsMentorDescription: 'Apply to join the programme.',
        profileMentorTitle: '{name}',
        profileMenteeTitle: '{name}',
      },
      // Survey results (#1910): the breakdown labels name the roles, so they
      // take the same rep/lead words as everywhere else.
      // Goal sharing scope (#1858): the option names the two seats.
      goals: {
        visibilityPair: 'Sales rep and lead',
        visibilityProgram: 'Sales rep, lead and team',
        byMentor: 'Created by sales rep',
        byMentee: 'Created by lead',
      },
      surveyResults: {
        byMentor: 'By sales rep',
        noRelationBreakdowns: 'Anonymous responses carry no owner, so that breakdown does not exist for this survey.',
        createSendNow: 'Open it now and invite everyone in the audience with an active deal',
        role_MENTEE: 'Leads',
        role_MENTOR: 'Sales reps',
        audience_BOTH: 'Leads and sales reps',
        createOnePerRole: 'This instrument asks sales reps a differently worded question, so it is one survey per role — create a second one for the other role.',
        listSubtitle: 'All your surveys and how many have answered. Results open once enough people have.',
        aiUnavailable_not_configured: 'AI is not set up for your organisation. The answers above are complete.',
      },
      // The Mentoring group holds only mentorship-tagged links, which MARKETING
      // never renders; the label is overlaid so the leak ratchet stays honest (#3752).
      navGroups: { newMentees: 'New leads', mentoring: 'Projects' },
      nav: {
        mentorOffers: 'Offer to a lead',
        candidates: 'Leads',
        companyInquiries: 'Demo requests',
        myCompanies: 'My accounts',
        mentorDirectory: 'Sales reps',
        mentors: 'Sales reps',
        mentorships: 'Deals',
        myMentees: 'My Leads',
        inviteMentee: 'Invite a lead',
        menteeActivity: 'Lead Activity',
        mentorApplications: 'Sales Rep Applications',
        agreements: 'Engagement agreement',
      },
      // The lead detail's relation card (#2557): "Mentorship / Not assigned to a
      // mentor yet / Mentor" on the screen a rep uses most.
      // The role-convert button on the lead detail and the users list (#2557):
      // the role enum is unchanged, only the words — MENTOR is a rep, MENTEE a lead.
      // Bringing the sales team in (#2558): the invite screen, the users list's
      // role labels and filter chips, and the invitation mail itself.
      invite: {
        subtitle: 'Invite sales reps and leads to join',
        labelPlaceholder: 'Contact from the trade fair',
        connectMentor: 'Assign to this rep (optional)',
        connectMentee: 'Give this lead to the new rep (optional)',
        connectHint: 'Chosen here, the lead is assigned the moment they register — no follow-up step.',
        mentorTitle: 'Invite a lead',
        mentorAutoAssign: 'Whoever registers through your link becomes your lead automatically — no assignment step. The link works once and expires after 7 days.',
      },
      automations: {
        actionTypes: {
          notifyRole: { help: 'An in-app notification to the record\u2019s own rep, the lead, the customer\u2019s users or the admins. Each person\u2019s notification settings apply.' },
          assignGoalFromTemplate: { help: 'Adds a goal from your goal templates to the record, worded in the lead\u2019s language.' },
          requireDocument: { help: 'Tells the lead to upload one of your document requirements — unless it is already there.' },
          setStageDeadline: {
            help: 'The lead should leave this stage within this many days; the overdue reminder follows it.',
          },
          addTag: {
            help: 'Puts one of your tags on the lead.',
          },
          removeTag: {
            help: 'Takes one of your tags off the lead.',
          },
        },
        roles: {
          mentor: 'Their rep',
          mentee: 'The lead',
          admins: 'Your admins',
        },
        templates: {
          mentorCheckIn: 'To the rep: \u201cCheck in now\u201d',
          menteeNextStep: 'To the lead: “Your next step”',
        },
        errors: { mentee_message_on_outcome_stage: 'On an outcome stage the lead hears from their rep, not from a rule — remove the steps addressed to the lead.' },
        subtitle: 'When a lead enters or leaves a stage, run a fixed set of steps: notify, mail from a template, set a deadline, hand out a goal, ask for a document, add a tag. Every step comes from a fixed list: nothing here sends to an address you type or opens a link.',
        triggerEntry: 'A lead enters the stage',
        triggerExit: 'A lead leaves the stage',
        delayHint: 'A delayed step is skipped if the lead has left the stage by then.',
        dryRunHint: 'Your most recent stage moves, judged by this rule. Nothing is sent or changed.',
      },
      notifications: {
        automationEmail: { mentorCheckIn: { cta: 'Open my leads' } },
        invitationEmail: {
          roles: { MENTOR: 'a sales rep', MENTEE: 'a lead' },
        },
        slaEscalationEmail: {
          body: 'The stage deadline for {mentee} passed {days} days ago and the stage has not moved since. The rep, {mentor}, was reminded when it passed. Acknowledge it on the SLA queue if it is in hand.',
        },
        events: {
          'agreement.remind': 'Your engagement agreement is waiting for your acceptance. Open: {count}.',
          'interaction.logged': 'A new interaction note was added.',
          'deadline.slaEscalated': '{menteeName} has been past the stage deadline for {days} days and the stage has not moved (rep: {mentorName}).',
          'company_interest.mentee': 'A company showed interest in your profile. Your contact person will get in touch with you.',
          'mentorship_request.mentorAssigned': 'You have been assigned a contact person: {mentorName}.',
          'mentorship_request.menteeAssigned': 'A new lead was assigned to you: {menteeName}.',
          'mentor_offer.new': '{mentorName} offered to be your contact person.',
          'mentor_offer.reminder': 'The offer from {mentorName} expires soon.',
          'mentor_offer.accepted': '{menteeName} accepted your offer.',
          'mentor_offer.declined': '{menteeName} declined your offer.',
          'mentorship.mentorChanged': 'Your contact person has changed — {mentorName} is looking after you now.',
          'mentorship.reassignedAway': 'An admin took the {menteeName} record from you.',
          'mentorship.assignmentCorrected': 'An admin took the {menteeName} record from you.',
          'mentorship.bulkAssigned': 'New leads assigned to you: {count}.',
          'mentorship.bulkReassignedAway': 'Deals handed over to another rep: {count}.',
          'meeting.feedbackAsk': 'How was “{title}”? One tap tells us.',
          'mentorship.matched.mentee': '{name} is now your contact person. Say hello, or book your first meeting right here.',
          'mentorship.matched.mentor': '{name} ({skills}) is now your lead. Say hello to get started.',
          'source.menteeSubmitted': '{source} submitted a lead: {name}. Assign a sales rep.',
          'mentorship.autoLinkUnavailable': '{name} registered through an invitation, but the person named in it is no longer available — no deal was created.',
          'mentorship.autoLinkSkipped': '{name} registered through an invitation, but the pre-linked lead already has a rep — no deal was created.',
          'role_changed.toMentor': 'An administrator converted your account to a sales rep account.',
          'role_changed.toMentee': 'An administrator converted your account to a lead account.',
          'outcome.needsMessage': '{name} reached an outcome stage. Write them a message.',
          'duplicate.suspected': 'A new record may duplicate an existing lead: {name}.',
          'outcome.placedElsewhere': 'Congratulations on your next step! Your journey here is marked as complete — the door stays open whenever you need us.',
          'goal.assigned': 'A new goal was added to your deal: "{title}".',
          'evaluation.added': 'A new evaluation was added about your deal.',
          'mentorship_request.new': 'New contact request from {from}.',
          'mentorship_request.newGeneric': 'A new contact request was received.',
          'mentorship_request.approved': 'Your contact request was approved — say hi to your contact person!',
          'mentorship_request.rejected': 'Your contact request was reviewed but could not be approved right now.',
          'mentorship_request.nudge': '{from}’s contact request has been waiting a week for an answer — it expires in 7 days.',
          'mentorship_request.expired': 'Your contact request expired after 14 days without an answer. You can send a new one now.',
          'mentorship_request.cancelled': 'Your contact request was withdrawn: {reason} You can send a new one.',
          'mentorship_request.rematch': '{from} asked for a different contact person.',
          'mentorship_request.rematchGeneric': 'A lead asked for a different contact person.',
          'mentorship_request.rematchApproved': 'You have a new contact person — your previous one no longer looks after you.',
          'mentorship_request.rematchRejected': 'Your request for a different contact person was reviewed. Your current contact person stays with you for now.',
          'mentorship_request.rematchMentorNotice': 'Your deal with {menteeName} has ended — they are continuing with another rep.',
          'application.received': '{name} signed up as your lead.',
          'mentor_application.new': '{name} applied to join as a sales rep.',
          'mentor_application.waiting': '{name} applied to join as a sales rep two days ago and nobody has looked at it yet. Applications waiting that long: {count}.',
          'mentor_application.approved': 'Your sales rep application was approved — welcome aboard!',
        },
        // The assignment mails (#2558): the rep is asked to book a demo; the
        // lead is a customer and gets a contact person, not a mentor.
        mentorOfferEmail: {
          newSubject: '{mentorName} offered to be your contact person',
          reminderSubject: 'The offer from {mentorName} expires soon',
          heading: 'A rep would like to look after you',
          newBody: '{mentorName} read your profile and offered to be your contact person. You can accept or decline in your portal — no reason needed either way.',
          why: 'You get this because you allowed reps to approach you. You can switch it off in your profile at any time.',
        },
        menteeAssignedEmail: {
          subject: 'New lead assigned: {mentee}',
          heading: 'You have a new lead',
          body: '{mentee} has been assigned to you as a lead. Reach out to them to set up a demo, and log your first interaction when you do.',
          cta: 'Open your sales dashboard',
          ctaRecord: 'Open the lead',
        },
        menteesBulkAssignedEmail: {
          subject: '{count} leads were assigned to you',
          heading: 'New leads on your book',
          body: '{count} leads were assigned to you in one go. Open your sales dashboard to see who they are and reach out.',
          cta: 'Open your sales dashboard',
        },
        mentorAssignedEmail: {
          subject: 'Your contact person: {mentor}',
          heading: 'You have a personal contact person',
          body: '{mentor} is now your personal contact person. Write to them any time — for a demo, your trial or any question about connecting your marketplaces.',
          cta: 'Open your messages',
        },
        mentorDigestEmail: {
          subject: 'Your weekly sales summary',
          stale: '{n} lead(s) with no interaction in 14+ days',
          newApplications: '{n} new lead(s) in the last 7 days',
        },
        activityDigestEmail: {
          subject: 'Daily lead activity',
          subjectAll: 'Daily lead activity (all leads)',
          heading: 'Daily lead activity',
          greetingMentor: 'Hi {name}, here is what your leads did in the last 24 hours:',
          greetingAdmin: 'Hi {name}, system-wide lead activity in the last 24 hours:',
          trackingNote: 'Time-on-site and page views are shown only for leads who enabled activity tracking.',
          columns: { mentee: 'Lead' },
        },
        types: {
          mentorship_request: 'Contact request',
          mentor_application: 'Sales rep application',
        },
        rematchRequestedEmail: {
          subject: 'New contact person requested: {name}',
          heading: 'New contact person requested',
          body: '{name} has asked for a different contact person. Their current deal stays active until you decide.',
          privacy: 'The reason they gave is in the admin queue and is not shared with their current rep.',
        },
        rematchMentorEmail: {
          subject: 'Your deal with {name} has ended',
          heading: 'A deal has ended',
          body: 'Your deal with {name} has ended. They are continuing with another rep.',
          thanks: 'Thank you for the time and care you gave. Your other leads are unaffected.',
        },
      },
      fileText: { sheets: { candidates: 'Leads', health: 'Pipeline health', timeToHire: 'Time to win', mentors: 'Reps' }, person: { company: 'Account', mentor: 'Rep' } },
      search: { roles: { MENTOR: 'Rep', MENTEE: 'Lead' } },
      roleNames: { mentor: 'Rep', mentee: 'Lead' },
      pipelineStages: { saveReplacesHint: 'Saving replaces this tenant’s entire stage set with the rows above — every row is rewritten, not only the ones you touched. The stage keys stay as they are, so no lead changes stage.' },
      usersAdmin: {
        makeMentor: 'Make rep',
        deactivateWithMentees: '{name} still has active leads: {n}. They stay assigned to {name}, who will no longer be able to sign in. Hand them over to another rep: the link is on the archived account.',
        menteesToHandOver: 'Active leads to hand over: {n}',
        makeMentee: 'Make lead',
        convertToMentorConfirm: '{name} will be signed out of every device and becomes a rep at their next sign-in. Their existing records are kept.',
        convertToMenteeConfirm: '{name} will be signed out of every device and becomes a lead at their next sign-in. Their existing records are kept.',
        stateNoLoginHint: 'A record created by a rep or an import. It has no password, so nobody can sign in as it.',
      },
      // The SSO role-mapping card (#2839): its hints named the enum (MENTEE,
      // ADMIN), which the leak ratchet strips as a code — so nobody dressed them.
      organizations: {
        ssoRoleMappingsHint: 'A user whose claim contains the value gets that role. The highest priority wins; a tie gives the lower role. No match: lead. Admin cannot be mapped yet.',
        ssoRoleNone: 'No mappings yet — every SSO user starts as a lead.',
        ssoRoleSyncHint: 'Off: an existing user keeps the role they have. On: their role follows the mapping at each sign-in (never for an admin, and a login that matches nothing changes nothing).',
        relations: 'Deals',
      },
      candidateDetail: {
        mentorship: 'Owner',
        notAssigned: 'No rep owns this lead yet',
        mentor: 'Rep',
        back: 'Back to leads',
        viewCv: 'View profile file',
      },
      // The suggested first messages in an empty thread (#2557). The rep's set
      // (welcome/introCall/goals) and the lead's set (hello/intro/question) keep
      // their `{name}` placeholder; the words are a sales conversation about a
      // product demo and trial, not an internship.
      messages: {
        // The "new chat" picker lists the sales team (src/lib/inbox.ts), not
        // project co-members — MARKETING has no projects.
        newChatHint: 'Your sales team',
        openers: {
          welcome: {
            label: '👋 Welcome',
            text: 'Hi {name}, thanks for your interest in {product}! I am your contact from here on — write to me in this chat whenever something comes up.',
          },
          introCall: {
            label: 'Book a demo',
            text: 'Hi {name}, shall we do a short demo? Which days and times work for you this week?',
          },
          goals: {
            label: 'Ask about needs',
            text: 'Hi {name}, before the demo I would like to hear which marketplaces you sell on and what you want to get out of the trial.',
          },
          intro: {
            label: 'Introduce our shop',
            text: 'Hi {name}, let me introduce our shop briefly: ',
          },
        },
      },
      // The demo form on the marketing landing and the list its requests land
      // in (#2569). The form is the internship enquiry form re-used; these are
      // the strings that would otherwise talk about hiring and invitations.
      forCompanies: {
        submit: 'Request a demo',
        successBody: 'Your request reached our sales team. We answer within two working days to find a time for the demo.',
        pilotBody: 'We open the account and connect the leads you already have, and we delete your data the day you ask. What it costs is published rather than negotiated, so you can check the number before anyone quotes you one.',
      },
      companyInquiriesAdmin: {
        title: 'Demo requests',
        subtitle: 'Requests from the demo form on your website. A request with a default lead owner is already on the pipeline; the rest wait here, unowned, until an admin adds them.',
        emptyTitle: 'No requests waiting',
        emptyNoForm: 'Your organization has no demo form of its own yet. Add leads by hand or import a list; once a form is connected, its requests show up here.',
        emptyBody: 'Demo requests from your website land here, and every admin is notified by email as they arrive.',
      },
      candidates: {
        ownerOff: "Owner's account is off",
        advanceSkip: {
          no_active_relation: '{n} with no active deal',
        },
        title: 'Leads',
        subtitle: 'Browse and search leads',
        // `mentor` is the "Mentor: {name}" line on a candidate row AND inside the
        // person hover card, which the board renders on every card's owner chip.
        mentor: 'Rep',
        mineFilter: 'My accounts',
        // The bulk control assigns the person `mentor` above names, so it says
        // the same word — the action key stays `assignOwner` (#2439), only the
        // label follows the vertical.
        bulkOwnerLabel: 'Rep',
        bulkFollowUpTitle: 'Follow-up for {n} leads',
        bulkFollowUpHint: 'The owner is reminded on that day.',
        allOwners: 'All reps',
        bulkAssignOwner: 'Assign rep',
        selectOne: 'Select lead',
        viewCv: 'View profile file',
        searchPlaceholder: 'Search by name or email...',
      },
      // Public chrome + auth pages (#2501): the footer tagline and the
      // sign-in/register copy a marketing visitor reads. The header wordmark
      // needs no entry — it names itself from `productNameFor()` (#2967).
      publicNav: {
        tagline: 'Leads, accounts and deals in one pipeline — from first contact to close.',
        becomeMentor: 'Join as a sales rep',
      },
      auth: {
        signinSubtitle: 'Sign in to your {product} account',
        registerSubtitle: 'Register with your invitation',
        registerWithoutInvitation: 'Enter an invitation code',
        invitedRoles: { MENTOR: 'a sales rep', MENTEE: 'a lead' },
        tokenHint: 'Paste the invitation token from your e-mail. Accounts on this product are created by invitation.',
        dataSharingTitle: 'How your data is shared',
        dataSharingBody: 'Depending on your role, the details you add may be visible to others: a lead’s details and activity history are seen by the assigned rep and by admins. Reps see only their own leads and accounts. See the privacy notice for details.',
        wantMentor: 'Want to become a sales rep?',
      },
      // The admin dashboard (#2498). People = leads, the pipeline relation = a
      // deal — so "mentee/mentor/mentorship" become "lead/rep/deal" and nothing
      // reads "internship" to a marketing tenant.
      authoringAssist: { briefPlaceholder: 'Brief, e.g. "Demo day Thursday 6pm, online"' },
      reportSubscriptions: { ui: { subtitle: 'Send a report on a schedule to someone on your team or to an outside stakeholder — management, an investor, a partner — in their language.' } },
      dashboard: {
        pipelineCountsNote: 'Stage counts are deals ({n} in total), not people.',
        subtitle: 'Overview of your marketing pipeline',
        mentees: 'Leads',
        mentors: 'Reps',
        activeMentorships: 'Active deals',
        perStage: 'Leads per stage',
        recentMentorships: 'Recent deals',
        latestAssignments: 'Latest deals',
        noMentorships: 'No deals yet',
        newCandidates: 'New Leads',
        recentlyRegistered: 'Recently added leads',
        noCandidates: 'No leads yet',
        companies: 'Companies',
        quickActions: { browseCandidates: 'Browse Leads', manageCompanies: 'Manage Companies' },
      },
      checklist: {
        steps: {
          sayHello: 'Say hello to your sales rep',
          requestMentor: 'Ask for a sales rep',
          inviteMentors: 'Invite your first reps',
          inviteMentees: 'Add your first leads',
          assignMentorship: 'Create the first deal',
          addCompany: 'Add your first account',
          mentorCapacity: 'Set your lead capacity',
        },
        guides: {
          sayHello: 'One or two lines are enough: who you are, what you need and when you usually have time. Your sales rep gets a notification and can suggest a first call.',
          requestMentor: 'A sales rep is your one contact for questions, meetings and next steps. Say in a sentence or two what you need. The team reads it and assigns somebody, and you hear from us as soon as it is decided.',
          profile: 'Your details and your skills are what a sales rep reads before you ever speak. A filled-in profile gets routed to the right person; an empty one waits. Five minutes now saves a first call spent on questions you could have answered in writing.',
          cv: 'A CV or company profile is what your sales rep actually reads. Upload the version you would send today even if it is not perfect. Keep it to facts that are true and checkable.',
          public: 'A public profile is a page others can find that carries no phone number, no e-mail and no address. It is optional and reversible: switch it off and the page is gone the same second.',
          bio: 'Two or three sentences about what you do and what you can help with are enough. A lead reads this before anything else, and something concrete helps more than a job title. Write it the way you would say it out loud.',
          interestsOrSkills: 'Routing runs on this. Naming the areas you know — and the ones you enjoy — is what puts a fitting lead in front of you instead of a random one. Two or three specific entries beat ten vague ones.',
          mentorCapacity: 'Capacity is how many leads you are willing to own at once, and the team respects it: an admin sees it before assigning anybody to you. Set it low and honestly — one well-followed lead is worth three neglected ones. You can raise it any time.',
          availability: 'An availability slot is a recurring window in which you are happy to be booked, in your own timezone. A couple of them let a lead pick a time without a chain of “does Tuesday work?” e-mails. A slot is a window, not a promise: nothing is in your calendar until you accept the booking.',
          configurePipeline: 'The pipeline is the row of stages every lead moves through, from first contact to won. Keeping the built-in stages is a perfectly good decision — which is why this step is optional. Rename or reorder them only if your team genuinely counts differently: every board column, report and service level is built on these stages.',
          documentRequirements: 'Many teams collect paperwork — a signed agreement, an order form, a compliance certificate. Declaring them here turns “chase everyone by e-mail” into a list the app tracks and reminds about, per stage and per role. Only add documents you truly need: each one is work you are asking a customer to do.',
          evaluationTemplate: 'The evaluation framework is the handful of criteria your team scores a lead or a deal on. Writing them down before the first evaluation is what makes two reps’ scores comparable. Three to six criteria is plenty, and the built-in rubric is a fine starting point while you have no strong opinion.',
          inviteMentors: 'Invite your sales reps first: a lead without an owner waits, a rep without leads just has a quiet week. Invite people who already said yes in person — the e-mail is the paperwork, not the ask. Ask each of them to set their capacity and availability once they are in.',
          inviteMentees: 'Add the leads you already have in one batch rather than a trickle — a pipeline only tells you something once there are people in it. Nobody sees anybody else’s data.',
          addCompany: 'Accounts are the companies you sell to, and the last stages of the pipeline mean nothing without at least one. Add the ones you already talk to, with a contact address, before you need them. Recording what an account is looking for lets the fitting lead surface later instead of being remembered by luck.',
          assignMentorship: 'This is the moment the pipeline starts: one rep, one lead, and from then on a shared history of calls, notes and stage changes. Create the first deal as soon as both sides exist — an owner that turns out wrong is easy to change. Every board, report and reminder is built on these deals.',
          firstInteraction: 'A logged interaction — a call, an e-mail, a meeting — is how the team remembers what was said. The first one matters most: it is what a colleague reads before taking a lead over, and what the reminder job measures silence against. Log it right after the conversation. This step is optional: it is a milestone, not part of the setup.',
          setStageSlas: 'A service level here is your answer to “how long may a lead wait at this stage before we have let them down?”. It changes nothing automatically; it makes waiting visible, so a lead stuck at one stage for three weeks surfaces instead of quietly ageing. Start with the two or three stages where leads actually get lost and leave the rest empty.',
        },
      },
      // Lead attribution on /admin/analytics (#2421). `cohortTotal`/`cohortHired`
      // are the shared column headers of both the attribution and the cohort
      // table, so overriding them dresses the two consistently. `cohortHired` is
      // only a FALLBACK on the attribution table: a tenant that named its own
      // finished stage sees that name instead (#1882).
      // A rep's own /account page (#2558): the e-mail preference groups, the
      // notification categories and the activity-tracking consent all named
      // mentors. The group KEYS (mentorship_lifecycle…) are storage and stay.
      emailGroups: {
        direct_messages: { desc: 'A real person wrote to you: an in-app message, or a colleague’s e-mail to you directly.' },
        mentorship_lifecycle: { name: 'Lead milestones', desc: 'A lead you own changed — requests, decisions and assignments.' },
        digests: { desc: 'Periodic roll-ups: unread messages, daily activity, the weekly rep digest.' },
        inbound_requests: { desc: 'Someone is asking something of you: a contact form, a demo request, a join request.' },
        surveys: {
          desc: 'Short surveys sent at a stage or on a schedule: one link, no login.',
        },
      },
      account: {
        deleteMenteesLeft: 'You still own {n} active lead(s). Deleting your account also deletes their records with you: notes, tasks and meetings. Ask your organization admin to hand them over first, or delete anyway.',
        notifCategories: { mentorship: 'Lead updates' },
        expertiseHint: 'One per line or comma-separated — used to route leads to you',
        capacity: 'Lead capacity',
        capacityHint: 'Max leads you can own at once (blank = no limit)',
        activeMentees: '{count} / {capacity} active leads',
        acceptingMentees: 'I can take on a new lead',
        selfMatchLimitHint: 'How many leads may pick you themselves (directory request or your link). Blank = same as your capacity. Admins can still assign you up to your capacity. A personal preference, never a plan limit.',
      },
      consent: {
        items: {
          activityTracking: {
            desc: 'Allow recording which pages you visit and how long you spend, so your admins can see a detailed activity report. Off by default; only in-app navigation is recorded — never keystrokes or page content. If you turn this off, everything recorded so far is deleted.',
          },
          mentorDirectoryVisibility: {
            title: 'Listing in the contact directory',
            desc: 'Show my profile in the directory of contact people. Shown: name, expertise, languages, capacity status and bio — never your e-mail, phone or lead list. You can withdraw at any time; your card disappears immediately.',
          },
          aiInteractionSummary: { desc: 'Allow your rep to generate an AI summary of the interaction log they keep about your deal. Only the log text is sent to the AI provider — never files or contact details. Off by default. If you turn this off, the summaries and suggestions made so far are deleted.' },
        },
      },
      settings: {
        reminderDaysHint: 'Remind a rep after this many days without a logged interaction',
        weeklyDigest: 'Send the weekly rep digest',
        outcomeAutoSendHint: 'Off by default. When off, reaching an outcome stage notifies the rep and prefills a draft they read, edit and send. When on, the templated message goes to the lead without review — a rejection cannot be recalled.',
        require2faAdminsMentors: 'Required for admins and reps',
        retentionMonthsHint: 'Leads inactive and unassigned for longer than this are flagged stale for manual GDPR review. Nothing is deleted automatically.',
        notificationBlackoutDatesHint: 'Days your team is off, as YYYY-MM-DD separated by commas (for example 2026-12-24, 2026-12-31). E-mails, push notifications and chat messages raised on such a day wait for the next working day; nothing is dropped. In-app notifications and security notices are never held.',
        require2faAllHint: 'Every role, account logins included, is held at the setup gate until it enrols.',
        boardWipLimitHint: 'How many leads a pipeline column may hold before its count turns amber on the board. It is a hint about where work is piling up and never blocks a move. 0 switches the warnings off completely. One number rarely fits every stage: a first-contact column is meant to be deep, while forty leads waiting for a proposal are forty people waiting on you. Any stage can override it under “Stage service levels” below.',
      },
      peopleImport: {
        // The import card (#2552 review): the second mode is the legacy people
        // importer, shown next to the account import; it creates MENTEE rows — a
        // MARKETING org's leads — so the card says people.
        bulkImport: 'Bulk import people',
        importModeMentees: 'People (leads)',
      },
      // A promotion to rep and the person's own open lead records (#1506).
      promotionRelations: {
        title: 'This person is still a lead in open records',
        relationLine: 'Owned by {mentor} · {stage}',
        options: { KEEP: 'Leave them as they are — the person is a rep and a lead at once' },
      },
      // The report registry (#1903): the mentorship-only reports are refused for
      // a tenant without `mentorship`, but the column labels are shared.
      reports: {
        mentoringTime: { title: 'Time given', description: 'Per rep: people met, meetings held and the hours they add up to, by planned length.' },
        mentorWorkload: { title: 'Rep workload', description: 'Active deals per rep and how many reached the final stage.' },
        weeklyReportCompliance: { description: 'Owed, handed-in, missing and late weekly reports per person this term.' },
        col: { mentor: 'Rep', menteesMet: 'Leads met', intern: 'Person' },
        role: { MENTOR: 'Sales rep', MENTEE: 'Lead' },
      },
      adminAi: { taskNames: { mentor_match: 'Sales rep match ranking', profile_enrich: 'Sales rep profile suggestions' } },
      analytics: {
        subtitle: 'Funnel, rep workload and activity insights',
        totalRelations: 'Deals',
        cohortTotal: 'Leads',
        cohortHired: 'Won',
        sourceConversionTitle: 'Conversion by source',
        sourceConversionEmpty: 'No sources yet — assign leads a source to see conversion per source.',
        sourceUnsourced: '{n} lead(s) have no source and are not shown above.',
        // #2573: the drop-off card lists the MARKETING loss reasons (PRICE,
        // COMPETITOR, …) — a sales admin reads lost deals, not drop-offs.
        aging: {
          dropReasonsTitle: 'Loss reasons',
          dropReasonsEmpty: 'No lost deals recorded yet.',
          oldestStuck: 'Leads waiting longest',
          distinctCandidates: 'distinct leads',
          countsHint: 'Measured from completed stage transitions: a lead that re-enters a stage is counted once per visit, and one that has not left it yet is not counted at all. The funnel above shows how many are in the stage right now.',
        },
        funnelKpi: {
          capacity: 'Rep capacity',
          capacityHint: 'Active leads against the ceiling each rep set. Status comes from the same rule the assignment screen uses.',
          mentor: 'Rep',
          population: 'Completed journeys only: {completed} of {considered}. Leads still moving through the pipeline have no end date and are left out rather than counted as fast.',
        },
        mentorWorkload: 'Rep workload & outcomes',
        interns: 'members',
        trendNewRelations: 'New deals',
        cohortInteractions: 'Interactions / lead',
        conversion: 'Won rate',
        hired: 'won',
        benchmarkConversion: 'Won conversion',
        cohortAvgDays: 'Avg. days to won',
      },
      // #2573: the reason dialog shown before a deal moves off the funnel.
      dropoff: {
        dialogHint: 'This stage is off the normal path — a reason keeps the loss analytics meaningful.',
      },
      // The company list (#2426, story #2394). A marketing tenant's companies
      // are the ACCOUNTS it sells to: the relation counter is a deal, a
      // CompanyNeed is what the account needs, and a company login follows its
      // leads. "Companies" itself stays — the Company model is the account
      // master in both products, and the nav says the same word.
      //
      // This is the WHOLE of `companiesPage` whose English still reads like the
      // internship product ("…their internship needs", "mentorships",
      // "positions", "its linked candidates"). Every other key in the namespace
      // is either neutral (title, search, the failure toasts) or names a field
      // that means the same thing in both products, so it is left alone — an
      // overlay entry that changes nothing is noise the next reader has to
      // re-derive.
      // The account detail page (#2560): the funnel records are deals owned
      // by a rep, and a CompanyNeed is what the account needs.
      companyDetail: {
        sections: { funnel: 'Deals', needs: 'Open needs' },
        accountNotes: { title: 'Notes on this company', empty: 'Nothing noted yet. Calls, e-mails and meetings with the company itself go here; those with a lead go on the lead.' },
        funnel: {
          person: 'Lead',
          owner: 'Rep',
          empty: 'No deals on this account yet.',
          continues: 'Continues an earlier deal owned by {name}',
        },
        needsEmpty: 'No needs recorded.',
        // The external id is what the usage feed keys on (#2560) — a MARKETING-only notion.
        externalId: { hint: 'The id this account carries in the product you sell. It is how usage data finds this account, so it must be unique within your organization.' },
      },
      companiesPage: {
        exportSheet: 'Companies',
        subtitle: 'Manage the companies you sell to and what each one needs',
        addLoginHint: 'Create a read-only login for a company to follow its linked leads.',
        mentorships: 'deals',
        positions: 'needs',
        openPositions: 'Open needs',
        // The delete dialog (#2441) is this page's THIRD dialog, and the same
        // acceptance covers it: it names the dependants of the account being
        // deleted, so a marketing admin was reading "1 mentorships" and "1 open
        // positions" one click before an irreversible action.
        //
        // Three of the twelve labels are overridden, for the same reason as
        // above — the rest name the same thing in both products
        // (`entitlements`, `needAlerts`, `projects`, `users`, `fromInquiries`)
        // or belong to the `placements` capability a MARKETING tenant does not
        // carry (`requisitions`, `interviewRequests`, `offers`, `placements`),
        // and are left alone rather than translated speculatively.
      },
      // The two DIALOGS /admin/companies opens are part of that page, so the
      // acceptance ("no mentorship word on /admin/companies") covers them: the
      // create/edit form — whose empty-state CTA is the first control a day-one
      // tenant clicks — and the premium-features modal behind the Sparkles
      // button on every card. Only the keys whose English still names the
      // internship product are overridden; the rest of both namespaces is field
      // labels that mean the same thing in either product.
      companyForm: {
        quota: 'Need quota',
        needs: 'Account needs',
      },
      entitlements: {
        subtitle: 'Enable premium features for {name}. Rep and lead features are always free.',
      },
      // The stage board (#2427): every card is a lead owned by a rep, the pair
      // is a deal.
      //
      // Stage NAMES need nothing here, deliberately: a MARKETING org is
      // provisioned with MARKETING_FUNNEL (provisionStagePreset), whose stages
      // carry their own en/tr/de labels; the stored (single-language) copy is
      // read back in the viewer's locale by localizeResolvedStageLabels()
      // (src/lib/programTemplates.ts, #2710). A second
      // translation layer for stage names is exactly what #2427 rules out.
      adminBoard: {
        subtitle: 'Every lead across every rep — drag a card to change its stage, or open it to change the stage there',
        searchPlaceholder: 'Find a lead or rep...',
        wipSaturated: 'Every column on this board is over its work-in-progress limit, so the amber warning no longer points anywhere and is hidden. Set a limit that matches how this pipeline actually runs — one number for the board, or one per stage.',
        groups: { pre: 'Leads', internship: 'Deals', custom: 'Funnel' },
      },
      // PersonHoverCard is shared chrome, but the board opens one on EVERY
      // card's owner chip (hover, tap or keyboard focus), and it announces the
      // person's role — so "Mentor"/"Mentee" are on the very screen #2427
      // names. These are the same two words `dashboard.mentors`/`mentees`
      // already rename, so the decision is not a new one. The rest of the
      // namespace (admin/company/source, "Open profile", "Message") is neutral
      // and left alone.
      personCard: { roleMentor: 'Rep', roleMentee: 'Lead' },
      // The sales rep's surface at /sales (#2580). It exists only in a vertical
      // without mentorship, and the board it renders is the mentor board, so
      // the few mentor.* strings that board reads are dressed here too — they
      // are never shown by a mentor shell in this vertical, which has none.
      panel: {
        sales: 'Sales',
        mentor: 'Rep Portal',
        mentee: 'Lead Portal',
      },
      sales: {
        dashboard: { title: 'Your sales pipeline', subtitle: 'Your own leads and accounts, and what needs you today.' },
        stats: { open: 'Open leads', accounts: 'Accounts' },
        records: {
          title: 'My leads',
          empty: 'No leads on your board yet. Create one with “New lead”, or an admin — or the default lead owner setting — assigns them to you.',
          person: 'Lead',
          company: 'Account',
        },
        accounts: {
          title: 'My accounts',
          subtitle: 'The accounts behind your own leads.',
          emptyTitle: 'No accounts yet',
          empty: 'None of your leads is linked to an account yet.',
          name: 'Account',
          records: 'Your leads',
          back: 'My accounts',
        },
        lead: { back: 'My leads', company: 'Account' },
      },
      mentor: {
        boardSubtitle: 'Your leads by stage — drag a card to move it, or open it to change the stage there',
        menteeBoardSearchPlaceholder: 'Find a lead...',
        noMatchingMentees: 'No leads match this filter',
        dashSubtitle: 'Here\'s an overview of your leads and interactions',
        activeMentees: 'Active Leads',
        myMentees: 'My Leads',
        currentRelationships: 'Current active deals',
        noActiveMentees: 'No active leads assigned',
        exampleLogNote: 'Discussed progress on the current proposal and next steps for the deal.',
        goToMenteeToLog: 'Go to a lead\'s detail page to log an interaction',
        interactionSearchPlaceholder: 'Search subject, notes or lead...',
        menteeDormantMatchOne: '1 dormant lead matches this filter and stays hidden.',
        menteeDormantMatchMany: '{n} dormant leads match this filter and stay hidden.',
        menteesSubtitle: 'All your deals',
        noMenteesAssigned: 'No leads assigned yet',
        noMenteesHint: 'Add your first lead or share your application link to start.',
        interactionLogsSubtitle: 'All your logged interactions with leads',
        backToMentees: 'Back to leads',
        addMentee: 'Add Lead',
        newMentee: 'New Lead',
        menteeCreated: 'Lead created',
        setPwLinkHint: 'We emailed the lead a link to set their password and activate their account. If it doesn’t arrive, share this link with them directly:',
      },
      // The day-one empty states of the same two screens (both rendered by the
      // pages #2426/#2427 name, so the acceptance "no mentorship word on
      // /admin/companies or the board" is not met without them): a fresh tenant
      // reads these before anything else, so they must not explain internships.
      firstRun: {
        title: 'Welcome — three steps to your first deal',
        subtitle: 'Your organization is ready. Here is the shortest way to a working pipeline.',
        step1Title: 'Import your list',
        step1Body: 'Upload your leads as an Excel or CSV file. You see row by row what will be created before anything is saved.',
        step2Title: 'Add a lead',
        step2Body: 'One company and one contact. That is enough to start.',
        step3Title: 'Invite your team',
        step3Body: 'Sales reps get their own view with their leads and tasks.',
      },
      emptyStates: {
        mentorship: { adminBody: 'A deal connects one rep with one lead. From then on the board, the reminders and the reports follow the two of them.' },
        board: {
          adminCta: 'Add a lead',
          adminBody: 'Every deal shows up here as a card, in the stage it has reached. Add the first leads and their cards appear as soon as a rep owns them.',
          // The rep's own board on /sales (#2580).
          mentorBody: 'Leads you add yourself, or that are assigned to you, appear here as cards.',
        },
        companies: {
          adminBody: 'Companies are the accounts you sell to: once one exists you can attach what it needs, its contact people and the deals open against it.',
        },
        candidates: {
          title: 'No leads yet',
          adminBody: 'Every lead you add or import lands in this list, together with their rep, account and stage.',
          adminCta: 'Add a lead',
        },
        requisitions: {
          companyBody: 'A requisition tells the reps which position you are hiring for, how many people you need and which skills matter. Create one and matching people can be proposed to you.',
        },
        interviewRequests: {
          mentorBody: 'When an account asks to meet one of your leads, the request appears here with the proposed times, and you arrange the meeting from there.',
        },
        weeklyReports: {
          menteeBody: 'A weekly report is a short note about what you did, how long it took and what is blocking you. Write the first one in the form above so your contact person can comment on it.',
          mentorBody: 'Weekly reports appear here as your lead submits them, newest first, and you can approve one or ask for changes. Nothing has been submitted yet.',
        },
        documents: {
          mentorBody: 'Your lead has not uploaded anything yet. Their contracts, order forms and certificates appear here as they arrive, with the version history kept.',
          menteeBody: 'This is where your contracts, order forms and certificates live. Upload the first one below and your contact person can see it right away.',
          adminBody: 'Documents uploaded for this lead, such as proposals and contracts, are listed here with their version history. Upload the first one below.',
        },
        portalGoals: {
          title: 'No contact person assigned yet',
          menteeBody: 'Goals, evaluations and weekly reports all belong to a deal, so they open up once an admin assigns you a contact person. A complete profile makes that faster.',
        },
        todos: {
          body: 'This list holds the to-dos of your leads, what a colleague gives you and whatever you add yourself. Write the first line in the box above.',
        },
        candidatesArchived: {
          body: 'Leads you archive are kept here instead of being deleted, so a closed record can always be reopened. Nobody has been archived yet.',
        },
        documentTemplates: {
          body: 'These are the template files you upload yourself, alongside the curated library. Upload one and it becomes available to the whole team.',
        },
      },
      landing: {
        // The lean marketing landing (#2500): the sections that survive for a
        // MARKETING host — hero, chips, feature cards, the funnel diagram, "and
        // more", transparency, CTA — re-worded for a sales team. The internship
        // argument (role picker, free core, stories, FAQ) is not rendered for
        // this vertical; its keys are overlaid only so the leak ratchet in
        // scripts/check-i18n.ts can stay at zero for the whole namespace.
        fPipelineT: 'Pipeline tracking',
        fPipelineD: 'Every lead on one board, from new to won or lost — drag-and-drop stages, a deadline per stage with overdue flags, and a full history of who moved what and when.',
        fCompanyT: 'Accounts & contacts',
        fCompanyD: 'Track the companies you sell to and the people inside them — add a new account and its lead in one step, log what each account needs, and see every open deal against it in one place.',
        fCommsT: 'Communication',
        fCommsD: 'Meeting invites with RSVP, in-app messaging on every deal, single and bulk emails, announcements, per-category notification preferences, reminders and a weekly digest.',
        fDocsT: 'Documents & templates',
        fDocsD: 'Versioned uploads on any lead or account, a multilingual template library for proposals and follow-ups with in-app preview and PDF export.',
        fAnalyticsT: 'Analytics & insights',
        fAnalyticsD: 'Conversion funnel, time and ageing per stage, deals per rep and their outcomes, six-month trends with a date-range selector.',
        fPrivacyT: 'Access & privacy',
        fPrivacyD: 'Role-based access, two-factor authentication, email verification, an activity log, and a full GDPR toolkit: consent, retention reminders, erasure and one-click data export.',
        fPlatformT: 'A pleasant place to work',
        fPlatformD: 'Three languages (EN/TR/DE), dark mode, adjustable font size, global search, and installable as an app (PWA) with offline support.',
        pipelineTitle: 'From first contact to closed deal',
        pipelineNote: 'Not every lead closes: lost deals are recorded too, so the funnel tells you the truth.',
        stageApply: 'New lead',
        stageInterview: 'Contacted',
        stageInternship: 'Proposal sent',
        stageHired: 'Won',
        ctaTitle: 'Ready to see every deal in one place?',
        ctaSubtitle: 'Set up your pipeline in minutes — your team signs in with an invitation.',
        ctaMentee: 'Sign in',
        trans5T: 'Consent as a mechanism',
        trans5D: 'Customer data is shown to nobody outside your team; every consent is recorded with its version and revocable at any time. Email and phone never appear on any public page.',
        badge: 'Marketing CRM · Track leads · Close deals',
        heroTitle: 'Every lead, every conversation, every deal —',
        heroAccent: 'in one pipeline.',
        heroSubtitle: 'Track your customers from first contact to close. See where every deal stands, who touched it last and what to do next — instead of piecing it together from a spreadsheet.',
        featuresTitle: 'Everything your team needs to close',
        becomeMentor: 'Want to join as a sales rep?',
        fMentorT: 'Rep self-service',
        fMentorD: 'Reps add their own leads, log meetings, feedback, emails, calls and WhatsApp chats, keep private notes, and get a needs-attention queue on their dashboard — admins can do it all too.',
        fGrowthD: 'Deal projects with task lists and progress, personal goals, structured interim and final evaluations in both directions, and built-in Q&A between lead and rep.',
        roleMentor: 'Sales rep',
        roleMentee: 'Lead',
        heroModel: 'One price per user — no hidden add-ons.',
        freeCoreBody: 'Messages, meetings, goals, evaluations and the whole pipeline are part of every plan — billed per user, with no hidden add-ons.',
        liveMentors: '{n} sales reps',
        liveWaiting: '{n} leads waiting for a rep',
        pickMenteeT: 'I am looking for a solution',
        pickCompanyD: 'Meet the lead through the rep who has worked with them for months.',
        audCompanyTitle: 'Meet the lead through the sales rep who worked with them for months, not through a CV.',
        audCompanyMetaDescription: 'Follow your leads from day one and decide from months of written record instead of two calls.',
        audCompanySubtitle: 'Follow your leads from day one and make the decision from a written record spanning months instead of two calls. We are in a pilot: we open the account, we charge nothing, there is no contract.',
        audCompany1T: 'Where is your lead, and how is it going?',
        audCompany1D: 'One screen shows every lead linked to your account: which stage they are at, who their sales rep is, and the shape of the funnel. Meeting notes and goals are kept by the rep; you read the status and the rep’s periodic evaluation. You do not get write access — so the side keeping the record stays impartial.',
        audCompany2D: 'The process runs on a single line: deal starting → deal in progress → ready to close → won. You get to know the lead through months of real work rather than one call performance.',
        audCompany3D: 'The lead already has a sales rep: someone who sets goals, meets them regularly, writes down their progress and produces periodic evaluations.',
        audCompany4T: 'A lead report card with a sales rep’s name on it.',
        audCompany4D: 'For every lead who starts a deal with your account, their sales rep files two evaluations — interim and final — with a score and a written comment under four headings: technical, communication, reliability, growth. Next to it sit the real project tasks the lead completed. The report card is the product of time spent together: the pool is where you meet someone, not where you decide. Account access to evaluations is a premium permission and is opened by hand today.',
        stories: {
          joinHint: 'Want to see how your own leads would look in here?',
          roles: {
            mentor: 'Sales rep',
            mentee: 'Lead',
          },
        },
        faqMentee5A: 'A lead never pays anything. The team that follows up with you pays per user — we sell them the software, not your data.',
        faqCompany1A: 'We open the account and connect your current leads ourselves; we do not send you a link until there is at least one real lead in the panel.',
        ctaMentor: 'Apply as a sales rep',
      },
      // The public feature catalogue (#2475). `/features` renders whatever
      // getFeatures() returns for this vertical; the cards themselves are
      // filtered by capability in src/lib/features.ts, and what is left here is
      // the frame plus the four core cards whose wording still said
      // "mentor"/"mentee"/"mentorship" although the feature itself is core CRM.
      featureCatalog: {
        title: 'Everything {product} can do',
        subtitle: 'The full feature catalogue — from first contact to a closed deal, for your whole team.',
        categories: { tracking: 'Pipeline & leads', collaboration: 'Working together', companies: 'Accounts & growth', insights: 'Insights' },
        items: {
          calendar: { d: 'Meetings, follow-up days, trial ends and stage deadlines in one calendar — month, week, day or a plain upcoming list, with the upcoming list as the default on a phone. Subscribe to it from your own app with a personal, revocable link, and every meeting invitation arrives with a .ics attachment. Any view downloads as a .ics file for the range on screen, and prints as a clean sheet for the wall.' },
          reportSegments: { d: 'Define your own attributes — region, industry, team, a start date read as tenure — import them from Excel or CSV, and slice the pipeline and lead-source reports by them, side by side or one segment at a time. Segments under five records are always combined into one named row, so no one can be singled out and the totals still add up.' },
          whiteLabel: { d: 'Brand name, logo, colours and support contact are stored for each organisation, and tenant branding is applied across the product — every screen after sign-in and every e-mail your team and your leads receive. A verified own domain can open on the tenant’s own welcome page instead of ours.' },
          integrations: { d: 'Your own systems can read leads, deals, interactions, meetings and accounts, write leads, stage moves and interactions back, and receive signed webhooks when something changes. Keys are scoped per resource and bound to your organisation, every list pages with a cursor, and the whole contract — with a written deprecation policy — is public on the developer page.' },
          stageAutomation: { d: 'When a lead enters or leaves a stage, run fixed steps: notify the rep, send a ready-made e-mail, set a stage deadline, ask for a document, add a tag. Before switching a rule on, replay it against your real stage history to see exactly who it would have reached — and every run is logged, step by step.' },
          // `messaging` carries no capability tag — a shared inbox is core CRM
          // and MARKETING has it — so the capability filter cannot reach this
          // card, and its wording was the last place a marketing visitor read
          // the internship relation model on /features: "per-mentorship
          // threads". The thread is per pipeline record, which is a deal here.
          messaging: { d: 'A unified inbox with a thread per deal, attachments and email mirroring you can reply to — answer the notification from your mail app and it lands back in the thread. Messages arrive live while the inbox is open, and can notify your device even when the app is closed. A half-written reply is kept per conversation until you send it, and you can see when the other person is writing. The answers you give over and over live in a shared pool of canned responses — written once in English, Turkish and German, inserted in your own language, one click.' },
          videoCalls: { d: 'Start a call with a lead, an account team or a chat in one click and hold it in a side panel next to their record, on our own Jitsi tenant — no accounts, no install, and no time limit. If a call has to fall back to the free public room, the panel says so before anyone joins, with a one-click way to keep talking. The link is emailed to everyone invited and works in any browser.' },
          externalGuests: { d: 'A meeting is not always only your own team. Type any email address into the scheduler and that person is invited to the same room with the same Yes/No buttons — no account, no sign-up, and an .ics for their own calendar. You see who accepted, and an invitation sent to the wrong address can be withdrawn, which stops its link working.' },
          // `ownWorkspace` is untagged (a mentor's own mentees are the same
          // promise), so the rep's version of it is a sentence here (#2580).
          ownWorkspace: { t: 'A workspace for every sales rep', d: 'Each rep signs in to their own book: their leads and accounts, the follow-ups and trial ends that are due, their own board — and a quick way to log the call they just made. Another rep\u2019s deals, or another organization\u2019s, are not a hidden tab away; they simply do not exist on that page.' },
          inviteLinks: { d: 'Invite someone whose address you do not know: leave the field empty and a single-use, 7-day link is minted to hand over in person. Whoever registers with it is connected to the sender straight away, and a private note keeps a wall of links legible.' },
          pricing: {
            d: 'The price list is on the website, not in a quote: plan bands, admin seats, the overage rate and every add-on. One metering unit — the active deal — so sales reps and leads are structurally unbillable, and the page states what is never metered at any tier.',
          },
          rematch: {
            t: 'Ask for a different contact person',
            d: 'A lead whose deal is not working out with their rep can ask the team for a different contact person, with a reason category and an optional note. The current deal stays fully live until an admin decides, the swap happens in one step so nobody is ever left without a contact person, and the outgoing rep is told the deal was handed over — never what was written about them.',
          },
          activityReport: {
            d: 'Consent-based lead activity digests for sales reps and admins: logins, time on site, pages visited and completed to-dos.',
          },
          menteeOwnProject: {
            d: 'A lead is not only assigned to projects — they can start one. Creating a project from the portal makes the creator its owner: they edit every field and run its to-dos. Their own project starts private, so it is a team of one until an admin adds someone or publishes it to the public showcase — from then on the owner grows the team by approving join requests.',
          },
          menteeInsights: {
            d: 'The activity summary a lead’s sales rep and team read is also theirs to read, on their own page in the portal: goals, meetings, interactions, stage moves and messages, plus time on site and visited pages while activity tracking is on. No comparison to anyone else, no score, and never a paid feature.',
          },
          publicProfiles: {
            d: 'Leads and sales reps can opt in to a public, PII-free profile page — and when its link is shared on LinkedIn, WhatsApp or Slack, it unfurls into a branded card with name, role, location and top skills.',
          },
          interviewRequests: {
            d: 'Accounts shortlist leads per requisition and request interviews; the team or the assigned sales rep reviews each request before scheduling.',
          },
          aiPackage: {
            d: 'CV feedback and interview prep for leads, interaction-log summaries for sales reps, AI-assisted assignment, and themes across evaluation comments and weekly-report blockers for admins — each theme linked to the rows behind it. All consent- and quota-gated.',
          },
          matchingRules: {
            d: 'Decide what makes a good sales rep assignment — skills, language, field, city, time zone, capacity — and how much each counts, mark the non-negotiables, and never assign a person to their own manager or a past contact person. A dry run shows who would be assigned to whom before you commit, and names the rule that is too tight. Every score explains itself rule by rule.',
          },
          matchQuality: {
            d: 'Every sales rep suggestion the platform makes is recorded with the position it was shown at, and a one-click dismissal asks why — wrong field, no capacity, language, already assigned. The analytics page then answers the question every team owner eventually asks: how often is the suggestion actually taken, and does the top-ranked rep really get picked? The suggestion stays a suggestion — a person always decides.',
          },
          selfServe: {
            t: 'Self-serve lead intake',
            d: 'Leads sign up on their own, complete onboarding and request a contact person; admins approve from a queue.',
          },
          outcomeComms: {
            d: 'When a deal ends, the portal says where things stand and what to do next instead of quietly changing a status, and the sales rep is handed a ready-to-edit message rather than a blank page. Automatic sending is off by default — a person reads every rejection before it goes out. A lead who finds what they need elsewhere is not treated as a failure, and gets its own wording.',
          },
          joinRequests: {
            d: 'Public projects accept join requests the owner approves in one click, and everyone — lead, sales rep or admin — has a personal invite link that records who brought a newcomer in.',
          },
          todos: {
            d: 'Everything someone has to do in one place: what their sales rep handed them, what their projects need, the open project goals they can claim, and what they wrote for themselves — finished ones archived rather than deleted. A to-do from the shared, multilingual pool stays linked to it: reword the pool entry once and it changes for everyone who has it, in each person’s own language. Each to-do can carry a due date: the soonest come first and undated ones last, a late one is marked “overdue” in words as well as in colour, and a sales rep or admin can read one list of everything their people are carrying.',
          },
          dualRole: {
            d: 'A sales rep can be a lead too. Someone who looks after others may still need a contact person themselves — give a rep a rep of their own and the lead portal opens up next to their sales pages, with a view switch in the sidebar to move between them. Admins can put anyone on either side of a deal; nobody can be paired with themselves.',
          },
          weeklyReports: {
            t: 'Weekly lead reports',
            d: 'Leads write a weekly report, keep drafts and print their diary; sales reps review each submission, approve it or request changes. Missing reports surface in the rep attention queue and a weekly reminder; coordinators get a term-wide compliance matrix with a one-click reminder, an XLSX export and a printable report booklet per lead.',
          },
          newsletter: {
            d: 'Short, emoji-led issues of CV and interview advice, written once in English, Turkish and German and sent to each reader in their own language. Send by hand or on a weekly, fortnightly or monthly schedule; sales reps get a coaching angle on the same issue, every send is kept on the record, and one press unsubscribes.',
          },
          groupSessions: {
            d: 'Publish a kickoff briefing, an office hour or an info session to a team or the whole organisation. People register for a place; past the cap they join a waitlist and move up automatically — and are told — when someone cancels. The host records who attended, and each participant sees their own record.',
          },
          mentorSelfApply: {
            t: 'Self-serve sales rep applications',
            d: 'Anyone can apply to become a sales rep without an account; admins review, take into review, approve or reject from a queue, and approval creates or upgrades the rep’s account automatically.',
          },
          offers: {
            d: 'Create, preview and send an offer from a lead’s deal card in three steps; the lead accepts or declines (with a reason) from their portal, sees a persistent decision state, and overdue offers expire on their own — every step logged and notified. An admin offer index answers what is still outstanding, what expires this week and what was declined, and why.',
          },
        },
      },
      // /pricing (#2475). The marketing price list is the host organization's
      // data (#2927, src/lib/marketingPriceList.ts); the internship
      // sections stay hidden there (see src/app/pricing/page.tsx) and these
      // strings frame the page for a sales team.
      pricing: {
        heroBadge: '{product} pricing',
        heroTitle: 'One price per user, no surprises',
        heroSubtitle: 'Plans for sales teams, billed per user. No hidden add-ons — and if you would rather run it yourself, the code is open source.',
        discountsTitle: 'What is already true',
        freeTitle: 'Billed per user, no surprises',
        freeBody: 'Plans are billed per user on the sales team. There are no hidden add-ons — every plan and its limits are listed on this page.',
        neverMetered: {
          messaging: 'Messages between sales rep and lead',
          portal: 'The lead portal',
        },
        planDesc: {
          employer_free: 'A brand page and answering a rep-approved shortlist.',
        },
        meteringCounted: 'Counted: a deal in ACTIVE state with any logged activity during the calendar month.',
        meteringNeverCounted: 'Never counted: sales reps and leads. They are not a unit we can meter.',
        employerSubtitle: 'A separate wallet, bought by a different buyer. Nothing here changes what a team pays, and nothing an account pays reaches the lead side.',
        faq1Q: 'Do sales reps or leads ever pay?',
        faq1A: 'No, and not as a policy we could quietly change — they are not the metering unit. There is no rep seat and no lead seat to sell.',
        faq2A: 'One sales rep assigned to one lead, in ACTIVE state, with at least one logged activity in that calendar month. A deal you paused is not counted, and a deal that finished stops counting the month it finishes.',
        ctaMenteeT: 'I want a sales rep',
        ctaMentorT: 'I want to work leads',
        ctaMentorA: 'Apply as a sales rep',
      },
      bulkInvite: { roleMentee: 'Lead', roleMentor: 'Sales rep', inputPlaceholder: 'ada@example.com\nlinus@example.com,Linus Torvalds,MENTOR' },
      assignMentor: {
        label: 'Assign a rep',
        chooseMentor: 'Choose a rep…',
        alreadyAssigned: 'This lead already has a rep.',
        suggestHint: 'Suggest the best rep (AI-assisted when available)',
        noSuggestion: 'No available rep to suggest.',
        confirmAtCapacity: 'This rep appears to be at capacity. Assign anyway?',
        confirmNotAccepting: 'This rep has said they are not taking new leads. Assign anyway?',
      },
      roleChangeEmail: {
        subjectMentor: 'Your account is now a sales rep account',
        subjectMentee: 'Your account is now a lead account',
        headingMentor: 'You are a sales rep now',
        headingMentee: 'Your account is now a lead account',
        bodyMentor: 'An administrator converted your account to a sales rep account. You were signed out of all devices; when you sign in again you will land in your sales workspace. Your existing deals and history are untouched.',
        bodyMentee: 'An administrator converted your account to a lead account. You were signed out of all devices; when you sign in again you will land on your account page. Your existing deals and history are untouched.',
      },
      // /admin/settings renders two editors of its own (#2558): the evaluation
      // criteria and the stage service levels. Named for a sales team, not
      // hidden — hiding one is a capability decision, not a string.
      evaluationFramework: {
        subtitle: 'What a deal is scored on. Leave these as they are and the built-in criteria stay in force; define your own and they replace them everywhere evaluations are written and read.',
        onMentee: 'What a rep scores a lead on',
        onMentor: 'What a lead scores a rep on',
      },
      slaQueue: {
        colOwner: 'Rep',
        levelMentor: 'Rep told',
        complianceDefinition: 'Of the stage moves made in the period out of a stage that has a service level, the share made before that service level elapsed — measured from when the lead entered the stage, in calendar days, against the service levels configured today. Leads in the re-engagement pool and stages whose clock is stopped are not counted.',
        colName: 'Lead',
      },
      stageSla: {
        escalateHint: 'Escalate after: if a stage is still overdue this many days after its deadline passed, the organisation’s administrators are told too — once. Leave it empty and only the rep is reminded, as before.',
        scopeMentor: 'Rep',
        allMentors: 'Every rep',
        overrideHint: 'You are editing an override. For these records it beats the organisation’s number — rep and cohort together, then rep, then cohort, then the organisation. Leave a stage empty to inherit. An empty escalation inherits too; board limits stay organisation-wide.',
        sourceMentor: 'this rep',
        sourceMentorCohort: 'this rep in this cohort',
        subtitle: 'How long anyone may wait at a stage before the rep is warned. Leave a stage empty and it has no rule — an organisation that sets none keeps working exactly as before.',
        calendarDays: 'Counted in calendar days, not working days: a lead waiting over a weekend still waited. This can only warn earlier, never later.',
        appliesOnMove: 'The clock is set the moment a lead lands on the stage, on every screen that moves it: the board, the lead page and bulk advance alike. A deadline you type in by hand always wins over the rule.',
      },
      // The public pages every footer links to (docs/worlds.md): the share
      // target, the public profile's wordmark and the legal/trust/accessibility
      // statements named "InternshipCRM" and described mentorships and
      // internships to a MARKETING visitor. Only the sentences that name the
      // product or its relation model are replaced; the legal substance
      // (controller, rights, retention, subprocessors) is the same codebase's.
      share: { title: 'Shared with {product}' },
      publicProfile: {
        poweredBy: '{product}',
        requestHint: 'Would you like to work with {name}? Sign in or create an account and send a request.',
        mentor: 'Sales rep',
        activeMentees: 'Active leads',
        evaluationTitle: 'Sales rep evaluation',
        evaluationByMentor: 'sales rep',
      },
      imprint: { intro: 'Who runs this {product} instance, and how to reach them.' },
      privacy: {
        intro: 'We store the information you provide in order to manage leads, accounts and deals. This notice explains what we process, why, who can see it, how long we keep it, and your rights (GDPR Arts. 13–15).',
        controllerBody: 'The controller for the personal data processed here is {operator}, the operator of this {product} instance. The postal address and any further contact details are published in the imprint.',
        controllerUnset: 'The controller is whoever operates this {product} instance; their details are published in this deployment’s imprint.',
        purposesBody: 'To operate the platform: tracking leads and accounts through the sales pipeline, assigning them to sales reps, logging interactions, scheduling and communication. When a sales rep copies this CRM’s address on an e-mail to you (BCC), or forwards your reply to it, the date, the subject and the e-mail addresses involved are recorded as an interaction on your account; the content and attachments are not stored.',
        legalBasisBody: 'Processing relies on your consent (Art. 6(1)(a)) and on the legitimate interest of running the sales process (Art. 6(1)(f)). Optional processing always requires separate consent.',
        recipientsBody: 'Depending on your role: a lead’s record and interaction history are visible to the sales rep who owns it and to administrators. Reps see only their own leads and accounts. We never sell your data. On the public home page, and only after you accept marketing cookies, the live chat is loaded from tawk.to — it receives your IP address and whatever you type into the chat. Decline, or leave the chat alone, and nothing is sent to them.',
        use: 'Your data is used only to operate the platform — pipeline tracking and communication.',
        aiBody: 'Some features can send text to an AI provider. In a conversation, a catch-up summary and a suggested reply send the latest messages with the names of the people in it, and only if everyone else whose messages are read has given a separate consent; it can be withdrawn at any time under Account → Privacy, and the generated texts are then deleted. Written survey answers are summarised without who wrote them. The other features send only dashboard totals or a text a team member typed or pasted for the purpose. E-mail addresses and phone numbers in conversations and survey answers are masked first. The request sent is never stored; some generated texts are kept, and the AI page lists which. An administrator can switch AI off for the whole organisation. What each feature sends, what it deliberately withholds and who the provider is are set out in full on the AI page.',
      },
      terms: {
        intro: 'By using {product} you agree to these terms.',
        use: 'Use the platform only for lawful customer and sales management.',
      },
      trust: {
        operatorUnset: 'This instance has not published an operator yet. {product} is open source and every deployment names its own operator in its own imprint.',
        posture: {
          dataD: 'Your data is not sold. There is no payment processor, no ad network and no data broker anywhere in the codebase.',
          crmD: 'Analytics and live chat are mounted from the public shell only, never from the application itself. A signed-in pageview would carry a lead’s name to a vendor, so it cannot happen.',
        },
        residencySelfHost: '{product} is licensed AGPL-3.0-or-later. You may run your own instance, on your own infrastructure, in your own jurisdiction, without asking permission and without paying anyone. That is the strongest data-residency guarantee this project can offer, because it removes us from the question entirely. Dual licensing is available from the rights holder, Mehmet Erşahin — a natural person, not a company.',
        freeNote: 'Nothing on this page is a paid add-on.',
      },
      accessibility: {
        intro: 'We build {product} so that a sales rep, a manager or an administrator can use it with a keyboard, a screen reader, a magnifier, or a phone held at arm’s length. This statement says which standard we measure ourselves against, how we check, what does not work yet, and who to write to when you hit a barrier.',
        scopeBody: 'The {product} web application served from this deployment: the public pages, the sign-in flow, and the rep and admin areas behind it. It does not cover files that users upload, e-mail as rendered by someone else’s mail client, or the third-party services named further down.',
        evidence: {
          dragAlternative: 'A stage can be changed without drag-and-drop: every card on the pipeline board links to the deal, and the stage select there works with the keyboard alone.',
        },
        limitations: {
          thinFixture: 'The automated scan runs against the shared codebase in its default product configuration, so the screens and wording only {product} shows are not yet under the automated gate.',
        },
      },
      // /ai and the privacy notice's AI section described five features, four
      // of which live in the mentorship shells this vertical does not have.
      // What a MARKETING tenant can reach is the rep suggestion on the leads
      // list (AssignMentorInline → /api/admin/mentor-suggest), so that is the
      // one feature named. Arrays are replaced whole by the overlay merge.
      ai: {
        intro: 'This page names every feature that sends text to a language model run by a third party, says exactly what leaves our server and what deliberately does not, and — where we have not yet done something a reviewer would like us to have done — says that too.',
        tasks: [
          {
            name: 'Catching up on a conversation, and a suggested reply',
            audience: 'For the people in the conversation. A reply is a draft: only you can send it.',
            sent: 'The latest messages with their dates and the names of the people in the conversation.',
            withheld: 'Attachments. E-mail addresses, phone numbers and links in the text are masked.',
            consent: 'The consent of everyone else whose messages are read. One missing consent stops it.',
          },
          {
            name: 'Themes in written survey answers',
            audience: 'For administrators, on a survey’s results.',
            sent: 'The answers to one open question, with e-mail addresses, phone numbers and links masked.',
            withheld: 'Who wrote which answer, and any identifier from our database. Below the survey’s response floor nothing is sent at all.',
            consent: 'None is asked: the answers are sent without a name, and an administrator can already read each one.',
          },
          {
            name: 'What changed on the dashboard',
            audience: 'For administrators, on the analytics page.',
            sent: 'The totals the dashboard already shows — counts per stage, per month and for sign-ups — and the names of the stages.',
            withheld: 'Any person’s name, any per-person row and any identifier. A paragraph that cites a number the figures do not contain is thrown away, never shown.',
            consent: 'None is asked, because only totals are sent.',
          },
          {
            name: 'Writing and translating texts',
            audience: 'For the team: announcements, reusable messages and group e-mails.',
            sent: 'The text or the short brief the author typed, and in a group e-mail the author’s name and the number of recipients.',
            withheld: 'The recipients’ names and addresses. The greeting is filled in on our server.',
            consent: 'None is asked: it is the author’s own text, and nothing is sent or published without a person.',
          },
          {
            name: 'Filling in a company record',
            audience: 'For administrators, when adding or editing a company.',
            sent: 'The text about the company that the administrator pastes.',
            withheld: 'Contacts and everything else on the record. No website is read.',
            consent: 'None is asked, because the text is about a company.',
          },
        ],
        consentBody: 'Reading a conversation depends on a consent each person gives for themselves, under Account → Privacy. It can be withdrawn at any time; the next attempt simply stops, and what was generated under it is deleted. The other features read only totals, answers without a name or a text somebody typed for the purpose. No core flow needs AI, and with AI switched off every feature you already had keeps working.',
        humanBody: 'No model sets a pipeline stage, accepts or rejects anyone, makes an offer or changes an account. Every text it writes is a draft or a summary that a person reads first: nobody receives a reply, an e-mail or an announcement until someone sends it.',
        retentionBody: 'The request to the provider is never stored. A conversation summary, a suggested reply, survey themes and the dashboard paragraph are kept, so they are not generated twice while nothing has changed. They are deleted after your organisation’s retention period, and a conversation text also together with the account it was written for. Drafts, translations and company details are kept only if someone saves them. For each call we also store a metering row (which feature, when, which account) with no prompt and no output, so the monthly limit can be counted.',
        notYet: [
          'We hold no SOC 2 or ISO 27001 certification for this application.',
          'We have signed no separate data-processing agreement and no zero-retention agreement with the AI provider; we use their published commercial terms.',
          'We cannot promise a processing region — requests are served wherever the provider serves them.',
          'We have published no evaluations measuring how accurate or how biased these features are.',
        ],
      },
      programTemplates: {
        items: {
          canonical_pipeline: {
            name: 'Canonical placement pipeline',
          },
          graduate_internship: {
            name: 'Graduate programme',
            desc: 'Application, screening call, match with a host team, the programme itself with a midpoint check, and a hiring decision at the end. Eight stages, service levels and two required documents.',
          },
        },
      },
      certificate: {
        title: 'Completion certificate',
        signatureTitlePlaceholder: 'e.g. Sales rep',
        success: 'Certificate generated and saved to the lead’s documents.',
      },
      matchFeedback: {
        reportSubtitle: 'Rep suggestions over the last {n} months.',
        reportEmpty: 'No rep suggestions recorded yet.',
      },
      duplicates: {
        company: {
          counts: { mentorships: 'Leads' },
          mergeHint: 'Everything on the absorbed account (leads, contacts, notes, inquiries, offers, logins) moves to the kept one, then the absorbed account is deleted. If both have a running lead, both stay. This cannot be undone.',
        },
        noRelations: 'No deal yet',
        mergeErrors: {
          linked_by_mentorship: 'These two records are linked by a deal, so they are not the same person. Resolve that first.',
          active_mentor_conflict: 'Both records have an active rep ({a} and {b}). Close one of the two deals first, then merge — we will not decide for you which rep is the real one.',
          not_mentee: 'Only lead records can be merged.',
          placement_conflict: 'Both records have a running deal with the same rep, and a placement on each. Close one of the two first, then merge.',
        },
        title: 'Duplicate leads',
        subtitle: 'Possible duplicate records found by comparing name, e-mail and phone',
        empty: 'No possible duplicates found: the lead list looks clean.',
        possibleDuplicatesHint: 'These existing leads look like the same person. Review them before creating a new record.',
      },
      adminAvailability: {
        inZoneMentor: 'The times are in {zone}, the profile time zone of this person.',
        zoneUnsetMentor: 'This person never set a time zone, so these hours are read as {zone}. Ask them to set theirs so leads see the right time.',
      },
      availability: {
        subtitle: 'Your recurring weekly slots for lead meetings',
        zoneUnset: 'You have not set a time zone yet, so these hours are read as {zone}. Set yours so leads see the right time.',
      },
      deleteImpact: {
        labels: { needs: 'open needs', interests: 'lead interests', mentorships: 'deals', relations: 'deals', mentorshipRequests: 'requests', candidateOutreach: 'messages to leads' },
      },
      projects: {
        subtitle: 'Projects — account-backed or team-run',
        ownerMentor: 'A sales rep',
        ownerMentee: 'A lead',
        members: 'members',
        showcaseSubtitle: 'Team and account projects.',
        noPublicHint: 'Want to get involved? Ask your sales rep about projects you can join.',
        manageOwners: 'Manage owners & reps',
        roleMentorMember: 'Sales rep',
        roleMentee: 'Lead',
        addMenteeMember: 'Add a lead (with a role)',
        noMenteesToAdd: 'No leads available to add.',
      },
      weeklyReports: {
        mentorComment: 'Sales rep comment',
        commentPlaceholder: 'Add feedback for the lead...',
        printDiary: 'Print activity diary',
      },
      meetings: {
        topics: [
          'Weekly check-in',
          'Progress review',
          'Technical demo',
          'Needs discovery',
          'Proposal walkthrough',
          'Feedback session',
        ],
        scheduledCount: 'Invite sent to {n} lead(s).',
        reminderLead: {
          default: 'Organisation default',
        },
      },
      messageTemplateAdmin: {
        emailHint: 'A rep picks one next to a lead\'s e-mail address and their own mail program opens with the subject and text filled in. Placeholders: {name} (the contact), {company} (the account), {sender} (the rep).',
        subtitle: 'The replies your sales reps send over and over. Write one once, in the languages you need — a rep inserts it in their own. They are offered in support replies too.',
        newTemplateHint: 'Fill in at least one language. A rep gets the reply in their own language and falls back to English.',
      },
      orphanApplicants: {
        subtitle: 'Accounts the public application link created, whose sales rep declined and which show no other sign of life. They can never sign in and belong to nobody, so they are anonymised automatically {grace} days after the decision. Everything the sweep would take is listed here first.',
      },
      changeMentor: {
        action: 'Change rep',
        title: 'Change rep',
        context: 'Lead: {mentee} · current rep: {mentor}',
        hint: 'One step, one record. If nothing has been logged under this deal yet, the rep is corrected in place. If it has a history, the deal is closed as “rep changed” — never as completed — and the new one continues on the same pipeline stage. Notes, logs and messages stay with the deal they were written under.',
        newMentor: 'New rep',
        selectNewMentor: 'Select the new rep…',
        privacy: 'The reason and the note are recorded for the team — the note only in the admin audit log. Neither rep is shown them in the app; the outgoing rep is only told that the deal ended.',
        submit: 'Change rep',
        failed: 'The rep could not be changed.',
        sameMentor: 'That is already this lead’s rep.',
        inactive: 'This deal is no longer active — reload the page.',
        transferredResult: '{mentee} was handed over to {mentor} on the same pipeline stage. The previous deal is closed as “rep changed” and keeps its history.',
        reasons: {
          mentor_unavailable: 'The rep is unavailable',
          changed_goals: 'The lead’s needs changed',
          mentee_request: 'The lead asked for a change',
        },
        alreadyMentoredOffer: '{mentor} already handles this person. Change their rep instead of opening a second deal.',
        changeInstead: 'Change rep instead',
      },
      mentorships: {
        createdNote: 'The deal is created.',
        doubledTitle: 'More than one active rep',
        doubledHint: 'A lead has one rep at a time. Close the deals that no longer run:',
        title: 'Deals',
        subtitle: 'Assign leads to reps and accounts',
        assign: 'Assign deal',
        searchPlaceholder: 'Search by rep, lead or account...',
        none: 'No deals yet',
        mentor: 'Rep',
        mentee: 'Lead',
        selectMentor: 'Select rep',
        selectMentee: 'Select lead',
        mentorMenteeRequired: 'Rep and Lead are required',
        assignFailed: 'The deal could not be created.',
        planLimitReached: 'Plan limit reached: {usage}/{limit} active deals on the {plan} plan. Existing leads are unaffected — upgrade to add more.',
        invalidMentor: 'That rep cannot be assigned.',
      },
      company: {
        mentor: 'Rep',
        interestHint: 'Let the rep know how you feel about this lead. They’ll be notified.',
        notePlaceholder: 'Optional note for the rep...',
        interestSaved: 'Saved — the rep has been notified.',
        verifiedTitle: 'Verified by rep',
        verifiedHint: 'Rep evaluations and project work, verified through the deal.',
        verifiedEvaluations: 'Rep evaluations',
      },
      programSurvey: {
        npsQuestion: 'How likely are you to recommend us to a friend or colleague?',
        invite: {
          body: "Hi {name},\n\nWe'd love to hear how working with us has been for you — it's a quick 1-minute survey and helps us do better.\n\nThanks",
        },
        thankYou: {
          message: 'Your feedback means a lot — it helps us keep getting better.',
        },
        mentee: {
          expectations: 'How well did working with us match what you expected going in?',
          communication: 'Was communication with your contact person there when you needed it?',
        },
        mentor: {
          support: 'Was the support you received from the team enough for your lead follow-up?',
          workloadSustainability: 'Was your lead follow-up workload at a sustainable pace?',
        },
      },
      surveyCampaign: {
        reminderBody: 'Hi {name},\n\nYou have not answered our short survey yet — it takes about a minute, and every answer helps us do better.\n\nThanks',
      },
      surveyCampaigns: {
        trigger_MANUAL: 'once to everyone with an active deal',
      },
      surveyTemplates: {
        programPre: {
          q: {
            goals: 'What do you most want to get out of working with us?',
            goalsMentor: 'What do you most want your lead to get out of this?',
          },
        },
        pulse: {
          q: {
            mood: 'How is working together going right now?',
          },
        },
      },
      relationTimeline: {
        empty: 'Nothing has been recorded for this deal yet.',
        description: 'Stage moves, interactions, call attempts, meetings and notes in one chronological record.',
        actorRole: {
          MENTOR: 'the rep',
          MENTEE: 'the lead',
        },
      },
      erasure: {
        confirmDelete: 'This will permanently delete the account and its deal history. This cannot be undone.',
        confirmDeleteMentor: 'This will permanently delete the account and, with it, the closed deals this person looked after. This cannot be undone.',
        hint: "Permanently remove this lead's personal data. Anonymizing keeps their pipeline history for reporting but scrubs all identifying details and files; deleting removes the record entirely and cannot be undone.",
      },
      todos: {
        subtitle: 'Everything on your list: the to-dos of your leads, what a colleague gave you, and what you wrote yourself.',
      },
      mentorDirectory: {
        emptyHint: 'You do not need to pick somebody: ask for a sales rep and the team assigns one.',
        emptyAction: 'Ask for a sales rep',
        title: 'Sales reps',
        subtitle: 'Sales reps who chose to be listed — see who could work with you',
        acceptingOnly: 'Accepting new leads',
        accepting: 'Accepting leads',
        requestMentor: 'Request this rep',
        requestedMentorUnavailable: 'That rep is no longer available — pick another one below.',
        selfMatchFullError: 'This rep is not taking self-selected leads right now — pick another one, or leave the field empty and an admin will assign you.',
        requestedMentorPending: 'You already have a request waiting for an answer, so this rep was not added to it.',
        requestedMentorActiveMentorship: 'You already have a sales rep, so this request was not started.',
        empty: 'No sales reps are listed yet. Reps appear here once they opt in.',
        showing: 'Showing {from}–{to} of {total} sales reps',
        partialNotice: 'This list may be incomplete — only the first {cap} listed sales reps could be searched. Narrow your filters to be sure you are seeing everyone.',
      },
      sourcePortal: {
        title: 'My leads',
        subtitle: 'Submit the leads you refer. The team is told straight away and assigns a sales rep.',
        addMentee: 'Add a lead',
        submit: 'Submit lead',
        added: 'Submitted. The team has been told. As soon as a sales rep is assigned, you see it in the list below.',
        myMentees: 'Submitted leads',
        none: 'No leads submitted yet',
        assignedTo: 'Sales rep:',
        pending: 'Awaiting a sales rep',
        ended: 'No longer in progress',
      },
      matchScore: {
        dimensions: {
          capacityHeadroom: 'Rep capacity',
        },
        violations: {
          capacityHeadroom: 'The sales rep has no capacity left',
          managerExclusion: 'The sales rep is the direct manager of this lead',
        },
      },
      demo: {
        subtitle: 'Pick a role and use the app for real: move leads through the pipeline, log calls, plan meetings. Nothing here is anyone’s actual data.',
        limitUploads: 'File uploads (documents, images) are disabled, and a list can be previewed but not imported.',
        realAccountBody: 'Tell us briefly about your team. We answer personally.',
        roles: {
          mentor: 'Sales rep',
          mentee: 'Lead',
        },
        roleHints: {
          admin: 'Runs the team: accounts, leads, pipeline, partner programme, reports and settings.',
          mentor: 'Looks after their leads: next steps, meetings, notes and goals.',
          mentee: 'The view of a lead: contact person, tasks, meetings and documents.',
        },
      },
      testimonials: {
        admin: {
          roles: {
            mentor: 'sales rep',
            mentee: 'lead',
          },
        },
      },
      tags: {
        vsCohort: 'A tag is a free label, and a lead can carry many. The source says where the lead came from; the two are independent.',
        notYourMentee: 'You can only tag your own leads.',
      },
      releaseNotes: {
        feedDescription: 'New features and improvements in {product}.',
      },
      newsletter: {
        emailMentorTitle: 'For sales reps',
        audienceMentee: 'Leads',
        audienceMentor: 'Sales reps',
        audienceBoth: 'Leads and sales reps',
        audienceHint: 'Sales reps also see the "For sales reps" block; leads never do.',
        mentorNote: 'For sales reps',
        mentorNotePlaceholder: 'What a sales rep should do with this content.',
        mentorNoteHint: 'Only shown to sales reps, and only on a sales rep or shared issue.',
        previewAsMentee: 'Lead',
        previewAsMentor: 'Sales rep',
        archiveMentorNote: 'For sales reps',
      },
      modeSwitch: {
        mentor: 'Sales rep',
        mentee: 'Lead',
        mentorHint: 'Sales rep view: only the leads you look after yourself.',
        menteeHint: 'Lead view: your own deal — the one where you are the lead.',
      },
      menteeActivation: {
        placeholderNote: 'This lead was added without an e-mail address, so they have a stand-in one and cannot sign in. Enter their real address to activate the account — the record, its interaction log and its stage history are kept.',
        noPasswordNote: 'This lead has not set a password yet. Correct the address if it is wrong, then send the activation link again.',
        mailFailedHint: 'The e-mail could not be sent. Share this link with the lead directly:',
      },
      onboarding: {
        mentee: {
          subtitle: 'Help us connect you with the right contact person and offers',
        },
        mentor: {
          title: 'Set Up Your Sales Rep Profile',
          subtitle: 'A few quick steps so leads know who you are and when you’re free',
        },
      },
      stageClock: {
        mentee: {
          expectedBy: 'Your contact person plans to take the next step by {date}.',
          reassure: 'Waiting times differ from stage to stage — if you would like an update, just ask your contact person.',
        },
      },
      evaluation: {
        titleMentor: 'Evaluate your sales rep',
        onMentor: 'On sales rep',
      },
      profileForm: {
        mentorCapacity: 'Lead capacity',
        mentorCapacityHint: 'How many leads you can take on at once',
      },
      aiSummary: {
        consentRequired: 'The lead has not allowed AI summaries. They can enable it under Account → Privacy & consent.',
      },
      tagAdmin: {
        noneHint: 'Tags are created where they are used: on a lead or a company, or in bulk from their lists.',
      },
      retentionAdmin: {
        subtitle: 'Leads whose consent is older than {months} months. “Overdue” ones (no renewal {grace} days past the limit) should be reviewed for erasure. Deletion is always manual.',
        none: 'No leads are due for retention review.',
        colName: 'Lead',
      },
      consentRenew: {
        body: 'Confirm that you still want us to store your data (profile and activity history). This renews your consent.',
      },
      closure: {
        planPlaceholder: 'E.g. call again next quarter, send the new price list, budget opens in January',
      },
      relationSchedule: {
        useDefault: 'Organisation default',
      },
      stageGate: {
        capability: 'Only someone with the right permission can move a lead into this stage. Ask an admin to make the move.',
      },
      profileDigest: {
        results: {
          quota_exceeded: 'Your organisation has used this month’s AI budget. Try again later.',
        },
      },
    },
    tr: {
      // The log lines every vertical writes: a pairing is a deal here.
      activityActions: {
        'mentorship.autolink_skipped': 'Davetten fırsat oluşturulmadı',
        'mentorship.mentor_corrected': 'Yanlış sorumlu ataması düzeltildi',
        'mentorship.transferred': 'Başka temsilciye devredildi',
        'relation.created': 'Fırsat açıldı',
        'relation.updated': 'Fırsat değiştirildi',
        'relation.extended': 'Fırsatın süresi uzatıldı',
        'relation.member_added': 'Fırsata kişi eklendi',
        'relation.member_removed': 'Fırsattan kişi çıkarıldı',
        'relation.lifecycle_change': 'Fırsat duraklatıldı, kapandı ya da devam etti',
      },
      personMail: {
        retention: {
          body: 'Verilerinizi (profil ve etkinlik geçmişi) saklamamıza izin vermenizin üzerinden {months} aydan fazla geçti. Saklamaya devam etmemiz için aşağıdan onaylayın. Onaylamazsanız bir yönetici kaydınızı silinmek üzere inceler.',
          subject: 'Verilerinizi saklamaya devam edelim mi? Lütfen onaylayın',
          heading: 'Verileriniz bizde kalsın mı?',
          cta: 'Verilerimi sakla',
          footer: 'Verilerinizi istediğiniz zaman Hesap ayarlarından indirebilir veya silebilirsiniz.',
        },
      },
      adminTier: {
        noScope: 'Sana henüz bir şirket verilmedi. Kurum yöneticinden iste.',
        closedScoped: 'Bu sayfa tüm kurumu kapsıyor; hesabın yalnızca sana verilen şirketlere açık.',
        closedUnassigned: 'Sana bir şirket verildiğinde açılır.',
      },
      adminRoles: {
        subtitle: 'Kurum içinde kimin neyi yapabileceği. Kurum yöneticileri her şeyi, alan yöneticileri yalnızca kendilerine verilen şirketleri yönetir, gözlemciler değiştirmeden okur.',
        noGrants: 'Henüz kapsam yok — bir şirket verilene kadar bu yönetici hiçbir şey açamaz.',
        addScope: 'Şirket ver…',
        tiers: {
          PROGRAM_ADMIN: 'Alan yöneticisi',
        },
        errors: {
          not_program_admin: 'Kapsam yalnızca alan yöneticileri içindir.',
          empty_grant: 'Bir şirket seç.',
          outside_org: 'Bu şirket bu kuruma ait değil.',
        },
      },
      apiErrors: {
        codes: {
          already_mentored: 'Bu kişinin zaten aktif bir sorumlusu var.',
        },
      },
      chatInteraction: {
        statusPairs: 'Aktif müşteri adayları ({count}):',
        statusCount: 'Kurumundaki aktif müşteri adayları: {count}.',
        bookNotYours: 'Chat’ten randevu için sende aktif bir müşteri adayı olmalı.',
      },
      adminErrors: {
        active_mentees: 'Önce bu kişinin aktif müşteri adaylarını devret. Hiçbir şey değişmedi.',
        promotion_conflict: 'Bu arada bir atama değişti. Sayfayı yenileyip tekrar dene.',
        mentor_inactive: 'Seçilen satış temsilcisi aktif değil.',
        mentee_inactive: 'Seçilen müşteri adayı aktif değil.',
        role_not_convertible: 'Yalnızca satış temsilcisi ve müşteri adayı hesapları dönüştürülebilir.',
        anonymize_mentee_only: 'Yalnızca müşteri adayı kayıtları anonimleştirilebilir.',
      },
      // A buyer reads these on the public site: siz, like the rest of its pages.
      interest: {
        roles: { MENTOR: 'Danışman' },
        title: 'Henüz hazır değil misiniz? Haber verelim',
        received: 'Neredeyse tamam: az önce gönderdiğimiz e-postayı açın ve adresinizi onaylayın. Zaten listede olan bir adrese ikinci e-posta gitmez.',
        errorRate: 'Kısa sürede birkaç istek geldi. Lütfen bir saat sonra tekrar deneyin.',
        errorEmail: 'Lütfen e-posta adresini kontrol edin, örneğin ad@ornek.com.',
        failed: 'İşlem tamamlanamadı. Lütfen tekrar deneyin.',
        confirmBody: 'Ara sıra ürün haberleri almak istediğinizi onaylayın. Bağlantı yedi gün geçerlidir. Bu talebi siz yapmadıysanız mesajı yok sayabilir veya aşağıdan abonelikten çıkabilirsiniz.',
        confirmAsk: 'Tek tıkla listedesiniz; yazmaya değer bir yenilik olduğunda haber veririz. İstediğiniz zaman çıkabilirsiniz.',
        confirmDone: 'Teşekkürler. Bağlantı hâlâ geçerliyse adresiniz onaylandı. Bağlantı yedi gün çalışır; sonrasında ana sayfadan yeniden kaydolun.',
        actionDone: 'Bağlantı geçerliyse talebiniz kaydedildi.',
      },
      executive: {
        subtitle: '0–100 arası üç skor; her biri kendi kayıtların üzerinde basit bir hesap.',
        scores: { placement: { name: 'Kazanılan anlaşmalar' } },
        forecast: { title: 'Ufka kadar kazanımlar' },
      },
      tourCopy: { tours: { 'admin-first-run': { steps: {
        candidates: { title: 'Müşteri adayları', body: 'Bütün müşteri adayları, sahibi ve aşamasıyla. Kimsenin ilgilenmediklerini buradan bir temsilciye ver.' },
        settings: { body: 'Satış ekibin, süreler, e-postalar ve marka ayarların burada. İstediğin zaman geri dönebilirsin.' },
      } }, 'mentor-first-run': { steps: {
        mentees: { title: 'Müşteri adayların', body: 'İlgilendiğin müşteri adayları; hangi aşamada olduklarını ve en son ne zaman konuştuğunuzu burada görürsün.' },
        board: { body: 'Müşteri adayların aşamalarına göre dizili. Bir şey değiştiğinde kartı ilerlet.' },
      } } } },
      // The webhook picker's family heading (#1998), in the sales word.
      integrations: { familyMentorship: 'Müşteri yolculukları', apiLocked: 'Planın public API ve webhook\'ları içermiyor. Mevcut webhook\'lar çalışmaya devam eder; onları duraklatabilir, silebilir ve anahtarları iptal edebilirsin.' },
      upgrade: {
        limitBody: '{plan} planında {limit} aktif kayıttan {usage} tanesini kullanıyorsun.',
        reassurance: 'Mevcut lead ve hesaplar etkilenmez — yalnızca yeni bir aktif kayıt eklemek bekletilir.',
      },
      documentRequirements: { search: 'Müşteri adayı ara', roles: { MENTEE: 'Müşteri adayı', MENTOR: 'Satış temsilcisi', COMPANY: 'Hesap' }, reviewerRoles: {
          MENTOR: 'Satış temsilcisi',
          ADMIN: 'Yönetici',
        } },
      // Takip paneli (#2563) temsilci diliyle (#2875): temel sözlüğün eskiden
      // taşıdığı satış örneği ve notu kimin okuduğu.
      followUp: {
        notePlaceholder: 'örn. Fiyat için ara',
        visibility: 'Bu notu yalnızca kaydın sahibi ve yöneticiler görür; müşteri adayı asla görmez. Takip günü kaydın sahibine bir hatırlatma gider.',
        aiHint: 'Aktivite kaydı ve aşamadan üç öneri (bir AI kredisi kullanır). Birini seç, düzenle, kaydet.',
        aiEmpty: 'Henüz aktivite kaydı yok — önce bir aktivite ekle.',
      },
      // ROI ekranının gönüllü zaman alanları (#1895), temsilci diliyle.
      roi: {
        screen: {
          mentorHours: 'Fiyatlandırılacak ücretsiz temsilci saati',
          hints: {
            mentorHourValue: 'Gönüllü temsilci zamanını fiyatlar; gönüllülerle yürüyen bir program bedava görünmesin.',
            mentorHours: 'Kurumun gönüllü temsilci zamanını maliyet saymıyorsa 0 bırak.',
          },
        },
        categories: {
          MENTOR_TIME: 'Temsilci zamanı',
        },
        steps: {
          mentorTimeCost: 'Faturalanmayan temsilci zamanı',
        },
        assumptions: {
          mentorHourValue: 'Bir temsilci saatinin değeri',
        },
      },
      seo: {
        homeTitle: '{product} — Satış ekipleri için pazarlama CRM’i',
        homeDescription: 'Küçük satış ekipleri için CRM: formdan, listeden ya da telefondan gelen müşteri adayları, ortak bir satış hattı, sıradaki adım için hatırlatma ve kazanılanların raporu.',
        pricingTitle: 'Satış ekipleri için fiyatlar',
        pricingDescription: 'Satış ekipleri için kullanıcı başına faturalanan paketler. Gizli ek ücret yok — kendiniz çalıştırmak isterseniz kod açık kaynak.',
        featuresDescription: 'Satış CRM’inin tüm özellikleri: müşteri adayı toplama ve içe aktarma, fırsat panosu, görev ve hatırlatmalar, e-posta, toplantılar, raporlar ve ekip rolleri.',
        applyAsMentorTitle: 'Başvur',
        applyAsMentorDescription: 'Programa katılmak için başvurun.',
        profileMentorTitle: '{name}',
        profileMenteeTitle: '{name}',
      },
      // Kişi = müşteri adayı (Lead); pipeline ilişkisi = fırsat (Deal). "Fırsat"
      // bilerek deal için ayrıldı, kişi listesi "Müşteri Adayları" oldu.
      goals: {
        visibilityPair: 'Satış temsilcisi ve müşteri adayı',
        visibilityProgram: 'Satış temsilcisi, müşteri adayı ve ekip',
        byMentor: 'Temsilci oluşturdu',
        byMentee: 'Müşteri adayı oluşturdu',
      },
      surveyResults: {
        byMentor: 'Satış temsilcisine göre',
        noRelationBreakdowns: 'Anonim yanıtlar sorumlu bilgisi taşımaz; bu yüzden bu ankette o kırılım yok.',
        createSendNow: 'Hemen aç ve hedef kitlede aktif fırsatı olan herkesi davet et',
        role_MENTEE: 'Müşteri adayları',
        role_MENTOR: 'Satış temsilcileri',
        audience_BOTH: 'Müşteri adayları ve satış temsilcileri',
        createOnePerRole: 'Bu anket satış temsilcilerine soruyu farklı sözcüklerle soruyor, bu yüzden her rol için ayrı bir anket gerekir — diğer rol için ikincisini oluştur.',
        listSubtitle: 'Tüm anketlerin ve kaç kişinin yanıtladığı. Sonuçlar, yeterli sayıda kişi yanıtladığında açılır.',
        aiUnavailable_not_configured: 'Kurumun için yapay zekâ kurulmamış. Yukarıdaki yanıtlar eksiksiz.',
      },
      // The Mentoring group holds only mentorship-tagged links, which MARKETING
      // never renders; the label is overlaid so the leak ratchet stays honest (#3752).
      navGroups: { newMentees: 'Yeni müşteri adayları', mentoring: 'Projeler' },
      nav: {
        mentorOffers: 'Müşteri adayına teklif et',
        candidates: 'Müşteri Adayları',
        companyInquiries: 'Demo talepleri',
        myCompanies: 'Hesaplarım',
        mentorDirectory: 'Satış temsilcileri',
        mentors: 'Satış temsilcileri',
        mentorships: 'Fırsatlar',
        myMentees: 'Müşteri Adaylarım',
        inviteMentee: 'Müşteri adayı davet et',
        menteeActivity: 'Müşteri Adayı Etkinliği',
        mentorApplications: 'Satış Temsilcisi Başvuruları',
        agreements: 'Çalışma sözleşmesi',
      },
      invite: {
        subtitle: 'Satış temsilcilerini ve müşteri adaylarını davet et',
        labelPlaceholder: 'Fuarda tanıştığımız kişi',
        connectMentor: 'Bu temsilciye ata (isteğe bağlı)',
        connectMentee: 'Bu müşteri adayını yeni temsilciye ver (isteğe bağlı)',
        connectHint: 'Burada seçilirse müşteri adayı, kayıt olduğu anda atanır — ayrıca bir adım gerekmez.',
        mentorTitle: 'Müşteri adayı davet et',
        mentorAutoAssign: 'Bağlantınla kaydolan kişi otomatik olarak senin müşteri adayın olur — ayrıca atama yapman gerekmez. Bağlantı tek kullanımlıktır ve 7 gün sonra geçersiz olur.',
      },
      automations: {
        actionTypes: {
          notifyRole: { help: 'Kaydın kendi satış temsilcisine, lead\u2019e, müşterinin kullanıcılarına ya da adminlere uygulama içi bildirim. Herkesin bildirim ayarları geçerlidir.' },
          assignGoalFromTemplate: { help: 'Hedef şablonlarından birini, lead\u2019in dilinde, kayda hedef olarak ekler.' },
          requireDocument: { help: 'Belge gereksinimlerinden birini yüklemesini lead\u2019e söyler — zaten yüklüyse söylemez.' },
          setStageDeadline: {
            help: 'Müşteri adayı bu aşamadan bu kadar gün içinde çıkmalı; gecikme hatırlatması buna göre çalışır.',
          },
          addTag: {
            help: 'Etiketlerinden birini müşteri adayına ekler.',
          },
          removeTag: {
            help: 'Etiketlerinden birini müşteri adayından kaldırır.',
          },
        },
        roles: {
          mentor: 'Satış temsilcisi',
          mentee: 'Müşteri adayı',
          admins: 'Yöneticilerin',
        },
        templates: {
          mentorCheckIn: 'Temsilciye: \u201cŞimdi iletişime geç\u201d',
          menteeNextStep: 'Müşteri adayına: “Sıradaki adımın”',
        },
        errors: { mentee_message_on_outcome_stage: 'Sonuç aşamasında lead haberi kuraldan değil temsilcisinden alır — lead\u2019e giden adımları kaldır.' },
        subtitle: 'Bir müşteri adayı bir aşamaya girdiğinde ya da çıktığında sabit adımlar çalıştır: bildirim gönder, şablondan e-posta at, son tarih koy, hedef ver, belge iste, etiket ekle. Her adım sabit bir listeden gelir: buradaki hiçbir şey yazdığın bir adrese göndermez ya da bir bağlantı açmaz.',
        triggerEntry: 'Müşteri adayı aşamaya girdiğinde',
        triggerExit: 'Müşteri adayı aşamadan çıktığında',
        delayHint: 'Müşteri adayı o ana kadar aşamadan çıktıysa gecikmeli adım atlanır.',
        dryRunHint: 'En son aşama geçişlerin, bu kurala göre değerlendirildi. Hiçbir şey gönderilmez ya da değiştirilmez.',
      },
      notifications: {
        automationEmail: { mentorCheckIn: { cta: "Lead'lerimi aç" } },
        invitationEmail: {
          roles: { MENTOR: 'satış temsilcisi', MENTEE: 'müşteri adayı' },
        },
        slaEscalationEmail: {
          body: '{mentee} için aşama son tarihi {days} gün önce geçti ve aşama o günden beri ilerlemedi. Temsilci {mentor}, süre dolduğunda hatırlatıldı. Konu ele alındıysa SLA kuyruğunda onayla.',
        },
        events: {
          'agreement.remind': 'Çalışma sözleşmesi onayını bekliyor. Açık: {count}.',
          'interaction.logged': 'Yeni bir etkileşim kaydı eklendi.',
          'deadline.slaEscalated': '{menteeName} {days} gündür aşama son tarihini geçmiş durumda ve aşama ilerlemedi (temsilci: {mentorName}).',
          'company_interest.mentee': 'Bir firma profilinle ilgilendi. Muhatabın seninle iletişime geçecek.',
          'mentorship_request.mentorAssigned': 'Sana bir muhatap atandı: {mentorName}.',
          'mentorship_request.menteeAssigned': 'Sana yeni bir müşteri adayı atandı: {menteeName}.',
          'mentor_offer.new': '{mentorName} senin ilgili kişin olmayı teklif etti.',
          'mentor_offer.reminder': '{mentorName} adlı kişinin teklifinin süresi yakında doluyor.',
          'mentor_offer.accepted': '{menteeName} teklifini kabul etti.',
          'mentor_offer.declined': '{menteeName} teklifini kabul etmedi.',
          'mentorship.mentorChanged': 'Muhatabın değişti — artık {mentorName} seninle ilgileniyor.',
          'mentorship.reassignedAway': 'Yönetici {menteeName} kaydını senden aldı.',
          'mentorship.assignmentCorrected': 'Yönetici {menteeName} kaydını senden aldı.',
          'mentorship.bulkAssigned': 'Sana atanan yeni müşteri adayı sayısı: {count}.',
          'mentorship.bulkReassignedAway': 'Başka bir temsilciye devredilen fırsat sayısı: {count}.',
          'meeting.feedbackAsk': '“{title}” nasıl geçti? Tek dokunuşla bize bildir.',
          'mentorship.matched.mentee': 'Yeni muhatabın {name}. Bir merhaba de — ya da ilk görüşmeni doğrudan buradan ayarla.',
          'mentorship.matched.mentor': 'Yeni müşteri adayın: {name} ({skills}). Başlamak için bir merhaba de.',
          'source.menteeSubmitted': '{source} bir müşteri adayı gönderdi: {name}. Bir temsilci ata.',
          'mentorship.autoLinkUnavailable': '{name} bir davetle kayıt oldu, ancak davette adı geçen kişi artık uygun değil — fırsat oluşturulmadı.',
          'mentorship.autoLinkSkipped': '{name} bir davetle kayıt oldu, ancak ön-eşleştirilen müşteri adayının zaten bir temsilcisi var — fırsat oluşturulmadı.',
          'role_changed.toMentor': 'Bir yönetici hesabını satış temsilcisi hesabına dönüştürdü.',
          'role_changed.toMentee': 'Bir yönetici hesabını müşteri adayı hesabına dönüştürdü.',
          'outcome.needsMessage': '{name} bir sonuç aşamasına geldi. Ona bir mesaj yaz.',
          'duplicate.suspected': 'Yeni bir kayıt mevcut bir müşteri adayıyla aynı kişi olabilir: {name}.',
          'outcome.placedElsewhere': 'Yeni adımın için tebrikler! Buradaki yolculuğun tamamlandı olarak işaretlendi — ihtiyacın olduğunda kapı açık.',
          'goal.assigned': 'Fırsatına yeni bir hedef eklendi: "{title}".',
          'evaluation.added': 'Fırsatın hakkında yeni bir değerlendirme eklendi.',
          'mentorship_request.new': '{from} yeni bir iletişim talebi gönderdi.',
          'mentorship_request.newGeneric': 'Yeni bir iletişim talebi alındı.',
          'mentorship_request.approved': 'İletişim talebin onaylandı — muhatabına merhaba de!',
          'mentorship_request.rejected': 'İletişim talebin incelendi ancak şu an onaylanamadı.',
          'mentorship_request.nudge': '{from} adlı kişinin iletişim talebi bir haftadır yanıt bekliyor — 7 gün içinde süresi dolacak.',
          'mentorship_request.expired': 'İletişim talebin 14 gün yanıtsız kaldığı için kapandı. Şimdi yeni bir talep gönderebilirsin.',
          'mentorship_request.cancelled': 'İletişim talebin geri çekildi: {reason} Yeni bir talep gönderebilirsin.',
          'mentorship_request.rematch': '{from} farklı bir muhatap talep etti.',
          'mentorship_request.rematchGeneric': 'Bir müşteri adayı farklı bir muhatap talep etti.',
          'mentorship_request.rematchApproved': 'Yeni bir muhatabın var — önceki muhatabın artık seninle ilgilenmiyor.',
          'mentorship_request.rematchRejected': 'Farklı muhatap talebin incelendi. Mevcut muhatabın şimdilik seninle devam ediyor.',
          'mentorship_request.rematchMentorNotice': '{menteeName} ile fırsatın sona erdi — başka bir temsilciyle devam ediyor.',
          'application.received': '{name} müşteri adayın olarak kaydoldu.',
          'mentor_application.new': '{name} satış temsilcisi olmak için başvurdu.',
          'mentor_application.waiting': '{name} iki gün önce satış temsilcisi olmak için başvurdu, başvuruya henüz bakılmadı. Bu kadar bekleyen başvuru: {count}.',
          'mentor_application.approved': 'Satış temsilcisi başvurun onaylandı — aramıza hoş geldin!',
        },
        mentorOfferEmail: {
          newSubject: '{mentorName} senin ilgili kişin olmayı teklif etti',
          reminderSubject: '{mentorName} adlı kişinin teklifinin süresi yakında doluyor',
          reminderBody: '{mentorName} adlı kişinin teklifi hâlâ açık ama birkaç gün içinde sona eriyor. Bu tek hatırlatma.',
          heading: 'Bir temsilci seninle ilgilenmek istiyor',
          newBody: '{mentorName} profilini okudu ve ilgili kişin olmayı teklif etti. Portalında kabul edebilir ya da reddedebilirsin — iki durumda da gerekçe gerekmez.',
          why: 'Bu e-postayı temsilcilerin sana ulaşmasına izin verdiğin için alıyorsun. Profilinden istediğin zaman kapatabilirsin.',
        },
        menteeAssignedEmail: {
          subject: 'Yeni müşteri adayı atandı: {mentee}',
          heading: 'Yeni bir müşteri adayın var',
          body: '{mentee} sana müşteri adayı olarak atandı. Bir demo ayarlamak için iletişime geç ve ilk etkileşimini kaydetmeyi unutma.',
          cta: 'Satış panonu aç',
          ctaRecord: 'Müşteri adayını aç',
        },
        menteesBulkAssignedEmail: {
          subject: 'Sana {count} müşteri adayı atandı',
          heading: 'Listenizde yeni müşteri adayları var',
          body: 'Sana tek seferde {count} müşteri adayı atandı. Kim olduklarını görmek ve iletişime geçmek için satış panonu aç.',
          cta: 'Satış panonu aç',
        },
        // Müşteri adayına gider: siz diliyle.
        mentorAssignedEmail: {
          subject: 'Muhatabınız: {mentor}',
          heading: 'Size bir muhatap atandı',
          body: '{mentor} artık sizin muhatabınız. Demo, deneme süreciniz ya da pazaryeri bağlantılarınızla ilgili her sorunuzda ona buradan yazabilirsiniz.',
          cta: 'Mesajlarınızı açın',
        },
        mentorDigestEmail: {
          subject: 'Haftalık satış özetin',
          stale: '14+ gündür etkileşim olmayan {n} müşteri adayı',
          newApplications: 'Son 7 günde {n} yeni müşteri adayı',
        },
        activityDigestEmail: {
          subject: 'Günlük müşteri adayı etkinliği',
          subjectAll: 'Günlük müşteri adayı etkinliği (tüm müşteri adayları)',
          heading: 'Günlük müşteri adayı etkinliği',
          greetingMentor: 'Merhaba {name}, müşteri adaylarının son 24 saatte yaptıkları:',
          greetingAdmin: 'Merhaba {name}, son 24 saatteki sistem geneli müşteri adayı etkinliği:',
          trackingNote: 'Sitede geçirilen süre ve sayfa görüntülemeleri yalnızca etkinlik takibini açan müşteri adayları için gösterilir.',
          columns: { mentee: 'Müşteri adayı' },
        },
        types: {
          mentorship_request: 'İletişim talebi',
          mentor_application: 'Satış temsilcisi başvurusu',
        },
        rematchRequestedEmail: {
          subject: 'Yeni muhatap talebi: {name}',
          heading: 'Yeni muhatap talebi',
          body: '{name} farklı bir muhatap talep etti. Sen karar verene kadar mevcut fırsatı aktif kalıyor.',
          privacy: 'Belirttiği gerekçe yönetici kuyruğunda duruyor ve mevcut temsilcisiyle paylaşılmıyor.',
        },
        rematchMentorEmail: {
          subject: '{name} ile fırsatın sona erdi',
          heading: 'Bir fırsat sona erdi',
          body: '{name} ile fırsatın sona erdi. Başka bir temsilciyle devam ediyor.',
          thanks: 'Ayırdığın zaman ve emek için teşekkürler. Diğer müşteri adayların bundan etkilenmiyor.',
        },
      },
      fileText: { sheets: { candidates: 'Müşteri adayları', health: 'Satış sağlığı', timeToHire: 'Kazanma süresi', mentors: 'Temsilciler' }, person: { mentor: 'Temsilci' } },
      search: { roles: { MENTOR: 'Temsilci', MENTEE: 'Müşteri adayı' } },
      roleNames: { mentor: 'Temsilci', mentee: 'Müşteri adayı' },
      pipelineStages: { saveReplacesHint: 'Kaydetmek, bu kurumun aşama kümesinin tamamını yukarıdaki satırlarla değiştirir — yalnızca dokunduğun satırlar değil, hepsi yeniden yazılır. Aşama anahtarları olduğu gibi kalır, dolayısıyla hiçbir müşteri adayının aşaması değişmez.' },
      usersAdmin: {
        makeMentor: 'Temsilci yap',
        deactivateWithMentees: '{name} üzerinde hâlâ aktif müşteri adayı var: {n}. Hesap kapanınca giriş yapamaz, müşteri adayları ise onun üzerinde kalır. Arşivdeki hesabın üzerindeki bağlantıyla onları başka bir temsilciye devredebilirsin.',
        menteesToHandOver: 'Devredilecek aktif müşteri adayı: {n}',
        makeMentee: 'Müşteri adayı yap',
        convertToMentorConfirm: '{name} tüm cihazlardan çıkış yaptırılır ve bir sonraki girişinde temsilci olur. Mevcut kayıtları korunur.',
        convertToMenteeConfirm: '{name} tüm cihazlardan çıkış yaptırılır ve bir sonraki girişinde müşteri adayı olur. Mevcut kayıtları korunur.',
        stateNoLoginHint: 'Bir temsilci veya içe aktarma tarafından oluşturulmuş kayıt. Parolası yok, kimse bu hesapla giriş yapamaz.',
      },
      // The SSO role-mapping card (#2839), see the EN block.
      organizations: {
        ssoRoleMappingsHint: 'Claim\'i bu değeri içeren kullanıcı o rolü alır. En yüksek öncelik kazanır; eşitlikte düşük rol verilir. Eşleşme yoksa: müşteri adayı. Yönetici henüz eşlenemez.',
        ssoRoleNone: 'Henüz eşleme yok — her SSO kullanıcısı müşteri adayı olarak başlar.',
        ssoRoleSyncHint: 'Kapalı: mevcut kullanıcı rolünü korur. Açık: rolü her girişte eşlemeyi izler (yönetici için asla; hiçbir şeyle eşleşmeyen giriş bir şey değiştirmez).',
        relations: 'Fırsatlar',
      },
      candidateDetail: {
        mentorship: 'Sorumlu',
        notAssigned: 'Bu müşteri adayı henüz bir temsilciye atanmadı',
        mentor: 'Temsilci',
        back: 'Müşteri adaylarına dön',
        viewCv: 'Profil dosyasını gör',
      },
      messages: {
        newChatHint: 'Satış ekibin',
        openers: {
          welcome: {
            label: '👋 Hoş geldiniz',
            text: 'Merhaba {name}, {product} ile ilgilendiğiniz için teşekkürler! Bundan sonra muhatabınız benim — aklınıza takılan her şeyi bu sohbetten yazabilirsiniz.',
          },
          introCall: {
            label: 'Demo ayarla',
            text: 'Merhaba {name}, kısa bir demo yapalım mı? Bu hafta hangi gün ve saatler size uygun?',
          },
          goals: {
            label: 'İhtiyaçları sor',
            text: 'Merhaba {name}, demodan önce hangi pazaryerlerinde satış yaptığınızı ve denemeden ne beklediğinizi öğrenmek isterim.',
          },
          intro: {
            label: 'Mağazamızı tanıtayım',
            text: 'Merhaba {name}, mağazamızı kısaca tanıtmak isterim: ',
          },
        },
      },
      forCompanies: {
        submit: 'Demo isteyin',
        successBody: 'Talebiniz satış ekibimize ulaştı. Demo için bir zaman bulmak üzere iki iş günü içinde dönüyoruz.',
        pilotBody: 'Hesabı biz açıyoruz, hâlihazırdaki müşteri adaylarınızı sisteme bağlıyoruz ve istediğiniz gün verinizi siliyoruz. Ne tutacağı pazarlıkla değil ilan edilerek belirlendi — kimse size teklif vermeden rakamı kendiniz görebilirsiniz.',
      },
      companyInquiriesAdmin: {
        title: 'Demo talepleri',
        subtitle: 'Web sitendeki demo formundan gelen talepler. Varsayılan aday sahibi varsa talep zaten pipeline’da; yoksa bir yönetici ekleyene kadar burada sahipsiz bekler.',
        emptyTitle: 'Bekleyen talep yok',
        emptyNoForm: 'Kurumunun henüz kendi demo formu yok. Müşteri adaylarını elle ekleyebilir ya da liste içe aktarabilirsin; form bağlanınca talepler burada görünür.',
        emptyBody: 'Web sitenden gelen demo talepleri buraya düşer ve geldikçe tüm yöneticilere e-postayla bildirilir.',
      },
      candidates: {
        ownerOff: 'Temsilcisinin hesabı kapalı',
        advanceSkip: {
          no_active_relation: '{n} için aktif fırsat yok',
        },
        title: 'Müşteri Adayları',
        subtitle: 'Müşteri adaylarını görüntüle ve ara',
        mentor: 'Temsilci',
        mineFilter: 'Benim müşterilerim',
        bulkOwnerLabel: 'Temsilci',
        bulkFollowUpTitle: '{n} müşteri adayı için takip',
        bulkFollowUpHint: 'Temsilci o gün hatırlatma alır.',
        allOwners: 'Tüm temsilciler',
        bulkAssignOwner: 'Temsilci ata',
        selectOne: 'Müşteri adayını seç',
        viewCv: 'Profil dosyasını gör',
        searchPlaceholder: 'Ad veya e-posta ara...',
      },
      publicNav: {
        tagline: 'Müşteri adayları, firmalar ve anlaşmalar tek hatta — ilk temastan kapanışa.',
        becomeMentor: 'Satış temsilcisi ol',
      },
      auth: {
        signinSubtitle: '{product} hesabına giriş yap',
        registerSubtitle: 'Davetinle kaydol',
        invitedSubtitle: '{inviter} seni {role} olarak davet etti.',
        registerWithoutInvitation: 'Davet kodu gir',
        invitedRoles: { MENTOR: 'satış temsilcisi', MENTEE: 'müşteri adayı' },
        tokenHint: 'E-postandaki davet kodunu yapıştır. Bu üründe hesaplar davetle açılır.',
        dataSharingTitle: 'Verilerin nasıl paylaşılır',
        dataSharingBody: 'Rolüne göre eklediğin bilgiler başkalarınca görülebilir: bir müşteri adayının bilgileri ve etkinlik geçmişi atanan temsilci ve yöneticiler tarafından görülür. Temsilciler yalnızca kendi müşteri adaylarını ve hesaplarını görür. Ayrıntılar için gizlilik bildirimine bak.',
        wantMentor: 'Satış temsilcisi olmak ister misin?',
      },
      authoringAssist: { briefPlaceholder: 'Kısa not, ör. "Perşembe 18:00 ürün demosu, çevrim içi"' },
      reportSubscriptions: { ui: { subtitle: 'Bir raporu düzenli olarak ekibinden birine ya da dışarıdan bir paydaşa — yönetim, yatırımcı, iş ortağı — kendi dilinde gönder.' } },
      dashboard: {
        pipelineCountsNote: 'Aşama sayıları kişileri değil fırsatları sayar (toplam {n}).',
        subtitle: 'Satış hattına genel bakış',
        mentees: 'Müşteri Adayları',
        mentors: 'Temsilciler',
        activeMentorships: 'Aktif fırsatlar',
        perStage: 'Aşama başına müşteri adayı',
        recentMentorships: 'Son fırsatlar',
        latestAssignments: 'Son eklenen fırsatlar',
        noMentorships: 'Henüz fırsat yok',
        newCandidates: 'Yeni Müşteri Adayları',
        recentlyRegistered: 'Son eklenen müşteri adayları',
        noCandidates: 'Henüz müşteri adayı yok',
        companies: 'Şirketler',
        quickActions: { browseCandidates: 'Müşteri adaylarını görüntüle', manageCompanies: 'Şirketleri yönet' },
      },
      checklist: {
        steps: {
          sayHello: 'Temsilcine merhaba de',
          requestMentor: 'Satış temsilcisi talep et',
          inviteMentors: 'İlk temsilcilerini davet et',
          inviteMentees: 'İlk müşteri adaylarını ekle',
          assignMentorship: 'İlk fırsatı oluştur',
          addCompany: 'İlk hesabını ekle',
          mentorCapacity: 'Müşteri adayı kapasiteni belirle',
        },
        guides: {
          sayHello: 'Bir iki satır yeter: kim olduğun, neye ihtiyacın olduğu ve genelde ne zaman müsait olduğun. Temsilcin bildirim alır ve ilk görüşme için bir gün önerebilir.',
          requestMentor: 'Satış temsilcisi; soruların, görüşmelerin ve sonraki adımların için tek muhatabındır. Neye ihtiyacın olduğunu bir iki cümleyle yaz. Ekip talebini okuyup birini atar, karar çıkınca haberin olur.',
          profile: 'Bilgilerin ve yeteneklerin, bir satış temsilcisinin seninle konuşmadan önce okuduğu şeydir. Doldurulmuş bir profil doğru kişiye yönlendirilir; boş profil bekler. Şimdi ayıracağın beş dakika, ilk görüşmenin yazıyla cevaplanabilecek sorulara harcanmasını önler.',
          cv: 'CV ya da şirket profili, satış temsilcinin gerçekten okuduğu şeydir. Mükemmel olmasa da bugün gönderebileceğin sürümü yükle. İçinde yalnızca doğru ve doğrulanabilir bilgi olsun.',
          public: 'Herkese açık profil; telefon, e-posta ve adres içermeyen, dışarıdan bulunabilen bir sayfadır. İsteğe bağlıdır ve geri alınabilir: kapattığın anda sayfa da kaybolur.',
          bio: 'Ne yaptığını ve neyde yardımcı olabileceğini anlatan iki üç cümle yeter. Bir müşteri adayı her şeyden önce burayı okur; somut bir cümle bir unvandan daha çok işe yarar. Sesli söyleyeceğin gibi yaz.',
          interestsOrSkills: 'Yönlendirme buradan çalışır. Bildiğin ve keyif aldığın alanları yazman, karşına rastgele biri yerine sana uygun bir müşteri adayı çıkmasını sağlar. İki üç somut madde, on muğlak maddeden iyidir.',
          mentorCapacity: 'Kapasite, aynı anda kaç müşteri adayından sorumlu olmaya razı olduğundur ve ekip buna uyar: yönetici, sana birini atamadan önce bunu görür. Düşük ve dürüst belirle — iyi takip edilen bir aday, ihmal edilen üç adaydan değerlidir. İstediğin zaman artırabilirsin.',
          availability: 'Müsaitlik aralığı, kendi saat diliminde randevu almaya açık olduğun tekrar eden bir zaman penceresidir. Birkaç tane eklemen, müşteri adayının “salı olur mu?” e-posta zinciri olmadan saat seçmesini sağlar. Aralık bir penceredir, söz değil: sen kabul etmeden takvimine hiçbir şey girmez.',
          configurePipeline: 'Pipeline, her müşteri adayının ilk temastan kazanılan satışa kadar geçtiği aşamalar dizisidir. Hazır aşamaları olduğu gibi bırakmak gayet iyi bir karardır, bu yüzden bu adım isteğe bağlıdır. Ekibin gerçekten farklı sayıyorsa yeniden adlandır ya da sırala: her pano sütunu, rapor ve hizmet seviyesi bu aşamaların üzerine kuruludur.',
          documentRequirements: 'Birçok ekip evrak toplar: imzalı sözleşme, sipariş formu, uyum belgesi. Bunları burada tanımlamak, “herkesi e-postayla kovala” işini uygulamanın takip ettiği ve hatırlattığı bir listeye çevirir — aşama ve rol bazında. Yalnızca gerçekten ihtiyacın olanları ekle: her belge, bir müşteriden istediğin ek bir iştir.',
          evaluationTemplate: 'Değerlendirme çerçevesi, ekibinin bir müşteri adayını ya da fırsatı puanladığı birkaç ölçüttür. Bunları ilk değerlendirmeden önce yazmak, iki temsilcinin puanlarını karşılaştırılabilir kılan şeydir. Üç ile altı ölçüt fazlasıyla yeter; net bir fikrin yoksa hazır çerçeve iyi bir başlangıçtır.',
          inviteMentors: 'Önce satış temsilcilerini davet et: sorumlusu olmayan müşteri adayı bekler, adaysız temsilcinin yalnızca sakin bir haftası olur. Yüz yüze zaten “evet” demiş kişileri davet et — e-posta ricanın kendisi değil, kaydıdır. Girdiklerinde her birinden kapasitesini ve müsaitliğini girmesini iste.',
          inviteMentees: 'Elindeki müşteri adaylarını damla damla değil tek seferde ekle — pipeline ancak içinde insan varken sana bir şey söyler. Kimse bir başkasının verisini görmez.',
          addCompany: 'Hesaplar, satış yaptığın şirketlerdir; en az bir hesap olmadan pipeline’ın son aşamaları anlamsızdır. Zaten görüştüğün şirketleri, iletişim adresleriyle birlikte, ihtiyacın olmadan önce ekle. Bir hesabın ne aradığını kaydetmen, uygun müşteri adayının sonradan şansa hatırlanmak yerine kendiliğinden öne çıkmasını sağlar.',
          assignMentorship: 'Pipeline asıl burada başlar: bir temsilci, bir müşteri adayı ve o andan itibaren ortak bir görüşme, not ve aşama geçmişi. İki taraf da var olur olmaz ilk fırsatı oluştur — yanlış çıkan bir sorumluyu değiştirmek kolaydır. Her pano, rapor ve hatırlatma bu fırsatların üzerine kuruludur.',
          firstInteraction: 'Kaydedilen bir etkileşim — arama, e-posta, toplantı — ekibin ne konuşulduğunu hatırlama biçimidir. En önemlisi ilkidir: bir müşteri adayını devralacak meslektaşının okuduğu, hatırlatma işinin sessizliği ölçtüğü yerdir. Görüşmeden hemen sonra kaydet. Bu adım isteğe bağlıdır: kurulumun parçası değil, bir dönüm noktasıdır.',
          setStageSlas: 'Buradaki hizmet seviyesi, “bir müşteri adayı bu aşamada en fazla ne kadar bekleyebilir?” sorusunun cevabıdır. Kendiliğinden hiçbir şeyi değiştirmez; beklemeyi görünür kılar, böylece üç haftadır aynı aşamada takılan müşteri adayı sessizce eskimek yerine öne çıkar. Önce müşteri adaylarının gerçekten kaybolduğu iki üç aşamayla başla, gerisini boş bırak.',
        },
      },
      emailGroups: {
        direct_messages: { desc: 'Sana gerçek bir insan yazdı: uygulama içi bir mesaj ya da bir çalışma arkadaşının doğrudan e-postası.' },
        mentorship_lifecycle: { name: 'Müşteri adayı kilometre taşları', desc: 'Sorumlu olduğun bir müşteri adayında bir şey değişti — talepler, kararlar ve atamalar.' },
        digests: { desc: 'Belirli aralıklarla gelen toplu özetler: okunmamış mesajlar, günlük hareketler, haftalık temsilci özeti.' },
        inbound_requests: { desc: 'Biri senden bir şey istiyor: iletişim formu, demo talebi, katılma isteği.' },
        surveys: {
          desc: 'Bir aşamada ya da düzenli aralıklarla gönderilen kısa anketler: tek bağlantı, giriş yok.',
        },
      },
      account: {
        deleteMenteesLeft: 'Hâlâ {n} aktif müşteri adayın var. Hesabını silersen onlarla ilgili kayıtların da silinir: notlar, görevler ve toplantılar. Önce kurum yöneticinden onları devretmesini iste ya da yine de sil.',
        notifCategories: { mentorship: 'Müşteri adayı güncellemeleri' },
        expertiseHint: 'Her satıra bir tane ya da virgülle ayrılmış — müşteri adaylarının sana yönlendirilmesinde kullanılır',
        capacity: 'Müşteri adayı kapasitesi',
        capacityHint: 'Aynı anda sahip olabileceğin maksimum müşteri adayı (boş = limitsiz)',
        activeMentees: '{count} / {capacity} aktif müşteri adayı',
        acceptingMentees: 'Yeni müşteri adayı alabilirim',
        selfMatchLimitHint: 'Seni kaç müşteri adayı kendisi seçebilir (dizinden talep ya da bağlantın). Boş = kapasitenle aynı. Yöneticiler seni kapasitene kadar yine de atayabilir. Kişisel bir tercih, asla bir plan sınırı değil.',
      },
      consent: {
        items: {
          activityTracking: {
            desc: 'Hangi sayfaları ziyaret ettiğinin ve ne kadar kaldığının kaydedilmesine izin ver; yöneticilerin ayrıntılı bir etkinlik raporu görebilsin. Varsayılan olarak kapalı; yalnızca uygulama içi gezinme kaydedilir — tuş vuruşları ya da sayfa içeriği asla. Kapatırsan o güne kadar kaydedilenlerin tümü silinir.',
          },
          mentorDirectoryVisibility: {
            title: 'Muhatap dizininde listelenme',
            desc: 'Profilimi muhataplar dizininde göster. Gösterilenler: ad, uzmanlık, diller, kapasite durumu ve tanıtım — e-posta, telefon veya müşteri adayı listen asla gösterilmez. İstediğin an geri çekebilirsin; kartın anında kaybolur.',
          },
          aiInteractionSummary: { desc: 'Temsilcinin, fırsatınla ilgili tuttuğu etkileşim kayıtlarının AI özetini oluşturmasına izin ver. AI sağlayıcısına yalnızca kayıt metni gönderilir — dosyalar veya iletişim bilgileri asla. Varsayılan olarak kapalıdır. Kapatırsan o güne kadar oluşturulan özetler ve öneriler silinir.' },
        },
      },
      settings: {
        reminderDaysHint: 'Bu kadar gün etkileşim kaydedilmezse temsilciye hatırlat',
        weeklyDigest: 'Haftalık temsilci özetini gönder',
        outcomeAutoSendHint: 'Varsayılan olarak kapalı. Kapalıyken sonuç aşamasına ulaşılınca temsilci bilgilendirilir ve okuyup düzenleyip göndereceği bir taslak hazırlanır. Açıkken şablon mesaj incelenmeden müşteri adayına gider — bir ret geri alınamaz.',
        require2faAdminsMentors: 'Yöneticiler ve temsilciler için zorunlu',
        retentionMonthsHint: 'Bu süreden uzun süredir devre dışı ve atanmamış müşteri adayları, elle yapılacak GDPR incelemesi için eskimiş olarak işaretlenir. Hiçbir şey otomatik silinmez.',
        notificationBlackoutDatesHint: 'Ekibinin çalışmadığı günler, virgülle ayrılmış YYYY-AA-GG biçiminde (ör. 2026-12-24, 2026-12-31). Böyle bir günde oluşan e-postalar, push bildirimleri ve sohbet mesajları bir sonraki çalışma gününe kadar bekletilir; hiçbiri silinmez. Uygulama içi bildirimler ve güvenlik bildirimleri hiç bekletilmez.',
        require2faAllHint: 'Her rol, firma girişleri dahil, kurulumu tamamlayana kadar kurulum kapısında tutulur.',
        boardWipLimitHint: 'Bir pipeline sütunundaki müşteri adayı sayısı bu değeri geçtiğinde panodaki sayaç turuncuya döner. Yalnızca “iş burada birikiyor” uyarısıdır; hiçbir kartın taşınmasını engellemez. 0 yazmak uyarıları tamamen kapatır. Tek bir sayı her aşamaya uymaz: ilk temas sütununun derin olması normaldir, ama teklif bekleyen kırk müşteri adayı varsa kırk kişi sizi bekliyordur. Aşağıdaki “Aşama hizmet seviyeleri” bölümünde her aşama kendi limitini alabilir.',
      },
      peopleImport: {
        // The import card (#2552 review): the second mode is the legacy people
        // importer, shown next to the account import; it creates MENTEE rows — a
        // MARKETING org's leads — so the card says people.
        bulkImport: 'Toplu kişi içe aktar',
        importModeMentees: 'Kişiler (lead)',
      },
      // A promotion to rep and the person's own open lead records (#1506).
      promotionRelations: {
        title: 'Bu kişi hâlâ açık kayıtlarda müşteri adayı',
        relationLine: 'Sorumlusu {mentor} · {stage}',
        options: { KEEP: 'Dokunma — kişi hem temsilci hem müşteri adayı olarak kalır' },
      },
      // Rapor kaydı (#1903): mentorluk raporları `mentorship` yeteneği olmayan
      // kiracıya kapalı, ama sütun etiketleri ortak.
      reports: {
        mentoringTime: { title: 'Ayrılan süre', description: 'Temsilci başına: görüştüğü kişi, yapılan toplantı ve planlanan süreye göre toplam saat.' },
        mentorWorkload: { title: 'Temsilci iş yükü', description: 'Temsilci başına aktif fırsatlar ve kaçının son aşamaya ulaştığı.' },
        weeklyReportCompliance: { description: 'Bu dönem kişi başına beklenen, teslim edilen, eksik ve geç haftalık raporlar.' },
        col: { mentor: 'Temsilci', menteesMet: 'Görüştüğü müşteri adayı', intern: 'Kişi' },
        role: { MENTOR: 'Satış temsilcisi', MENTEE: 'Müşteri adayı' },
      },
      adminAi: { taskNames: { mentor_match: 'Satış temsilcisi eşleşme sıralaması', profile_enrich: 'Satış temsilcisi profili önerileri' } },
      analytics: {
        subtitle: 'Satış hunisi, temsilci iş yükü ve etkinlik içgörüleri',
        totalRelations: 'Fırsatlar',
        cohortTotal: 'Müşteri adayı',
        cohortHired: 'Kazanılan',
        sourceConversionTitle: 'Kaynağa göre dönüşüm',
        sourceConversionEmpty: 'Henüz kaynak yok — kaynak bazlı dönüşümü görmek için müşteri adaylarına kaynak ata.',
        sourceUnsourced: '{n} müşteri adayının kaynağı yok ve yukarıda gösterilmiyor.',
        aging: {
          dropReasonsTitle: 'Kayıp nedenleri',
          dropReasonsEmpty: 'Henüz kaybedilen fırsat kaydı yok.',
          oldestStuck: 'En uzun bekleyen müşteri adayları',
          distinctCandidates: 'ayrı müşteri adayı',
          countsHint: 'Tamamlanmış aşama geçişlerinden ölçülür: bir aşamaya yeniden giren müşteri adayı her geçiş için ayrı sayılır, aşamadan hiç çıkmamış olan ise hiç sayılmaz. Yukarıdaki huni, o aşamada şu anda kaç kişi olduğunu gösterir.',
        },
        funnelKpi: {
          capacity: 'Temsilci kapasitesi',
          capacityHint: 'Her temsilcinin belirlediği tavana karşı aktif müşteri adayı sayısı. Durum, atama ekranının kullandığı kuralın aynısından geliyor.',
          mentor: 'Temsilci',
          population: 'Yalnızca tamamlanmış süreçler: {considered} sürecin {completed} tanesi. Hâlâ pipeline’da ilerleyen müşteri adaylarının bitiş tarihi yok; hızlı sayılmak yerine hesaba katılmıyorlar.',
        },
        mentorWorkload: 'Temsilci yükü & çıktılar',
        interns: 'üye',
        trendNewRelations: 'Yeni fırsat',
        cohortInteractions: 'Etkileşim / müşteri adayı',
        conversion: 'Kazanma oranı',
        hired: 'kazanıldı',
        benchmarkConversion: 'Kazanma dönüşümü',
        cohortAvgDays: 'Ort. kazanma süresi (gün)',
      },
      // No `dropoff.dialogHint` here: the base TR hint already says "kayıp analizi".
      companyDetail: {
        sections: { funnel: 'Fırsatlar', needs: 'Açık ihtiyaçlar' },
        accountNotes: { title: 'Firma notları', empty: "Henüz not yok. Firmanın kendisiyle yapılan arama, e-posta ve görüşmeler buraya; lead ile olanlar lead'in sayfasına yazılır." },
        funnel: {
          person: 'Müşteri adayı',
          owner: 'Temsilci',
          empty: 'Bu hesapta henüz fırsat yok.',
          continues: '{name} temsilcisindeki önceki fırsatın devamı',
        },
        needsEmpty: 'Kayıtlı ihtiyaç yok.',
        // The external id is what the usage feed keys on (#2560) — a MARKETING-only notion.
        externalId: { hint: 'Bu hesabın sattığın üründeki kimliği. Kullanım verisi hesabı bununla bulur; bu yüzden kurumun içinde benzersiz olmalı.' },
      },
      companiesPage: {
        exportSheet: 'Şirketler',
        subtitle: 'Sattığın müşteri firmalarını ve ihtiyaçlarını yönet',
        addLoginHint: 'Bir şirketin kendi müşteri adaylarını izlemesi için salt-okunur giriş oluştur.',
        mentorships: 'fırsat',
        positions: 'ihtiyaç',
        openPositions: 'Açık ihtiyaçlar',
      },
      companyForm: {
        quota: 'İhtiyaç kontenjanı',
        needs: 'Firma ihtiyaçları',
      },
      entitlements: {
        subtitle: '{name} için premium özellikleri aç. Temsilci ve müşteri adayı özellikleri her zaman ücretsizdir.',
      },
      adminBoard: {
        subtitle: 'Tüm temsilcilerin tüm müşteri adayları — aşamayı kartı sürükleyerek ya da kartı açıp oradan değiştir',
        searchPlaceholder: 'Müşteri adayı veya temsilci bul...',
        wipSaturated: 'Panodaki her sütun kendi iş limitinin üzerinde; bu yüzden turuncu uyarı artık bir yeri işaret etmiyor ve gizlendi. Bu pipeline’ın gerçekten nasıl yürüdüğüne uyan bir limit belirle — pano için tek sayı ya da aşama başına birer tane.',
        groups: { pre: 'Müşteri Adayları', internship: 'Fırsatlar', custom: 'Satış hunisi' },
      },
      personCard: { roleMentor: 'Temsilci', roleMentee: 'Müşteri adayı' },
      panel: {
        sales: 'Satış',
        mentor: 'Temsilci Portalı',
        mentee: 'Müşteri Adayı Portalı',
      },
      sales: {
        dashboard: { title: 'Satış pipeline\'ın', subtitle: 'Kendi müşteri adayların ve hesapların, bugün seni bekleyenler.' },
        stats: { open: 'Açık müşteri adayları', accounts: 'Hesaplar' },
        records: {
          title: 'Müşteri adaylarım',
          empty: 'Panonda henüz müşteri adayı yok. “Yeni lead” ile kendin oluştur ya da bir yönetici — veya varsayılan sahip ayarı — sana atasın.',
          person: 'Müşteri adayı',
          company: 'Hesap',
        },
        accounts: {
          title: 'Hesaplarım',
          subtitle: 'Kendi müşteri adaylarının bağlı olduğu hesaplar.',
          emptyTitle: 'Henüz hesabın yok',
          empty: 'Müşteri adaylarından hiçbiri henüz bir hesaba bağlı değil.',
          name: 'Hesap',
          records: 'Senin müşteri adayların',
          back: 'Hesaplarım',
        },
        lead: { back: 'Müşteri adaylarım', company: 'Hesap' },
      },
      mentor: {
        boardSubtitle: 'Müşteri adayların aşamaya göre — taşımak için kartı sürükle ya da açıp aşamayı oradan değiştir',
        menteeBoardSearchPlaceholder: 'Müşteri adayı bul...',
        noMatchingMentees: 'Bu filtreye uyan müşteri adayı yok',
        dashSubtitle: 'Müşteri adaylarına ve etkileşimlerine genel bakış',
        activeMentees: 'Aktif Müşteri Adayı',
        myMentees: 'Müşteri Adaylarım',
        currentRelationships: 'Mevcut aktif fırsatlar',
        noActiveMentees: 'Atanmış aktif müşteri adayı yok',
        exampleLogNote: 'Mevcut teklifteki ilerleme ve fırsatın sonraki adımları konuşuldu.',
        goToMenteeToLog: 'Etkileşim kaydetmek için bir müşteri adayının detay sayfasına git',
        interactionSearchPlaceholder: 'Konu, not veya müşteri adayı ara...',
        menteeDormantMatchOne: 'Bu filtreyle eşleşen 1 pasif müşteri adayı var ve gizli kalıyor.',
        menteeDormantMatchMany: 'Bu filtreyle eşleşen {n} pasif müşteri adayı var ve gizli kalıyor.',
        menteesSubtitle: 'Tüm fırsatların',
        noMenteesAssigned: 'Henüz atanmış müşteri adayı yok',
        noMenteesHint: 'Başlamak için ilk müşteri adayını ekle veya başvuru linkini paylaş.',
        interactionLogsSubtitle: 'Müşteri adaylarınla tüm etkileşim kayıtların',
        backToMentees: 'Müşteri adaylarına dön',
        addMentee: 'Müşteri Adayı Ekle',
        newMentee: 'Yeni Müşteri Adayı',
        menteeCreated: 'Müşteri adayı oluşturuldu',
        setPwLinkHint: 'Müşteri adayına parolasını belirleyip hesabını aktifleştirmesi için bir bağlantı e-postaladık. Ulaşmazsa bu bağlantıyı doğrudan onunla paylaşabilirsin:',
      },
      firstRun: {
        title: 'Hoş geldin — ilk fırsatına üç adım',
        subtitle: 'Kurumun hazır. Çalışan bir satış hattına en kısa yol şu:',
        step1Title: 'Listeni içe aktar',
        step1Body: 'Müşteri adaylarını Excel ya da CSV dosyası olarak yükle. Kaydedilmeden önce satır satır nelerin oluşacağını görürsün.',
        step2Title: 'Müşteri adayı ekle',
        step2Body: 'Bir firma ve bir kişi. Başlamak için bu yeter.',
        step3Title: 'Ekibini davet et',
        step3Body: 'Satış temsilcileri, kendi müşteri adayları ve görevleriyle kendi ekranlarını alır.',
      },
      emptyStates: {
        mentorship: { adminBody: 'Bir fırsat, bir temsilciyi bir müşteri adayıyla bağlar. Pano, hatırlatmalar ve raporlar bundan sonra bu ikiliyi izler.' },
        board: {
          adminCta: 'Müşteri adayı ekle',
          adminBody: 'Her fırsat burada, ulaştığı aşamada bir kart olarak görünür. İlk müşteri adaylarını ekle; bir temsilci sahiplendiği anda kartları burada belirir.',
          mentorBody: 'Kendi eklediğin ya da sana atanan müşteri adayları burada kart olarak görünür.',
        },
        companies: {
          adminBody: 'Şirketler sattığın müşteri hesaplarıdır: bir şirket eklediğinde ona ihtiyaçlarını, iletişim kişilerini ve açık fırsatlarını bağlayabilirsin.',
        },
        candidates: {
          title: 'Henüz müşteri adayı yok',
          adminBody: 'Eklediğin ya da içe aktardığın her müşteri adayı; temsilcisi, hesabı ve aşamasıyla birlikte bu listeye düşer.',
          adminCta: 'Müşteri adayı ekle',
        },
        requisitions: {
          companyBody: 'Bir talep, temsilcilere hangi pozisyon için işe aldığını, kaç kişiye ihtiyacın olduğunu ve hangi yetkinliklerin önemli olduğunu anlatır. Birini oluştur ki sana uygun kişiler önerilebilsin.',
        },
        interviewRequests: {
          mentorBody: 'Bir hesap müşteri adaylarından biriyle görüşmek istediğinde talep, önerilen saatlerle birlikte burada belirir; görüşmeyi buradan ayarlarsın.',
        },
        weeklyReports: {
          menteeBody: 'Haftalık rapor; ne yaptığını, ne kadar sürdüğünü ve seni neyin engellediğini anlatan kısa bir nottur. İlkini yukarıdaki formda yaz ki muhatabın yorum yapabilsin.',
          mentorBody: 'Müşteri adayın rapor gönderdikçe en yeniden başlayarak burada listelenir; onaylayabilir ya da değişiklik isteyebilirsin. Henüz gönderilmiş bir rapor yok.',
        },
        documents: {
          mentorBody: 'Müşteri adayın henüz bir şey yüklemedi. Sözleşmeleri, sipariş formları ve sertifikaları geldikçe sürüm geçmişiyle birlikte burada görünecek.',
          menteeBody: 'Sözleşmelerin, sipariş formların ve sertifikaların burada durur. İlkini aşağıdan yükle; muhatabın anında görebilsin.',
          adminBody: 'Bu müşteri adayı için yüklenen teklif, sözleşme gibi belgeler sürüm geçmişleriyle birlikte burada listelenir. İlkini aşağıdan yükle.',
        },
        portalGoals: {
          title: 'Henüz muhatap atanmadı',
          menteeBody: 'Hedefler, değerlendirmeler ve haftalık raporlar bir fırsata bağlıdır; bir yönetici sana muhatap atadığında açılırlar. Eksiksiz bir profil bunu hızlandırır.',
        },
        todos: {
          body: 'Bu liste; lead\'lerin için yapılacakları, bir ekip arkadaşının sana verdiklerini ve kendi eklediklerini bir arada tutar. İlk satırı yukarıdaki kutuya yaz.',
        },
        candidatesArchived: {
          body: 'Arşivlediğin müşteri adayları silinmek yerine burada tutulur; kapanmış bir kayıt her zaman yeniden açılabilir. Henüz kimse arşivlenmemiş.',
        },
        documentTemplates: {
          body: 'Bunlar, hazır kütüphanenin yanına kendi yüklediğin şablon dosyalarıdır. Bir tane yükle; bütün ekibin kullanımına açılsın.',
        },
      },
      landing: {
        fPipelineT: 'Hat takibi',
        fPipelineD: 'Her müşteri adayı tek panoda, ilk temastan kazanılana ya da kaybedilene kadar — sürükle-bırak aşamalar, aşama başına son tarih ve gecikme işaretleri, kimin neyi ne zaman taşıdığının tam geçmişi.',
        fCompanyT: 'Firmalar & kişiler',
        fCompanyD: 'Sattığınız firmaları ve içindeki kişileri takip edin — yeni bir firmayı ve müşteri adayını tek adımda ekleyin, her firmanın ihtiyacını kaydedin, açık fırsatların hepsini tek yerde görün.',
        fCommsT: 'İletişim',
        fCommsD: 'RSVP’li toplantı davetleri, her fırsatta uygulama içi mesajlaşma, tekil ve toplu e-posta, duyurular, kategori bazlı bildirim tercihleri, hatırlatmalar ve haftalık özet.',
        fDocsT: 'Belgeler & şablonlar',
        fDocsD: 'Her aday ve firmada sürümlü yüklemeler; teklif ve takip yazıları için çok dilli şablon kütüphanesi, uygulama içi önizleme ve PDF dışa aktarma.',
        fAnalyticsT: 'Analitik & içgörü',
        fAnalyticsD: 'Dönüşüm hunisi, aşama başına süre ve yaşlanma, temsilci başına fırsat ve sonuçları, tarih aralığı seçicili altı aylık eğilimler.',
        fPrivacyT: 'Erişim & gizlilik',
        fPrivacyD: 'Rol bazlı erişim, iki adımlı doğrulama, e-posta doğrulaması, etkinlik günlüğü ve tam KVKK/GDPR araç seti: onay, saklama hatırlatmaları, silme ve tek tıkla veri dışa aktarma.',
        fPlatformT: 'Çalışması keyifli bir yer',
        fPlatformD: 'Üç dil (EN/TR/DE), karanlık mod, ayarlanabilir yazı boyutu, genel arama ve çevrimdışı destekli uygulama olarak kurulum (PWA).',
        pipelineTitle: 'İlk temastan kapanan anlaşmaya',
        pipelineNote: 'Her aday kapanmaz: kaybedilen anlaşmalar da kaydedilir, huni size doğruyu söyler.',
        stageApply: 'Yeni aday',
        stageInterview: 'İletişime geçildi',
        stageInternship: 'Teklif gönderildi',
        stageHired: 'Kazanıldı',
        ctaTitle: 'Her anlaşmayı tek yerde görmeye hazır mısınız?',
        ctaSubtitle: 'Hattınızı dakikalar içinde kurun — ekibiniz davetle giriş yapar.',
        ctaMentee: 'Giriş yap',
        trans5T: 'Mekanizma olarak onay',
        trans5D: 'Müşteri verisi ekibiniz dışında kimseye gösterilmez; her onay sürümüyle kaydedilir ve her an geri alınabilir. E-posta ve telefon hiçbir herkese açık sayfada görünmez.',
        badge: 'Pazarlama CRM · Adayları takip edin · Anlaşmaları kapatın',
        heroTitle: 'Her aday, her görüşme, her anlaşma —',
        heroAccent: 'tek bir hatta.',
        heroSubtitle: 'Müşterilerinizi ilk temastan kapanışa kadar takip edin. Her anlaşmanın nerede olduğunu, en son kimin dokunduğunu ve sıradaki adımı — tabloda parça parça aramak yerine — tek bakışta görün.',
        featuresTitle: 'Kapatmak için ekibinizin ihtiyacı olan her şey',
        becomeMentor: 'Satış temsilcisi olmak ister misiniz?',
        fMentorT: 'Temsilciler kendi işini yürütür',
        fMentorD: 'Temsilciler kendi müşteri adaylarını ekler; toplantı, geri bildirim, e-posta, arama ve WhatsApp görüşmelerini kaydeder; özel notlar tutar ve panolarında ilgi bekleyenler kuyruğunu görür — yönetici de hepsini yapabilir.',
        fGrowthD: 'Görev listeli ve ilerleme takipli fırsat projeleri, kişisel hedefler, çift yönlü yapılandırılmış ara/final değerlendirmeleri ve müşteri adayı–temsilci arası yerleşik Soru & Cevap.',
        roleMentor: 'Satış temsilcisi',
        roleMentee: 'Müşteri adayı',
        heroModel: 'Kullanıcı başına tek fiyat — gizli ek ücret yok.',
        freeCoreBody: 'Mesajlar, görüşmeler, hedefler, değerlendirmeler ve pipeline’ın tamamı her pakete dahildir — kullanıcı başına faturalanır, gizli ek ücret yok.',
        liveMentors: '{n} temsilci',
        liveWaiting: 'temsilci bekleyen {n} müşteri adayı',
        pickMenteeT: 'Bir çözüm arıyorum',
        pickCompanyD: 'Müşteri adayını, onunla aylarca çalışmış temsilcisinden tanı.',
        audCompanyTitle: 'Müşteri adayını CV’sinden değil, onunla aylarca çalışan satış temsilcisinden tanıyın.',
        audCompanyMetaDescription: 'Müşteri adaylarınızı ilk günden izleyin, kararı iki görüşmeye değil aylara yayılan kayda dayandırın.',
        audCompanySubtitle: 'Müşteri adaylarınızı ilk günden izleyin, kararı iki görüşmeye değil aylara yayılmış yazılı bir kayda bakarak verin. Pilot dönemdeyiz: hesabı biz açıyoruz, ücret almıyoruz, sözleşme yok.',
        audCompany1T: 'Müşteri adayınız nerede, ne durumda?',
        audCompany1D: 'Hesabınıza bağlı her müşteri adayının hangi aşamada olduğunu, satış temsilcisinin kim olduğunu ve sürecin hunisini tek ekranda görürsünüz. Görüşme notlarını ve hedefleri temsilci tutar; siz durumu ve temsilcinin dönemsel değerlendirmesini okursunuz. Yazma yetkisi sizde değil — kaydı tutan tarafın tarafsız kalması için.',
        audCompany2D: 'Süreç tek bir hatta izlenir: fırsat başlayacak → fırsat devam ediyor → kapanmaya hazır → kazanıldı. Müşteri adayını bir görüşme performansıyla değil, aylarca süren gerçek işle tanırsınız.',
        audCompany3D: 'Müşteri adayının zaten bir satış temsilcisi var: hedeflerini koyan, düzenli görüşen, ilerlemesini yazan, dönemsel değerlendirme üreten biri.',
        audCompany4T: 'Satış temsilcisi imzalı müşteri adayı karnesi.',
        audCompany4D: 'Hesabınızla fırsatı başlayan her müşteri adayı için satış temsilcisi iki kez — ara ve final — dört başlıkta puan ve yazılı yorum girer: teknik, iletişim, güvenilirlik, gelişim. Yanında adayın tamamladığı gerçek proje görevleri durur. Karne, birlikte geçen zamanın ürünüdür: havuz tanışma yeridir, karar yeri değil. Değerlendirmelerin hesaba açılması premium bir yetkiye bağlı ve bugün elle açılıyor.',
        stories: {
          joinHint: 'Kendi müşteri adaylarınız burada nasıl görünürdü, görmek ister misiniz?',
          roles: {
            mentor: 'Satış temsilcisi',
            mentee: 'Müşteri adayı',
          },
        },
        faqMentee5A: 'Müşteri adayı hiçbir şey ödemez. Seninle ilgilenen ekip kullanıcı başına öder — onlara verini değil, yazılımı satıyoruz.',
        faqCompany1A: 'Hesabınızı biz açıp mevcut müşteri adaylarınızı sisteme bağlıyoruz; panelde en az bir gerçek müşteri adayı olmadan size link göndermiyoruz.',
        ctaMentor: 'Satış temsilcisi olarak başvur',
      },
      featureCatalog: {
        title: '{product} neler yapabilir',
        subtitle: 'Tüm özellik kataloğu — ilk temastan kapanan anlaşmaya, tüm ekibiniz için.',
        categories: { tracking: 'Pipeline & lead’ler', collaboration: 'Birlikte çalışma', companies: 'Firmalar & büyüme', insights: 'İçgörü' },
        items: {
          calendar: { d: 'Toplantılar, takip günleri, deneme süresi bitişleri ve aşama son tarihleri tek takvimde — aylık, haftalık, günlük ya da sade bir yaklaşan listesi; telefonda varsayılan olarak yaklaşan listesi açılır. Takvime kendi uygulamanızdan kişisel, iptal edilebilir bir bağlantıyla abone olabilirsiniz; her toplantı daveti bir .ics ekiyle ulaşır. Her görünüm ekrandaki aralık için .ics dosyası olarak indirilir ve duvara asılacak sade bir sayfa olarak yazdırılır.' },
          reportSegments: { d: 'Kendi özniteliklerinizi tanımlayın — bölge, sektör, ekip, kıdem olarak okunan bir başlangıç tarihi — Excel ya da CSV ile içe aktarın; pipeline ve lead kaynağı raporlarını bunlara göre yan yana ya da tek tek kırın. Beş kayıttan küçük segmentler her zaman tek bir adlandırılmış satırda birleştirilir; kimse tek başına ayırt edilemez ve toplamlar tutar.' },
          whiteLabel: { d: 'Her kurum için marka adı, logo, renkler ve destek iletişim bilgileri saklanır; kurumun markası ürünün geneline uygulanır — giriş sonrası bütün ekranlar, ekibinize ve lead’lerinize giden her e-posta. Doğrulanmış kendi alan adı, bizim sayfamız yerine kurumun kendi karşılama sayfasıyla açılabilir.' },
          integrations: { d: 'Kendi sistemleriniz lead’leri, fırsatları, etkileşimleri, toplantıları ve firmaları okuyabilir; lead, aşama değişikliği ve etkileşim yazabilir; bir şey değiştiğinde imzalı webhook alabilir. Anahtarlar kaynak bazında yetkilendirilir ve kurumunuza bağlıdır, her liste imleçle sayfalanır ve sözleşmenin tamamı — yazılı bir kullanımdan kaldırma politikasıyla — geliştirici sayfasında herkese açıktır.' },
          stageAutomation: { d: 'Bir lead bir aşamaya girdiğinde ya da çıktığında sabit adımlar çalışır: temsilciye bildirim gider, hazır bir e-posta gönderilir, aşama son tarihi konur, belge istenir, etiket eklenir. Bir kuralı açmadan önce gerçek aşama geçmişinize karşı çalıştırıp kime ulaşacağını görün — her çalıştırma adım adım kaydedilir.' },
          messaging: { d: 'Fırsat başına thread’ler, ekler ve cevaplanabilir e-posta yansıtması olan tek gelen kutusu — bildirimi kendi e-posta uygulamanızdan yanıtlayın, cevabınız thread’e düşer. Mesajlar gelen kutusu açıkken anında görünür; izin verirseniz uygulama kapalıyken de cihazınıza bildirim gelir. Yarım kalan yanıt gönderilene kadar sohbet başına saklanır ve karşı taraf yazarken bunu görürsünüz. Sürekli verdiğiniz yanıtlar ortak bir hazır yanıt havuzunda durur — İngilizce, Türkçe ve Almanca bir kez yazılır, kendi dilinizde tek tıkla eklenir.' },
          videoCalls: { d: 'Bir müşteri adayı, firma ekibi veya sohbetle tek tıkla görüşme başlatın; görüşme, kaydın yanındaki yan panelde kendi Jitsi kiracımızda açılır — hesap yok, kurulum yok, süre sınırı yok. Görüşme ücretsiz herkese açık odaya düşmek zorunda kalırsa panel bunu kimse katılmadan önce söyler ve konuşmayı sürdürmenin tek tıklık yolunu verir. Link davet edilen herkese e-postayla gider ve her tarayıcıda çalışır.' },
          externalGuests: { d: 'Bir toplantı her zaman yalnızca kendi ekibinizden ibaret değildir. Planlayıcıya herhangi bir e-posta adresi yazın; o kişi aynı odaya, aynı Evet/Hayır butonlarıyla davet edilsin — hesap yok, kayıt yok, kendi takvimi için .ics var. Kimin kabul ettiğini görürsünüz ve yanlış adrese giden bir davet geri alınabilir; bağlantısı da o anda çalışmayı bırakır.' },
          ownWorkspace: { t: 'Her satış temsilcisine kendi çalışma alanı', d: 'Her temsilci kendi portföyüne giriş yapar: müşteri adayları ve hesapları, vadesi gelen takipler ve deneme bitişleri, kendi panosu — ve az önce yaptığı görüşmeyi hemen kaydetme imkânı. Başka bir temsilcinin ya da başka bir kurumun fırsatları gizli bir sekmede durmaz; o sayfada hiç yoktur.' },
          inviteLinks: { d: 'Adresini bilmediğiniz birini davet edin: alanı boş bırakın, elden verebileceğiniz tek kullanımlık ve 7 gün geçerli bir bağlantı üretilsin. Bağlantıyla kaydolan kişi doğrudan gönderene bağlanır ve özel bir not, birbirine benzeyen bağlantıları ayırt edilebilir kılar.' },
          pricing: {
            d: 'Fiyat listesi teklifte değil, sitede: paket bantları, yönetici koltukları, aşım ücreti ve tüm ek paketler. Tek ölçü birimi aktif fırsat olduğu için satış temsilcileri ve müşteri adayları yapısal olarak faturalanamaz; sayfa hiçbir pakette neyin ölçülmediğini de açıkça yazar.',
          },
          rematch: {
            t: 'Farklı bir muhatap isteyin',
            d: 'Temsilcisiyle işler yürümeyen bir müşteri adayı, sebep kategorisi ve isteğe bağlı bir notla ekipten farklı bir muhatap isteyebilir. Yönetici karar verene kadar mevcut fırsat tamamen canlı kalır, değişim tek adımda yapılır — kimse muhatapsız kalmaz — ve ayrılan temsilciye yalnızca fırsatın devredildiği bildirilir, hakkında yazılanlar asla gösterilmez.',
          },
          activityReport: {
            d: 'Satış temsilcileri ve adminler için rıza temelli müşteri adayı aktivite özetleri: girişler, sitede geçen süre, gezilen sayfalar ve tamamlanan görevler.',
          },
          menteeOwnProject: {
            d: 'Bir müşteri adayı yalnızca projelere atanmaz — kendisi de proje başlatabilir. Portaldan açılan projenin sahibi onu açan kişidir: tüm alanları düzenler, yapılacaklarını yönetir. Kendi projesi gizli başlar; yani bir yönetici birini ekleyene ya da projeyi vitrine çıkarana kadar tek kişilik bir ekiptir — vitrindeyken sahibi katılma isteklerini onaylayarak ekibini büyütür.',
          },
          menteeInsights: {
            d: 'Bir müşteri adayının satış temsilcisinin ve ekibin okuduğu etkinlik özetini artık kendisi de portaldaki kendi sayfasında okuyor: hedefler, toplantılar, etkileşimler, aşama değişimleri ve mesajlar; etkinlik takibi açıkken sitede geçen süre ve gezilen sayfalar. Başkalarıyla kıyaslama yok, puan yok ve asla ücretli bir özellik değil.',
          },
          publicProfiles: {
            d: 'Müşteri adayları ve satış temsilcileri isterlerse kişisel veri içermeyen herkese açık bir profil sayfası açabilir — linki LinkedIn, WhatsApp veya Slack’te paylaşıldığında isim, rol, konum ve öne çıkan becerileri gösteren markalı bir karta dönüşür.',
          },
          interviewRequests: {
            d: 'Hesaplar müşteri adaylarını iş talebi bazında kısa listeye alıp mülakat ister; ekip veya atanmış satış temsilcisi her talebi planlamadan önce değerlendirir.',
          },
          aiPackage: {
            d: 'Müşteri adaylarına CV geri bildirimi ve mülakat hazırlığı, satış temsilcilerine etkileşim özeti, AI destekli atama ve yöneticilere değerlendirme yorumlarıyla haftalık rapor engellerindeki temalar — her tema arkasındaki satırlara bağlı. Hepsi rıza ve kota kapılı.',
          },
          matchingRules: {
            d: 'İyi bir satış temsilcisi atamasını neyin belirlediğine — beceri, dil, alan, şehir, saat dilimi, kapasite — ve her birinin ne kadar önemli olduğuna karar verin; pazarlıksız kuralları işaretleyin, kimse kendi yöneticisine ya da eski muhatabına atanmasın. Deneme çalıştırması bağlamadan önce kimin kime atanacağını gösterir ve fazla sıkı kuralı adıyla söyler. Her skor kendini kural kural açıklar.',
          },
          matchQuality: {
            d: 'Platformun yaptığı her satış temsilcisi önerisi, listede kaçıncı sırada gösterildiğiyle birlikte kaydediliyor; tek tıkla kapatma ise nedenini soruyor — yanlış alan, kapasite yok, dil, zaten atanmış. Analiz sayfası da her ekip sorumlusunun bir gün sorduğu soruyu yanıtlıyor: öneriler gerçekte ne sıklıkla kabul ediliyor ve ilk sıradaki temsilci cidden seçiliyor mu? Öneri yine sadece öneri kalıyor — kararı her zaman bir insan veriyor.',
          },
          selfServe: {
            t: 'Self-servis müşteri adayı başvurusu',
            d: 'Müşteri adayları kendileri kaydolur, onboarding’i tamamlar ve muhatap talep eder; adminler kuyruktan onaylar.',
          },
          outcomeComms: {
            d: 'Bir fırsat bittiğinde portal, durumu sessizce değiştirmek yerine nerede olunduğunu ve bundan sonra ne yapılabileceğini yazar; temsilciye boş sayfa değil, düzenlemeye hazır bir mesaj verilir. Otomatik gönderim varsayılan kapalı — giden her red mesajını önce bir insan okur. Aradığını başka yerde bulan müşteri adayı ise başarısızlık sayılmaz, kendi metniyle karşılanır.',
          },
          joinRequests: {
            d: 'Açık projeler, sahibinin tek tıkla onayladığı katılma talepleri alır; müşteri adayı, satış temsilcisi ve admin dahil herkesin, gelen kişiyi kimin getirdiğini kaydeden kişisel davet linki olur.',
          },
          todos: {
            d: 'Bir kişinin yapması gereken her şey tek yerde: satış temsilcisinin verdikleri, projelerinden gelenler, üstlenebileceği sahipsiz proje hedefleri ve kendine yazdıkları — bitenler silinmez, arşivlenir. Ortak ve çok dilli listeden gelen madde ona bağlı kalır: metni bir kez düzenlemek, o maddeyi alan herkeste kendi dilinde güncellenmesini sağlar. Her maddeye bitiş tarihi verilebilir: tarihi en yakın olan önce, tarihsizler sonda görünür, gecikenler yalnızca renkle değil “Gecikti” yazısıyla işaretlenir ve temsilci ya da yönetici sorumlu olduğu herkesin listesini tek yerde okuyabilir.',
          },
          dualRole: {
            d: 'Bir satış temsilcisi aynı zamanda müşteri adayı olabilir. Başkalarıyla ilgilenen kişinin kendisinin de bir muhataba ihtiyacı olabilir — bir temsilciye kendi temsilcisi atandığında, satış sayfalarının yanında müşteri adayı portalı da açılır ve kenar çubuğundaki görünüm düğmesiyle ikisi arasında geçilir. Yöneticiler bir fırsatın iki tarafına da herkesi koyabilir; kimse kendisiyle eşleştirilemez.',
          },
          weeklyReports: {
            t: 'Haftalık müşteri adayı raporları',
            d: 'Müşteri adayları haftalık rapor yazar, taslaklarını saklar ve günlüklerini yazdırır; temsilciler her gönderimi onaylar veya değişiklik ister. Eksik raporlar temsilcinin dikkat kuyruğuna ve haftalık hatırlatmaya yansır; koordinatörler dönem boyu uyum matrisi, tek tıkla hatırlatma, XLSX dışa aktarma ve müşteri adayı başına yazdırılabilir rapor defteri alır.',
          },
          newsletter: {
            d: 'CV ve mülakat tavsiyelerini emojili, kısa sayılar hâlinde ulaştırır; İngilizce, Türkçe ve Almanca bir kez yazılır, her okuyucuya kendi dilinde gider. Elle ya da haftalık, iki haftalık, aylık programla gönderilir; satış temsilcileri aynı sayıda koçluk bakışını da görür, her gönderim kayda geçer ve tek dokunuşla abonelik bırakılır.',
          },
          groupSessions: {
            d: 'Açılış brifingini, ofis saatini ya da tanıtım oturumunu bir ekibe veya tüm kuruma yayımlayın. Katılımcılar yer ayırır; kontenjan dolunca yedek listeye girer ve biri iptal ettiğinde otomatik olarak — haber verilerek — yukarı çıkar. Ev sahibi kimin katıldığını kaydeder, her katılımcı kendi kaydını görür.',
          },
          mentorSelfApply: {
            t: 'Self-servis satış temsilcisi başvurusu',
            d: 'Herkes hesap açmadan satış temsilcisi olmak için başvurabilir; adminler kuyruktan inceler, incelemeye alır, onaylar veya reddeder; onay, temsilcinin hesabını otomatik olarak oluşturur veya yükseltir.',
          },
          offers: {
            d: 'Bir müşteri adayının fırsat kartından üç adımda teklif oluşturun, önizleyin ve gönderin; müşteri adayı portalından kabul veya (nedeniyle) reddeder, kararı kalıcı olarak görünür kalır, süresi geçen teklifler kendiliğinden süresi doldu olur — her adım kaydedilir ve bildirilir. Yönetici teklif listesi hangi tekliflerin hâlâ beklediğini, hangilerinin bu hafta dolduğunu ve hangilerinin neden reddedildiğini yanıtlar.',
          },
        },
      },
      pricing: {
        heroBadge: '{product} fiyatları',
        heroTitle: 'Kullanıcı başına tek fiyat, sürpriz yok',
        heroSubtitle: 'Satış ekipleri için kullanıcı başına faturalanan paketler. Gizli ek ücret yok — kendiniz çalıştırmak isterseniz kod açık kaynak.',
        discountsTitle: 'Şimdiden doğru olanlar',
        freeTitle: 'Kullanıcı başına faturalama, sürpriz yok',
        freeBody: 'Paketler satış ekibindeki kullanıcı başına faturalanır. Gizli ek ücret yok — her paket ve sınırları bu sayfada listelenir.',
        neverMetered: {
          messaging: 'Satış temsilcisi ve müşteri adayı arasındaki mesajlar',
          portal: 'Müşteri adayı portalı',
        },
        planDesc: {
          employer_free: 'Bir marka sayfası ve temsilci onaylı kısa listeye yanıt verme.',
        },
        meteringCounted: 'Sayılır: takvim ayı içinde herhangi bir etkinliği kayda geçmiş, ACTIVE durumdaki bir fırsat.',
        meteringNeverCounted: 'Asla sayılmaz: satış temsilcileri ve müşteri adayları. Onlar ölçebileceğimiz bir birim değil.',
        employerSubtitle: 'Ayrı bir cüzdan, farklı bir alıcı. Buradaki hiçbir şey bir ekibin ödediğini değiştirmez, bir hesabın ödediği hiçbir şey de müşteri adayı tarafına geçmez.',
        faq1Q: 'Satış temsilcisi ya da müşteri adayı hiç ödeme yapar mı?',
        faq1A: 'Hayır — ve bu sessizce değiştirebileceğimiz bir politika değil, çünkü onlar ölçü birimi değil. Satılacak bir temsilci koltuğu ya da müşteri adayı koltuğu yok.',
        faq2A: 'ACTIVE durumda, bir satış temsilcisine atanmış bir müşteri adayı ve o takvim ayında en az bir kayıtlı etkinlik. Duraklattığınız bir fırsat sayılmaz; tamamlanan bir fırsat, tamamlandığı ay saymayı bırakır.',
        ctaMenteeT: 'Satış temsilcisi istiyorum',
        ctaMentorT: 'Müşteri adaylarıyla çalışmak istiyorum',
        ctaMentorA: 'Satış temsilcisi olarak başvur',
      },
      bulkInvite: { roleMentee: 'Müşteri adayı', roleMentor: 'Satış temsilcisi', inputPlaceholder: 'ada@example.com\nlinus@example.com,Linus Torvalds,MENTOR' },
      assignMentor: {
        label: 'Temsilci ata',
        chooseMentor: 'Bir temsilci seç…',
        alreadyAssigned: 'Bu müşteri adayının zaten bir temsilcisi var.',
        suggestHint: 'En uygun temsilciyi öner (mümkünse yapay zekâ destekli)',
        noSuggestion: 'Önerilecek uygun temsilci yok.',
        confirmAtCapacity: 'Bu temsilcinin kapasitesi dolmuş görünüyor. Yine de atansın mı?',
        confirmNotAccepting: 'Bu temsilci yeni müşteri adayı almadığını belirtti. Yine de atansın mı?',
      },
      roleChangeEmail: {
        subjectMentor: 'Hesabın artık bir satış temsilcisi hesabı',
        subjectMentee: 'Hesabın artık bir müşteri adayı hesabı',
        headingMentor: 'Artık satış temsilcisisin',
        headingMentee: 'Hesabın artık bir müşteri adayı hesabı',
        bodyMentor: 'Bir yönetici hesabını satış temsilcisi hesabına dönüştürdü. Tüm cihazlardan çıkış yapıldı; tekrar giriş yaptığında satış çalışma alanına ineceksin. Mevcut fırsatların ve geçmişin aynen duruyor.',
        bodyMentee: 'Bir yönetici hesabını müşteri adayı hesabına dönüştürdü. Tüm cihazlardan çıkış yapıldı; tekrar giriş yaptığında hesap sayfana ineceksin. Mevcut fırsatların ve geçmişin aynen duruyor.',
      },
      evaluationFramework: {
        subtitle: 'Bir fırsatın neye göre puanlandığı. Dokunmazsan yerleşik kriterler geçerli kalır; kendi kriterlerini tanımlarsan değerlendirmelerin yazıldığı ve okunduğu her yerde onların yerini alır.',
        onMentee: 'Temsilcinin müşteri adayını puanladığı kriterler',
        onMentor: 'Müşteri adayının temsilciyi puanladığı kriterler',
      },
      slaQueue: {
        colOwner: 'Temsilci',
        levelMentor: 'Temsilciye bildirildi',
        complianceDefinition: 'Dönem içinde, hizmet seviyesi tanımlı bir aşamadan yapılan geçişlerin, o süre dolmadan yapılanlarının oranı — müşteri adayının aşamaya girdiği andan itibaren, takvim günüyle ve bugün tanımlı hizmet seviyelerine göre ölçülür. Yeniden etkileşim havuzundaki müşteri adayları ve saati durmuş aşamalar sayılmaz.',
        colName: 'Müşteri adayı',
      },
      stageSla: {
        escalateHint: 'Üst kademe: bir aşama son tarihi geçtikten bu kadar gün sonra hâlâ gecikmişse kurumun yöneticilerine de — bir kez — haber verilir. Boş bırakırsan, eskisi gibi yalnızca temsilciye hatırlatılır.',
        scopeMentor: 'Temsilci',
        allMentors: 'Tüm temsilciler',
        overrideHint: 'Bir istisna düzenliyorsun. Bu kayıtlar için kurumun sayısının önüne geçer — önce temsilci ve kohort birlikte, sonra temsilci, sonra kohort, en son kurum. Devralmak için aşamayı boş bırak. Boş bırakılan üst kademe de devralınır; pano limitleri kurum genelinde kalır.',
        sourceMentor: 'bu temsilci',
        sourceMentorCohort: 'bu kohorttaki bu temsilci',
        subtitle: 'Bir aşamada en fazla ne kadar beklenebileceği; aşıldığında temsilciye uyarı gider. Boş bıraktığın aşamanın kuralı yoktur — hiç kural tanımlamayan bir kurum eskisi gibi çalışmaya devam eder.',
        calendarDays: 'İş günü değil, takvim günü sayılır: hafta sonu bekleyen müşteri adayı da beklemiştir. Bu seçim yalnızca daha erken uyarır, daha geç değil.',
        appliesOnMove: 'Sayaç, müşteri adayı aşamaya geldiği anda kurulur: panoda, müşteri adayı sayfasında ve toplu ilerletmede aynı şekilde. Elle yazdığın bir tarih her zaman kuralın önüne geçer.',
      },
      share: { title: '{product} ile paylaşıldı' },
      publicProfile: {
        poweredBy: '{product}',
        requestHint: '{name} ile çalışmak ister misin? Giriş yap ya da hesap aç ve isteğini gönder.',
        mentor: 'Satış temsilcisi',
        activeMentees: 'Aktif müşteri adayı sayısı',
        evaluationTitle: 'Temsilci değerlendirmesi',
        evaluationByMentor: 'temsilci',
      },
      imprint: { intro: 'Bu {product} kurulumunu kim işletiyor ve kendisine nasıl ulaşılır.' },
      privacy: {
        intro: 'Müşteri adaylarını, hesapları ve fırsatları yönetmek için sağladığınız bilgileri saklarız. Bu bildirim; neyi, neden işlediğimizi, kimin görebileceğini, ne kadar sakladığımızı ve haklarınızı açıklar (GDPR Md. 13–15).',
        controllerBody: 'Burada işlenen kişisel verilerin sorumlusu, bu {product} kurulumunu işleten {operator}. Posta adresi ve diğer iletişim bilgileri künyede yayınlanıyor.',
        controllerUnset: 'Veri sorumlusu, bu {product} kurulumunu işleten taraftır; bilgileri bu dağıtımın künyesinde yayınlanır.',
        purposesBody: 'Platformu işletmek için: müşteri adaylarını ve hesapları satış hattında takip etme, satış temsilcilerine atama, etkileşimleri kaydetme, planlama ve iletişim. Bir satış temsilcisi size yazdığı e-postada bu CRM’in adresini gizli kopyaya (BCC) eklerse ya da sizin yanıtınızı bu adrese yönlendirirse, e-postanın tarihi, konusu ve ilgili e-posta adresleri hesabınızda bir etkileşim olarak kaydedilir; içerik ve ekler saklanmaz.',
        legalBasisBody: 'İşleme, rızanıza (Md. 6(1)(a)) ve satış sürecini yürütmenin meşru menfaatine (Md. 6(1)(f)) dayanır. İsteğe bağlı işlemeler her zaman ayrı bir rıza gerektirir.',
        recipientsBody: 'Rolünüze göre: bir müşteri adayının kaydı ve etkileşim geçmişi, onu üstlenen satış temsilcisi ve yöneticiler tarafından görülür. Temsilciler yalnızca kendi müşteri adaylarını ve hesaplarını görür. Verilerinizi asla satmayız. Herkese açık ana sayfada, yalnızca pazarlama çerezlerini kabul ederseniz canlı sohbet tawk.to üzerinden yüklenir; IP adresinizi ve sohbete yazdıklarınızı alır. Kabul etmezseniz ya da sohbete dokunmazsanız onlara hiçbir şey gitmez.',
        use: 'Verileriniz yalnızca platformu işletmek için kullanılır — satış hattı takibi ve iletişim.',
        aiBody: 'Bazı özellikler bir yapay zekâ sağlayıcısına metin gönderebilir. Bir konuşmada özet ve yanıt önerisi, son mesajları konuşmadaki kişilerin adlarıyla gönderir; bunun için mesajı okunan diğer herkesin ayrı rıza vermiş olması gerekir. Bu rıza Hesap → Gizlilik’ten istenildiği zaman geri alınabilir ve üretilen metinler o zaman silinir. Yazılı anket yanıtları, kimin yazdığı olmadan özetlenir. Diğer özellikler yalnızca panodaki toplamları ya da ekipten birinin bu iş için yazdığı veya yapıştırdığı bir metni gönderir. Konuşmalardaki ve anket yanıtlarındaki e-posta adresleri ve telefon numaraları önce maskelenir. Gönderilen istek hiçbir zaman saklanmaz; üretilen bazı metinler saklanır, hangileri olduğu yapay zekâ sayfasında yazılıdır. Bir yönetici yapay zekâyı tüm kurum için kapatabilir. Her özelliğin neyi gönderdiği, neyi bilerek göndermediği ve sağlayıcının kim olduğu yapay zekâ sayfasında tek tek yazılıdır.',
      },
      terms: {
        intro: '{product} kullanarak bu şartları kabul etmiş olursunuz.',
        use: 'Platformu yalnızca yasal müşteri ve satış yönetimi için kullanın.',
      },
      trust: {
        operatorUnset: 'Bu kurulum henüz bir işletici yayımlamadı. {product} açık kaynaktır ve her dağıtım kendi işleticisini kendi künyesinde belirtir.',
        posture: {
          dataD: 'Verin satılmaz. Kod tabanında ödeme sağlayıcısı, reklam ağı veya veri simsarı yok.',
          crmD: 'Analitik ve canlı sohbet yalnızca herkese açık kabuktan yüklenir, hiçbir zaman uygulamanın kendisinden değil. Oturum açılmış bir sayfa görüntülemesi bir müşteri adayının adını sağlayıcıya taşırdı; bu yüzden mümkün değil.',
        },
        residencySelfHost: '{product} AGPL-3.0-or-later lisanslıdır. Kendi kurulumunuzu, kendi altyapınızda, kendi yargı alanınızda, kimseden izin almadan ve kimseye ödeme yapmadan çalıştırabilirsiniz. Bu projenin sunabileceği en güçlü veri yerleşimi güvencesi budur, çünkü bizi sorunun dışına çıkarır. İkili lisanslama, hak sahibi Mehmet Erşahin’den alınabilir — bir şirket değil, gerçek bir kişi.',
        freeNote: 'Bu sayfadaki hiçbir şey ücretli bir eklenti değil.',
      },
      accessibility: {
        intro: '{product} uygulamasını bir satış temsilcisinin, bir yöneticinin ya da bir sistem yöneticisinin klavyeyle, ekran okuyucuyla, büyüteçle ya da kol mesafesindeki bir telefonla kullanabileceği şekilde geliştiriyoruz. Bu beyan hangi standardı ölçüt aldığımızı, bunu nasıl denetlediğimizi, henüz neyin çalışmadığını ve bir engelle karşılaştığınızda kime yazacağınızı anlatır.',
        scopeBody: 'Bu kurulumdan sunulan {product} web uygulaması: herkese açık sayfalar, giriş akışı ve arkasındaki temsilci ve yönetici alanları. Kullanıcıların yüklediği dosyaları, başkasının posta istemcisinde görüntülenen e-postaları ve aşağıda adı geçen üçüncü taraf hizmetleri kapsamaz.',
        evidence: {
          dragAlternative: 'Aşama sürükle-bırak olmadan da değiştirilebiliyor: pipeline panosundaki her kart fırsatın sayfasına bağlanıyor ve oradaki aşama seçici yalnızca klavyeyle çalışıyor.',
        },
        limitations: {
          thinFixture: 'Otomatik tarama, ortak kod tabanını varsayılan ürün yapılandırmasıyla çalıştırıyor; dolayısıyla yalnızca {product} uygulamasının gösterdiği ekranlar ve metinler henüz otomatik denetimin kapsamında değil.',
        },
      },
      ai: {
        intro: 'Bu sayfa, üçüncü bir tarafın çalıştırdığı bir dil modeline metin gönderen her özelliği adıyla anar; sunucumuzdan tam olarak neyin çıktığını ve neyin bilerek çıkmadığını söyler; bir denetçinin yapmış olmamızı bekleyeceği bir şeyi henüz yapmadıysak onu da söyler.',
        tasks: [
          {
            name: 'Konuşma özeti ve yanıt önerisi',
            audience: 'Konuşmadaki kişiler için. Yanıt bir taslaktır; yalnızca sen gönderebilirsin.',
            sent: 'Son mesajlar, tarihleri ve konuşmadaki kişilerin adları.',
            withheld: 'Ekler. Metindeki e-posta adresleri, telefon numaraları ve bağlantılar maskelenir.',
            consent: 'Mesajı okunan diğer herkesin rızası. Biri eksikse çalışmaz.',
          },
          {
            name: 'Yazılı anket yanıtlarındaki temalar',
            audience: 'Yöneticiler için, bir anketin sonuçlarında.',
            sent: 'Tek bir açık sorunun yanıtları; e-posta adresleri, telefon numaraları ve bağlantılar maskelenmiş olarak.',
            withheld: 'Hangi yanıtı kimin yazdığı ve veritabanımızdaki hiçbir kimlik. Anketin yanıt eşiğinin altında hiçbir şey gönderilmez.',
            consent: 'İstenmez: yanıtlar isimsiz gönderilir ve bir yönetici her birini zaten okuyabilir.',
          },
          {
            name: 'Panoda ne değişti',
            audience: 'Yöneticiler için, analiz sayfasında.',
            sent: 'Panonun zaten gösterdiği toplamlar — aşama başına, ay başına ve kayıtlar için sayılar — ve aşamaların adları.',
            withheld: 'Hiç kimsenin adı, kişi başına hiçbir satır ve hiçbir kimlik. Rakamlarda olmayan bir sayıyı anan paragraf atılır, asla gösterilmez.',
            consent: 'İstenmez, çünkü yalnızca toplamlar gönderilir.',
          },
          {
            name: 'Metin yazma ve çeviri',
            audience: 'Ekip için: duyurular, hazır mesajlar ve toplu e-postalar.',
            sent: 'Yazarın yazdığı metin ya da kısa açıklama; toplu e-postada ayrıca yazarın adı ve alıcı sayısı.',
            withheld: 'Alıcıların adları ve adresleri. Hitap bizim sunucumuzda doldurulur.',
            consent: 'İstenmez: metin yazarın kendi metnidir ve hiçbir şey bir insan olmadan gönderilmez ya da yayımlanmaz.',
          },
          {
            name: 'Şirket kaydını doldurma',
            audience: 'Yöneticiler için, şirket eklerken ya da düzenlerken.',
            sent: 'Yöneticinin şirket hakkında yapıştırdığı metin.',
            withheld: 'İlgili kişiler ve kayıttaki diğer her şey. Hiçbir web sitesi okunmaz.',
            consent: 'İstenmez, çünkü metin bir şirketle ilgilidir.',
          },
        ],
        consentBody: 'Bir konuşmanın okunması, herkesin Hesap → Gizlilik’ten kendisi için verdiği bir rızaya bağlı. İstenildiği zaman geri alınabilir; sonraki deneme durur ve o rızayla üretilenler silinir. Diğer özellikler yalnızca toplamları, isimsiz yanıtları ya da birinin bu iş için yazdığı bir metni okur. Hiçbir temel akış yapay zekâya ihtiyaç duymaz ve yapay zekâ kapalıyken elindeki her özellik çalışmaya devam eder.',
        humanBody: 'Hiçbir model bir pipeline aşaması belirlemez, kimseyi kabul veya reddetmez, teklif vermez, hesap durumu değiştirmez. Yazdığı her metin, önce bir insanın okuduğu bir taslak ya da özettir: biri göndermeden kimseye yanıt, e-posta ya da duyuru gitmez.',
        retentionBody: 'Sağlayıcıya giden istek asla saklanmaz. Konuşma özeti, yanıt önerisi, anket temaları ve panodaki paragraf, bir şey değişmediği sürece ikinci kez üretilmesin diye saklanır. Kurumunun saklama süresi dolunca silinir; konuşma metinleri, kendisi için yazıldıkları hesapla birlikte de silinir. Taslaklar, çeviriler ve şirket bilgileri yalnızca biri kaydederse kalır. Her çağrı için ayrıca bir ölçüm satırı tutarız (hangi özellik, ne zaman, hangi hesap); istem ve çıktı yazılmaz, böylece aylık limit sayılabilir.',
        notYet: [
          'Bu uygulama için SOC 2 veya ISO 27001 sertifikamız yok.',
          'Yapay zekâ sağlayıcısıyla ayrı bir veri işleme sözleşmesi ya da sıfır saklama anlaşması imzalamış değiliz; yayımlanmış ticari koşullarını kullanıyoruz.',
          'Bir işleme bölgesi taahhüt edemiyoruz — istekler sağlayıcının hizmet verdiği yerde işlenir.',
          'Bu özelliklerin ne kadar isabetli ya da ne kadar yanlı olduğunu ölçen değerlendirmeler yayımlamadık.',
        ],
      },
      programTemplates: {
        items: {
          canonical_pipeline: {
            name: "Standart yerleştirme pipeline'ı",
          },
          graduate_internship: {
            name: 'Mezun programı',
            desc: 'Başvuru, ön görüşme, ekiple eşleştirme, ara değerlendirmeli programın kendisi ve sonunda işe alım kararı. Sekiz aşama, hizmet süreleri ve iki zorunlu belge.',
          },
        },
      },
      certificate: {
        title: 'Tamamlama belgesi',
        signatureTitlePlaceholder: 'örn. Satış temsilcisi',
        success: 'Sertifika oluşturuldu ve müşteri adayının belgelerine kaydedildi.',
      },
      matchFeedback: {
        reportSubtitle: 'Son {n} aydaki temsilci önerileri.',
        reportEmpty: 'Henüz kayıtlı temsilci önerisi yok.',
      },
      duplicates: {
        company: {
          counts: { mentorships: 'Müşteri adayları' },
          mergeHint: 'Silinecek hesaptaki her şey (müşteri adayları, kişiler, notlar, talepler, teklifler, kullanıcı girişleri) kalan hesaba taşınır, ardından o kayıt silinir. İkisinde de süren bir müşteri adayı varsa ikisi de kalır. Geri alınamaz.',
        },
        noRelations: 'Henüz fırsat yok',
        mergeErrors: {
          linked_by_mentorship: 'Bu iki kayıt bir fırsatla bağlı, yani aynı kişi değiller. Önce bunu çözün.',
          active_mentor_conflict: 'İki kaydın da aktif bir temsilcisi var ({a} ve {b}). Önce bu iki fırsattan birini kapat, sonra birleştir — hangi temsilcinin gerçek olduğuna senin yerine karar vermeyiz.',
          not_mentee: 'Yalnızca müşteri adayı kayıtları birleştirilebilir.',
          placement_conflict: 'İki kaydın da aynı temsilciyle açık bir fırsatı ve birer yerleştirmesi var. Önce ikisinden birini kapat, sonra birleştir.',
        },
        title: 'Yinelenen müşteri adayları',
        subtitle: 'Ad, e-posta ve telefon karşılaştırılarak bulunan olası yinelenen kayıtlar',
        empty: 'Olası yinelenen kayıt bulunamadı: müşteri adayı listesi temiz görünüyor.',
        possibleDuplicatesHint: 'Mevcut şu müşteri adayları aynı kişi gibi görünüyor. Yeni kayıt oluşturmadan önce kontrol et.',
      },
      adminAvailability: {
        inZoneMentor: 'Saatler {zone} dilimine göre: bu kişinin profilindeki saat dilimi.',
        zoneUnsetMentor: 'Bu kişi henüz saat dilimi seçmemiş, bu yüzden bu saatler {zone} kabul ediliyor. Müşteri adaylarının doğru saati görmesi için kendi dilimini ayarlamasını iste.',
      },
      availability: {
        subtitle: 'Müşteri adayı toplantıları için haftalık tekrarlayan saatlerin',
        zoneUnset: 'Henüz bir saat dilimi seçmedin, bu yüzden bu saatler {zone} kabul ediliyor. Müşteri adaylarının doğru saati görmesi için kendi dilimini ayarla.',
      },
      mentorAvailability: {
        notAccepting: 'Müşteri adayı almıyor',
      },
      deleteImpact: {
        labels: { needs: 'açık ihtiyaç', interests: 'müşteri adayı ilgisi', mentorships: 'fırsat', relations: 'fırsat', mentorshipRequests: 'istek', candidateOutreach: 'müşteri adaylarına mesaj' },
      },
      projects: {
        subtitle: 'Projeler — hesap destekli veya ekip içi',
        ownerMentor: 'Bir satış temsilcisi',
        ownerMentee: 'Bir müşteri adayı',
        members: 'üye',
        showcaseSubtitle: 'Ekip ve hesap projeleri.',
        noPublicHint: 'Bir projeye katılmak mı istiyorsun? Satış temsilcine katılabileceğin projeleri sor.',
        manageOwners: 'Owner ve temsilcileri yönet',
        roleMentorMember: 'Satış temsilcisi',
        roleMentee: 'Müşteri adayı',
        addMenteeMember: 'Müşteri adayı ekle (rolüyle)',
        noMenteesToAdd: 'Eklenecek müşteri adayı yok.',
      },
      weeklyReports: {
        mentorComment: 'Temsilci yorumu',
        commentPlaceholder: 'Müşteri adayı için geri bildirim ekle...',
        printDiary: 'Etkinlik günlüğünü yazdır',
      },
      meetings: {
        topics: [
          'Haftalık görüşme',
          'İlerleme değerlendirmesi',
          'Teknik demo',
          'İhtiyaç analizi',
          'Teklif sunumu',
          'Geri bildirim görüşmesi',
        ],
        scheduledCount: '{n} müşteri adayına davet gönderildi.',
        reminderLead: {
          default: 'Kurum varsayılanı',
        },
      },
      messageTemplateAdmin: {
        emailHint: 'Temsilci bir lead\'in e-posta adresinin yanında bunu seçer; kendi posta programı konu ve metin dolu açılır. Yer tutucular: {name} (kişi), {company} (firma), {sender} (temsilci).',
        subtitle: 'Satış temsilcilerinin tekrar tekrar yazdığı yanıtlar. Bir kez yaz, ihtiyacın olan dillerde — temsilci kendi dilinde ekler. Destek yanıtlarında da çıkar.',
        newTemplateHint: 'En az bir dili doldur. Temsilci yanıtı kendi dilinde alır, o dil yoksa İngilizcesine düşer.',
      },
      orphanApplicants: {
        subtitle: 'Genel başvuru bağlantısının açtığı, satış temsilcisinin reddettiği ve başka hiçbir yaşam belirtisi göstermeyen hesaplar. Bu hesaplara giriş yapılamaz ve sahipleri yoktur; karardan {grace} gün sonra otomatik olarak anonimleştirilirler. Temizlik hangi hesapları alacaksa önce burada listelenir.',
      },
      changeMentor: {
        action: 'Temsilciyi değiştir',
        title: 'Temsilciyi değiştir',
        context: 'Müşteri adayı: {mentee} · mevcut temsilci: {mentor}',
        hint: 'Tek adım, tek kayıt. Bu fırsata henüz hiçbir şey işlenmemişse temsilci yerinde düzeltilir. Geçmişi varsa fırsat “temsilci değişti” olarak kapatılır — asla “tamamlandı” olarak değil — ve yenisi aynı pipeline aşamasından devam eder. Notlar, kayıtlar ve mesajlar yazıldıkları fırsatta kalır.',
        newMentor: 'Yeni temsilci',
        selectNewMentor: 'Yeni temsilciyi seç…',
        privacy: 'Gerekçe ve not ekip için kaydedilir — not yalnızca admin denetim kaydında durur. Uygulamada iki temsilciye de gösterilmez; giden temsilciye sadece fırsatın sona erdiği söylenir.',
        submit: 'Temsilciyi değiştir',
        failed: 'Temsilci değiştirilemedi.',
        sameMentor: 'Bu kişi zaten bu müşteri adayının temsilcisi.',
        inactive: 'Bu fırsat artık aktif değil — sayfayı yenile.',
        transferredResult: '{mentee}, aynı pipeline aşamasında {mentor} kişisine devredildi. Önceki fırsat “temsilci değişti” olarak kapandı ve geçmişini koruyor.',
        reasons: {
          mentor_unavailable: 'Temsilci müsait değil',
          changed_goals: 'Müşteri adayının ihtiyaçları değişti',
          mentee_request: 'Müşteri adayı değişiklik istedi',
        },
        alreadyMentoredOffer: 'Bu kişinin temsilcisi zaten {mentor}. İkinci bir fırsat açmak yerine temsilcisini değiştir.',
        changeInstead: 'Bunun yerine temsilciyi değiştir',
      },
      mentorships: {
        createdNote: 'Fırsat oluşturuldu.',
        doubledTitle: 'Birden fazla aktif temsilcisi olanlar',
        doubledHint: 'Bir müşteri adayının aynı anda tek temsilcisi olur. Artık sürmeyen fırsatları kapat:',
        title: 'Fırsatlar',
        subtitle: 'Müşteri adaylarını temsilcilere ve hesaplara ata',
        assign: 'Fırsat ata',
        searchPlaceholder: 'Temsilci, müşteri adayı veya hesaba göre ara...',
        none: 'Henüz fırsat yok',
        mentor: 'Temsilci',
        mentee: 'Müşteri adayı',
        selectMentor: 'Temsilci seç',
        selectMentee: 'Müşteri adayı seç',
        mentorMenteeRequired: 'Temsilci ve müşteri adayı zorunludur',
        assignFailed: 'Fırsat oluşturulamadı.',
        planLimitReached: 'Plan sınırına ulaşıldı: {plan} planında {usage}/{limit} aktif fırsat. Mevcut müşteri adayları etkilenmez — daha fazlası için planı yükseltin.',
        invalidMentor: 'Bu temsilci atanamaz.',
      },
      company: {
        mentor: 'Temsilci',
        interestHint: 'Bu müşteri adayı hakkında ne düşündüğünü temsilciye bildir. Temsilciye bildirim gider.',
        notePlaceholder: 'Temsilci için isteğe bağlı not...',
        interestSaved: 'Kaydedildi — temsilciye bildirim gönderildi.',
        verifiedTitle: 'Temsilci tarafından doğrulandı',
        verifiedHint: 'Fırsat sürecinde doğrulanmış temsilci değerlendirmeleri ve proje çalışması.',
        verifiedEvaluations: 'Temsilci değerlendirmeleri',
      },
      programSurvey: {
        npsQuestion: 'Bizi bir arkadaşına veya iş arkadaşına önerme olasılığın nedir?',
        invite: {
          body: 'Merhaba {name},\n\nBizimle çalışma deneyimini kısa bir anketle paylaşır mısın? Sadece 1 dakika sürüyor ve kendimizi geliştirmemize yardımcı oluyor.\n\nTeşekkürler',
        },
        thankYou: {
          message: 'Geri bildirimin bizim için değerli — kendimizi geliştirmemize yardımcı oluyor.',
        },
        mentee: {
          expectations: 'Bizimle çalışmak, başlamadan önceki beklentilerini ne kadar karşıladı?',
          communication: 'Muhatabınla iletişim, ihtiyaç duyduğunda yeterli miydi?',
        },
        mentor: {
          support: 'Ekipten aldığın destek, müşteri takibin için yeterli miydi?',
          workloadSustainability: 'Müşteri takibi yükün sürdürülebilir bir tempoda mıydı?',
        },
      },
      surveyCampaign: {
        reminderBody: 'Merhaba {name},\n\nKısa anketimizi henüz yanıtlamadın — yaklaşık bir dakika sürüyor ve her yanıt kendimizi geliştirmemize yardımcı oluyor.\n\nTeşekkürler',
      },
      surveyCampaigns: {
        trigger_MANUAL: 'aktif fırsatı olan herkese bir kez',
      },
      surveyTemplates: {
        programPre: {
          description: 'En başta bir kez sorulur: iki taraf bundan ne bekliyor ve bugün ne kadar umutlu.',
          q: {
            goals: 'Bizimle çalışmaktan en çok ne kazanmak istiyorsun?',
            goalsMentor: 'Müşteri adayının bu süreçten en çok ne kazanmasını istiyorsun?',
          },
        },
        programMid: {
          description: 'Sürecin ortasında, bir şeyi düzeltmek için hâlâ zaman varken sorulur.',
        },
        programPost: {
          description: 'Sürecin sonunda sorulur: beklentiyi karşıladı mı ve tavsiye eder mi.',
        },
        pulse: {
          q: {
            mood: 'Birlikte çalışmamız şu anda nasıl gidiyor?',
          },
        },
      },
      relationTimeline: {
        empty: 'Bu fırsat için henüz hiçbir kayıt yok.',
        description: 'Aşama geçişleri, görüşmeler, arama denemeleri, toplantılar ve notlar tek bir kronolojik kayıtta.',
        actorRole: {
          MENTOR: 'temsilci',
          MENTEE: 'müşteri adayı',
        },
      },
      erasure: {
        confirmDelete: 'Bu işlem hesabı ve fırsat geçmişini kalıcı olarak siler. Geri alınamaz.',
        confirmDeleteMentor: 'Bu işlem hesabı ve bu kişinin ilgilendiği kapanmış fırsatları kalıcı olarak siler. Geri alınamaz.',
        hint: 'Bu müşteri adayının kişisel verilerini kalıcı olarak kaldır. Anonimleştirme, raporlama için süreç geçmişini korur ama tüm tanımlayıcı bilgileri ve dosyaları temizler; silme, kaydı tamamen kaldırır ve geri alınamaz.',
      },
      todos: {
        subtitle: 'Listendeki her şey: lead\'lerin için yapılacaklar, bir ekip arkadaşının verdikleri ve kendine yazdıkların.',
      },
      mentorDirectory: {
        emptyHint: 'Birini seçmen gerekmiyor: satış temsilcisi talep et, ekip birini atasın.',
        emptyAction: 'Satış temsilcisi talep et',
        title: 'Satış temsilcileri',
        subtitle: 'Listelenmeyi seçen satış temsilcileri — seninle kimin çalışabileceğini gör',
        acceptingOnly: 'Yeni müşteri adayı kabul edenler',
        accepting: 'Müşteri adayı kabul ediyor',
        requestMentor: 'Bu temsilciyi iste',
        requestedMentorUnavailable: 'Bu temsilci artık müsait değil — aşağıdan başka bir temsilci seçebilirsin.',
        selfMatchFullError: 'Bu temsilci şu an kendi seçimiyle gelen müşteri adayı almıyor — başka birini seç ya da alanı boş bırak, bir yönetici seni atasın.',
        requestedMentorPending: 'Yanıt bekleyen bir talebin zaten var, bu yüzden bu temsilci talebine eklenmedi.',
        requestedMentorActiveMentorship: 'Zaten bir satış temsilcin var, bu yüzden bu talep başlatılmadı.',
        empty: 'Henüz listelenen satış temsilcisi yok. Temsilciler onay verdikçe burada görünür.',
        showing: '{total} satış temsilcisinden {from}–{to} gösteriliyor',
        partialNotice: 'Bu liste eksik olabilir — yalnızca listelenen ilk {cap} satış temsilcisi taranabildi. Herkesi gördüğünden emin olmak için filtreleri daralt.',
        requestingMentor: '{name} adlı temsilciyi istiyorsun',
      },
      sourcePortal: {
        title: 'Müşteri adaylarım',
        subtitle: 'Yönlendirdiğiniz müşteri adaylarını gönderin. Ekip hemen haber alır ve bir temsilci atar.',
        addMentee: 'Müşteri adayı ekle',
        submit: 'Müşteri adayı gönder',
        added: 'Gönderildi. Ekibe haber verildi. Temsilci atandığında aşağıdaki listede görürsünüz.',
        myMentees: 'Gönderilen müşteri adayları',
        none: 'Henüz müşteri adayı gönderilmedi',
        assignedTo: 'Temsilci:',
        pending: 'Temsilci bekliyor',
        ended: 'Artık takipte değil',
      },
      matchScore: {
        dimensions: {
          capacityHeadroom: 'Temsilci kapasitesi',
        },
        violations: {
          capacityHeadroom: 'Temsilcinin boş kapasitesi kalmamış',
          managerExclusion: 'Temsilci, bu müşteri adayının doğrudan yöneticisi',
        },
      },
      demo: {
        subtitle: 'Bir rol seçin ve uygulamayı gerçekten kullanın: müşteri adaylarını hatta ilerletin, görüşme kaydı girin, toplantı planlayın. Buradaki hiçbir şey gerçek bir kişinin verisi değil.',
        limitUploads: 'Dosya yükleme (belge, görsel) kapalıdır; bir liste önizlenebilir ama içe aktarılamaz.',
        realAccountBody: 'Ekibinizi kısaca anlatın. Size kişisel olarak yanıt veriyoruz.',
        roles: {
          mentor: 'Satış temsilcisi',
          mentee: 'Müşteri adayı',
        },
        roleHints: {
          admin: 'Ekibi yönetir: firmalar, müşteri adayları, satış hattı, partner programı, raporlar ve ayarlar.',
          mentor: 'Müşteri adaylarıyla ilgilenir: sıradaki adımlar, toplantılar, notlar ve hedefler.',
          mentee: 'Müşteri adayının ekranı: temsilcisi, görevler, toplantılar ve belgeler.',
        },
      },
      testimonials: {
        admin: {
          roles: {
            mentor: 'satış temsilcisi',
            mentee: 'müşteri adayı',
          },
        },
      },
      tags: {
        vsCohort: 'Etiket serbest bir işarettir ve bir müşteri adayı birden çok etiket taşıyabilir. Kaynak, adayın nereden geldiğini söyler; ikisi birbirinden bağımsızdır.',
        notYourMentee: 'Yalnızca kendi müşteri adaylarını etiketleyebilirsin.',
      },
      releaseNotes: {
        feedDescription: '{product}’deki yeni özellikler ve iyileştirmeler.',
      },
      newsletter: {
        emailMentorTitle: 'Satış temsilcileri için',
        audienceMentee: 'Müşteri adayları',
        audienceMentor: 'Satış temsilcileri',
        audienceBoth: 'Müşteri adayları ve satış temsilcileri',
        audienceHint: 'Satış temsilcileri ayrıca "Satış temsilcileri için" bölümünü görür; müşteri adayları hiçbir zaman görmez.',
        mentorNote: 'Satış temsilcileri için',
        mentorNotePlaceholder: 'Bir satış temsilcisinin bu içerikle ne yapması gerektiği.',
        mentorNoteHint: 'Yalnızca satış temsilcilerine, yalnızca temsilci veya ortak sayılarda gösterilir.',
        previewAsMentee: 'Müşteri adayı',
        previewAsMentor: 'Satış temsilcisi',
        archiveMentorNote: 'Satış temsilcileri için',
      },
      modeSwitch: {
        mentor: 'Satış temsilcisi',
        mentee: 'Müşteri adayı',
        mentorHint: 'Temsilci görünümü: yalnızca kendi takip ettiğin müşteri adayları.',
        menteeHint: 'Müşteri adayı görünümü: kendi fırsatın — senin müşteri adayı olduğun taraf.',
      },
      menteeActivation: {
        placeholderNote: 'Bu müşteri adayı e-posta adresi girilmeden eklendiği için geçici bir adresi var ve giriş yapamıyor. Gerçek adresini yazarak hesabı aktive edebilirsin — kayıt, etkileşim geçmişi ve aşama geçmişi korunur.',
        noPasswordNote: 'Bu müşteri adayı henüz parola belirlemedi. Adres yanlışsa düzelt, sonra aktivasyon bağlantısını yeniden gönder.',
        mailFailedHint: 'E-posta gönderilemedi. Bu bağlantıyı müşteri adayıyla doğrudan paylaş:',
      },
      onboarding: {
        mentee: {
          subtitle: 'Seni doğru muhatap ve tekliflerle buluşturmamıza yardımcı ol',
        },
        mentor: {
          title: 'Satış Temsilcisi Profilini Oluştur',
          subtitle: 'Müşteri adaylarının seni tanıması ve müsait olduğun zamanları görmesi için birkaç kısa adım',
        },
      },
      stageClock: {
        mentee: {
          expectedBy: 'Muhatabın bir sonraki adımı {date} tarihine kadar atmayı planlıyor.',
          reassure: 'Bekleme süresi aşamadan aşamaya değişir — durumu merak ediyorsan muhatabına sormaya çekinme.',
        },
      },
      evaluation: {
        titleMentor: 'Satış temsilcini değerlendir',
        onMentor: 'Satış temsilcisi için',
      },
      profileForm: {
        mentorCapacity: 'Müşteri adayı kapasitesi',
        mentorCapacityHint: 'Aynı anda kaç müşteri adayı alabilirsin',
      },
      aiSummary: {
        consentRequired: 'Müşteri adayı AI özetlerine izin vermemiş. Hesap → Gizlilik ve onay bölümünden açabilir.',
      },
      tagAdmin: {
        noneHint: 'Etiketler kullanıldıkları yerde oluşturulur: bir müşteri adayının ya da şirketin üzerinde veya listelerinden toplu olarak.',
      },
      retentionAdmin: {
        subtitle: 'Rızası {months} aydan eski müşteri adayları. “Süresi geçmiş” olanlar (limitin {grace} gün ötesinde yenilenmemiş) silme için incelenmeli. Silme her zaman elle yapılır.',
        none: 'Saklama incelemesi gereken müşteri adayı yok.',
        colName: 'Müşteri adayı',
      },
      consentRenew: {
        body: 'Verilerinizi (profil ve etkinlik geçmişi) saklamaya devam etmemizi istediğinizi onaylayın. Bu, rızanızı yeniler.',
        title: 'Verilerinizi saklayalım mı?',
        button: 'Evet, verilerimi saklayın',
        success: 'Teşekkürler, rızanız yenilendi.',
        error: 'Bu bağlantı geçersiz veya süresi dolmuş. Yeni bir bağlantı isteyin ya da bir yöneticiyle iletişime geçin.',
      },
      closure: {
        planPlaceholder: 'Örn. gelecek çeyrekte tekrar ara, yeni fiyat listesini gönder, bütçe ocakta açılıyor',
      },
      relationSchedule: {
        useDefault: 'Kurum varsayılanı',
      },
      stageGate: {
        capability: 'Bir müşteri adayını bu aşamaya yalnızca gerekli yetkiye sahip biri taşıyabilir. Taşımayı bir yöneticiden iste.',
      },
      profileDigest: {
        results: {
          quota_exceeded: 'Kurumun bu ayın yapay zekâ bütçesini kullandı. Daha sonra tekrar dene.',
        },
      },
    },
    de: {
      // The log lines every vertical writes: a pairing is a deal here.
      activityActions: {
        'mentorship.autolink_skipped': 'Kein Deal aus einer Einladung angelegt',
        'mentorship.mentor_corrected': 'Falsche Zuständigkeit korrigiert',
        'mentorship.transferred': 'An einen anderen Vertriebsmitarbeiter übergeben',
        'relation.created': 'Deal angelegt',
        'relation.updated': 'Deal geändert',
        'relation.extended': 'Deal verlängert',
        'relation.member_added': 'Person zu einem Deal hinzugefügt',
        'relation.member_removed': 'Person aus einem Deal entfernt',
        'relation.lifecycle_change': 'Deal pausiert, geschlossen oder fortgesetzt',
      },
      personMail: {
        retention: {
          body: 'Vor mehr als {months} Monaten haben Sie zugestimmt, dass wir Ihre Daten speichern (Profil und Aktivitätsverlauf). Bestätigen Sie bitte unten, wenn sie bleiben sollen. Andernfalls prüft ein Admin, ob Ihr Eintrag gelöscht wird.',
          subject: 'Bitte bestätigen Sie, dass wir Ihre Daten behalten dürfen',
          heading: 'Sollen Ihre Daten bei uns bleiben?',
          footer: 'In den Kontoeinstellungen können Sie Ihre Daten jederzeit herunterladen oder löschen.',
        },
      },
      adminTier: {
        noScope: 'Dir wurde noch kein Unternehmen zugewiesen. Frag einen Organisations-Admin.',
        closedScoped: 'Sie betrifft die ganze Organisation, und dein Konto nur die dir zugewiesenen Unternehmen.',
        closedUnassigned: 'Sie öffnet sich, sobald dir ein Unternehmen zugewiesen ist.',
      },
      adminRoles: {
        subtitle: 'Wer in der Organisation was darf. Org-Admins verwalten alles, Bereichs-Admins nur die ihnen zugewiesenen Unternehmen, Beobachter lesen, ohne etwas zu ändern.',
        noGrants: 'Noch kein Geltungsbereich – dieser Admin kann nichts öffnen, bis ein Unternehmen zugewiesen ist.',
        addScope: 'Unternehmen zuweisen…',
        tiers: {
          PROGRAM_ADMIN: 'Bereichs-Admin',
        },
        errors: {
          not_program_admin: 'Geltungsbereiche gelten nur für Bereichs-Admins.',
          empty_grant: 'Wähle ein Unternehmen.',
          outside_org: 'Dieses Unternehmen gehört nicht zu dieser Organisation.',
        },
      },
      apiErrors: {
        codes: {
          already_mentored: 'Diese Person hat bereits eine aktive Ansprechperson.',
        },
      },
      chatInteraction: {
        statusPairs: 'Aktive Leads ({count}):',
        statusCount: 'Aktive Leads in deiner Organisation: {count}.',
        bookNotYours: 'Zum Buchen aus dem Chat brauchst du einen aktiven Lead.',
      },
      adminErrors: {
        active_mentees: 'Übergib zuerst die aktiven Leads dieser Person. Es wurde nichts geändert.',
        promotion_conflict: 'Eine Zuweisung hat sich inzwischen geändert. Lade die Seite neu und versuche es erneut.',
        mentor_inactive: 'Der gewählte Vertriebsmitarbeiter ist nicht aktiv.',
        mentee_inactive: 'Der gewählte Lead ist nicht aktiv.',
        role_not_convertible: 'Nur Vertriebs- und Lead-Konten lassen sich umwandeln.',
        anonymize_mentee_only: 'Nur Lead-Datensätze lassen sich anonymisieren.',
      },
      // A buyer reads these on the public site: Sie, like the rest of its pages.
      interest: {
        roles: { MENTOR: 'Ansprechperson' },
        received: 'Fast geschafft: Öffnen Sie die E-Mail, die wir gerade geschickt haben, und bestätigen Sie Ihre Adresse. Eine Adresse, die schon auf der Liste steht, bekommt keine zweite E-Mail.',
        errorRate: 'Das waren mehrere Anfragen in kurzer Zeit. Bitte versuchen Sie es in einer Stunde erneut.',
        errorEmail: 'Bitte prüfen Sie die E-Mail-Adresse, zum Beispiel name@beispiel.de.',
        confirmBody: 'Bitte bestätigen Sie, dass Sie gelegentliche Produktneuigkeiten angefordert haben. Der Link gilt sieben Tage. Falls Sie dies nicht angefordert haben, ignorieren Sie diese Nachricht oder melden Sie sich unten ab.',
        confirmAsk: 'Ein Klick, und Sie hören von uns, wenn es etwas Neues gibt, das sich lohnt. Sie können sich jederzeit abmelden.',
        confirmDone: 'Danke. Wenn der Link noch gültig war, ist Ihre Adresse jetzt bestätigt. Ein Link gilt sieben Tage. Danach melden Sie sich auf der Startseite einfach neu an.',
      },
      executive: {
        subtitle: 'Drei Scores von 0 bis 100, jeder eine einfache Rechnung über deine eigenen Daten.',
        scores: { placement: { name: 'Gewonnene Deals' } },
        forecast: { title: 'Abschlüsse bis zum Horizont' },
      },
      tourCopy: { tours: { 'admin-first-run': { steps: {
        candidates: { title: 'Leads', body: 'Alle Leads mit Zuständigkeit und Phase. Leads ohne Betreuung gibst du hier an jemanden aus dem Vertrieb.' },
        settings: { body: 'Hier liegen Vertriebsteam, Fristen, E-Mails und dein Branding. Du kannst jederzeit zurückkommen.' },
      } }, 'mentor-first-run': { steps: {
        mentees: { title: 'Deine Leads', body: 'Die Leads, die du betreust, mit ihrer Phase und dem letzten Kontakt.' },
        board: { body: 'Deine Leads nach Phase. Schieb eine Karte weiter, wenn sich etwas ändert.' },
      } } } },
      // The webhook picker's family heading (#1998), in the sales word.
      integrations: { familyMentorship: 'Kundenreisen', apiLocked: 'Dein Plan enthält die öffentliche API und Webhooks nicht. Bestehende Webhooks feuern weiter, und du kannst sie pausieren, löschen und Schlüssel widerrufen.' },
      upgrade: {
        limitBody: 'Du nutzt {usage} von {limit} aktiven Datensätzen im Plan {plan}.',
        reassurance: 'Bestehende Leads und Konten sind nicht betroffen — nur ein neuer aktiver Datensatz wird angehalten.',
      },
      documentRequirements: { search: 'Leads suchen', roles: { MENTEE: 'Lead', MENTOR: 'Vertriebsmitarbeiter', COMPANY: 'Account' }, reviewerRoles: {
          MENTOR: 'Vertriebsmitarbeiter',
          ADMIN: 'Admin',
        } },
      // Die Wiedervorlage (#2563) im Vertriebs-Wortlaut (#2875): das
      // Verkaufsbeispiel, das das Basiswörterbuch früher trug, und wer die
      // Notiz liest.
      followUp: {
        notePlaceholder: 'z. B. Wegen Preisen anrufen',
        visibility: 'Diese Notiz sehen nur der Zuständige dieses Datensatzes und die Admins; der Kontakt nie. Am Tag der Wiedervorlage bekommt der Zuständige eine Erinnerung.',
        aiHint: 'Drei Vorschläge aus dem Aktivitätsprotokoll und der Phase (verbraucht ein KI-Guthaben). Einen wählen, anpassen, speichern.',
        aiEmpty: 'Noch keine Aktivität protokolliert — zuerst eine anlegen.',
      },
      // Die Eingaben für gespendete Zeit auf der ROI-Seite (#1895), im Vertriebs-Wortlaut.
      roi: {
        screen: {
          mentorHours: 'Unbezahlte Vertriebsstunden, die bewertet werden',
          hints: {
            mentorHourValue: 'Bewertet gespendete Vertriebszeit, damit ein ehrenamtlich getragenes Programm nicht kostenlos wirkt.',
            mentorHours: 'Bei 0 lassen, sofern deine Organisation gespendete Vertriebszeit nicht als Kosten zählt.',
          },
        },
        categories: {
          MENTOR_TIME: 'Zeit der Vertriebsmitarbeiter',
        },
        steps: {
          mentorTimeCost: 'Nicht abgerechnete Zeit der Vertriebsmitarbeiter',
        },
        assumptions: {
          mentorHourValue: 'Wert einer Vertriebsstunde',
        },
      },
      seo: {
        homeTitle: '{product} — Marketing-CRM für Vertriebsteams',
        homeDescription: 'Das CRM für kleine Vertriebsteams: Leads aus Formular, Liste oder Telefonat, eine gemeinsame Pipeline, Erinnerungen an den nächsten Schritt und Berichte über Gewonnenes.',
        pricingTitle: 'Preise für Vertriebsteams',
        pricingDescription: 'Pläne für Vertriebsteams, abgerechnet pro Nutzer. Keine versteckten Zusatzkosten — und wer es selbst betreiben will: Der Code ist Open Source.',
        featuresDescription: 'Alle Funktionen des Vertriebs-CRM: Leads erfassen und importieren, Deal-Board, Aufgaben und Erinnerungen, E-Mail, Termine, Berichte und Rollen fürs Team.',
        applyAsMentorTitle: 'Bewerben',
        applyAsMentorDescription: 'Bewerben Sie sich für das Programm.',
        profileMentorTitle: '{name}',
        profileMenteeTitle: '{name}',
      },
      goals: {
        visibilityPair: 'Vertriebsmitarbeiter und Lead',
        visibilityProgram: 'Vertriebsmitarbeiter, Lead und Team',
        byMentor: 'Vom Vertriebsmitarbeiter erstellt',
        byMentee: 'Vom Lead erstellt',
      },
      surveyResults: {
        byMentor: 'Nach Vertriebsmitarbeiter',
        noRelationBreakdowns: 'Anonyme Antworten tragen keine Zuständigen, deshalb gibt es diese Aufschlüsselung für diese Umfrage nicht.',
        createSendNow: 'Jetzt öffnen und alle aus der Zielgruppe mit einem aktiven Deal einladen',
        role_MENTEE: 'Leads',
        role_MENTOR: 'Vertriebsmitarbeiter',
        audience_BOTH: 'Leads und Vertriebsmitarbeiter',
        createOnePerRole: 'Diese Vorlage fragt Vertriebsmitarbeiter mit anderem Wortlaut, daher ist es eine Umfrage pro Rolle — lege für die andere Rolle eine zweite an.',
        listSubtitle: 'Alle eure Umfragen und wie viele bereits geantwortet haben. Ergebnisse öffnen sich, sobald genug Antworten da sind.',
        aiUnavailable_not_configured: 'KI ist für eure Organisation nicht eingerichtet. Die Antworten oben sind vollständig.',
      },
      // The Mentoring group holds only mentorship-tagged links, which MARKETING
      // never renders; the label is overlaid so the leak ratchet stays honest (#3752).
      navGroups: { newMentees: 'Neue Leads', mentoring: 'Projekte' },
      nav: {
        mentorOffers: 'Lead ein Angebot machen',
        candidates: 'Leads',
        companyInquiries: 'Demo-Anfragen',
        myCompanies: 'Meine Accounts',
        mentorDirectory: 'Vertriebsmitarbeiter',
        mentors: 'Vertriebsmitarbeiter',
        mentorships: 'Deals',
        myMentees: 'Meine Leads',
        inviteMentee: 'Lead einladen',
        menteeActivity: 'Lead-Aktivität',
        mentorApplications: 'Bewerbungen als Vertriebsmitarbeiter',
        agreements: 'Zusammenarbeitsvereinbarung',
      },
      invite: {
        subtitle: 'Vertriebsmitarbeiter und Leads einladen',
        labelPlaceholder: 'Kontakt von der Messe',
        connectMentor: 'Diesem Vertriebsmitarbeiter zuordnen (optional)',
        connectMentee: 'Diesen Lead dem neuen Vertriebsmitarbeiter geben (optional)',
        connectHint: 'Hier gewählt, wird der Lead bei der Registrierung sofort zugeordnet — kein weiterer Schritt.',
        mentorTitle: 'Lead einladen',
        mentorAutoAssign: 'Wer sich über deinen Link registriert, wird automatisch dein Lead — kein Zuweisungsschritt. Der Link gilt einmalig und verfällt nach 7 Tagen.',
      },
      automations: {
        actionTypes: {
          notifyRole: { help: 'Eine In-App-Benachrichtigung an den eigenen Vertriebler, den Lead, die Nutzer des Kunden oder die Admins. Die Benachrichtigungseinstellungen jeder Person gelten.' },
          assignGoalFromTemplate: { help: 'Fügt dem Datensatz ein Ziel aus euren Zielvorlagen hinzu, in der Sprache des Leads.' },
          requireDocument: { help: 'Bittet den Lead, eine eurer Dokumentanforderungen hochzuladen — außer es liegt schon vor.' },
          setStageDeadline: {
            help: 'Der Lead soll die Phase innerhalb so vieler Tage verlassen; die Überfälligkeits-Erinnerung richtet sich danach.',
          },
          addTag: {
            help: 'Setzt eines eurer Tags beim Lead.',
          },
          removeTag: {
            help: 'Entfernt eines eurer Tags beim Lead.',
          },
        },
        roles: {
          mentor: 'Der Vertriebler',
          mentee: 'Der Lead selbst',
          admins: 'Eure Admins',
        },
        templates: {
          mentorCheckIn: 'An den Vertriebler: \u201eJetzt melden\u201c',
          menteeNextStep: 'An den Lead: „Dein nächster Schritt“',
        },
        errors: { mentee_message_on_outcome_stage: 'In einer Ergebnisphase hört der Lead von seinem Vertriebler, nicht von einer Regel — entferne die Schritte an den Lead.' },
        subtitle: 'Wenn ein Lead eine Phase betritt oder verlässt, laufen feste Schritte: benachrichtigen, eine Vorlagen-E-Mail senden, eine Frist setzen, ein Ziel vergeben, ein Dokument anfordern, ein Tag setzen. Jeder Schritt stammt aus einer festen Liste: Nichts hier sendet an eine eingetippte Adresse oder öffnet einen Link.',
        triggerEntry: 'Ein Lead betritt die Phase',
        triggerExit: 'Ein Lead verlässt die Phase',
        delayHint: 'Ein verzögerter Schritt entfällt, wenn der Lead die Phase bis dahin verlassen hat.',
        dryRunHint: 'Eure letzten Phasenwechsel, bewertet nach dieser Regel. Es wird nichts gesendet oder geändert.',
      },
      notifications: {
        automationEmail: { mentorCheckIn: { cta: 'Meine Leads öffnen' } },
        invitationEmail: {
          roles: { MENTOR: 'Vertriebsmitarbeiter', MENTEE: 'Lead' },
        },
        slaEscalationEmail: {
          body: 'Die Phasenfrist für {mentee} ist vor {days} Tagen abgelaufen, und die Phase hat sich seitdem nicht bewegt. Die zuständige Vertriebsperson, {mentor}, wurde beim Ablauf erinnert. Bestätige sie in der SLA-Warteschlange, wenn sich jemand darum kümmert.',
        },
        events: {
          'agreement.remind': 'Deine Zusammenarbeitsvereinbarung wartet auf deine Zustimmung. Offen: {count}.',
          'interaction.logged': 'Ein neuer Interaktionseintrag wurde hinzugefügt.',
          'deadline.slaEscalated': 'Die Phasen-Frist für {menteeName} ist seit {days} Tagen überschritten, und die Phase hat sich nicht bewegt (Vertrieb: {mentorName}).',
          'company_interest.mentee': 'Ein Unternehmen hat Interesse an deinem Profil gezeigt. Deine Ansprechperson meldet sich bei dir.',
          'mentorship_request.mentorAssigned': 'Dir wurde eine Ansprechperson zugewiesen: {mentorName}.',
          'mentorship_request.menteeAssigned': 'Dir wurde ein neuer Lead zugewiesen: {menteeName}.',
          'mentor_offer.new': '{mentorName} bietet an, deine Ansprechperson zu sein.',
          'mentor_offer.reminder': 'Das Angebot von {mentorName} läuft bald ab.',
          'mentor_offer.accepted': '{menteeName} hat dein Angebot angenommen.',
          'mentor_offer.declined': '{menteeName} hat dein Angebot abgelehnt.',
          'mentorship.mentorChanged': 'Deine Ansprechperson hat sich geändert — {mentorName} betreut dich jetzt.',
          'mentorship.reassignedAway': 'Ein Admin hat dir den Datensatz {menteeName} abgenommen.',
          'mentorship.assignmentCorrected': 'Ein Admin hat dir den Datensatz {menteeName} abgenommen.',
          'mentorship.bulkAssigned': 'Neu zugewiesene Leads: {count}.',
          'mentorship.bulkReassignedAway': 'An einen anderen Vertriebsmitarbeiter übergebene Deals: {count}.',
          'mentorship.matched.mentee': '{name} ist jetzt deine Ansprechperson. Sag Hallo – oder buche dein erstes Meeting direkt hier.',
          'mentorship.matched.mentor': '{name} ({skills}) ist jetzt dein Lead. Sag Hallo, um loszulegen.',
          'source.menteeSubmitted': '{source} hat einen Lead eingereicht: {name}. Weise jemanden aus dem Vertrieb zu.',
          'mentorship.autoLinkUnavailable': '{name} hat sich über eine Einladung registriert, aber die darin genannte Person ist nicht mehr verfügbar — es wurde kein Deal angelegt.',
          'mentorship.autoLinkSkipped': '{name} hat sich über eine Einladung registriert, aber der vorverknüpfte Lead hat bereits einen Vertriebsmitarbeiter — es wurde kein Deal angelegt.',
          'role_changed.toMentor': 'Ein Administrator hat dein Konto in ein Vertriebskonto umgewandelt.',
          'role_changed.toMentee': 'Ein Administrator hat dein Konto in ein Lead-Konto umgewandelt.',
          'outcome.needsMessage': '{name} hat eine Ergebnisphase erreicht. Schreib eine Nachricht.',
          'duplicate.suspected': 'Ein neuer Eintrag könnte ein Duplikat eines vorhandenen Leads sein: {name}.',
          'outcome.placedElsewhere': 'Glückwunsch zu deinem nächsten Schritt! Deine Reise hier ist als abgeschlossen markiert — die Tür bleibt offen, wann immer du uns brauchst.',
          'goal.assigned': 'Zu deinem Deal wurde ein neues Ziel hinzugefügt: "{title}".',
          'evaluation.added': 'Zu deinem Deal wurde eine neue Bewertung hinzugefügt.',
          'mentorship_request.new': 'Neue Kontaktanfrage von {from}.',
          'mentorship_request.newGeneric': 'Eine neue Kontaktanfrage ist eingegangen.',
          'mentorship_request.approved': 'Deine Kontaktanfrage wurde genehmigt — sag deiner Ansprechperson Hallo!',
          'mentorship_request.rejected': 'Deine Kontaktanfrage wurde geprüft, konnte aber derzeit nicht genehmigt werden.',
          'mentorship_request.nudge': 'Die Kontaktanfrage von {from} wartet seit einer Woche auf eine Antwort — sie läuft in 7 Tagen ab.',
          'mentorship_request.expired': 'Deine Kontaktanfrage ist nach 14 Tagen ohne Antwort abgelaufen. Du kannst jetzt eine neue senden.',
          'mentorship_request.cancelled': 'Deine Kontaktanfrage wurde zurückgezogen: {reason} Du kannst eine neue senden.',
          'mentorship_request.rematch': '{from} hat um eine andere Ansprechperson gebeten.',
          'mentorship_request.rematchGeneric': 'Ein Lead hat um eine andere Ansprechperson gebeten.',
          'mentorship_request.rematchApproved': 'Du hast eine neue Ansprechperson — deine bisherige betreut dich nicht mehr.',
          'mentorship_request.rematchRejected': 'Deine Anfrage nach einer anderen Ansprechperson wurde geprüft. Deine aktuelle Ansprechperson bleibt vorerst bei dir.',
          'mentorship_request.rematchMentorNotice': 'Dein Deal mit {menteeName} ist beendet — die Person wird von einem anderen Vertriebsmitarbeiter weiter betreut.',
          'application.received': '{name} hat sich als dein Lead angemeldet.',
          'mentor_application.new': '{name} hat sich als Vertriebsmitarbeiter beworben.',
          'mentor_application.waiting': '{name} hat sich vor zwei Tagen als Vertriebsmitarbeiter beworben, und niemand hat die Bewerbung bisher angesehen. So lange wartende Bewerbungen: {count}.',
          'mentor_application.approved': 'Deine Bewerbung als Vertriebsmitarbeiter wurde angenommen — willkommen an Bord!',
        },
        mentorOfferEmail: {
          newSubject: '{mentorName} bietet an, deine Ansprechperson zu sein',
          reminderSubject: 'Das Angebot von {mentorName} läuft bald ab',
          heading: 'Ein Vertriebsmitarbeiter möchte dich betreuen',
          newBody: '{mentorName} hat dein Profil gelesen und bietet an, deine Ansprechperson zu sein. Du kannst im Portal annehmen oder ablehnen — eine Begründung braucht es in keinem Fall.',
          why: 'Du bekommst diese E-Mail, weil du Vertriebsmitarbeitern erlaubt hast, dich anzusprechen. Du kannst es jederzeit im Profil ausschalten.',
        },
        menteeAssignedEmail: {
          subject: 'Neuer Lead zugewiesen: {mentee}',
          heading: 'Du hast einen neuen Lead',
          body: '{mentee} wurde dir als Lead zugewiesen. Melde dich, um eine Demo zu vereinbaren, und erfasse dabei deine erste Interaktion.',
          cta: 'Vertriebs-Dashboard öffnen',
          ctaRecord: 'Lead öffnen',
        },
        menteesBulkAssignedEmail: {
          subject: 'Dir wurden {count} Leads zugewiesen',
          heading: 'Neue Leads auf deiner Liste',
          body: 'Dir wurden auf einmal {count} Leads zugewiesen. Öffne dein Vertriebs-Dashboard, um zu sehen, wer sie sind, und melde dich bei ihnen.',
          cta: 'Vertriebs-Dashboard öffnen',
        },
        // Geht an einen Kunden: Sie-Form.
        mentorAssignedEmail: {
          subject: 'Ihre Ansprechperson: {mentor}',
          heading: 'Sie haben eine persönliche Ansprechperson',
          body: '{mentor} ist ab jetzt Ihre persönliche Ansprechperson. Schreiben Sie jederzeit — zu einer Demo, Ihrer Testphase oder zur Anbindung Ihrer Marktplätze.',
          cta: 'Nachrichten öffnen',
        },
        mentorDigestEmail: {
          subject: 'Deine wöchentliche Vertriebsübersicht',
          stale: '{n} Lead(s) ohne Kontakt seit 14+ Tagen',
          newApplications: '{n} neue(r) Lead(s) in den letzten 7 Tagen',
        },
        activityDigestEmail: {
          subject: 'Tägliche Lead-Aktivität',
          subjectAll: 'Tägliche Lead-Aktivität (alle Leads)',
          heading: 'Tägliche Lead-Aktivität',
          greetingMentor: 'Hallo {name}, das haben deine Leads in den letzten 24 Stunden gemacht:',
          greetingAdmin: 'Hallo {name}, systemweite Lead-Aktivität der letzten 24 Stunden:',
          trackingNote: 'Verweildauer und Seitenaufrufe werden nur für Leads angezeigt, die das Aktivitäts-Tracking aktiviert haben.',
          columns: { mentee: 'Lead' },
        },
        types: {
          mentorship_request: 'Kontaktanfrage',
          mentor_application: 'Bewerbung als Vertriebsmitarbeiter',
        },
        rematchRequestedEmail: {
          subject: 'Neue Ansprechperson angefragt: {name}',
          heading: 'Neue Ansprechperson angefragt',
          body: '{name} hat um eine andere Ansprechperson gebeten. Der aktuelle Deal bleibt aktiv, bis du entscheidest.',
          privacy: 'Die angegebene Begründung liegt in der Admin-Warteschlange und wird dem aktuellen Vertriebsmitarbeiter nicht mitgeteilt.',
        },
        rematchMentorEmail: {
          subject: 'Dein Deal mit {name} ist beendet',
          heading: 'Ein Deal ist beendet',
          body: 'Dein Deal mit {name} ist beendet. Die Person wird von einem anderen Vertriebsmitarbeiter weiter betreut.',
          thanks: 'Danke für deine Zeit und deine Sorgfalt. Deine anderen Leads sind davon nicht betroffen.',
        },
      },
      fileText: { sheets: { candidates: 'Leads', health: 'Pipeline-Gesundheit', timeToHire: 'Zeit bis zum Gewinn', mentors: 'Vertriebsmitarbeiter' }, person: { mentor: 'Vertriebsmitarbeiter' } },
      search: { roles: { MENTOR: 'Vertriebsmitarbeiter', MENTEE: 'Lead' } },
      roleNames: { mentor: 'Vertriebsmitarbeiter', mentee: 'Lead' },
      pipelineStages: { saveReplacesHint: 'Speichern ersetzt den gesamten Phasensatz dieses Mandanten durch die Zeilen oben — alle Zeilen werden neu geschrieben, nicht nur die geänderten. Die Phasenschlüssel bleiben unverändert, kein Lead wechselt dadurch die Phase.' },
      usersAdmin: {
        makeMentor: 'Zum Vertriebsmitarbeiter machen',
        deactivateWithMentees: '{name} betreut noch aktive Leads: {n}. Sie bleiben zugeordnet, obwohl sich {name} nicht mehr anmelden kann. Über den Link am archivierten Konto kannst du sie an einen anderen Vertriebsmitarbeiter übergeben.',
        menteesToHandOver: 'Aktive Leads zu übergeben: {n}',
        makeMentee: 'Zum Lead machen',
        convertToMentorConfirm: '{name} wird auf allen Geräten abgemeldet und ist bei der nächsten Anmeldung Vertriebsmitarbeiter. Bestehende Datensätze bleiben erhalten.',
        convertToMenteeConfirm: '{name} wird auf allen Geräten abgemeldet und ist bei der nächsten Anmeldung ein Lead. Bestehende Datensätze bleiben erhalten.',
        stateNoLoginHint: 'Ein von einem Vertriebsmitarbeiter oder Import angelegter Datensatz. Ohne Passwort kann sich niemand damit anmelden.',
      },
      // The SSO role-mapping card (#2839), see the EN block.
      organizations: {
        ssoRoleMappingsHint: 'Wer den Wert im Claim hat, erhält die Rolle. Die höchste Priorität gewinnt; bei Gleichstand die niedrigere Rolle. Ohne Treffer: Lead. Admin kann noch nicht zugeordnet werden.',
        ssoRoleNone: 'Noch keine Zuordnung — jeder SSO-Nutzer startet als Lead.',
        ssoRoleSyncHint: 'Aus: Bestehende Nutzer behalten ihre Rolle. An: Die Rolle folgt bei jeder Anmeldung der Zuordnung (nie für einen Admin; eine Anmeldung ohne Treffer ändert nichts).',
        relations: 'Deals',
      },
      candidateDetail: {
        mentorship: 'Zuständig',
        notAssigned: 'Diesem Lead ist noch kein Vertriebsmitarbeiter zugeordnet',
        mentor: 'Vertriebsmitarbeiter',
        back: 'Zurück zu den Leads',
        viewCv: 'Profildatei ansehen',
      },
      messages: {
        newChatHint: 'Dein Vertriebsteam',
        openers: {
          welcome: {
            label: '👋 Willkommen',
            text: 'Hallo {name}, danke für Ihr Interesse an {product}! Ich bin ab jetzt Ihr Ansprechpartner — schreiben Sie mir in diesem Chat, wann immer etwas ist.',
          },
          introCall: {
            label: 'Demo vereinbaren',
            text: 'Hallo {name}, sollen wir eine kurze Demo machen? Welche Tage und Zeiten passen Ihnen diese Woche?',
          },
          goals: {
            label: 'Nach dem Bedarf fragen',
            text: 'Hallo {name}, vor der Demo würde ich gern hören, auf welchen Marktplätzen Sie verkaufen und was Sie sich von der Testphase erwarten.',
          },
          intro: {
            label: 'Unseren Shop vorstellen',
            text: 'Hallo {name}, ich stelle unseren Shop kurz vor: ',
          },
        },
      },
      forCompanies: {
        submit: 'Demo anfragen',
        successBody: 'Ihre Anfrage hat unser Vertriebsteam erreicht. Wir melden uns innerhalb von zwei Werktagen, um einen Termin für die Demo zu finden.',
        pilotBody: 'Wir richten das Konto ein, verbinden die Leads, die Sie bereits haben, und löschen Ihre Daten an dem Tag, an dem Sie es wünschen. Was es kostet, ist veröffentlicht und nicht verhandelt — Sie können die Zahl prüfen, bevor Ihnen jemand eine nennt.',
      },
      companyInquiriesAdmin: {
        title: 'Demo-Anfragen',
        subtitle: 'Anfragen aus dem Demo-Formular deiner Website. Mit Standard-Zuständigkeit ist eine Anfrage schon in der Pipeline; die übrigen warten hier ohne Zuständige, bis ein Admin sie übernimmt.',
        emptyTitle: 'Keine Anfragen offen',
        emptyNoForm: 'Deine Organisation hat noch kein eigenes Demo-Formular. Lege Leads von Hand an oder importiere eine Liste; sobald ein Formular verbunden ist, erscheinen die Anfragen hier.',
        emptyBody: 'Demo-Anfragen von deiner Website landen hier, und alle Admins werden bei Eingang per E-Mail benachrichtigt.',
      },
      candidates: {
        ownerOff: 'Konto des Vertriebsmitarbeiters ist deaktiviert',
        advanceSkip: {
          no_active_relation: '{n} ohne aktiven Deal',
        },
        title: 'Leads',
        subtitle: 'Leads durchsuchen',
        mentor: 'Vertriebsmitarbeiter',
        mineFilter: 'Meine Kunden',
        bulkOwnerLabel: 'Vertriebsmitarbeiter',
        bulkFollowUpTitle: 'Wiedervorlage für {n} Leads',
        bulkFollowUpHint: 'Der Vertriebsmitarbeiter wird an diesem Tag erinnert.',
        allOwners: 'Alle Vertriebsmitarbeiter',
        bulkAssignOwner: 'Vertriebsmitarbeiter zuweisen',
        selectOne: 'Lead auswählen',
        viewCv: 'Profildatei ansehen',
        searchPlaceholder: 'Name oder E-Mail…',
      },
      publicNav: {
        tagline: 'Leads, Accounts und Deals in einer Pipeline — vom ersten Kontakt bis zum Abschluss.',
        becomeMentor: 'Vertriebsmitarbeiter werden',
      },
      cookies: {
        title: 'Ihre Privatsphäre ist uns wichtig',
        body: 'Wir verwenden nur notwendige Cookies für den Betrieb. Optionale Analyse-/Marketing-Cookies bleiben aus, bis Sie zustimmen.',
      },
      passwordPolicy: {
        intro: 'Ihr Passwort muss',
        breached: 'Dieses Passwort ist in einem bekannten Datenleck aufgetaucht. Wählen Sie ein anderes.',
      },
      auth: {
        // The base dictionary says "du"; this product's German says "Sie" throughout.
        socialConsentTitle: 'Noch ein Schritt, bevor Ihr Konto erstellt wird',
        socialConsentExpired: 'Diese Registrierung ist abgelaufen. Bitte beginnen Sie erneut.',
        twoFactorPrompt: 'Geben Sie den 6-stelligen Code aus Ihrer Authenticator-App ein.',
        twoFactorRecoveryHint: 'Kein Authenticator? Geben Sie stattdessen einen Ihrer Wiederherstellungscodes ein.',
        pendingApproval: 'Ihr Konto wartet auf eine kurze Prüfung. Sobald es freigeschaltet ist, schreiben wir Ihnen eine E-Mail.',
        signInFailed: 'Bei uns ist etwas schiefgelaufen. Bitte versuchen Sie es in einem Moment erneut.',
        serviceUnavailable: 'Die Anmeldung ist vorübergehend nicht verfügbar. Bitte versuchen Sie es in einigen Momenten erneut.',
        ssoRequired: 'Ihre Organisation verlangt Single Sign-on. Ihr Passwort meldet Sie hier nicht mehr an.',
        verifyEmailSent: 'Ihre Registrierung ist abgeschlossen. Wir haben Ihnen einen Bestätigungslink geschickt — sobald Sie ihn anklicken, ist Ihr Konto offen.',
        emailNotVerified: 'Ihre E-Mail-Adresse ist noch nicht bestätigt. Ihr Bestätigungslink ist möglicherweise abgelaufen — fordern Sie unten einen neuen an.',
        verificationResent: 'Falls diese E-Mail bestätigt werden muss, ist ein neuer Link unterwegs. Bitte prüfen Sie Ihr Postfach.',
        registeredNotice: 'Registrierung abgeschlossen — Sie können sich jetzt anmelden.',
        partnerExistingTitle: 'Sie haben bereits ein Konto mit dieser Adresse',
        partnerExistingBody: 'Für die Partnerschaft brauchen Sie kein neues Konto. Melden Sie sich mit Ihrem Konto an und nehmen Sie die Einladung an; Ihr Partnerportal öffnet sich dann über dasselbe Konto.',
        magicSubtitle: 'Geben Sie Ihre E-Mail ein und wir senden Ihnen einen einmaligen Anmeldelink – ganz ohne Passwort',
        magicSentTitle: 'Prüfen Sie Ihr Postfach',
        magicSigningIn: 'Sie werden angemeldet…',
        magicFailedBody: 'Anmeldelinks funktionieren einmal und laufen nach 15 Minuten ab. Fordern Sie einen neuen an, um fortzufahren.',
        magicTwoFactorBody: 'Ihr Konto ist durch Zwei-Faktor-Authentifizierung geschützt. Geben Sie den Code aus Ihrer Authenticator-App ein, um die Anmeldung abzuschließen.',
        forgotSubtitle: 'Geben Sie Ihre E-Mail ein und wir senden Ihnen einen Link zum Zurücksetzen',
        forgotSent: 'Falls ein Konto für diese E-Mail existiert, haben wir einen Link zum Zurücksetzen des Passworts gesendet. Prüfen Sie Ihr Postfach.',
        resetSubtitle: 'Wählen Sie ein neues Passwort für Ihr Konto',
        setInitialSubtitle: 'Ihr Konto ist bereit. Wählen Sie ein Passwort, dann geht es los.',
        ssoCodeHint: 'Den Code kennt Ihre Administration.',
        ssoErrors: {
          sso_unavailable: 'Zu diesem Code gibt es kein Single Sign-on. Fragen Sie Ihre Administration nach dem Code oder melden Sie sich unten an.',
          sso_failed: 'Die Anmeldung über Single Sign-on hat nicht geklappt. Bitte versuchen Sie es erneut. Klappt es weiterhin nicht, sagen Sie Ihrer Administration Bescheid.',
          sso_conflict: 'Ihre Organisation hat Sie bestätigt, wir konnten für Ihre Adresse hier aber kein Konto öffnen. Bitte wenden Sie sich an Ihre Administration.',
        },
        resetDoneNotice: 'Ihr neues Passwort ist gespeichert. Melden Sie sich jetzt damit an.',
        resetSsoRequired: 'Ihre Organisation nutzt Single Sign-on, Sie brauchen hier also kein Passwort.',
        invitationAsked: 'Ist die Einladung nur abgelaufen, weiß die Person, die Sie eingeladen hat, jetzt, dass Sie einen neuen Link brauchen.',
        invitationDeadBody: 'Er wurde schon benutzt, ist abgelaufen oder wurde zurückgezogen. Haben Sie Ihr Konto bereits erstellt, melden Sie sich an. Sonst bitten Sie die Person, die Sie eingeladen hat, um einen neuen Link.',
        resetInvalid: 'Dieser Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an.',
        verifiedBody: 'Ihre E-Mail ist bestätigt. Sie haben jetzt vollen Zugriff auf Ihr Konto.',
        verifyFailBody: 'Dieser Link ist ungültig oder abgelaufen. Geben Sie Ihre E-Mail-Adresse ein, dann schicken wir Ihnen einen neuen.',
        consentNote: 'Mit der Registrierung akzeptieren Sie unsere',
        consentRequired: 'Sie müssen Datenschutz und Bedingungen akzeptieren, um fortzufahren.',
        haveInvite: 'Haben Sie eine Einladung?',
        alreadyAccount: 'Haben Sie bereits ein Konto?',
        tokenPlaceholder: 'Fügen Sie Ihren Einladungscode hier ein',
        socialErrors: {
          failed: 'Die Anmeldung mit diesem Konto hat nicht funktioniert. Bitte versuchen Sie es erneut.',
          unverified_email: 'Die E-Mail-Adresse dieses Kontos ist beim Anbieter nicht bestätigt und kann daher nicht verknüpft werden. Melden Sie sich mit Ihrem Passwort an und verbinden Sie es dann in Ihren Kontoeinstellungen.',
          sso_required: 'Ihre Organisation meldet sich über ihr eigenes Single Sign-on an. Bitte nutzen Sie das.',
          link_requires_session: 'Melden Sie sich zuerst an und verbinden Sie das Konto dann in Ihren Kontoeinstellungen.',
        },
        partnerAccept: {
          body: 'Sie wurden als {name} zum Partnerprogramm eingeladen. Wenn Sie annehmen, wird der Partnereintrag mit diesem Konto verknüpft: Empfehlungslink, Provisionen und Auszahlungen gehören dann zu diesem Konto.',
          errors: {
            invalid_invitation: 'Diese Einladung ist nicht mehr gültig. Bitten Sie um eine neue.',
            wrong_account: 'Diese Einladung ging an eine andere Adresse. Melden Sie sich mit dem Konto an, an das die Einladung ging.',
          },
        },
        signinSubtitle: 'Melden Sie sich bei Ihrem {product}-Konto an',
        registerSubtitle: 'Mit Ihrer Einladung registrieren',
        invitedSubtitle: '{inviter} hat Sie als {role} eingeladen.',
        registerWithoutInvitation: 'Einladungscode eingeben',
        invitedRoles: { MENTOR: 'Vertriebsmitarbeiter', MENTEE: 'Lead' },
        tokenHint: 'Fügen Sie den Einladungscode aus Ihrer E-Mail ein. Konten in diesem Produkt werden per Einladung angelegt.',
        dataSharingTitle: 'Wie Ihre Daten geteilt werden',
        dataSharingBody: 'Je nach Rolle können die von Ihnen hinzugefügten Angaben für andere sichtbar sein: Angaben und Aktivitätsverlauf eines Leads sehen der zuständige Vertriebsmitarbeiter und Administratoren. Vertriebsmitarbeiter sehen nur ihre eigenen Leads und Accounts. Einzelheiten im Datenschutzhinweis.',
        wantMentor: 'Möchten Sie Vertriebsmitarbeiter werden?',
      },
      authoringAssist: { briefPlaceholder: 'Kurzinfo, z. B. „Produktdemo Do. 18 Uhr, online“' },
      reportSubscriptions: { ui: { subtitle: 'Sende einen Bericht regelmäßig an jemanden aus deinem Team oder an eine externe Person – Geschäftsführung, Investor, Partner – in deren Sprache.' } },
      dashboard: {
        pipelineCountsNote: 'Die Phasenzahlen zählen Deals (insgesamt {n}), nicht Personen.',
        subtitle: 'Überblick über deine Marketing-Pipeline',
        mentees: 'Leads',
        mentors: 'Vertriebsmitarbeiter',
        activeMentorships: 'Aktive Deals',
        perStage: 'Leads pro Phase',
        recentMentorships: 'Aktuelle Deals',
        latestAssignments: 'Neueste Deals',
        noMentorships: 'Noch keine Deals',
        newCandidates: 'Neue Leads',
        recentlyRegistered: 'Kürzlich hinzugefügte Leads',
        noCandidates: 'Noch keine Leads',
        companies: 'Unternehmen',
        quickActions: { browseCandidates: 'Leads durchsuchen', manageCompanies: 'Unternehmen verwalten' },
      },
      checklist: {
        steps: {
          sayHello: 'Sag deinem Vertriebsmitarbeiter Hallo',
          requestMentor: 'Frage einen Vertriebsmitarbeiter an',
          inviteMentors: 'Lade deine ersten Mitarbeiter ein',
          inviteMentees: 'Füge deine ersten Leads hinzu',
          assignMentorship: 'Ersten Deal anlegen',
          addCompany: 'Ersten Account anlegen',
          mentorCapacity: 'Lege deine Lead-Kapazität fest',
        },
        guides: {
          sayHello: 'Ein, zwei Zeilen reichen: wer du bist, was du brauchst und wann du meistens Zeit hast. Dein Vertriebsmitarbeiter bekommt eine Benachrichtigung und kann ein erstes Gespräch vorschlagen.',
          requestMentor: 'Ein Vertriebsmitarbeiter ist dein Ansprechpartner für Fragen, Termine und nächste Schritte. Schreib in ein, zwei Sätzen, was du brauchst. Das Team liest es und weist jemanden zu, und du erfährst, sobald es entschieden ist.',
          profile: 'Deine Angaben und Skills sind das, was ein Vertriebsmitarbeiter liest, bevor ihr je miteinander sprecht. Ein ausgefülltes Profil wird an die richtige Person geleitet, ein leeres wartet. Fünf Minuten jetzt ersparen ein erstes Gespräch voller Fragen, die schriftlich längst beantwortet wären.',
          cv: 'Lebenslauf oder Firmenprofil ist das, was dein Vertriebsmitarbeiter tatsächlich liest. Lade die Fassung hoch, die du heute abschicken würdest, auch wenn sie nicht perfekt ist. Halte dich an Angaben, die stimmen und überprüfbar sind.',
          public: 'Ein öffentliches Profil ist eine auffindbare Seite ohne Telefonnummer, ohne E-Mail-Adresse und ohne Anschrift. Es ist freiwillig und umkehrbar: Schaltest du es aus, ist die Seite in derselben Sekunde weg.',
          bio: 'Zwei oder drei Sätze dazu, was du machst und wobei du helfen kannst, reichen. Ein Lead liest das als Erstes, und etwas Konkretes hilft mehr als eine Positionsbezeichnung. Schreibe es so, wie du es aussprechen würdest.',
          interestsOrSkills: 'Die Zuweisung läuft darüber. Die Felder zu benennen, die du kennst — und die, die dir Spaß machen —, sorgt dafür, dass ein passender Lead bei dir landet und nicht ein zufälliger. Zwei, drei konkrete Einträge schlagen zehn vage.',
          mentorCapacity: 'Die Kapazität ist die Zahl der Leads, die du gleichzeitig betreuen willst, und das Team hält sich daran: Ein Admin sieht sie, bevor er dir jemanden zuweist. Setze sie niedrig und ehrlich an — ein gut betreuter Lead ist mehr wert als drei vernachlässigte. Erhöhen kannst du sie jederzeit.',
          availability: 'Ein Verfügbarkeitszeitraum ist ein wiederkehrendes Fenster in deiner eigenen Zeitzone, in dem du gebucht werden kannst. Ein paar davon lassen einen Lead eine Zeit wählen, ohne eine Kette von „Passt Dienstag?“-Mails. Ein Fenster ist kein Versprechen: In deinem Kalender steht erst etwas, wenn du die Buchung annimmst.',
          configurePipeline: 'Die Pipeline ist die Reihe von Phasen, die jeder Lead vom ersten Kontakt bis zum Abschluss durchläuft. Die eingebauten Phasen zu behalten ist völlig in Ordnung — deshalb ist dieser Schritt optional. Benenne oder sortiere sie nur um, wenn dein Team wirklich anders zählt: Jede Board-Spalte, jeder Bericht und jedes Service-Level baut auf diesen Phasen auf.',
          documentRequirements: 'Viele Teams sammeln Papier ein — eine unterschriebene Vereinbarung, ein Bestellformular, einen Compliance-Nachweis. Sie hier zu deklarieren macht aus „alle per E-Mail hinterherjagen“ eine Liste, die die App verfolgt und an die sie erinnert, je Phase und je Rolle. Nimm nur auf, was du wirklich brauchst: Jedes Dokument ist Arbeit, die du einem Kunden aufgibst.',
          evaluationTemplate: 'Der Bewertungsrahmen sind die wenigen Kriterien, nach denen dein Team einen Lead oder einen Deal bewertet. Sie vor der ersten Bewertung aufzuschreiben macht die Bewertungen zweier Vertriebsmitarbeiter vergleichbar. Drei bis sechs Kriterien reichen völlig, und der eingebaute Rahmen ist ein guter Start, solange du keine feste Meinung hast.',
          inviteMentors: 'Lade zuerst deine Vertriebsmitarbeiter ein: Ein Lead ohne Verantwortlichen wartet, ein Mitarbeiter ohne Leads hat nur eine ruhige Woche. Lade Leute ein, die persönlich schon zugesagt haben — die E-Mail ist die Formalität, nicht die Frage. Bitte jede und jeden, nach dem Einloggen Kapazität und Verfügbarkeit zu setzen.',
          inviteMentees: 'Füge die Leads, die du schon hast, in einem Schwung hinzu statt tröpfchenweise — eine Pipeline sagt erst etwas aus, wenn Menschen darin sind. Niemand sieht die Daten anderer.',
          addCompany: 'Accounts sind die Unternehmen, an die du verkaufst, und ohne mindestens einen sind die letzten Phasen der Pipeline bedeutungslos. Trage die ein, mit denen du ohnehin sprichst, samt Kontaktadresse — bevor du sie brauchst. Festzuhalten, was ein Account sucht, sorgt dafür, dass später der passende Lead von selbst auftaucht.',
          assignMentorship: 'Hier beginnt die Pipeline wirklich: ein Vertriebsmitarbeiter, ein Lead und von da an eine gemeinsame Historie aus Gesprächen, Notizen und Phasenwechseln. Lege den ersten Deal an, sobald es beide Seiten gibt — ein falscher Verantwortlicher ist leicht zu ändern. Jedes Board, jeder Bericht und jede Erinnerung baut auf diesen Deals auf.',
          firstInteraction: 'Eine festgehaltene Interaktion — ein Anruf, eine E-Mail, ein Termin — ist die Art, wie das Team sich erinnert, was gesagt wurde. Die erste zählt am meisten: Sie ist das, was eine Kollegin liest, bevor sie einen Lead übernimmt, und woran der Erinnerungsjob Stille misst. Halte sie direkt nach dem Gespräch fest. Dieser Schritt ist optional: Er ist ein Meilenstein, kein Teil der Einrichtung.',
          setStageSlas: 'Ein Service-Level ist hier deine Antwort auf „Wie lange darf ein Lead in dieser Phase warten?“. Es ändert nichts automatisch, es macht das Warten sichtbar: Wer drei Wochen in derselben Phase feststeckt, fällt auf, statt still zu altern. Fang mit den zwei, drei Phasen an, in denen Leads wirklich verloren gehen, und lass den Rest leer.',
        },
      },
      emailGroups: {
        direct_messages: { desc: 'Ein echter Mensch hat dir geschrieben: eine Nachricht in der App oder die direkte E-Mail einer Kollegin oder eines Kollegen.' },
        mentorship_lifecycle: { name: 'Lead-Meilensteine', desc: 'Bei einem deiner Leads hat sich etwas geändert — Anfragen, Entscheidungen und Zuordnungen.' },
        digests: { desc: 'Regelmäßige Sammelmails: ungelesene Nachrichten, Tagesaktivität, die wöchentliche Vertriebsübersicht.' },
        inbound_requests: { desc: 'Jemand möchte etwas von dir: ein Kontaktformular, eine Demo-Anfrage, eine Beitrittsanfrage.' },
        surveys: {
          desc: 'Kurze Umfragen in einer Phase oder in regelmäßigen Abständen: ein Link, keine Anmeldung.',
        },
      },
      account: {
        deleteMenteesLeft: 'Du bist noch für {n} aktive Leads zuständig. Mit deinem Konto werden auch ihre Einträge bei dir gelöscht: Notizen, Aufgaben und Termine. Bitte zuerst deine Organisationsverwaltung um die Übergabe oder lösche trotzdem.',
        notifCategories: { mentorship: 'Lead-Updates' },
        expertiseHint: 'Einer pro Zeile oder kommagetrennt — damit dir passende Leads zugewiesen werden',
        capacity: 'Lead-Kapazität',
        capacityHint: 'Maximale Leads gleichzeitig (leer = kein Limit)',
        activeMentees: '{count} / {capacity} aktive Leads',
        acceptingMentees: 'Ich kann einen neuen Lead übernehmen',
        selfMatchLimitHint: 'Wie viele Leads dich selbst wählen dürfen (Anfrage im Verzeichnis oder dein Link). Leer = wie deine Kapazität. Admins können dich trotzdem bis zu deiner Kapazität zuweisen. Eine persönliche Einstellung, nie ein Plan-Limit.',
      },
      consent: {
        items: {
          activityTracking: {
            desc: 'Erlaube die Aufzeichnung, welche Seiten du besuchst und wie lange, damit deine Admins einen detaillierten Aktivitätsbericht sehen. Standardmäßig aus; aufgezeichnet wird nur die Navigation in der App — nie Tastatureingaben oder Seiteninhalte. Wenn du dies ausschaltest, wird alles bisher Aufgezeichnete gelöscht.',
          },
          mentorDirectoryVisibility: {
            title: 'Eintrag im Ansprechpersonen-Verzeichnis',
            desc: 'Mein Profil im Verzeichnis der Ansprechpersonen anzeigen. Sichtbar: Name, Fachgebiete, Sprachen, Kapazitätsstatus und Kurzprofil — niemals E-Mail, Telefon oder deine Lead-Liste. Jederzeit widerrufbar; die Karte verschwindet sofort.',
          },
          aiInteractionSummary: { desc: 'Erlaube deiner Ansprechperson, eine KI-Zusammenfassung des Interaktionsprotokolls zu deinem Deal zu erstellen. Nur der Protokolltext wird an den KI-Anbieter gesendet — nie Dateien oder Kontaktdaten. Standardmäßig aus. Wenn du dies ausschaltest, werden die bisherigen Zusammenfassungen und Vorschläge gelöscht.' },
        },
      },
      settings: {
        reminderDaysHint: 'Einen Vertriebsmitarbeiter nach so vielen Tagen ohne erfasste Interaktion erinnern',
        weeklyDigest: 'Wöchentliche Zusammenfassung für Vertriebsmitarbeiter senden',
        outcomeAutoSendHint: 'Standardmäßig aus. Aus: Beim Erreichen einer Ergebnisphase wird der Vertriebsmitarbeiter benachrichtigt und erhält einen Entwurf zum Lesen, Bearbeiten und Senden. An: Die Vorlage geht ohne Prüfung an den Lead — eine Absage lässt sich nicht zurückholen.',
        require2faAdminsMentors: 'Pflicht für Admins und Vertriebsmitarbeiter',
        retentionMonthsHint: 'Leads, die länger als diese Frist inaktiv und nicht zugewiesen sind, werden zur manuellen DSGVO-Prüfung als veraltet markiert. Nichts wird automatisch gelöscht.',
        notificationBlackoutDatesHint: 'Tage, an denen euer Team frei hat, als JJJJ-MM-TT durch Kommas getrennt (z. B. 2026-12-24, 2026-12-31). E-Mails, Push-Benachrichtigungen und Chat-Nachrichten, die an einem solchen Tag entstehen, warten bis zum nächsten Arbeitstag; nichts geht verloren. In-App-Benachrichtigungen und Sicherheitshinweise werden nie zurückgehalten.',
        require2faAllHint: 'Jede Rolle, auch Firmen-Logins, wird bis zur Einrichtung am Einrichtungsschritt festgehalten.',
        boardWipLimitHint: 'Wie viele Leads eine Pipeline-Spalte enthalten darf, bevor ihre Zahl auf dem Board bernsteinfarben wird. Es ist ein Hinweis darauf, wo sich Arbeit staut, und blockiert keinen Phasenwechsel. 0 schaltet die Warnungen vollständig ab. Eine einzige Zahl passt selten auf jede Phase: Eine Erstkontakt-Spalte darf tief sein, während vierzig Leads, die auf ein Angebot warten, vierzig Personen sind, die auf euch warten. Jede Phase kann sie unten unter „Service-Level je Phase“ überschreiben.',
      },
      peopleImport: {
        // The import card (#2552 review): the second mode is the legacy people
        // importer, shown next to the account import; it creates MENTEE rows — a
        // MARKETING org's leads — so the card says people.
        bulkImport: 'Personen im Stapel importieren',
        importModeMentees: 'Personen (Leads)',
      },
      // A promotion to rep and the person's own open lead records (#1506).
      promotionRelations: {
        title: 'Diese Person ist noch Lead in offenen Datensätzen',
        relationLine: 'Betreut von {mentor} · {stage}',
        options: { KEEP: 'So lassen — die Person ist zugleich Vertriebler und Lead' },
      },
      // The report registry (#1903): the mentorship-only reports are refused for
      // a tenant without `mentorship`, but the column labels are shared.
      reports: {
        mentoringTime: { title: 'Aufgewendete Zeit', description: 'Je Person im Vertrieb: getroffene Leads, Meetings und die Stunden daraus nach geplanter Dauer.' },
        mentorWorkload: { title: 'Vertriebler-Auslastung', description: 'Aktive Deals je Vertriebler und wie viele die letzte Phase erreicht haben.' },
        weeklyReportCompliance: { description: 'Fällige, abgegebene, fehlende und verspätete Wochenberichte je Person im laufenden Zeitraum.' },
        col: { mentor: 'Vertriebler', menteesMet: 'Getroffene Leads', intern: 'Person' },
        role: { MENTOR: 'Vertriebler', MENTEE: 'Lead' },
      },
      adminAi: { taskNames: { mentor_match: 'Rangfolge der Vorschläge für Vertriebsmitarbeiter', profile_enrich: 'Vorschläge fürs Profil von Vertriebsmitarbeitern' } },
      analytics: {
        subtitle: 'Funnel, Auslastung der Vertriebsmitarbeiter und Aktivitäts-Insights',
        totalRelations: 'Deals',
        cohortTotal: 'Leads',
        cohortHired: 'Gewonnen',
        sourceConversionTitle: 'Konversion nach Quelle',
        sourceConversionEmpty: 'Noch keine Quellen — weise Leads eine Quelle zu, um die Konversion pro Quelle zu sehen.',
        sourceUnsourced: '{n} Lead(s) ohne Quelle werden oben nicht angezeigt.',
        aging: {
          dropReasonsTitle: 'Verlustgründe',
          dropReasonsEmpty: 'Noch keine verlorenen Deals erfasst.',
          oldestStuck: 'Am längsten wartende Leads',
          distinctCandidates: 'verschiedene Leads',
        },
        funnelKpi: {
          capacity: 'Vertriebskapazität',
          capacityHint: 'Aktive Leads gegen die Obergrenze, die jeder Vertriebsmitarbeiter selbst gesetzt hat. Der Status kommt aus derselben Regel wie im Zuweisungsdialog.',
          mentor: 'Vertriebsmitarbeiter',
          population: 'Nur abgeschlossene Verläufe: {completed} von {considered}. Leads, die noch im Prozess sind, haben kein Enddatum und werden weggelassen, statt als schnell gezählt zu werden.',
        },
        mentorWorkload: 'Vertriebsauslastung & Ergebnisse',
        interns: 'Mitglieder',
        trendNewRelations: 'Neue Deals',
        cohortInteractions: 'Interaktionen / Lead',
        conversion: 'Abschlussquote',
        hired: 'gewonnen',
        benchmarkConversion: 'Abschluss-Conversion',
        cohortAvgDays: 'Ø Tage bis zum Abschluss',
      },
      dropoff: {
        dialogHint: 'Diese Phase liegt außerhalb des normalen Ablaufs — ein Grund hält die Verlust-Auswertung aussagekräftig.',
      },
      companyDetail: {
        sections: { funnel: 'Deals', needs: 'Offener Bedarf' },
        accountNotes: { title: 'Notizen zur Firma', empty: 'Noch nichts notiert. Anrufe, E-Mails und Termine mit der Firma selbst gehören hierher, die mit einem Lead auf die Lead-Seite.' },
        funnel: {
          person: 'Lead',
          owner: 'Vertriebsmitarbeiter',
          empty: 'Für diesen Account gibt es noch keine Deals.',
          continues: 'Setzt einen früheren Deal von {name} fort',
        },
        needsEmpty: 'Kein Bedarf erfasst.',
        // The external id is what the usage feed keys on (#2560) — a MARKETING-only notion.
        externalId: { hint: 'Die ID dieses Accounts in dem Produkt, das du verkaufst. Nutzungsdaten finden den Account darüber, daher muss sie in deiner Organisation eindeutig sein.' },
      },
      companiesPage: {
        exportSheet: 'Unternehmen',
        subtitle: 'Unternehmen, an die du verkaufst, und ihren Bedarf verwalten',
        addLoginHint: 'Erstelle einen Zugang mit Lesezugriff, damit ein Unternehmen seine verknüpften Leads einsehen kann.',
        mentorships: 'Deals',
        positions: 'Bedarfe',
        openPositions: 'Offener Bedarf',
      },
      companyForm: {
        quota: 'Bedarfskontingent',
        needs: 'Bedarf des Accounts',
      },
      entitlements: {
        subtitle: 'Premium-Funktionen für {name} aktivieren. Funktionen für Vertriebsmitarbeiter und Leads sind immer kostenlos.',
      },
      adminBoard: {
        subtitle: 'Alle Leads aller Vertriebsmitarbeiter — ziehe eine Karte, um die Phase zu ändern, oder öffne sie und ändere die Phase dort',
        searchPlaceholder: 'Lead oder Vertriebsmitarbeiter finden...',
        wipSaturated: 'Jede Spalte dieses Boards liegt über ihrem Arbeitslimit, damit zeigt die bernsteinfarbene Warnung nirgendwo mehr hin und wird ausgeblendet. Lege ein Limit fest, das zu dieser Pipeline passt — eine Zahl für das ganze Board oder eine je Phase.',
        groups: { pre: 'Leads', internship: 'Deals', custom: 'Funnel' },
      },
      personCard: { roleMentor: 'Vertriebsmitarbeiter', roleMentee: 'Lead' },
      panel: {
        sales: 'Vertrieb',
        mentor: 'Vertriebsportal',
        mentee: 'Lead-Portal',
      },
      sales: {
        dashboard: { title: 'Deine Vertriebs-Pipeline', subtitle: 'Deine eigenen Leads und Accounts und was heute ansteht.' },
        stats: { open: 'Offene Leads', accounts: 'Accounts' },
        records: {
          title: 'Meine Leads',
          empty: 'Auf deinem Board ist noch kein Lead. Leg mit „Neuer Lead“ selbst einen an, oder ein Admin — oder die Einstellung für den Standard-Owner — weist sie dir zu.',
          person: 'Lead',
          company: 'Account',
        },
        accounts: {
          title: 'Meine Accounts',
          subtitle: 'Die Accounts hinter deinen eigenen Leads.',
          emptyTitle: 'Noch keine Accounts',
          empty: 'Noch keiner deiner Leads ist mit einem Account verknüpft.',
          name: 'Account',
          records: 'Deine Leads',
          back: 'Meine Accounts',
        },
        lead: { back: 'Meine Leads', company: 'Account' },
      },
      mentor: {
        boardSubtitle: 'Deine Leads nach Phase — ziehe eine Karte, um sie zu verschieben, oder öffne sie und ändere die Phase dort',
        menteeBoardSearchPlaceholder: 'Lead suchen...',
        noMatchingMentees: 'Keine Leads passen zu diesem Filter',
        dashSubtitle: 'Hier ist ein Überblick über deine Leads und Interaktionen',
        activeMentees: 'Aktive Leads',
        myMentees: 'Meine Leads',
        currentRelationships: 'Aktuelle aktive Deals',
        noActiveMentees: 'Keine aktiven Leads zugewiesen',
        exampleLogNote: 'Fortschritt beim aktuellen Angebot und nächste Schritte für den Deal besprochen.',
        goToMenteeToLog: 'Gehe zur Detailseite eines Leads, um eine Interaktion zu protokollieren',
        interactionSearchPlaceholder: 'Betreff, Notizen oder Lead suchen...',
        menteeDormantMatchOne: '1 inaktiver Lead entspricht diesem Filter und bleibt ausgeblendet.',
        menteeDormantMatchMany: '{n} inaktive Leads entsprechen diesem Filter und bleiben ausgeblendet.',
        menteesSubtitle: 'Alle deine Deals',
        noMenteesAssigned: 'Noch keine Leads zugewiesen',
        noMenteesHint: 'Füge deinen ersten Lead hinzu oder teile deinen Bewerbungslink.',
        interactionLogsSubtitle: 'Alle deine protokollierten Interaktionen mit Leads',
        backToMentees: 'Zurück zu den Leads',
        addMentee: 'Lead hinzufügen',
        newMentee: 'Neuer Lead',
        menteeCreated: 'Lead erstellt',
        setPwLinkHint: 'Wir haben dem Lead einen Link gesendet, um sein Passwort zu setzen und sein Konto zu aktivieren. Falls er nicht ankommt, teile diesen Link direkt mit ihm:',
      },
      firstRun: {
        title: 'Willkommen — drei Schritte zu deinem ersten Deal',
        subtitle: 'Deine Organisation ist bereit. Das ist der kürzeste Weg zu einer laufenden Pipeline.',
        step1Title: 'Liste importieren',
        step1Body: 'Lade deine Leads als Excel- oder CSV-Datei hoch. Du siehst Zeile für Zeile, was angelegt wird, bevor etwas gespeichert ist.',
        step2Title: 'Lead anlegen',
        step2Body: 'Ein Unternehmen und ein Kontakt. Das genügt für den Anfang.',
        step3Title: 'Team einladen',
        step3Body: 'Vertriebsmitarbeiter bekommen eine eigene Ansicht mit ihren Leads und Aufgaben.',
      },
      emptyStates: {
        mentorship: { adminBody: 'Ein Deal verbindet einen Vertriebsmitarbeiter mit einem Lead. Board, Erinnerungen und Berichte folgen ab dann beiden.' },
        board: {
          adminCta: 'Lead anlegen',
          adminBody: 'Jeder Deal erscheint hier als Karte, in der Phase, die er erreicht hat. Lege die ersten Leads an — sobald ein Vertriebsmitarbeiter sie übernimmt, taucht ihre Karte auf.',
          mentorBody: 'Leads, die du selbst anlegst oder die dir zugewiesen werden, erscheinen hier als Karten.',
        },
        companies: {
          adminBody: 'Unternehmen sind die Accounts, an die du verkaufst: sobald eines existiert, kannst du ihm seinen Bedarf, Ansprechpersonen und die offenen Deals zuordnen.',
        },
        candidates: {
          title: 'Noch keine Leads',
          adminBody: 'Jeder Lead, den du anlegst oder importierst, landet in dieser Liste — mit Vertriebsmitarbeiter, Account und Phase.',
          adminCta: 'Lead anlegen',
        },
        requisitions: {
          companyBody: 'Eine Anforderung sagt den Vertriebsmitarbeitern, für welche Stelle ihr einstellt, wie viele Leute ihr braucht und welche Skills zählen. Lege eine an, damit euch passende Personen vorgeschlagen werden.',
        },
        interviewRequests: {
          mentorBody: 'Wenn ein Account einen deiner Leads treffen möchte, erscheint die Anfrage hier samt Terminvorschlägen, und du vereinbarst das Treffen von dort aus.',
        },
        weeklyReports: {
          menteeBody: 'Ein Wochenbericht ist eine kurze Notiz darüber, was du getan hast, wie lange es gedauert hat und was dich blockiert. Schreibe den ersten im Formular oben, damit deine Ansprechperson ihn kommentieren kann.',
          mentorBody: 'Wochenberichte erscheinen hier, sobald dein Lead sie einreicht — die neuesten zuerst — und du kannst freigeben oder Änderungen erbitten. Bisher wurde nichts eingereicht.',
        },
        documents: {
          mentorBody: 'Dein Lead hat noch nichts hochgeladen. Verträge, Bestellformulare und Zertifikate erscheinen hier, sobald sie kommen, samt Versionshistorie.',
          menteeBody: 'Hier liegen deine Verträge, Bestellformulare und Zertifikate. Lade unten das erste hoch, dann sieht deine Ansprechperson es sofort.',
          adminBody: 'Für diesen Lead hochgeladene Dokumente wie Angebote und Verträge stehen hier mit ihrer Versionshistorie. Lade unten das erste hoch.',
        },
        portalGoals: {
          title: 'Noch keine Ansprechperson zugewiesen',
          menteeBody: 'Ziele, Bewertungen und Wochenberichte gehören zu einem Deal und öffnen sich, sobald ein Admin dir eine Ansprechperson zuweist. Ein vollständiges Profil beschleunigt das.',
        },
        todos: {
          body: 'Diese Liste hält die Aufgaben zu deinen Leads zusammen, dazu alles, was dir jemand aus dem Team gibt und was du selbst notierst. Schreibe die erste Zeile in das Feld oben.',
        },
        candidatesArchived: {
          body: 'Archivierte Leads werden hier aufbewahrt statt gelöscht, damit ein geschlossener Datensatz jederzeit wieder geöffnet werden kann. Bisher wurde niemand archiviert.',
        },
        documentTemplates: {
          body: 'Das sind die Vorlagen, die du selbst hochlädst, neben der kuratierten Bibliothek. Lade eine hoch, und sie steht dem ganzen Team zur Verfügung.',
        },
      },
      landing: {
        fPipelineT: 'Pipeline-Tracking',
        fPipelineD: 'Jeder Lead auf einem Board, von neu bis gewonnen oder verloren — Drag-and-drop-Phasen, eine Frist pro Phase mit Überfälligkeitsmarkern und eine vollständige Historie, wer was wann verschoben hat.',
        fCompanyT: 'Accounts & Kontakte',
        fCompanyD: 'Verfolgen Sie die Unternehmen, an die Sie verkaufen, und die Menschen darin — legen Sie einen neuen Account samt Lead in einem Schritt an, halten Sie den Bedarf jedes Accounts fest und sehen Sie jeden offenen Deal an einem Ort.',
        fCommsT: 'Kommunikation',
        fCommsD: 'Meeting-Einladungen mit RSVP, In-App-Nachrichten zu jedem Deal, Einzel- und Massen-E-Mails, Ankündigungen, Benachrichtigungseinstellungen pro Kategorie, Erinnerungen und ein Wochen-Digest.',
        fDocsT: 'Dokumente & Vorlagen',
        fDocsD: 'Versionierte Uploads zu jedem Lead oder Account, eine mehrsprachige Vorlagenbibliothek für Angebote und Nachfassen mit In-App-Vorschau und PDF-Export.',
        fAnalyticsT: 'Analytics & Einblicke',
        fAnalyticsD: 'Conversion-Funnel, Dauer und Alterung pro Phase, Deals pro Mitarbeiter und deren Ergebnisse, Sechsmonatstrends mit Zeitraumauswahl.',
        fPrivacyT: 'Zugriff & Datenschutz',
        fPrivacyD: 'Rollenbasierter Zugriff, Zwei-Faktor-Authentifizierung, E-Mail-Verifizierung, Aktivitätsprotokoll und ein vollständiges DSGVO-Toolkit: Einwilligung, Aufbewahrungserinnerungen, Löschung und Datenexport per Klick.',
        fPlatformT: 'Ein angenehmer Arbeitsplatz',
        fPlatformD: 'Drei Sprachen (EN/TR/DE), Dark Mode, anpassbare Schriftgröße, globale Suche und installierbar als App (PWA) mit Offline-Unterstützung.',
        pipelineTitle: 'Vom ersten Kontakt zum Abschluss',
        pipelineNote: 'Nicht jeder Lead schließt ab: Verlorene Deals werden ebenfalls erfasst, damit der Funnel die Wahrheit sagt.',
        stageApply: 'Neuer Lead',
        stageInterview: 'Kontaktiert',
        stageInternship: 'Angebot gesendet',
        stageHired: 'Gewonnen',
        ctaTitle: 'Bereit, jeden Deal an einem Ort zu sehen?',
        ctaSubtitle: 'Richten Sie Ihre Pipeline in Minuten ein — Ihr Team meldet sich per Einladung an.',
        ctaMentee: 'Anmelden',
        trans5T: 'Einwilligung als Mechanismus',
        trans5D: 'Kundendaten sieht niemand außerhalb Ihres Teams; jede Einwilligung wird mit Version erfasst und ist jederzeit widerrufbar. E-Mail und Telefon erscheinen auf keiner öffentlichen Seite.',
        badge: 'Marketing-CRM · Leads verfolgen · Abschlüsse erzielen',
        heroTitle: 'Jeder Lead, jedes Gespräch, jeder Abschluss —',
        heroAccent: 'in einer Pipeline.',
        heroSubtitle: 'Verfolgen Sie Ihre Kunden vom ersten Kontakt bis zum Abschluss. Sehen Sie auf einen Blick, wo jeder Deal steht, wer ihn zuletzt bearbeitet hat und was als Nächstes zu tun ist — statt es aus einer Tabelle zusammenzusuchen.',
        featuresTitle: 'Alles, was Ihr Team zum Abschluss braucht',
        becomeMentor: 'Möchten Sie als Vertriebsmitarbeiter mitmachen?',
        fMentorT: 'Selbstverwaltung für Mitarbeiter',
        fMentorD: 'Vertriebsmitarbeiter fügen ihre eigenen Leads hinzu, protokollieren Meetings, Feedback, E-Mails, Anrufe und WhatsApp-Chats, führen private Notizen und sehen eine „Braucht Aufmerksamkeit“-Liste auf ihrem Dashboard — Admins können das ebenfalls.',
        fGrowthD: 'Deal-Projekte mit Aufgabenlisten und Fortschritt, persönliche Ziele, strukturierte Zwischen- und Abschlussbewertungen in beide Richtungen und ein integriertes Q&A zwischen Lead und Vertriebsmitarbeiter.',
        roleMentor: 'Vertriebsmitarbeiter',
        roleMentee: 'Lead',
        heroModel: 'Ein Preis pro Benutzer — keine versteckten Zusatzkosten.',
        freeCoreBody: 'Nachrichten, Termine, Ziele, Bewertungen und die gesamte Pipeline sind in jedem Plan enthalten — abgerechnet pro Nutzer, ohne versteckte Zusatzkosten.',
        liveMentors: '{n} Vertriebsmitarbeiter',
        liveWaiting: '{n} Leads warten auf einen Mitarbeiter',
        pickMenteeT: 'Ich suche eine Lösung',
        pickCompanyD: 'Lernen Sie den Lead über den Mitarbeiter kennen, der monatelang mit ihm gearbeitet hat.',
        audCompanyTitle: 'Lernen Sie den Lead nicht über seinen Lebenslauf kennen, sondern über den Vertriebsmitarbeiter, der monatelang mit ihm gearbeitet hat.',
        audCompanyMetaDescription: 'Begleiten Sie Leads ab dem ersten Tag und entscheiden Sie auf Basis monatelanger Aufzeichnungen statt zweier Gespräche.',
        audCompanySubtitle: 'Begleiten Sie Ihre Leads ab dem ersten Tag und treffen Sie die Entscheidung anhand einer über Monate gewachsenen schriftlichen Aufzeichnung statt anhand zweier Gespräche. Wir sind im Pilotbetrieb: Wir legen den Zugang an, wir berechnen nichts, es gibt keinen Vertrag.',
        audCompany1T: 'Wo steht Ihr Lead, und wie läuft es?',
        audCompany1D: 'Ein Bildschirm zeigt jeden mit Ihrem Account verknüpften Lead: in welcher Phase er ist, wer sein Vertriebsmitarbeiter ist und wie der Funnel aussieht. Gesprächsnotizen und Ziele führt der Mitarbeiter; Sie lesen den Status und die periodische Bewertung des Mitarbeiters. Schreibrechte haben Sie nicht — damit die Seite, die die Aufzeichnung führt, unabhängig bleibt.',
        audCompany2D: 'Der Ablauf läuft auf einer Linie: Deal beginnt → Deal läuft → abschlussbereit → gewonnen. Sie lernen den Lead über Monate echter Arbeit kennen, nicht über eine Gesprächsleistung.',
        audCompany3D: 'Der Lead hat bereits einen Vertriebsmitarbeiter: jemanden, der Ziele setzt, sich regelmäßig trifft, den Fortschritt aufschreibt und periodische Bewertungen erstellt.',
        audCompany4T: 'Ein Lead-Zeugnis mit dem Namen eines Vertriebsmitarbeiters darunter.',
        audCompany4D: 'Für jeden Lead, der mit Ihrem Account einen Deal beginnt, gibt sein Vertriebsmitarbeiter zweimal — zwischendurch und am Ende — Punkte und einen schriftlichen Kommentar zu vier Themen ab: Fachkompetenz, Kommunikation, Verlässlichkeit, Entwicklung. Daneben stehen die tatsächlich erledigten Projektaufgaben. Das Zeugnis ist das Ergebnis gemeinsamer Zeit: Der Pool ist der Ort des Kennenlernens, nicht der Entscheidung. Der Zugriff von Accounts auf Bewertungen ist eine Premium-Berechtigung und wird heute von Hand freigeschaltet.',
        stories: {
          joinHint: 'Möchten Sie sehen, wie Ihre eigenen Leads hier aussehen würden?',
          roles: {
            mentor: 'Vertriebsmitarbeiter',
            mentee: 'Lead',
          },
        },
        faqMentee5A: 'Ein Lead zahlt nie etwas. Das Team, das Sie betreut, zahlt pro Nutzer — wir verkaufen ihm die Software, nicht Ihre Daten.',
        faqCompany1A: 'Wir legen den Zugang an und verknüpfen Ihre bestehenden Leads selbst; wir schicken Ihnen keinen Link, bevor mindestens ein echter Lead im Panel steht.',
        ctaMentor: 'Als Vertriebsmitarbeiter bewerben',
      },
      featureCatalog: {
        title: 'Alles, was {product} kann',
        subtitle: 'Der vollständige Funktionskatalog — vom Erstkontakt bis zum Abschluss, für Ihr ganzes Team.',
        categories: { tracking: 'Pipeline & Leads', collaboration: 'Zusammenarbeit', companies: 'Accounts & Wachstum', insights: 'Einblicke' },
        items: {
          calendar: { d: 'Meetings, Wiedervorlagen, Testphasen-Enden und Phasenfristen in einem Kalender — Monat, Woche, Tag oder eine schlichte Demnächst-Liste, auf dem Handy standardmäßig die Demnächst-Liste. Sie abonnieren ihn mit einem persönlichen, widerrufbaren Link in Ihrer eigenen App, und jede Meeting-Einladung bringt eine .ics-Datei mit. Jede Ansicht lässt sich für den angezeigten Zeitraum als .ics-Datei herunterladen und als aufgeräumtes Blatt für die Wand drucken.' },
          reportSegments: { d: 'Legen Sie eigene Attribute an — Region, Branche, Team, ein Eintrittsdatum als Betriebszugehörigkeit —, importieren Sie sie aus Excel oder CSV und schlüsseln Sie Pipeline- und Lead-Quellen-Berichte danach auf, nebeneinander oder einzeln. Segmente unter fünf Datensätzen werden immer in einer benannten Zeile zusammengefasst — niemand wird erkennbar, und die Summen stimmen.' },
          whiteLabel: { d: 'Markenname, Logo, Farben und Supportkontakt werden je Organisation gespeichert; Ihr Branding gilt im ganzen Produkt — auf jedem Bildschirm nach der Anmeldung und in jeder E-Mail an Ihr Team und Ihre Leads. Eine verifizierte eigene Domain kann mit Ihrer eigenen Willkommensseite statt mit unserer öffnen.' },
          integrations: { d: 'Ihre eigenen Systeme können Leads, Deals, Interaktionen, Termine und Accounts lesen, Leads, Phasenwechsel und Interaktionen zurückschreiben und signierte Webhooks empfangen, wenn sich etwas ändert. Schlüssel sind je Ressource berechtigt und an Ihre Organisation gebunden, jede Liste blättert per Cursor, und der ganze Vertrag — mit schriftlicher Deprecation-Regel — ist auf der Entwicklerseite öffentlich.' },
          stageAutomation: { d: 'Betritt oder verlässt ein Lead eine Phase, laufen feste Schritte: den Vertriebler benachrichtigen, eine fertige E-Mail senden, eine Phasenfrist setzen, ein Dokument anfordern, ein Tag setzen. Bevor eine Regel eingeschaltet wird, läuft sie gegen Ihre echte Phasen-Historie — Sie sehen genau, wen sie erreicht hätte, und jede Ausführung wird Schritt für Schritt protokolliert.' },
          messaging: { d: 'Ein zentraler Posteingang mit einem Thread pro Deal, Anhängen und beantwortbarer E-Mail-Spiegelung — antworten Sie aus Ihrem Mailprogramm, und die Antwort landet im Thread. Nachrichten erscheinen live, solange der Posteingang offen ist, und können Ihr Gerät auch bei geschlossener App benachrichtigen. Eine halb geschriebene Antwort bleibt pro Gespräch erhalten, bis Sie sie senden, und Sie sehen, wenn die andere Person schreibt. Antworten, die Sie immer wieder geben, liegen in einem gemeinsamen Pool vorgefertigter Antworten — einmal auf Englisch, Türkisch und Deutsch verfasst, mit einem Klick in Ihrer eigenen Sprache eingefügt.' },
          videoCalls: { d: 'Starten Sie mit einem Klick einen Anruf mit einem Lead, einem Account-Team oder einem Chat — er läuft in einem Seitenpanel neben dem Datensatz auf unserem eigenen Jitsi-Tenant: kein Konto, keine Installation, kein Zeitlimit. Muss ein Anruf auf den freien öffentlichen Raum ausweichen, sagt das Panel das, bevor jemand beitritt, samt Ein-Klick-Weg zum Weiterreden. Der Link geht per E-Mail an alle Eingeladenen und funktioniert in jedem Browser.' },
          externalGuests: { d: 'Ein Meeting besteht nicht immer nur aus dem eigenen Team. Tippen Sie eine beliebige E-Mail-Adresse in die Planung, und diese Person ist im selben Raum eingeladen — mit denselben Ja/Nein-Buttons, ohne Konto, ohne Registrierung und mit .ics für den eigenen Kalender. Sie sehen, wer zugesagt hat, und eine an die falsche Adresse gegangene Einladung lässt sich zurückziehen; ihr Link funktioniert dann nicht mehr.' },
          ownWorkspace: { t: 'Ein Arbeitsbereich für jeden Vertriebsmitarbeiter', d: 'Jeder Vertriebsmitarbeiter meldet sich in seinem eigenen Bestand an: seine Leads und Accounts, fällige Wiedervorlagen und Testphasen-Enden, sein eigenes Board — und das Gespräch, das er gerade geführt hat, gleich erfassen. Die Deals eines Kollegen oder einer anderen Organisation liegen nicht einen versteckten Reiter entfernt; auf dieser Seite gibt es sie schlicht nicht.' },
          calendarSync: { t: 'Ihr eigener Google- oder Outlook-Kalender', d: 'Verbinden Sie Google Kalender oder Microsoft 365 / Outlook — oder beide — und jedes Meeting, an dem Sie teilnehmen, erscheint dort: eingetragen, wenn es geplant wird, verschoben, wenn es sich verschiebt, entfernt, wenn es abgesagt wird. Sie geben nur Ihren eigenen Kalender frei, die Zugriffstokens werden verschlüsselt gespeichert und beim Trennen gelöscht. Fällt ein Kalenderdienst aus, funktioniert die Planung weiter, und die Karte zeigt, dass die Verbindung Aufmerksamkeit braucht.' },
          generatedMeetRooms: { t: 'Ein Meet- oder Teams-Raum, für Sie erstellt', d: 'Organisationen mit Google Workspace oder Microsoft 365 können automatische Räume einschalten: Planen Sie ein Meeting, und im verbundenen Kalender der organisierenden Person entsteht ein echter Google-Meet- oder Teams-Link, der als einziger Link des Meetings verschickt wird. Kein verbundener Kalender oder antwortet der Anbieter zu langsam? Das Meeting geht trotzdem raus \u2014 mit einem gespeicherten persönlichen Raum oder einem eingebauten. Zoom funktioniert schon heute per eingefügtem eigenem Link.' },
          trustedDevices: { d: 'Aktivieren Sie „Angemeldet bleiben“ und Ihre eigenen Geräte erneuern die Sitzung für Sie — jedes einzeln aufgelistet und jederzeit widerrufbar.' },
          inviteLinks: { d: 'Laden Sie jemanden ein, dessen Adresse Sie nicht kennen: Feld leer lassen, und es entsteht ein einmalig gültiger 7-Tage-Link zum persönlichen Übergeben. Wer sich damit registriert, ist sofort mit der einladenden Person verbunden — und eine private Notiz hält eine Wand aus Links unterscheidbar.' },
          pricing: {
            d: 'Die Preisliste steht auf der Website und nicht in einem Angebot: Plan-Bänder, Admin-Plätze, die Überschreitungsgebühr und alle Zusatzpakete. Eine einzige Abrechnungseinheit — der aktive Deal — macht Vertriebsmitarbeiter und Leads strukturell nicht abrechenbar, und die Seite nennt auch, was in keinem Plan abgerechnet wird.',
          },
          rematch: {
            t: 'Eine andere Ansprechperson anfragen',
            d: 'Ein Lead, bei dem es mit dem Vertriebsmitarbeiter nicht passt, kann das Team mit Grundkategorie und optionaler Notiz um eine andere Ansprechperson bitten. Der laufende Deal bleibt vollständig aktiv, bis ein Admin entscheidet, der Wechsel erfolgt in einem Schritt — niemand steht ohne Ansprechperson da — und dem bisherigen Vertriebsmitarbeiter wird nur mitgeteilt, dass der Deal übergeben wurde, nie was über ihn geschrieben wurde.',
          },
          activityReport: {
            d: 'Einwilligungsbasierte Lead-Aktivitätsübersichten für Vertriebsmitarbeiter und Admins: Logins, Verweildauer, besuchte Seiten und erledigte To-dos.',
          },
          menteeOwnProject: {
            d: 'Ein Lead wird nicht nur Projekten zugewiesen — er kann selbst eines starten. Wer ein Projekt im Portal anlegt, besitzt es: alle Felder bearbeiten und die To-dos führen. Das eigene Projekt startet privat und bleibt ein Ein-Personen-Team, bis ein Admin jemanden hinzufügt oder es im Schaufenster veröffentlicht — danach wächst das Team über Beitrittsanfragen, die der Eigentümer genehmigt.',
          },
          menteeInsights: {
            d: 'Die Aktivitätsübersicht, die Vertriebsmitarbeiter und Team über einen Lead lesen, liest der Lead jetzt auch selbst — auf einer eigenen Seite im Portal: Ziele, Meetings, Interaktionen, Phasenwechsel und Nachrichten, dazu Verweildauer und besuchte Seiten, solange das Aktivitäts-Tracking an ist. Kein Vergleich mit anderen, keine Punkte, und nie eine Bezahlfunktion.',
          },
          publicProfiles: {
            d: 'Leads und Vertriebsmitarbeiter können sich für eine öffentliche Profilseite ohne personenbezogene Daten entscheiden — wird ihr Link auf LinkedIn, WhatsApp oder Slack geteilt, entfaltet er sich zu einer Karte mit Name, Rolle, Ort und Top-Skills.',
          },
          interviewRequests: {
            d: 'Accounts setzen Leads je Stellenanforderung auf die Shortlist und fragen Interviews an; Team oder zuständiger Vertriebsmitarbeiter prüfen jede Anfrage vor der Planung.',
          },
          aiPackage: {
            d: 'Lebenslauf-Feedback und Interviewvorbereitung für Leads, Interaktionszusammenfassungen für Vertriebsmitarbeiter, KI-gestützte Zuordnung und Themen aus Bewertungskommentaren und Wochenbericht-Hindernissen für Admins — jedes Thema mit den Zeilen dahinter verknüpft. Alles einwilligungs- und kontingentgesteuert.',
          },
          matchingRules: {
            d: 'Legen Sie fest, was eine gute Zuordnung zu Vertriebsmitarbeitern ausmacht — Skills, Sprache, Fachgebiet, Stadt, Zeitzone, Kapazität — und wie stark es zählt, markieren Sie die nicht verhandelbaren Regeln, und niemand wird der eigenen Führungskraft oder einer früheren Ansprechperson zugeordnet. Ein Probelauf zeigt, wer wem zugeordnet würde, bevor Sie sich festlegen, und nennt die Regel, die zu streng ist. Jeder Score erklärt sich Regel für Regel.',
          },
          matchQuality: {
            d: 'Jeder Vorschlag eines Vertriebsmitarbeiters durch die Plattform wird mit der Position erfasst, auf der er gezeigt wurde, und ein Verwerfen per Klick fragt nach dem Grund — falsches Fachgebiet, keine Kapazität, Sprache, bereits zugeordnet. Die Analyseseite beantwortet damit die Frage, die jede Teamleitung irgendwann stellt: Wie oft wird der Vorschlag tatsächlich übernommen, und wird der erstplatzierte Vertriebsmitarbeiter wirklich gewählt? Ein Vorschlag bleibt ein Vorschlag — entschieden wird immer von einem Menschen.',
          },
          selfServe: {
            t: 'Self-Service-Lead-Aufnahme',
            d: 'Leads registrieren sich selbst, durchlaufen das Onboarding und fragen eine Ansprechperson an; Admins genehmigen aus einer Warteschlange.',
          },
          outcomeComms: {
            d: 'Endet ein Deal, sagt das Portal, wie es steht und was als Nächstes möglich ist, statt still einen Status zu ändern; Vertriebsmitarbeiter:innen bekommen eine fertige Nachricht zum Bearbeiten statt einer leeren Seite. Automatischer Versand ist standardmäßig aus — jede Absage liest ein Mensch, bevor sie rausgeht. Ein Lead, der anderswo fündig wird, gilt nicht als Misserfolg und bekommt einen eigenen Text.',
          },
          joinRequests: {
            d: 'Öffentliche Projekte nehmen Beitrittsanfragen an, die der Owner mit einem Klick freigibt; und alle — Lead, Vertriebsmitarbeiter oder Admin — haben einen persönlichen Einladungslink, der festhält, wer jemanden gebracht hat.',
          },
          todos: {
            d: 'Alles, was jemand zu tun hat, an einem Ort: was der Vertriebsmitarbeiter gegeben hat, was die Projekte brauchen, offene Projektziele zum Übernehmen und eigene Notizen — Erledigtes wird archiviert, nicht gelöscht. Eine Aufgabe aus dem gemeinsamen, mehrsprachigen Pool bleibt damit verknüpft: einmal neu formuliert, ändert sie sich für alle, die sie haben — jeweils in deren Sprache. Jede Aufgabe kann ein Fälligkeitsdatum tragen: das Nächstfällige steht oben, Undatiertes unten, Überfälliges wird als Text und nicht nur in Farbe ausgewiesen, und Vertriebsmitarbeiter und Admins lesen auf einer Liste, was ihre Leute offen haben.',
          },
          dualRole: {
            d: 'Ein Vertriebsmitarbeiter kann auch Lead sein. Wer andere betreut, braucht manchmal selbst eine Ansprechperson — bekommt ein Vertriebsmitarbeiter einen eigenen, öffnet sich neben den Vertriebsseiten das Lead-Portal, mit einem Ansichtsschalter in der Seitenleiste zum Wechseln. Admins können beide Seiten eines Deals frei besetzen; niemand lässt sich mit sich selbst verknüpfen.',
          },
          weeklyReports: {
            t: 'Wöchentliche Lead-Berichte',
            d: 'Leads schreiben wöchentlich einen Bericht, speichern Entwürfe und drucken ihr Tagebuch; Vertriebsmitarbeiter genehmigen Einreichungen oder fordern Änderungen an. Fehlende Berichte erscheinen in der Aufmerksamkeit-Liste und in einer wöchentlichen Erinnerung; Koordinatoren erhalten eine Abgabe-Matrix für den ganzen Zeitraum mit Erinnerung per Klick, XLSX-Export und einem druckbaren Berichtsheft je Lead.',
          },
          newsletter: {
            d: 'Kurze Ausgaben mit Emoji-Tipps zu CV und Bewerbungsgesprächen — einmal auf Englisch, Türkisch und Deutsch geschrieben, an jede Leserin in ihrer Sprache verschickt. Manuell oder wöchentlich, zweiwöchentlich, monatlich geplant; Vertriebsmitarbeiter erhalten zur gleichen Ausgabe die Coaching-Perspektive, jeder Versand wird archiviert, und ein Klick genügt zum Abmelden.',
          },
          groupSessions: {
            d: 'Veröffentlichen Sie ein Kickoff-Briefing, eine Sprechstunde oder eine Infoveranstaltung für ein Team oder die ganze Organisation. Teilnehmende melden sich für einen Platz an; über dem Limit kommen sie auf die Warteliste und rücken automatisch — mit Benachrichtigung — nach, wenn jemand absagt. Der Gastgeber erfasst die Teilnahme, und alle sehen ihren eigenen Eintrag.',
          },
          mentorSelfApply: {
            t: 'Self-Service-Bewerbungen als Vertriebsmitarbeiter',
            d: 'Jeder kann sich ohne Konto als Vertriebsmitarbeiter bewerben; Admins prüfen die Warteschlange, starten die Prüfung, genehmigen oder lehnen ab — bei Genehmigung wird das Konto des Vertriebsmitarbeiters automatisch erstellt oder hochgestuft.',
          },
          offers: {
            d: 'Erstellen, prüfen und senden Sie ein Angebot in drei Schritten direkt von der Deal-Karte eines Leads; der Lead nimmt im Portal an oder lehnt (mit Grund) ab, die Entscheidung bleibt dauerhaft sichtbar, und überfällige Angebote laufen von selbst ab — jeder Schritt wird protokolliert und gemeldet. Eine Angebotsübersicht für Admins beantwortet, was noch offen ist, was diese Woche abläuft und was warum abgelehnt wurde.',
          },
        },
      },
      pricing: {
        heroBadge: '{product}-Preise',
        heroTitle: 'Ein Preis pro Nutzer, keine Überraschungen',
        heroSubtitle: 'Pläne für Vertriebsteams, abgerechnet pro Nutzer. Keine versteckten Zusatzkosten — und wer es selbst betreiben will: Der Code ist Open Source.',
        discountsTitle: 'Was schon heute gilt',
        freeTitle: 'Abrechnung pro Nutzer, keine Überraschungen',
        freeBody: 'Die Pläne werden pro Nutzer im Vertriebsteam abgerechnet. Keine versteckten Zusatzkosten — jeder Plan und seine Grenzen stehen auf dieser Seite.',
        neverMetered: {
          messaging: 'Nachrichten zwischen Vertriebsmitarbeiter und Lead',
          portal: 'Das Lead-Portal',
        },
        planDesc: {
          employer_free: 'Eine Markenseite und die Antwort auf eine vom Vertriebsmitarbeiter freigegebene Shortlist.',
        },
        meteringCounted: 'Gezählt: ein Deal im Status ACTIVE mit irgendeiner protokollierten Aktivität im Kalendermonat.',
        meteringNeverCounted: 'Nie gezählt: Vertriebsmitarbeiter und Leads. Sie sind keine Einheit, die wir abrechnen können.',
        employerSubtitle: 'Eine eigene Geldbörse mit einem anderen Käufer. Nichts hiervon verändert, was ein Team zahlt, und nichts, was ein Account zahlt, erreicht die Lead-Seite.',
        faq1Q: 'Zahlen Vertriebsmitarbeiter oder Leads jemals?',
        faq1A: 'Nein — und das ist keine Richtlinie, die wir still ändern könnten, denn sie sind nicht die Abrechnungseinheit. Es gibt keinen Vertriebs- und keinen Lead-Platz zu verkaufen.',
        faq2A: 'Ein Vertriebsmitarbeiter, einem Lead zugeordnet, im Status ACTIVE, mit mindestens einer protokollierten Aktivität in diesem Kalendermonat. Ein pausierter Deal wird nicht gezählt, ein abgeschlossener hört in dem Monat auf zu zählen, in dem er endet.',
        ctaMenteeT: 'Ich möchte einen Vertriebsmitarbeiter',
        ctaMentorT: 'Ich möchte Leads betreuen',
        ctaMentorA: 'Als Vertriebsmitarbeiter bewerben',
      },
      bulkInvite: { roleMentee: 'Lead', roleMentor: 'Vertriebsmitarbeiter', inputPlaceholder: 'ada@example.com\nlinus@example.com,Linus Torvalds,MENTOR' },
      assignMentor: {
        label: 'Vertriebsmitarbeiter zuweisen',
        chooseMentor: 'Vertriebsmitarbeiter wählen…',
        alreadyAssigned: 'Dieser Lead hat bereits einen Vertriebsmitarbeiter.',
        suggestHint: 'Den passendsten Vertriebsmitarbeiter vorschlagen (KI-gestützt, wenn verfügbar)',
        noSuggestion: 'Kein verfügbarer Vertriebsmitarbeiter zum Vorschlagen.',
        confirmAtCapacity: 'Dieser Vertriebsmitarbeiter scheint ausgelastet zu sein. Trotzdem zuweisen?',
        confirmNotAccepting: 'Dieser Vertriebsmitarbeiter nimmt laut eigener Angabe keine neuen Leads an. Trotzdem zuweisen?',
      },
      roleChangeEmail: {
        subjectMentor: 'Dein Konto ist jetzt ein Vertriebskonto',
        subjectMentee: 'Dein Konto ist jetzt ein Lead-Konto',
        headingMentor: 'Du bist jetzt im Vertrieb',
        headingMentee: 'Dein Konto ist jetzt ein Lead-Konto',
        bodyMentor: 'Ein Administrator hat dein Konto in ein Vertriebskonto umgewandelt. Du wurdest auf allen Geräten abgemeldet; bei der nächsten Anmeldung landest du in deinem Vertriebsbereich. Deine bestehenden Deals und dein Verlauf bleiben unberührt.',
        bodyMentee: 'Ein Administrator hat dein Konto in ein Lead-Konto umgewandelt. Du wurdest auf allen Geräten abgemeldet; bei der nächsten Anmeldung landest du auf deiner Kontoseite. Deine bestehenden Deals und dein Verlauf bleiben unberührt.',
      },
      evaluationFramework: {
        subtitle: 'Wonach ein Deal bewertet wird. Rührst du nichts an, bleiben die eingebauten Kriterien in Kraft; definierst du eigene, ersetzen sie diese überall, wo Bewertungen geschrieben und gelesen werden.',
        onMentee: 'Wonach ein Vertriebsmitarbeiter einen Lead bewertet',
        onMentor: 'Wonach ein Lead einen Vertriebsmitarbeiter bewertet',
      },
      slaQueue: {
        colOwner: 'Vertrieb',
        levelMentor: 'Vertrieb informiert',
        complianceDefinition: 'Von den Phasenwechseln im Zeitraum aus einer Phase mit Servicelevel der Anteil, der vor Ablauf dieses Servicelevels stattfand — gemessen ab dem Eintritt des Leads in die Phase, in Kalendertagen, gegen die heute eingestellten Servicelevel. Leads im Wiederansprache-Pool und Phasen mit angehaltener Uhr zählen nicht.',
        colName: 'Lead',
      },
      stageSla: {
        escalateHint: 'Eskalieren nach: Ist eine Phase so viele Tage nach Ablauf ihrer Frist noch überfällig, werden auch die Administratoren der Organisation informiert — einmal. Bleibt das Feld leer, wird wie bisher nur die Vertriebsperson erinnert.',
        scopeMentor: 'Vertrieb',
        allMentors: 'Alle Vertriebsmitarbeitenden',
        overrideHint: 'Du bearbeitest eine Ausnahme. Für diese Datensätze gilt sie vor der Zahl der Organisation — zuerst Vertriebsperson und Kohorte zusammen, dann Vertriebsperson, dann Kohorte, zuletzt die Organisation. Lass eine Phase leer, um zu erben. Eine leere Eskalation wird ebenfalls geerbt; Board-Limits bleiben organisationsweit.',
        sourceMentor: 'diese Vertriebsperson',
        sourceMentorCohort: 'diese Vertriebsperson in dieser Kohorte',
        subtitle: 'Wie lange jemand in einer Phase warten darf, bevor der zuständige Vertriebsmitarbeiter gewarnt wird. Eine leer gelassene Phase hat keine Regel — eine Organisation ohne Regeln arbeitet genau wie bisher weiter.',
        appliesOnMove: 'Die Uhr startet, sobald ein Lead in der Phase ankommt: auf dem Board, auf der Lead-Seite und beim Massen-Weiterschalten gleichermaßen. Ein von Hand eingetragenes Datum sticht die Regel immer.',
      },
      share: { title: 'Mit {product} geteilt' },
      publicProfile: {
        poweredBy: '{product}',
        requestHint: 'Möchtest du mit {name} arbeiten? Melde dich an oder erstelle ein Konto und schicke eine Anfrage.',
        mentor: 'Vertriebsmitarbeiter',
        activeMentees: 'Aktive Leads',
        evaluationTitle: 'Bewertung des Vertriebsmitarbeiters',
        evaluationByMentor: 'Vertriebsmitarbeiter:in',
      },
      imprint: { intro: 'Wer diese {product}-Instanz betreibt und wie man ihn erreicht.' },
      privacy: {
        intro: 'Wir speichern die von Ihnen bereitgestellten Informationen, um Leads, Accounts und Deals zu verwalten. Dieser Hinweis erklärt, was wir verarbeiten, warum, wer es sehen kann, wie lange wir es aufbewahren und welche Rechte Sie haben (DSGVO Art. 13–15).',
        controllerBody: 'Verantwortlicher für die hier verarbeiteten personenbezogenen Daten ist {operator}, Betreiber dieser {product}-Instanz. Anschrift und weitere Kontaktdaten stehen im Impressum.',
        controllerUnset: 'Verantwortlicher ist, wer diese {product}-Instanz betreibt; die Angaben stehen im Impressum dieses Deployments.',
        purposesBody: 'Zum Betrieb der Plattform: Verfolgung von Leads und Accounts durch die Vertriebs-Pipeline, Zuordnung zu Vertriebsmitarbeitern, Protokollierung von Interaktionen, Terminplanung und Kommunikation. Setzt ein Vertriebsmitarbeiter die Adresse dieses CRM in Blindkopie (BCC) auf eine E-Mail an Sie oder leitet er Ihre Antwort dorthin weiter, werden Datum, Betreff und die beteiligten E-Mail-Adressen als Interaktion an Ihrem Account festgehalten; Inhalt und Anhänge werden nicht gespeichert.',
        legalBasisBody: 'Die Verarbeitung stützt sich auf Ihre Einwilligung (Art. 6(1)(a)) und auf das berechtigte Interesse am Betrieb des Vertriebsprozesses (Art. 6(1)(f)). Optionale Verarbeitung erfordert stets eine gesonderte Einwilligung.',
        recipientsBody: 'Je nach Rolle: Datensatz und Interaktionsverlauf eines Leads sind für den zuständigen Vertriebsmitarbeiter und für Administratoren sichtbar. Vertriebsmitarbeiter sehen nur ihre eigenen Leads und Accounts. Wir verkaufen Ihre Daten nicht. Auf der öffentlichen Startseite wird der Live-Chat nur nach Zustimmung zu Marketing-Cookies von tawk.to geladen; dabei erhält tawk.to Ihre IP-Adresse und alles, was Sie in den Chat schreiben. Lehnen Sie ab oder nutzen Sie den Chat nicht, wird nichts an sie übermittelt.',
        use: 'Ihre Daten werden nur zum Betrieb der Plattform verwendet — Pipeline-Tracking und Kommunikation.',
        aiBody: 'Einige Funktionen können Text an einen KI-Anbieter senden. In einer Unterhaltung senden der Überblick und ein Antwortvorschlag die neuesten Nachrichten mit den Namen der Beteiligten, und nur, wenn alle anderen, deren Nachrichten gelesen werden, gesondert eingewilligt haben; die Einwilligung ist unter Konto → Datenschutz jederzeit widerrufbar, und die erzeugten Texte werden dann gelöscht. Schriftliche Umfrageantworten werden ohne Angabe zusammengefasst, wer sie geschrieben hat. Die anderen Funktionen senden nur Summen aus dem Dashboard oder einen Text, den jemand aus dem Team dafür eingetippt oder eingefügt hat. E-Mail-Adressen und Telefonnummern in Unterhaltungen und Umfrageantworten werden vorher maskiert. Die gesendete Anfrage wird nie gespeichert; einige erzeugte Texte werden aufbewahrt, welche, steht auf der KI-Seite. Ein Admin kann KI für die ganze Organisation abschalten. Was jede Funktion sendet, was sie bewusst zurückhält und wer der Anbieter ist, steht vollständig auf der KI-Seite.',
      },
      terms: {
        intro: 'Mit der Nutzung von {product} stimmen Sie diesen Bedingungen zu.',
        use: 'Nutzen Sie die Plattform nur für rechtmäßiges Kunden- und Vertriebsmanagement.',
      },
      trust: {
        operatorUnset: 'Diese Instanz hat noch keinen Betreiber veröffentlicht. {product} ist Open Source, und jedes Deployment nennt seinen eigenen Betreiber im eigenen Impressum.',
        posture: {
          dataD: 'Ihre Daten werden nicht verkauft. Im Code gibt es keinen Zahlungsdienstleister, kein Werbenetzwerk und keinen Datenhändler.',
          crmD: 'Analytics und Live-Chat werden ausschließlich aus der öffentlichen Hülle geladen, nie aus der Anwendung selbst. Ein Seitenaufruf im eingeloggten Bereich würde den Namen eines Leads an einen Anbieter tragen — deshalb kann er dort nicht entstehen.',
        },
        residencySelfHost: '{product} steht unter AGPL-3.0-or-later. Sie dürfen eine eigene Instanz betreiben, auf Ihrer eigenen Infrastruktur, in Ihrer eigenen Rechtsordnung, ohne jemanden zu fragen und ohne jemanden zu bezahlen. Das ist die stärkste Standortgarantie, die dieses Projekt geben kann, weil sie uns vollständig aus der Frage nimmt. Eine Dual-Lizenz ist beim Rechteinhaber Mehmet Erşahin erhältlich — eine natürliche Person, kein Unternehmen.',
        freeNote: 'Nichts auf dieser Seite ist ein kostenpflichtiges Add-on.',
      },
      accessibility: {
        intro: 'Wir entwickeln {product} so, dass Vertriebsmitarbeiter, Vertriebsleitung oder Administration es mit Tastatur, Screenreader, Bildschirmlupe oder einem Handy auf Armlänge bedienen können. Diese Erklärung sagt, an welchem Standard wir uns messen, wie wir das prüfen, was noch nicht funktioniert und an wen Sie sich wenden, wenn Sie auf eine Barriere stoßen.',
        scopeBody: 'Für die aus dieser Installation ausgelieferte {product}-Webanwendung: die öffentlichen Seiten, den Anmeldeweg und die dahinterliegenden Bereiche für Vertrieb und Verwaltung. Nicht abgedeckt sind hochgeladene Dateien, E-Mails in der Darstellung fremder Mail-Programme sowie die weiter unten genannten Dienste Dritter.',
        evidence: {
          dragAlternative: 'Eine Phase lässt sich ohne Drag-and-drop ändern: Jede Karte im Pipeline-Board führt zum Deal, und das Phasen-Auswahlfeld dort funktioniert allein mit der Tastatur.',
        },
        limitations: {
          thinFixture: 'Der automatische Scan läuft gegen die gemeinsame Codebasis in ihrer Standard-Produktkonfiguration. Ansichten und Texte, die nur {product} zeigt, stehen daher noch nicht unter der automatischen Prüfung.',
        },
      },
      ai: {
        intro: 'Diese Seite benennt jede Funktion, die Text an ein Sprachmodell eines Drittanbieters sendet, sagt genau, was unseren Server verlässt und was bewusst nicht — und wenn wir etwas noch nicht getan haben, das eine Prüferin gern gesehen hätte, steht auch das hier.',
        tasks: [
          {
            name: 'Überblick über eine Unterhaltung und Antwortvorschlag',
            audience: 'Für die Beteiligten der Unterhaltung. Eine Antwort ist ein Entwurf: Nur du kannst sie abschicken.',
            sent: 'Die neuesten Nachrichten mit Datum und den Namen der Beteiligten.',
            withheld: 'Anhänge. E-Mail-Adressen, Telefonnummern und Links im Text werden maskiert.',
            consent: 'Die Einwilligung aller anderen, deren Nachrichten gelesen werden. Fehlt eine, passiert nichts.',
          },
          {
            name: 'Themen in schriftlichen Umfrageantworten',
            audience: 'Für Admins, bei den Ergebnissen einer Umfrage.',
            sent: 'Die Antworten auf eine offene Frage, mit maskierten E-Mail-Adressen, Telefonnummern und Links.',
            withheld: 'Wer welche Antwort geschrieben hat, und jede Kennung aus unserer Datenbank. Unterhalb der Antwortschwelle der Umfrage wird gar nichts gesendet.',
            consent: 'Keine: Die Antworten gehen ohne Namen hinaus, und ein Admin kann jede ohnehin lesen.',
          },
          {
            name: 'Was sich im Dashboard verändert hat',
            audience: 'Für Administratorinnen, auf der Analyseseite.',
            sent: 'Die Summen, die das Dashboard ohnehin zeigt — Zahlen je Phase, je Monat und für Registrierungen — und die Namen der Phasen.',
            withheld: 'Keine Namen, keine Zeilen zu einzelnen Personen, keine Kennungen. Ein Absatz, der eine Zahl nennt, die nicht in den Zahlen steht, wird verworfen und nie angezeigt.',
            consent: 'Keine, weil nur Summen gesendet werden.',
          },
          {
            name: 'Texte schreiben und übersetzen',
            audience: 'Für das Team: Ankündigungen, Textbausteine und Sammel-E-Mails.',
            sent: 'Der Text oder die kurze Vorgabe, die jemand eingetippt hat, bei einer Sammel-E-Mail auch der Name der schreibenden Person und die Zahl der Empfänger.',
            withheld: 'Namen und Adressen der Empfänger. Die Anrede wird auf unserem Server eingesetzt.',
            consent: 'Keine: Es ist der eigene Text der schreibenden Person, und ohne einen Menschen wird nichts verschickt oder veröffentlicht.',
          },
          {
            name: 'Unternehmensprofil ausfüllen',
            audience: 'Für Admins, beim Anlegen oder Bearbeiten eines Unternehmens.',
            sent: 'Der Text über das Unternehmen, den ein Admin einfügt.',
            withheld: 'Ansprechpersonen und alles andere im Datensatz. Keine Website wird gelesen.',
            consent: 'Keine, weil es im Text um ein Unternehmen geht.',
          },
        ],
        consentBody: 'Das Lesen einer Unterhaltung hängt an einer Einwilligung, die jede Person unter Konto → Datenschutz für sich selbst gibt. Sie lässt sich jederzeit widerrufen; der nächste Versuch hört dann einfach auf, und was damit erzeugt wurde, wird gelöscht. Die anderen Funktionen lesen nur Summen, Antworten ohne Namen oder einen Text, den jemand dafür eingetippt hat. Kein Kernablauf braucht KI, und mit abgeschalteter KI funktioniert alles weiter, was du schon hattest.',
        humanBody: 'Kein Modell setzt eine Pipeline-Phase, nimmt jemanden an oder lehnt jemanden ab, macht ein Angebot oder ändert ein Konto. Jeder Text ist ein Entwurf oder eine Zusammenfassung, die zuerst ein Mensch liest: Niemand bekommt eine Antwort, eine E-Mail oder eine Ankündigung, bevor jemand sie abschickt.',
        retentionBody: 'Die Anfrage an den Anbieter wird nie gespeichert. Die Zusammenfassung einer Unterhaltung, ein Antwortvorschlag, Umfragethemen und der Absatz im Dashboard werden aufbewahrt, damit sie nicht zweimal erzeugt werden, solange sich nichts geändert hat. Sie werden nach der Aufbewahrungsfrist deiner Organisation gelöscht, Texte zu einer Unterhaltung auch zusammen mit dem Konto, für das sie geschrieben wurden. Entwürfe, Übersetzungen und Unternehmensangaben bleiben nur, wenn jemand sie speichert. Für jeden Aufruf halten wir außerdem eine Zählzeile fest (welche Funktion, wann, welches Konto), ohne Anfrage und ohne Ergebnis, damit das monatliche Limit gezählt werden kann.',
        notYet: [
          'Für diese Anwendung haben wir keine SOC-2- oder ISO-27001-Zertifizierung.',
          'Mit dem KI-Anbieter haben wir keinen gesonderten Auftragsverarbeitungsvertrag und keine Zero-Retention-Vereinbarung geschlossen; wir nutzen seine veröffentlichten kommerziellen Bedingungen.',
          'Wir können keine Verarbeitungsregion zusichern — Anfragen werden dort verarbeitet, wo der Anbieter sie bedient.',
          'Wir haben keine Evaluationen veröffentlicht, die messen, wie treffsicher oder wie verzerrt diese Funktionen sind.',
        ],
      },
      programTemplates: {
        items: {
          canonical_pipeline: {
            name: 'Kanonische Vermittlungs-Pipeline',
          },
          graduate_internship: {
            name: 'Absolventenprogramm',
            desc: 'Bewerbung, Erstgespräch, Zuordnung zu einem Team, das Programm selbst mit Zwischenbewertung und am Ende die Einstellungsentscheidung. Acht Phasen, Fristen und zwei Pflichtdokumente.',
          },
        },
      },
      certificate: {
        title: 'Abschlussdokument',
        signatureTitlePlaceholder: 'z. B. Vertriebsmitarbeiter',
        success: 'Zertifikat erstellt und in den Dokumenten des Leads gespeichert.',
      },
      matchFeedback: {
        reportSubtitle: 'Vorschläge für Vertriebsmitarbeiter der letzten {n} Monate.',
        reportEmpty: 'Noch keine Vorschläge für Vertriebsmitarbeiter erfasst.',
      },
      duplicates: {
        company: {
          counts: { mentorships: 'Leads' },
          mergeHint: 'Alles, was am entfallenden Account hängt (Leads, Kontakte, Notizen, Anfragen, Angebote, Zugänge), geht auf den bleibenden über, danach wird er gelöscht. Haben beide einen laufenden Lead, bleiben beide. Das lässt sich nicht rückgängig machen.',
        },
        noRelations: 'Noch kein Deal',
        mergeErrors: {
          linked_by_mentorship: 'Diese beiden Datensätze sind über einen Deal verbunden, sind also nicht dieselbe Person. Kläre das zuerst.',
          active_mentor_conflict: 'Beide Datensätze haben einen aktiven Vertriebsmitarbeiter ({a} und {b}). Schließe zuerst einen der beiden Deals, dann führe zusammen — wir entscheiden nicht für dich, welcher Vertriebsmitarbeiter der richtige ist.',
          not_mentee: 'Nur Lead-Datensätze können zusammengeführt werden.',
          placement_conflict: 'Beide Datensätze haben einen offenen Deal mit demselben Vertriebsmitarbeiter und je eine Vermittlung. Schließe zuerst einen der beiden, dann führe zusammen.',
        },
        title: 'Doppelte Leads',
        subtitle: 'Mögliche Duplikate, gefunden über Name, E-Mail und Telefon',
        empty: 'Keine möglichen Duplikate gefunden: Die Lead-Liste sieht sauber aus.',
        possibleDuplicatesHint: 'Diese vorhandenen Leads sehen nach derselben Person aus. Bitte prüfen, bevor ein neuer Datensatz angelegt wird.',
      },
      adminAvailability: {
        inZoneMentor: 'Die Zeiten gelten in {zone}, der Profil-Zeitzone dieser Person.',
        zoneUnsetMentor: 'Diese Person hat noch keine Zeitzone gesetzt, daher gelten diese Zeiten als {zone}. Bitte sie, ihre eigene zu setzen, damit Leads die richtige Zeit sehen.',
      },
      availability: {
        subtitle: 'Deine wiederkehrenden wöchentlichen Zeitfenster für Lead-Meetings',
        zoneUnset: 'Du hast noch keine Zeitzone gesetzt, daher gelten diese Zeiten als {zone}. Setze deine eigene, damit Leads die richtige Zeit sehen.',
      },
      deleteImpact: {
        labels: { needs: 'offene Bedarfe', interests: 'Lead-Interessen', mentorships: 'Deals', relations: 'Deals', mentorshipRequests: 'Anfragen', candidateOutreach: 'Nachrichten an Leads' },
      },
      projects: {
        subtitle: 'Projekte — von Accounts unterstützt oder im Team',
        ownerMentor: 'Ein Vertriebsmitarbeiter',
        ownerMentee: 'Ein Lead',
        members: 'Mitglieder',
        showcaseSubtitle: 'Team- und Account-Projekte.',
        noPublicHint: 'Möchtest du bei einem Projekt mitmachen? Frage deinen Vertriebsmitarbeiter nach Projekten, denen du beitreten kannst.',
        manageOwners: 'Owner & Vertriebsmitarbeiter verwalten',
        roleMentorMember: 'Vertriebsmitarbeiter',
        roleMentee: 'Lead',
        addMenteeMember: 'Lead hinzufügen (mit Rolle)',
        noMenteesToAdd: 'Keine Leads zum Hinzufügen verfügbar.',
      },
      weeklyReports: {
        mentorComment: 'Kommentar des Vertriebsmitarbeiters',
        commentPlaceholder: 'Feedback für den Lead hinzufügen...',
        printDiary: 'Aktivitätstagebuch drucken',
      },
      meetings: {
        topics: [
          'Wöchentliches Check-in',
          'Fortschrittsüberprüfung',
          'Technische Demo',
          'Bedarfsanalyse',
          'Angebotsbesprechung',
          'Feedback-Gespräch',
        ],
        scheduledCount: 'Einladung an {n} Lead(s) gesendet.',
        reminderLead: {
          default: 'Standard der Organisation',
        },
      },
      messageTemplateAdmin: {
        emailHint: 'Vertriebler wählen sie neben der E-Mail-Adresse eines Leads aus; ihr eigenes Mailprogramm öffnet sich mit Betreff und Text. Platzhalter: {name} (Kontakt), {company} (Firma), {sender} (Vertriebler).',
        subtitle: 'Die Antworten, die deine Vertriebsmitarbeiter immer wieder schreiben. Einmal verfassen, in den Sprachen, die du brauchst — eingefügt wird sie in der eigenen. Auch bei Support-Antworten stehen sie zur Auswahl.',
      },
      orphanApplicants: {
        subtitle: 'Konten, die der öffentliche Bewerbungslink angelegt hat, deren Vertriebsmitarbeiter abgelehnt hat und die kein weiteres Lebenszeichen zeigen. Sie können sich nie anmelden und gehören niemandem, deshalb werden sie {grace} Tage nach der Entscheidung automatisch anonymisiert. Was der Lauf erfassen würde, steht zuerst hier.',
      },
      changeMentor: {
        action: 'Vertriebsmitarbeiter wechseln',
        title: 'Vertriebsmitarbeiter wechseln',
        context: 'Lead: {mentee} · aktueller Vertriebsmitarbeiter: {mentor}',
        hint: 'Ein Schritt, ein Eintrag. Wurde zu diesem Deal noch nichts erfasst, wird der Vertriebsmitarbeiter direkt korrigiert. Gibt es eine Historie, wird der Deal als „Vertriebsmitarbeiter gewechselt“ geschlossen — nie als abgeschlossen — und der neue führt dieselbe Pipeline-Phase fort. Notizen, Protokolle und Nachrichten bleiben bei dem Deal, unter dem sie entstanden sind.',
        newMentor: 'Neuer Vertriebsmitarbeiter',
        selectNewMentor: 'Neuen Vertriebsmitarbeiter auswählen…',
        privacy: 'Grund und Notiz werden für das Team festgehalten — die Notiz nur im Admin-Audit-Log. In der App bekommt sie keiner der beiden Vertriebsmitarbeiter zu sehen; dem bisherigen wird nur mitgeteilt, dass der Deal beendet ist.',
        submit: 'Vertriebsmitarbeiter wechseln',
        failed: 'Der Vertriebsmitarbeiter konnte nicht gewechselt werden.',
        sameMentor: 'Diese Person ist bereits der Vertriebsmitarbeiter dieses Leads.',
        inactive: 'Dieser Deal ist nicht mehr aktiv — bitte die Seite neu laden.',
        transferredResult: '{mentee} wurde auf derselben Pipeline-Phase an {mentor} übergeben. Der bisherige Deal ist als „Vertriebsmitarbeiter gewechselt“ geschlossen und behält seine Historie.',
        reasons: {
          mentor_unavailable: 'Der Vertriebsmitarbeiter ist nicht verfügbar',
          changed_goals: 'Der Bedarf des Leads hat sich geändert',
          mentee_request: 'Der Lead hat um einen Wechsel gebeten',
        },
        alreadyMentoredOffer: '{mentor} betreut diese Person bereits. Wechsle den Vertriebsmitarbeiter, statt einen zweiten Deal anzulegen.',
        changeInstead: 'Stattdessen Vertriebsmitarbeiter wechseln',
      },
      mentorships: {
        createdNote: 'Der Deal ist angelegt.',
        doubledTitle: 'Mehr als ein aktiver Vertriebsmitarbeiter',
        doubledHint: 'Ein Lead hat jeweils einen Vertriebsmitarbeiter. Schließe die Deals, die nicht mehr laufen:',
        title: 'Deals',
        subtitle: 'Leads Vertriebsmitarbeitern und Accounts zuweisen',
        assign: 'Deal zuweisen',
        searchPlaceholder: 'Nach Vertriebsmitarbeiter, Lead oder Account suchen...',
        none: 'Noch keine Deals',
        mentor: 'Vertriebsmitarbeiter',
        mentee: 'Lead',
        selectMentor: 'Vertriebsmitarbeiter auswählen',
        selectMentee: 'Lead auswählen',
        mentorMenteeRequired: 'Vertriebsmitarbeiter und Lead sind erforderlich',
        assignFailed: 'Der Deal konnte nicht erstellt werden.',
        planLimitReached: 'Plangrenze erreicht: {usage}/{limit} aktive Deals im {plan}-Plan. Bestehende Leads sind nicht betroffen — für mehr bitte upgraden.',
        invalidMentor: 'Dieser Vertriebsmitarbeiter kann nicht zugewiesen werden.',
      },
      company: {
        mentor: 'Vertriebsmitarbeiter',
        interestHint: 'Lass den Vertriebsmitarbeiter wissen, wie du über diesen Lead denkst. Er wird benachrichtigt.',
        notePlaceholder: 'Optionale Notiz für den Vertriebsmitarbeiter...',
        interestSaved: 'Gespeichert — der Vertriebsmitarbeiter wurde benachrichtigt.',
        verifiedTitle: 'Vom Vertriebsmitarbeiter verifiziert',
        verifiedHint: 'Bewertungen und Projektarbeit, verifiziert durch den Deal.',
        verifiedEvaluations: 'Bewertungen des Vertriebsmitarbeiters',
      },
      programSurvey: {
        npsQuestion: 'Wie wahrscheinlich ist es, dass du uns im Freundes- oder Kollegenkreis weiterempfiehlst?',
        invite: {
          body: 'Hallo {name},\n\nwir würden gern hören, wie die Zusammenarbeit mit uns für dich war — die Umfrage dauert nur 1 Minute und hilft uns, besser zu werden.\n\nDanke',
        },
        thankYou: {
          message: 'Dein Feedback ist uns wichtig — es hilft uns, besser zu werden.',
        },
        mentee: {
          expectations: 'Wie gut hat die Zusammenarbeit mit uns deine Erwartungen vom Anfang erfüllt?',
          communication: 'War die Kommunikation mit deiner Ansprechperson da, wenn du sie gebraucht hast?',
        },
        mentor: {
          support: 'War die Unterstützung durch das Team für deine Lead-Betreuung ausreichend?',
          workloadSustainability: 'War dein Aufwand für die Lead-Betreuung in einem nachhaltigen Tempo?',
        },
      },
      surveyCampaign: {
        reminderBody: 'Hallo {name},\n\ndu hast unsere kurze Umfrage noch nicht beantwortet — sie dauert etwa eine Minute, und jede Antwort hilft uns, besser zu werden.\n\nDanke',
      },
      surveyCampaigns: {
        trigger_MANUAL: 'einmal an alle mit einem aktiven Deal',
      },
      surveyTemplates: {
        programPre: {
          q: {
            goals: 'Was möchtest du aus der Zusammenarbeit mit uns vor allem mitnehmen?',
            goalsMentor: 'Was soll dein Lead aus diesem Prozess vor allem mitnehmen?',
          },
        },
        pulse: {
          q: {
            mood: 'Wie läuft die Zusammenarbeit im Moment?',
          },
        },
      },
      relationTimeline: {
        empty: 'Für diesen Deal wurde noch nichts erfasst.',
        description: 'Phasenwechsel, Interaktionen, Anrufversuche, Meetings und Notizen in einem chronologischen Verlauf.',
        actorRole: {
          MENTOR: 'vom Vertriebsmitarbeiter',
          MENTEE: 'vom Lead',
        },
      },
      erasure: {
        confirmDelete: 'Dies löscht das Konto und seine Deal-Historie endgültig. Kann nicht rückgängig gemacht werden.',
        confirmDeleteMentor: 'Dies löscht das Konto endgültig, zusammen mit den abgeschlossenen Deals, die diese Person betreut hat. Kann nicht rückgängig gemacht werden.',
        hint: 'Persönliche Daten dieses Leads dauerhaft entfernen. Anonymisieren behält den Pipeline-Verlauf für Berichte, entfernt aber alle identifizierenden Details und Dateien; Löschen entfernt den Datensatz vollständig und kann nicht rückgängig gemacht werden.',
      },
      todos: {
        subtitle: 'Alles auf deiner Liste: die Aufgaben zu deinen Leads, was dir jemand aus dem Team gegeben hat und was du dir selbst notiert hast.',
      },
      mentorDirectory: {
        emptyHint: 'Du musst niemanden auswählen: Stelle eine Anfrage, dann weist dir das Team jemanden zu.',
        emptyAction: 'Betreuung anfragen',
        title: 'Vertriebsmitarbeiter',
        subtitle: 'Vertriebsmitarbeiter, die gelistet werden möchten — sieh, wer dich betreuen könnte',
        acceptingOnly: 'Nimmt neue Leads an',
        accepting: 'Nimmt Leads an',
        requestMentor: 'Diesen Vertriebsmitarbeiter anfragen',
        requestedMentorUnavailable: 'Dieser Vertriebsmitarbeiter ist nicht mehr verfügbar — wähle unten eine andere Person.',
        selfMatchFullError: 'Diese Person nimmt gerade keine selbst gewählten Leads an — wähle jemand anderen oder lass das Feld leer, dann weist dich ein Admin zu.',
        requestedMentorPending: 'Du hast bereits eine offene Anfrage, deshalb wurde dieser Vertriebsmitarbeiter nicht hinzugefügt.',
        requestedMentorActiveMentorship: 'Du hast bereits einen Vertriebsmitarbeiter, deshalb wurde diese Anfrage nicht gestartet.',
        empty: 'Noch keine Vertriebsmitarbeiter gelistet. Sie erscheinen hier, sobald sie zustimmen.',
        showing: 'Zeige {from}–{to} von {total} Vertriebsmitarbeitern',
        partialNotice: 'Diese Liste ist möglicherweise unvollständig — es konnten nur die ersten {cap} gelisteten Vertriebsmitarbeiter durchsucht werden. Grenze die Filter ein, um sicherzugehen, dass du alle siehst.',
      },
      sourcePortal: {
        title: 'Meine Leads',
        subtitle: 'Reichen Sie von Ihnen vermittelte Leads ein. Das Team erfährt sofort davon und weist einen Vertriebsmitarbeiter zu.',
        addMentee: 'Lead hinzufügen',
        submit: 'Lead einreichen',
        added: 'Eingereicht. Das Team ist informiert. Sobald jemand zugewiesen ist, sehen Sie es in der Liste unten.',
        myMentees: 'Eingereichte Leads',
        none: 'Noch keine Leads eingereicht',
        assignedTo: 'Vertriebsmitarbeiter:',
        pending: 'Wartet auf einen Vertriebsmitarbeiter',
        ended: 'Nicht mehr in Bearbeitung',
      },
      matchScore: {
        dimensions: {
          capacityHeadroom: 'Kapazität des Vertriebsmitarbeiters',
        },
        violations: {
          capacityHeadroom: 'Der Vertriebsmitarbeiter hat keine freie Kapazität mehr',
          managerExclusion: 'Der Vertriebsmitarbeiter ist die direkte Führungskraft dieses Leads',
        },
      },
      demo: {
        subtitle: 'Wählen Sie eine Rolle und nutzen Sie die App wirklich: Leads durch die Pipeline bewegen, Gespräche erfassen, Termine planen. Nichts hier sind echte Daten einer Person.',
        limitUploads: 'Datei-Uploads (Dokumente, Bilder) sind deaktiviert; eine Liste lässt sich ansehen, aber nicht importieren.',
        realAccountBody: 'Beschreiben Sie kurz Ihr Team. Wir antworten persönlich.',
        roles: {
          mentor: 'Vertriebsmitarbeiter:in',
          mentee: 'Lead',
        },
        roleHints: {
          admin: 'Leitet das Team: Firmen, Leads, Pipeline, Partnerprogramm, Berichte und Einstellungen.',
          mentor: 'Betreut die eigenen Leads: nächste Schritte, Termine, Notizen und Ziele.',
          mentee: 'Die Sicht eines Leads: Ansprechperson, Aufgaben, Termine und Dokumente.',
        },
      },
      testimonials: {
        admin: {
          roles: {
            mentor: 'Vertriebsmitarbeiter',
            mentee: 'Lead',
          },
        },
      },
      tags: {
        vsCohort: 'Ein Tag ist ein freies Label, und ein Lead kann viele tragen. Die Quelle sagt, woher der Lead kam; beides ist voneinander unabhängig.',
        notYourMentee: 'Du kannst nur deine eigenen Leads taggen.',
      },
      releaseNotes: {
        feedDescription: 'Neue Funktionen und Verbesserungen in {product}.',
      },
      newsletter: {
        emailMentorTitle: 'Für Vertriebsmitarbeiter',
        audienceMentee: 'Leads',
        audienceMentor: 'Vertriebsmitarbeiter',
        audienceBoth: 'Leads und Vertriebsmitarbeiter',
        audienceHint: 'Vertriebsmitarbeiter sehen zusätzlich den Block "Für Vertriebsmitarbeiter"; Leads nie.',
        mentorNote: 'Für Vertriebsmitarbeiter',
        mentorNotePlaceholder: 'Was ein Vertriebsmitarbeiter mit diesem Inhalt tun sollte.',
        mentorNoteHint: 'Wird nur Vertriebsmitarbeitern gezeigt, und nur bei Vertriebs- oder gemeinsamen Ausgaben.',
        previewAsMentee: 'Lead',
        previewAsMentor: 'Vertriebsmitarbeiter',
        archiveMentorNote: 'Für Vertriebsmitarbeiter',
      },
      modeSwitch: {
        mentor: 'Vertriebsmitarbeiter',
        mentee: 'Lead',
        mentorHint: 'Vertriebs-Ansicht: nur die Leads, die du selbst betreust.',
        menteeHint: 'Lead-Ansicht: dein eigener Deal — der, in dem du der Lead bist.',
      },
      menteeActivation: {
        placeholderNote: 'Dieser Lead wurde ohne E-Mail-Adresse angelegt, hat deshalb eine Platzhalteradresse und kann sich nicht anmelden. Trage die echte Adresse ein, um das Konto zu aktivieren — der Datensatz, das Interaktionsprotokoll und die Phasenhistorie bleiben erhalten.',
        noPasswordNote: 'Dieser Lead hat noch kein Passwort gesetzt. Korrigiere die Adresse, falls sie falsch ist, und sende den Aktivierungslink erneut.',
        mailFailedHint: 'Die E-Mail konnte nicht gesendet werden. Teile diesen Link direkt mit dem Lead:',
      },
      onboarding: {
        mentee: {
          subtitle: 'Hilf uns, dich mit der passenden Ansprechperson und den richtigen Angeboten zusammenzubringen',
        },
        mentor: {
          title: 'Richte dein Vertriebsprofil ein',
          subtitle: 'Ein paar kurze Schritte, damit Leads wissen, wer du bist und wann du verfügbar bist',
        },
      },
      stageClock: {
        mentee: {
          expectedBy: 'Deine Ansprechperson plant den nächsten Schritt bis zum {date}.',
          reassure: 'Wartezeiten unterscheiden sich von Phase zu Phase — wenn du ein Update möchtest, frag einfach deine Ansprechperson.',
        },
      },
      evaluation: {
        titleMentor: 'Bewerte deinen Vertriebsmitarbeiter',
        onMentor: 'Über Vertriebsmitarbeiter',
      },
      profileForm: {
        mentorCapacity: 'Lead-Kapazität',
        mentorCapacityHint: 'Wie viele Leads du gleichzeitig betreuen kannst',
      },
      aiSummary: {
        consentRequired: 'Der Lead hat KI-Zusammenfassungen nicht erlaubt. Aktivierbar unter Konto → Datenschutz & Einwilligung.',
      },
      tagAdmin: {
        noneHint: 'Tags entstehen dort, wo sie gebraucht werden: an einem Lead oder einem Unternehmen oder als Massenaktion aus deren Listen.',
      },
      retentionAdmin: {
        subtitle: 'Leads, deren Einwilligung älter als {months} Monate ist. „Überfällige“ (ohne Erneuerung {grace} Tage nach dem Limit) sollten zur Löschung geprüft werden. Gelöscht wird stets manuell.',
        none: 'Keine Leads zur Aufbewahrungsprüfung.',
        colName: 'Lead',
      },
      consentRenew: {
        body: 'Bestätigen Sie, dass wir Ihre Daten (Profil und Aktivitätsverlauf) weiter speichern dürfen. Damit erneuern Sie Ihre Einwilligung.',
        title: 'Ihre Daten behalten',
        success: 'Danke, Ihre Einwilligung wurde erneuert.',
        error: 'Dieser Link ist ungültig oder abgelaufen. Bitte fordern Sie einen neuen an oder wenden Sie sich an einen Administrator.',
      },
      closure: {
        planPlaceholder: 'Z. B. nächstes Quartal wieder anrufen, neue Preisliste schicken, Budget ab Januar',
      },
      relationSchedule: {
        useDefault: 'Standard der Organisation',
      },
      stageGate: {
        capability: 'Nur jemand mit der passenden Berechtigung darf einen Lead in diese Phase verschieben. Bitte einen Admin darum.',
      },
      profileDigest: {
        results: {
          quota_exceeded: 'Deine Organisation hat das KI-Budget dieses Monats aufgebraucht. Versuche es später erneut.',
        },
      },
    },
  },
};

// Is there anything to merge for this vertical+locale? Lets the caller skip the
// merge (and return the base object unchanged) for the common empty case.
function hasOverlay(vertical: VerticalKey, locale: Locale): boolean {
  return Object.keys(OVERLAYS[vertical]?.[locale] ?? {}).length > 0;
}

// Deep-merge an overlay onto a base dictionary, returning a NEW object; the base
// is never mutated (it is shared module state for the process). Only plain
// objects recurse; every leaf (string, array, number) is replaced wholesale.
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge<T>(base: T, overlay: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(overlay)) return (overlay as unknown as T) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(overlay)) {
    if (v === undefined) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v as DeepPartial<unknown>) : v;
  }
  return out as T;
}

/** Values the overlay's own placeholders are filled with while it is merged. */
export interface OverlayFill {
  /** The product name `{product}` stands for — the caller's resolved brand. */
  product?: string;
}

/** The placeholder an overlay uses for the product name (filled by applyVerticalOverlay). */
export const PRODUCT_PLACEHOLDER = '{product}';

// Fill `{product}` in every string of an overlay subtree (arrays included — an
// overlay replaces an array whole). split/join rather than replace(): a brand
// name is data, and a `$&` in it must print as written.
function fillOverlay<T>(node: T, product: string): T {
  if (typeof node === 'string') return node.split(PRODUCT_PLACEHOLDER).join(product) as unknown as T;
  if (Array.isArray(node)) return node.map((n) => fillOverlay(n, product)) as unknown as T;
  if (isPlainObject(node)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = fillOverlay(v, product);
    return out as T;
  }
  return node;
}

// Apply a vertical's overlay to an already-resolved base dictionary. Returns the
// base unchanged when the vertical overrides nothing for this locale — so the
// INTERNSHIP path and every not-yet-dressed locale cost nothing and stay
// referentially identical.
//
// `fill.product` fills the overlay's `{product}` — in the OVERLAY's strings
// only: a base string's `{product}` (wrongWorld, the mail subjects, …) is left
// for the code that renders it, exactly as before. Without it the token stays
// as written, which is what a structural check (check-i18n, the unit spec)
// wants; every renderer passes it.
export function applyVerticalOverlay<T extends object>(
  base: T,
  locale: Locale,
  vertical: VerticalKey | null | undefined,
  fill?: OverlayFill,
): T {
  const v = vertical ?? DEFAULT_VERTICAL;
  if (v === DEFAULT_VERTICAL || !hasOverlay(v, locale)) return base;
  const overlay = fill?.product !== undefined ? filledOverlay(v, locale, fill.product) : OVERLAYS[v][locale];
  return deepMerge(base, overlay as DeepPartial<T>);
}

// A filled overlay is the same for every request of one vertical, locale and
// product name, so it is built once. Bounded: product names are per
// organization, and an evicted entry is merely rebuilt.
const FILLED_MAX = 64;
const filled = new Map<string, LocaleOverlay>();
function filledOverlay(vertical: VerticalKey, locale: Locale, product: string): LocaleOverlay {
  const key = `${vertical}\u0000${locale}\u0000${product}`;
  let hit = filled.get(key);
  if (!hit) {
    if (filled.size >= FILLED_MAX) filled.delete(filled.keys().next().value as string);
    hit = fillOverlay(OVERLAYS[vertical][locale], product);
    filled.set(key, hit);
  }
  return hit;
}

// Exposed for two guards. scripts/check-i18n.ts (node, at the PR gate) flattens
// these to assert every overlay key already exists in the base and that
// INTERNSHIP is empty. The compile-time half is stronger and needs nothing
// here: `LocaleOverlay = DeepPartial<Dictionary>` over `typeof en` makes a
// misspelled overlay key a TS excess-property error, caught by `tsc --noEmit`
// in CI — so a typo is a build failure, and check-i18n is defence-in-depth plus
// the one thing types cannot see (a valid override wrongly placed in the empty
// INTERNSHIP entry).
export function overlayEntries(): { vertical: VerticalKey; locale: Locale; overlay: LocaleOverlay }[] {
  const out: { vertical: VerticalKey; locale: Locale; overlay: LocaleOverlay }[] = [];
  for (const vertical of Object.keys(OVERLAYS) as VerticalKey[]) {
    for (const locale of Object.keys(OVERLAYS[vertical]) as Locale[]) {
      out.push({ vertical, locale, overlay: OVERLAYS[vertical][locale] });
    }
  }
  return out;
}
