const messages = {
  // The in-app help (#4287, /help): the page's own words, the part every role shares and
  // the sales guide. Read on the server only (getServerDictionary), so it is never shipped
  // to the browser. Which guide has which sections: src/lib/helpGuides.ts. Quote a button
  // exactly as the screen names it; examples are made up.
  helpCenter: {
    title: 'Help',
    contents: 'Contents',
    openScreen: 'Open this page',
    backToTop: 'Back to the top',
    guidesLabel: 'Guides',
    search: 'Search the help',
    searchButton: 'Search',
    searchResults: '{n} hits for “{q}”',
    searchNone: 'Nothing in the help for “{q}”. Try another word.',
    searchClear: 'Back to the whole guide',
    faqTitle: 'Common questions',
    faqSearch: 'Search the questions',
    faqNoResults: 'No question matches your search.',
    commonIntro: 'Notifications, your account and how to report a problem.',
    pinned: 'About the page you were on',
    common: {
      notifications: {
        title: 'Notifications',
        body: [
          'The bell at the top shows what is new for you; “View all” opens the whole list.',
          'On the Account page, “Where to reach you” decides for each kind of notification whether it appears in the app, arrives by e-mail or buzzes your phone. During your quiet hours, e-mails and push notifications wait until the window ends; nothing is lost. Security notices always reach you.',
        ],
      },
      account: {
        title: 'Your account',
        body: [
          'Open your name at the bottom of the menu and choose “Account”: name, e-mail address, password, two-step sign-in and the devices you are signed in on.',
          'If you lose a device or see a sign-in you do not recognise, use “Sign out of all devices” there and set a new password.',
        ],
      },
      display: {
        title: 'Language and appearance',
        body: [
          'The same menu under your name switches the language (English, Turkish, German), light and dark mode, the text size and how close together lists are drawn. The change applies to you only.',
        ],
      },
      problem: {
        title: 'Something does not work',
        body: [
          'Use the “Report a problem or give feedback” button in the corner of every page. It attaches a screenshot and technical details of the page; you see everything before you send it.',
          'Under “My feedback” you can follow what became of your reports and read the reply.',
        ],
      },
    },
    guides: {
      sales: {
        tab: 'Sales',
        intro: 'How a lead comes in, how you work it to a won deal, and what your colleagues see of it.',
        sections: {
          day: {
            title: 'Start of the day',
            body: [
              'The dashboard answers one question: what needs you today?',
            ],
            steps: [
              '“Assigned to you” lists leads a colleague or an admin gave you. A lead leaves the card once you open it.',
              '“Today” lists the follow-ups, meetings and to-dos due today, with everything overdue. Each line opens its lead.',
              'The attention list adds what is easy to miss: a stage that has taken too long, a trial about to run out, a closing date that has passed, a customer who gave notice.',
            ],
          },
          'new-lead': {
            title: 'Getting a new lead',
            body: [
              'Leads reach you in three ways: you add one, you take one nobody has, or someone hands one to you.',
            ],
            steps: [
              'Add one: press “New lead” on the dashboard or the board. An e-mail address or a phone number is enough. You are its owner.',
              'Take one: “Unassigned leads” on the dashboard lists leads that came in by themselves. “Take it” puts the lead on your board in the first stage.',
              'Handed over: it appears under “Assigned to you”, with the next step your colleague wrote.',
            ],
          },
          board: {
            title: 'The board',
            body: [
              'Every column is a stage, every card a lead. Drag a card to move it, or open the lead and choose the stage at the top. Moved the wrong one? Press “Undo” in the message that appears.',
              '“What do the badges mean?” above the board explains the small signs on a card: days in this stage, the follow-up date and the end of the trial. Red means overdue.',
              '“Mine” shows your leads, “Team” your colleagues’ (to read only, if your organisation allows it), and “Handed on by me” the ones you gave away.',
            ],
          },
          'lead-list': {
            title: 'Leads as a list',
            body: [
              'The same leads as a table, better for searching and tidying up. Three views are worth opening once a week: “Follow-up overdue”, “No next step” and “No contact for 14 days”. A lead without a next step is the one that gets forgotten.',
              'The search also finds an e-mail address or a phone number, for example when somebody calls. Tick several leads to give them all a follow-up day (“Set follow-up”) or to hand them to a colleague together (“Hand over”).',
              'Open a lead from the list and go through the rest with “Previous” and “Next”. “Back to the list” brings you back to the same filters.',
            ],
          },
          'follow-up': {
            title: 'The follow-up: what comes next',
            body: [
              'Every open lead should have one follow-up: what you will do, and when. You set it on the lead page. On the day you get one reminder.',
            ],
            steps: [
              'Press “Add follow-up”, pick a day and write the next step.',
              'When you have done it, press “Complete follow-up”. The interaction form opens with your note; saving it closes the follow-up and offers to plan the next one.',
              '“Let a colleague know” sends someone your note together with the follow-up date.',
            ],
          },
          interactions: {
            title: 'Interactions: what already happened',
            body: [
              'Log every call, e-mail and meeting on the lead page (or press N there). The first contact you log moves a new lead on from the first stage; the message offers “Undo”.',
              'For a call you can note the direction and the minutes. Nobody picked up? Tick “Not reached — an attempt”: it stays in the history but does not count as contact.',
              'Typed something wrong? Open the entry on the lead page and choose “Edit” or “Delete”. A deleted interaction cannot be brought back.',
              'Calls and visits with the company itself, not about one lead, belong in the notes on its account page.',
            ],
          },
          'hand-over': {
            title: 'Handing a lead to a colleague',
            steps: [
              'On the board, drag the card onto your colleague in the strip above it, or press “Hand over” on the lead page.',
              'Say what they should do and write a short note, or keep the current follow-up.',
              'The lead is now theirs. They are notified and see the whole history; you find it again under “Handed on by me”.',
            ],
          },
          calendar: {
            title: 'Calendar and meetings',
            body: [
              'The calendar shows your meetings, follow-ups and trial ends. Plan a meeting with “New meeting” there, or with “Plan meeting” on the lead page. Leave the video link empty and your saved room or a new one is used.',
              'A planned meeting is not contact yet. Log it as an interaction after it took place.',
            ],
          },
          trial: {
            title: 'Trials',
            body: [
              'As long as a lead is in a trial stage, enter the day the trial ends. Without that date nobody is reminded before it runs out.',
              'Extend an expired trial by entering a later date; the lead returns to the running trial.',
            ],
          },
          value: {
            title: 'Estimated value and forecast',
            body: [
              'Enter what the account is worth per month, when you expect the deal to close and how likely it is. The team page builds its forecast from these three. An estimate is fine; an empty field is missing from the forecast.',
            ],
          },
          accounts: {
            title: 'Accounts',
            body: [
              'An account is the company behind your leads: its contact, its leads and your notes about the company. The list shows the accounts behind your own leads.',
              'Search by company name or by the e-mail address of the contact. Each line shows the open value per month and the last contact.',
            ],
          },
          outbox: {
            title: 'Outbox',
            body: [
              'E-mails to your leads and customers wait here until somebody approves them. Read the preview, then send, schedule or discard. A mail nobody decides on expires and is not sent.',
            ],
          },
          team: {
            title: 'Team',
            body: [
              'How many leads the team works on, in which stages, and what was won and lost this week and this month. These are names and numbers only, never the content of a lead.',
            ],
          },
          'sales-report': {
            title: 'Sales report',
            body: [
              'The card “Sales report” on your start page shows what was won and lost in a period, how long winning takes, and why deals were lost. Without access to the team’s leads you see your own figures.',
            ],
            steps: [
              'Pick the period at the top, for example “Last month” or “This quarter”.',
              'Click a won or lost figure, or a reason, to see the records behind it.',
              '“Win rate” counts won against lost deals. Customers who cancelled later are left out of it.',
              '“Download CSV” gives you the whole list, not only the newest records.',
            ],
          },
        },
        faq: {
          items: {
            attempt: {
              q: 'I called but nobody answered. Do I log it?',
              a: 'Yes. Choose “Call” and tick “Not reached — an attempt”. The lead shows how often it was tried, and “last contact” stays honest.',
            },
            'already-exists': {
              q: '“New lead” says the account already exists. What now?',
              a: 'A colleague already has it, and nothing was created. The message names the owner where it can. Write to them, or ask an admin if the lead should be yours.',
            },
            'colleague-lead': {
              q: 'Why can I not edit a lead?',
              a: 'It belongs to a colleague; the banner at the top names them. You can message them from there. Only the owner, the dispatcher or an admin changes a lead.',
            },
            'lost-too-early': {
              q: 'The customer has gone quiet. Do I mark the lead as lost?',
              a: 'Not while the trial is running or an answer is still open. Set a follow-up instead. Mark it lost once the customer has said no or you have stopped trying.',
            },
            'came-back': {
              q: 'A lost customer is back. Do I create a new lead?',
              a: 'No. Open the old lead and use “Customer came back”: choose a new trial or a signed contract. The history stays with the account and the return counts as a new win.',
            },
            'who-sees-notes': {
              q: 'Who reads my follow-up note?',
              a: 'You and the admins; your colleagues only if your organisation lets the team read whole leads. The customer never sees it.',
            },
            'wrong-stage': {
              q: 'I moved a lead to the wrong stage a while ago. How do I fix it?',
              a: 'Move it back on the board or on the lead page. Both moves stay in the history.',
            },
          },
        },
      },
      salesAdmin: {
        tab: 'Administrator',
        intro: 'Running sales: where leads come from, who looks after them and what needs a decision from you.',
        sections: {
          day: {
            title: 'Your day',
            body: [
              'The dashboard shows demo requests that are still waiting for an answer, leads nobody looks after and how many leads are in each stage. The menu on the left groups related pages in one row; you switch between them with the tabs at the top of the page.',
            ],
          },
          requests: {
            title: 'Demo requests',
            body: [
              'Everyone who fills in a form on the public pages appears under “Demo requests”.',
            ],
            steps: [
              'If a default lead owner is set, the request goes on that rep’s board by itself. Otherwise it stays “Unowned” until you choose “Add to pipeline”.',
              'You set the owner under “Settings”, tab “Sales team”, “Default lead owner”.',
              '“Mark as contacted” and “Close” keep the list short, so that new requests stand out.',
            ],
          },
          assign: {
            title: 'Assigning leads',
            body: [
              '“Leads” with the filter “Unassigned” lists what nobody looks after. Select one or more and choose “Assign rep”. The rep is notified and sees the whole history.',
            ],
          },
          board: {
            title: 'Board',
            body: [
              'All leads of all reps by stage. Drag a card to move it, and use “Undo” in the message if it was the wrong one. The “Owner” filter shows one rep’s leads.',
            ],
          },
          team: {
            title: 'Your sales team',
            body: [
              'Invite reps under “Users”, tab “Send Invitation”. In the menu of a user row you find what is special about sales:',
            ],
            steps: [
              '“Make lead dispatcher”: this person sees all sales records and may hand any lead to any rep, without being an administrator.',
              '“Close lead hand-offs”: colleagues can no longer hand leads to this person, for example during a holiday. Their own leads stay with them.',
              'Whether reps may read each other’s leads is decided under “Settings”, tab “Sales team”.',
            ],
          },
          accounts: {
            title: 'Companies',
            body: [
              '“Companies” is the list of all firms with their contacts and leads. “New lead / company” enters a lead from a call or a trade fair. A firm that already exists is not created twice.',
              'To change who looks after several companies at once, tick them, choose the owner and click “Set owner”. The filter “Nobody” shows companies without an owner.',
            ],
          },
          outbox: {
            title: 'Approving e-mails',
            body: [
              'E-mails to leads and customers wait in the “Outbox” until somebody sends, schedules or discards them. In the settings you can also stop them altogether. E-mails to your own team always go out.',
            ],
          },
          deadlines: {
            title: 'Overdue stages',
            body: [
              '“SLA queue” lists leads that have been in a stage longer than allowed. “Acknowledge” stops the escalation; the entry disappears when the stage moves. You set the limits under “Settings”, tab “Pipeline & deadlines”.',
            ],
          },
          automation: {
            title: 'Automation',
            body: [
              '“Stage automation” runs fixed steps when a lead enters or leaves a stage, for example a notification, a template e-mail or a tag. A rule can only be switched on after a “Dry run”, which shows what it would have done and sends nothing.',
            ],
          },
          affiliates: {
            title: 'Affiliates',
            body: [
              'Partners, their customers, commissions and payouts are in their own area under “Affiliates”. Its “Help” tab explains the monthly steps.',
            ],
          },
          reports: {
            title: 'Reports',
            body: [
              '“Analytics” gives the overview, “Reports” single figures you can break down further. With “Scheduled reports” somebody receives a report by e-mail every week, month or quarter, as a table, CSV or Excel file.',
            ],
          },
          access: {
            title: 'Accounts and rights',
            body: [
              'On the “Users” page:',
            ],
            steps: [
              '“Deactivate” closes access and keeps the records. That is the right choice when somebody leaves.',
              '“Reset two-factor” helps when somebody has lost their phone and their recovery codes. Check first that it is really that person.',
              'Under “Admin tiers” you decide how far a colleague’s rights reach. An observer reads everything and changes nothing.',
            ],
          },
          'clean-up': {
            title: 'Duplicates and old data',
            body: [
              '“Duplicates” lists people and companies that are probably on record twice. “Compare & merge” shows both records side by side; you choose which one stays. “Pick two records” does the same for two that are not on the list. Merging is permanent and asks for your password. If the two are different, click “Not a duplicate” and the pair leaves the list. “Data retention” lists prospects you have not been in contact with for a long time; nothing is deleted automatically, you decide.',
            ],
          },
        },
        faq: {
          items: {
            'rep-leaves': {
              q: 'A rep is leaving. What do I do?',
              a: 'First give their leads to colleagues with “Assign rep”, then deactivate the account. The history stays with each lead.',
            },
            'mail-not-sent': {
              q: 'Why did a customer not get an e-mail?',
              a: 'Look in the “Outbox” first: it may be waiting for approval. Otherwise the “Mail log” says whether it was sent, skipped or failed, and why.',
            },
            'invitation-missing': {
              q: 'An invitation did not arrive. What now?',
              a: 'Copy the link from the invitation and send it yourself. It is valid for 7 days, and you can extend it on the “Invitations” tab.',
            },
            'what-reps-see': {
              q: 'How do I find out what a rep sees?',
              a: 'The sales guide is here too: switch at the top of this page.',
            },
          },
        },
      },
    },
  },
  // The mentor guide of /help (#4287) — read on the server only, for an org with `mentorship`.
  helpMentor: {
    tab: 'Mentor',
    intro: 'How a mentee comes to you, how you keep the pair moving, and what your mentee can see.',
    sections: {
      day: {
        title: 'Start of the day',
        body: [
          'The dashboard opens with what is waiting for you.',
        ],
        steps: [
          '“Needs attention” lists the mentees to look at first: a question without an answer, a meeting request, a stage past its deadline, a follow-up that is due, or no recent contact. Each row opens the mentee.',
          'A mentee who just joined gets a short checklist for the first week. Most steps tick themselves once they happened.',
          'People you wrote to at first contact who never replied are hidden from the list. “Show dormant” on the “My Mentees” page brings them back.',
        ],
      },
      'new-mentee': {
        title: 'Getting a new mentee',
        body: [
          'There are four ways, and the programme team can also assign somebody to you.',
        ],
        steps: [
          'Application link: copy it on the “Applications” page and share it. Applications wait there until you accept or decline; the applicant hears about both.',
          'Invitation: “Invite a mentee” sends an e-mail or creates a link you pass on yourself. Whoever registers through it becomes your mentee. It works once and for 7 days. Whoever was invited by e-mail and has not registered gets one reminder about two days before.',
          'Offer: “Offer mentorship” lists people who are open to an offer. They have 14 days to answer. You can have 3 offers waiting and send 5 in 7 days.',
          'By hand: “Add Mentee” on the “My Mentees” page, for somebody you already work with. They get a link to set their password.',
        ],
      },
      capacity: {
        title: 'How many mentees you take',
        body: [
          'Set “Mentee capacity” in “My Profile”. To take a break without changing the number, switch off “I can take a new mentee” on the account page. Neither affects the mentees you already have.',
        ],
      },
      'mentee-page': {
        title: 'The page of a mentee',
        body: [
          'Everything about one pair is on one page. The links under the name jump to the parts of it: log, goals, agenda, documents, questions and more.',
          'At the top you set the stage and, if you want, a deadline for it. Your mentee is told when the stage changes and sees it under “My journey”. The stage history keeps every move.',
        ],
      },
      log: {
        title: 'Writing down a conversation',
        body: [
          'Open the mentee and choose “Add Log”: date, type and what you talked about. In the same form you can set the next follow-up.',
          'Your mentee can read these entries. What only you should see goes into “Private notes”.',
          'Messages between the two of you count as contact too, so you do not have to log every chat.',
        ],
      },
      'follow-up': {
        title: 'Follow-up: what comes next',
        body: [
          'A follow-up is your own reminder for one mentee: a date and the next step. When the date has passed, the mentee appears under “Needs attention”. “Complete follow-up” closes it.',
        ],
      },
      meetings: {
        title: 'Meetings',
        steps: [
          'Enter your weekly hours under “Availability”. Your mentees choose from them when they ask for a meeting. Booking rules set the notice you need and the most meetings per week.',
          'Plan a meeting yourself on the “Meetings” page. Leave the link empty and a video room is created.',
          'For a regular slot, use “Make this recurring” on the page of the mentee. You both get a reminder the day before and an hour before.',
          'Enter a holiday under “Away”. None of your hours are offered on those days.',
          'Somebody from outside should join? “Invite an outside guest” under the planned meeting sends them the invitation. “Withdraw” makes their link stop working.',
          'To see your meetings in Google or Outlook as well, open “Account” and connect your calendar under “Connected calendars”. Meetings that are already planned are added too.',
        ],
      },
      agenda: {
        title: 'Agenda and minutes',
        body: [
          '“Session agenda” is the list for the next conversation. Start from a guide or from an empty list; both of you can add lines, and what stays open can be carried over.',
          '“Session minutes” hold what you agreed. You both read and edit the same text. A line that starts with “- [ ]” is an action item, and you can turn it into a to-do for one of you.',
        ],
      },
      goals: {
        title: 'Goals and to-dos',
        body: [
          'A goal is where your mentee wants to get to; it can have steps, a target date and success criteria. A to-do is one task with a due date.',
          '“Who can see it” decides whether a goal is for the two of you, for the programme as well, or only for you.',
        ],
      },
      reports: {
        title: 'Weekly reports',
        body: [
          'Open the mentee and choose the “Weekly reports” tab. Read the report, then “Approve” it or “Request changes”. When you ask for changes, write a comment: it tells your mentee what to change.',
        ],
      },
      evaluation: {
        title: 'Evaluations and feedback',
        body: [
          'Under “Evaluation” you rate your mentee, in between or at the end. Your mentee can read it. You can correct it for 7 days.',
          'Your mentees rate you as well. You find that on the “Feedback” page.',
          '“How helpful your meetings are” on the same page is an average, updated once a month. It appears once enough different mentees have answered, so nobody can be singled out.',
        ],
      },
      questions: {
        title: 'Questions and messages',
        body: [
          'Questions your mentee asked wait on the page of the mentee until you answer. For everything quick there is “Messages”. To write to several mentees at once, use the “Email” page.',
        ],
      },
      events: {
        title: 'Group sessions',
        body: [
          'For a talk or office hours with several people. You set the time and the number of seats, people register themselves, and a waitlist fills free places. You record who came from 15 minutes before the start.',
        ],
      },
      interviews: {
        title: 'Interview requests',
        body: [
          'A company wants to meet one of your mentees. On the “Interview requests” page you approve or decline; the company sees the reason. After approval you pick one of the proposed times.',
        ],
      },
      ending: {
        title: 'Pausing and ending',
        body: [
          'Under “Pairing state” you pause a pair, for example during exams, or end it. Ending asks for a reason. Everything you wrote stays readable.',
          'Once the internship is completed, “Generate certificate” creates a certificate or a reference letter and stores it in the documents of your mentee.',
        ],
      },
    },
    faq: {
      items: {
        'who-sees-log': {
          q: 'Can my mentee read what I log?',
          a: 'Yes. Interactions, evaluations and session minutes are visible to both of you. “Private notes” are visible to you and the admins only.',
        },
        'never-replied': {
          q: 'A mentee disappeared from my list. Where are they?',
          a: 'If you wrote to somebody at first contact and they never replied, they are hidden after a while. Choose “Show dormant” on the “My Mentees” page. As soon as they write, they come back by themselves.',
        },
        'no-recent-contact': {
          q: 'Why does it say “No recent contact”? We talked yesterday.',
          a: 'The app only counts messages between you and logged interactions. Log yesterday’s call and the note disappears.',
        },
        'cannot-offer': {
          q: 'Why can I not send another offer?',
          a: 'Either 3 offers are still waiting, or you sent 5 in the last 7 days, or your capacity is full. The page tells you which. You can withdraw a waiting offer.',
        },
        'change-mentor': {
          q: 'My mentee needs a different mentor. What do I do?',
          a: 'Tell the programme team. An admin hands the pair over, so nothing is lost. Do not end the pair for this.',
        },
        'link-not-arrived': {
          q: 'My mentee did not get the link to set a password.',
          a: 'Open the mentee. While there is no password yet, you can correct the e-mail address there and send the link again, or copy it and pass it on.',
        },
      },
    },
  },
  // The mentee guide of /help (#4287) — read on the server only, for an org with `mentorship`.
  helpMentee: {
    tab: 'Mentee',
    intro: 'From your profile to your mentor, your goals and your first job: what you do where, and who can see it.',
    sections: {
      start: {
        title: 'Getting started',
        body: [
          'The dashboard shows “Get started” until the first steps are done.',
        ],
        steps: [
          'Fill in “My Profile”: university, skills and the position you are aiming for. The meter on the dashboard tells you what is still missing.',
          'Upload your CV. You need it, together with your university and at least one skill, before you can ask for a mentor.',
          'If a card asks for missing documents, upload them on the same page.',
        ],
      },
      'find-mentor': {
        title: 'Getting a mentor',
        body: [
          'The programme team can assign you one. You can also act yourself.',
        ],
        steps: [
          'Look at “Mentors” in the menu and open a profile. “Request this mentor” starts a request with that person in it.',
          'Or send “Request a mentor” from the dashboard. Say what you are looking for; a preferred mentor is a wish, not a promise. After 14 days without an answer the request expires and you can send a new one.',
          'With “Mentors may offer to mentor me” switched on, mentors can also come to you. You then accept or decline on the dashboard.',
        ],
      },
      journey: {
        title: 'My journey',
        body: [
          'This tab on the dashboard shows the stage you are in, what comes next and what you can do now. Your mentor or the programme team moves the stage, and you get a notification.',
        ],
      },
      messages: {
        title: 'Questions, messages, meetings',
        steps: [
          'Something quick: “Messages”.',
          'A question that needs a proper answer: “Questions & requests”, then “Ask your mentor”. It stays open until your mentor has answered.',
          'A conversation: “Request a meeting” in the same place. Choose one of your mentor’s available hours or suggest another time. Your mentor has to accept.',
          'Upcoming meetings are on the dashboard. Say there whether you will attend. In the calendar you can add everything to your own calendar app.',
        ],
      },
      goals: {
        title: 'Goals and to-dos',
        body: [
          '“Goals & feedback” holds your goals. You and your mentor can both add them, and “Who can see it” lets you keep one to yourself. Mark a goal done and it moves to the archive.',
          '“To-dos” in the menu are single tasks with a due date: your own and those your mentor gave you.',
        ],
      },
      'weekly-report': {
        title: 'Weekly report',
        body: [
          'Under “Goals & feedback” you write once a week what you worked on, how many hours it took and what blocked you.',
        ],
        steps: [
          '“Save draft” keeps it for later; your mentor starts reviewing after “Submit report”.',
          'If your mentor asks for changes, read the comment, correct the report and submit it again. An approved report can no longer be changed.',
          'No report by Friday afternoon? You get a reminder.',
          'Missed a week? Above the form you see the weeks that are still open. Pick one and write it; it counts as late.',
          '“Print internship diary” puts the reports on paper, for example for your university.',
        ],
      },
      feedback: {
        title: 'Feedback in both directions',
        body: [
          'Under “Goals & feedback” you read the evaluations your mentor wrote, and you can evaluate your mentor yourself. Your mentor sees it with your name, and you can correct it for 7 days.',
        ],
      },
      notes: {
        title: 'My notes',
        body: [
          'Your own notebook. Only you can see it, not your mentor and not the programme team. A line in a note can become a goal or a task with one click.',
        ],
      },
      jobs: {
        title: 'Jobs and applications',
        body: [
          '“Jobs” lists the open roles at the companies in your programme. Open one and choose “Apply”; a cover note is optional. “My applications” shows where each application stands, and you can withdraw it there.',
        ],
      },
      offer: {
        title: 'When you get an offer',
        body: [
          'An offer appears on the dashboard with the date by which you decide. Read it in peace: accepting asks once more, declining asks for a reason.',
        ],
      },
      projects: {
        title: 'Projects and group sessions',
        body: [
          '“Projects” shows the ones you work on. In the project showcase you find others that are looking for people. “Group sessions” lists talks and office hours; when one is full, join the waitlist and you are told if a place opens.',
        ],
      },
      visibility: {
        title: 'What others see of you',
        body: [
          'Your mentor and the programme team see your profile and your CV. Companies find you in their search only if you allow it under “Account”, and then without your e-mail address and phone number. A public profile is your choice as well, in “My Profile”.',
          '“My Activity” shows you the same summary your mentor sees about you.',
        ],
      },
      end: {
        title: 'When the mentorship is complete',
        body: [
          'Everything stays readable: your mentor, your stages, your feedback. New questions, meeting requests and weekly reports are closed. If your mentor created a certificate, you download it under “My journey”.',
        ],
      },
    },
    faq: {
      items: {
        'no-answer': {
          q: 'My mentor does not answer. What can I do?',
          a: 'Ask under “Questions & requests”: an open question appears in your mentor’s list until it is answered. If nothing happens, contact the programme team or ask for a different mentor.',
        },
        'other-mentor': {
          q: 'It does not work with my mentor. Can I change?',
          a: 'Yes. On the dashboard, choose “Ask for a different mentor” and pick a reason. Your mentor does not see the reason or your note, and nothing changes until the programme team has found somebody.',
        },
        'who-reads-reports': {
          q: 'Who reads my weekly reports?',
          a: 'Your mentor and the programme team. A draft is not reviewed.',
        },
        'cannot-request': {
          q: 'Why can I not request a mentor?',
          a: 'Your profile is missing something: the university, at least one skill or the CV. The card lists what. If you already have a request waiting, wait for the answer first.',
        },
        'found-elsewhere': {
          q: 'I found an internship somewhere else. What now?',
          a: 'Tell your mentor. They set the matching stage, so that nobody keeps looking for you. Your record stays.',
        },
        'delete-account': {
          q: 'Can I take my data with me or delete it?',
          a: 'Yes, both on the account page: download your data or delete the account. Deleting cannot be undone.',
        },
      },
    },
  },
  // The company guide of /help (#4287) — read on the server only, for an org with `placements`.
  helpCompany: {
    tab: 'Company',
    intro: 'From your company profile to a hire: roles, applicants, interviews and what your team may do.',
    sections: {
      start: {
        title: 'Getting started',
        body: [
          '“Getting started” on the overview lists what is left to do. The two things that matter most:',
        ],
        steps: [
          'Complete the company profile: logo, description, industry and size. Candidates and the programme team see it.',
          'Get the company verified. Until then you can only save roles as drafts, and your public page stays offline. If the card shows a DNS record, adding it speeds things up.',
        ],
      },
      roles: {
        title: 'Posting a role',
        body: [
          'On the “Requisitions” page, choose “Create requisition”: title, openings, required skills, city, work mode and start date. The more exact the skills, the better the candidates that are suggested.',
          'With the status “Open”, candidates see the role under “Jobs”. “On hold” pauses it. You can add up to 8 screening questions that candidates answer when they apply.',
        ],
      },
      applicants: {
        title: 'Applicants',
        body: [
          'Open a role. Every column is a stage and shows how many people are in it.',
        ],
        steps: [
          'A click on the name on a card shows skills, education and city. “Open full profile” shows more, including what a mentor has verified.',
          'Move people to screening, to the shortlist, or decline them with a reason. To move several at once, select them first.',
          'Interview, offer and hired are set by the mentor or the programme team, so that both sides have the same status.',
          'You know somebody from the overview who fits? Add them with “Add a candidate to this role”.',
        ],
      },
      interest: {
        title: 'Showing interest',
        body: [
          'The overview lists the candidates linked to your company. On a candidate’s page, choose “Interested”, “Shortlisted” or “Pass” and add a note if you like. The mentor is told right away.',
        ],
      },
      interviews: {
        title: 'Requesting an interview',
        steps: [
          'Choose “Request interview” on the card of a shortlisted candidate and suggest a few times.',
          'The mentor or the programme team approves or declines. If they decline, you see the reason.',
          'Once a time is set, the interview is in your calendar. Interviewers get an invitation by e-mail and need no account.',
        ],
      },
      'talent-pool': {
        title: 'Talent pool',
        body: [
          'If your administrator has enabled it, you can search all candidates who agreed to be found by companies. You do not see their e-mail address or phone number. “Request an introduction” sends your first message once the programme team has agreed; after that you continue in “Messages”.',
        ],
      },
      team: {
        title: 'Your team',
        body: [
          'On the “Team” page an owner invites colleagues and decides what each may do.',
        ],
        steps: [
          'Owner: everything, including the team and the company profile.',
          'Recruiter: roles, applicants, interviews and the talent pool.',
          'Hiring manager: roles, applicants and interviews.',
          'Interviewer: only the candidates they interview.',
        ],
      },
      analytics: {
        title: 'Analytics',
        body: [
          'How many candidates reach which stage, how long a hire takes and where applications come from. You can limit it to one role or a period and export it to Excel.',
        ],
      },
      api: {
        title: 'Connecting your own system',
        body: [
          'With an API key, your applicant system reads roles, offers and interview requests. Webhooks report changes. The key is shown only once, so store it safely.',
        ],
      },
    },
    faq: {
      items: {
        'cannot-open': {
          q: 'Why can I only save my role as a draft?',
          a: 'Your company is not verified yet. As soon as it is, you can set the role to “Open”.',
        },
        'no-contact-data': {
          q: 'Why do I not see an e-mail address or phone number?',
          a: 'They stay with the programme. You reach candidates through an interview request, an introduction or their mentor.',
        },
        offer: {
          q: 'We want to make an offer. Where?',
          a: 'Tell the programme team. They create the offer, and the candidate accepts or declines it in the app.',
        },
        'not-allowed': {
          q: 'It says my seat does not allow this. What does that mean?',
          a: 'Your role in the company does not include this step. An owner can change your role on the “Team” page.',
        },
      },
    },
  },
  // The referral-source guide of /help (#4287) — read on the server only, for an org with `sourcing`.
  helpSource: {
    tab: 'Referral source',
    intro: 'How you refer somebody and how you see what became of them.',
    sections: {
      refer: {
        title: 'Referring somebody',
        body: [
          'On the dashboard, fill in “Add a mentee”: name, e-mail address, university, department and skills. Tell the person beforehand that you are passing on their details.',
          '“Submit mentee” sends the referral to the programme team. A mentor picks the person up.',
        ],
      },
      status: {
        title: 'Where they stand',
        body: [
          '“Submitted mentees” lists everybody you referred. “Awaiting a mentor” means that nobody has picked them up yet; otherwise you see the mentor’s name.',
        ],
      },
      outcomes: {
        title: 'Outcomes',
        body: [
          'How many of your referrals are in progress, how many were placed and how long it took, month by month. Rates and the programme average appear only above a certain number of referrals, so that nobody can be identified. You can export the list as an Excel file.',
        ],
      },
      api: {
        title: 'Connecting your own system',
        body: [
          'With an API key, your system reads the candidates you referred. The key is shown only once, so store it safely.',
        ],
      },
    },
    faq: {
      items: {
        'which-company': {
          q: 'Why do I not see which company somebody joined?',
          a: 'Company names are not shown here. “Placed” means that the person reached the final stage of the programme.',
        },
        'nobody-picked': {
          q: 'A referral has been waiting for a long time. What can I do?',
          a: 'Write to the programme team. They can assign a mentor directly.',
        },
        correct: {
          q: 'I made a mistake in a referral. How do I correct it?',
          a: 'Tell the programme team. Do not submit the person a second time.',
        },
      },
    },
  },
  // The programme administrator’s guide on /help (#4287).
  helpAdmin: {
    tab: 'Administrator',
    intro: 'Running the programme: people, pairings, companies and what needs a decision from you.',
    sections: {
      day: {
        title: 'Your day',
        body: [
          'The dashboard shows what is waiting: enquiries without an answer, candidates nobody looks after, and deadlines that have passed. The menu on the left groups related pages in one row; you switch between them with the tabs at the top of the page.',
        ],
      },
      invite: {
        title: 'Inviting people',
        body: [
          'Under “Users”, open the “Send Invitation” tab.',
        ],
        steps: [
          'Enter the e-mail address, choose the role and the language of the invitation.',
          'The link in the e-mail is valid for 7 days. If the e-mail does not arrive, copy the link and send it yourself.',
          'The “Invitations” tab shows who opened the link and who registered. There you invite again, extend or revoke.',
        ],
      },
      assign: {
        title: 'Assigning a mentor',
        body: [
          '“Candidates” with the filter “Unassigned” lists everyone without a mentor. Open a person and choose a mentor under “Assign a mentor”; the app can suggest one based on skills and free capacity.',
          'A mentee has one active mentor at a time. To change it, use “Change mentor” on the “Mentorships” page: the stage stays the same and the history is kept.',
        ],
      },
      board: {
        title: 'Board',
        body: [
          'Every column is a stage, every card a pairing. Drag a card to move it, and use “Undo” in the message if it was the wrong one. The owner filter shows the cards of one mentor.',
        ],
      },
      attention: {
        title: 'Pairings that need attention',
        steps: [
          '“Relationship health” sorts pairings by risk and says why, with a suggested next step.',
          '“SLA queue” lists stage deadlines that have passed. “Acknowledge” stops the escalation; the entry disappears when the stage moves.',
          'You set the deadlines per stage under “Settings”, tab “Pipeline & deadlines”.',
        ],
      },
      lists: {
        title: 'Working through a list',
        steps: [
          'Tick several people, companies or mentorships and a bar shows what you can do for all of them: plan a follow-up, set a tag or an owner, archive. You can also select the whole list, with the next pages.',
          'Filters you need often are kept with “Save view”, and you can share the view with your team. The little house on an open view makes the list start with it every time. Large lists can be shown as a table and downloaded as CSV.',
          'The pin next to the open page in the menu keeps it at the top.',
          'Under “Notes” on the page of a candidate or mentor you can write internal notes, even before a mentor is assigned. The person never sees them; on a paired candidate, “The mentor may read it too” shares a note with the mentor.',
          'Fields of your own, a department or a region, are made under “Attributes”. Fill them in on the person’s or company’s page, for the ticked rows or from a file; then filter the list by them or show them as a column.',
          'To tick many rows, tick the first, hold Shift and tick the last; everything in between is ticked too.',
        ],
      },
      'programme-end': {
        title: 'When a programme ends',
        steps: [
          'On “Mentorships”, the filter “End date near or past” lists the pairings that run out. Tick them and extend them together, or choose “Mark as completed”. Both sides are told.',
          'On the same page, the filter “Completed, no certificate yet” lists who still needs the internship certificate. Tick them and create the certificates together.',
          'For the next round, open the menu of the cohort under “Cohorts” and choose “Clone for next intake”.',
          'Archive the finished cohort. It is no longer offered for new work; its people and reports stay as they are. If mentorships are still running or certificates are missing, you are told first, with a link to the list.',
        ],
      },
      requests: {
        title: 'Applications and enquiries',
        body: [
          'Two lists need a decision from you: “Mentor Applications” (people who want to become a mentor) and “Company enquiries” (from the public pages). A reason for rejecting a mentor application stays internal; the person receives a general decline message.',
        ],
      },
      companies: {
        title: 'Companies',
        steps: [
          'Create a company, then use “Add a company login”. The contact receives a link to set a password.',
          'Verify it with “Approve”. Until then the company can only save its roles as drafts. A reason for rejecting is shown to the company.',
          'Link candidates by choosing the company when you assign the mentorship. The company sees only the candidates linked to it.',
          'Write calls, e-mails and meetings with a company under “Notes on this company” on its page. “Last contact” in the list counts them too. What still has to be done about it goes under “To-dos”: give it to a colleague and set a date.',
        ],
      },
      hiring: {
        title: 'Hiring',
        body: [
          'The “Hiring desk” collects what is stuck: interview requests without a decision, applications without movement, offers about to expire and open roles without applicants. “See all” leads to the matching list.',
        ],
      },
      communication: {
        title: 'Writing to many people',
        body: [
          '“Announcements” appear in the app and, if you tick it, also by e-mail. The “Newsletter” goes out by e-mail, only to people who have not unsubscribed. A newsletter that has been sent cannot be changed or deleted, so read the preview first.',
          'To write to particular mentees, tick them under “Candidates” and choose “Write an e-mail”. The form shows how the message will read before you send it. Your own texts for it are under “Templates”. With “Send later” the e-mail leaves at the time you set, and you can cancel it until then.',
          '“Surveys” ask for feedback at a set moment, for example when a stage is reached. Under “Sending” you see what goes out when, and you can pause it.',
        ],
      },
      automation: {
        title: 'Automation and nudges',
        body: [
          '“Stage automation” runs fixed steps when somebody enters or leaves a stage, for example a message, a deadline or a goal. “Nudges” remind people you describe, for example mentees without a recent interaction.',
          'Try first: a stage rule can only be switched on after a “Dry run”, and “Preview audience” shows who a nudge would reach. Neither sends anything.',
        ],
      },
      reports: {
        title: 'Reports',
        body: [
          '“Analytics” gives the overview, “Reports” single figures you can break down further. With “Scheduled reports” somebody receives a report by e-mail every week, month or quarter, as a table, CSV or Excel file.',
          'What one placement costs is in “Programme ROI”, in the menu of the “Analytics” page. Enter what you spent there under “Cost lines”; without them the page has nothing to calculate with.',
        ],
      },
      access: {
        title: 'Accounts and rights',
        body: [
          'On the “Users” page:',
        ],
        steps: [
          '“Deactivate” closes access and keeps the records. That is the right choice when somebody leaves.',
          '“Reset two-factor” helps when somebody has lost their phone and their recovery codes. Check first that it is really that person.',
          'Under “Admin tiers” you decide how far a colleague’s rights reach: an org admin manages everything, a programme admin only the cohorts and companies granted to them, an observer only reads.',
        ],
      },
      'clean-up': {
        title: 'Duplicates and old data',
        body: [
          '“Duplicates” lists people and companies that are probably on record twice. “Compare & merge” shows both records side by side; you choose which one stays. “Pick two records” does the same for two that are not on the list. Merging is permanent and asks for your password. If the two are different, click “Not a duplicate” and the pair leaves the list. “Data retention” lists candidates whose consent is too old; nothing is deleted automatically, you decide.',
        ],
      },
      settings: {
        title: 'Settings',
        body: [
          'Everything that applies to the whole programme, sorted into tabs: security, notifications, stages and deadlines, evaluation, e-mail, setup and export. Texts for e-mails and quick replies are under “Templates”. To bring in a list of people, use “Import list”.',
        ],
      },
    },
    faq: {
      items: {
        'mentor-leaves': {
          q: 'A mentor is leaving. What do I do?',
          a: 'First hand over each mentee on the “Mentorships” page with “Change mentor”, then deactivate the account. The history stays with the old pairing.',
        },
        'mark-complete': {
          q: 'Should I mark a pairing complete to change the mentor?',
          a: 'No. That records a success that did not happen. “Change mentor” does it in one step.',
        },
        'admin-sees-nothing': {
          q: 'A new admin sees no data. Why?',
          a: 'They are probably a programme admin without a scope. Grant a cohort or company under “Admin tiers” on the “Users” page.',
        },
        'no-nudge': {
          q: 'Why did somebody not get a nudge?',
          a: 'People who switched reminders off, who never replied to the first contact or whose pairing has ended are always left out, and so is anyone who has reached the limit you set.',
        },
        'see-as-user': {
          q: 'How do I find out what a mentor or mentee sees?',
          a: 'Their guides are here too: switch at the top of this page.',
        },
      },
    },
  },
};

export default messages;
