# Feature sweep: December 2026

**Status:** these are proposals. Nothing here gets built until Sachin approves it.

This compares the CBA ops tool and website with:
- Cornell DTI's **IDOL**, as inspiration only. CBA and DTI are separate clubs, so nothing here involves shared code or data.
- Campus student-organization platforms such as **Engage** and **CampusGroups**.
- Club membership tools such as **Join It** and **Wild Apricot**.
- How other **student consulting clubs** run their projects.

The applicant decider is out of scope, because the club is designing a new one.

## What CBA has today

| Area | CBA ops / website |
|---|---|
| Members | Directory with cohort and position filters, profiles, headshot crop and upload, merged profile edit requests, access allow-list and roles |
| Recruitment | Coffee-chat funnel (Sheets import, pairing, Gmail), application cycles (import, rounds, bulk advance or reject with emails, delib deck) |
| Content | Block CMS with draft → review → publish, events, recruitment steps, design-request agent |
| Website | Home, about, team and member pages, events, recruitment, clients (hardcoded), contact form |
| Insight | Dashboard and analytics: overview, recruitment, members |

## What the others have that CBA doesn't

| Feature | Who has it | Notes |
|---|---|---|
| **Event attendance / check-in** | IDOL (sign-in forms, Team Event Credits), Engage (QR self check-in), Join It (scan → attendance on the member record) | CBA events can't record who came. This is the most common feature across every tool looked at. |
| **Client projects and staffing** | Other student consulting clubs (for example, Startup Consulting at Cornell runs teams of 1 PM + 4–5 analysts per client with midpoint and final presentations) | CBA is a consulting club with no project records. The website's client list is hardcoded. |
| **Shoutouts / kudos** | IDOL | A low-effort way to build culture. |
| **Alumni directory** | IDOL (alumni with a map), Springly and other alumni tools | Inactive members plus where they went after graduating. Useful for recruiting and networking. |
| **Reimbursements / finance requests** | IDOL (requests with status log and receipts), Engage (approval-based funding) | Only matters if CBA's treasurer process needs it. |
| **Officer transitions / semester rollover** | Engage (incoming officers accept their roles) | CBA has cohorts but no end-of-semester rollover tool. |
| **Audit log viewer** | Admin tools in general | CBA already records some actions in the database but has no screen to view them. |
| **Notifications** (event reminders, digests) | Engage, Join It | Sends email, so it needs care. |
| **Interview scheduling** | IDOL Interview Scheduler | Recruitment-related, so it may belong with the new applicant decider. |

## Ranked proposals (impact × effort)

| # | Proposal | Impact | Effort | Notes |
|---|---|---|---|---|
| 1 | **Event attendance with QR self check-in.** Each event gets a check-in code or QR; members check in on their phone; directors see the attendance list; profiles show attendance history. | High | M | Optional later: attendance requirements per semester, like IDOL's credit system. That's a policy decision. |
| 2 | **Client projects and staffing.** Projects (client, semester, PM, analysts, status, deliverables) shown on member profiles, with the option to power the website's clients page from real data. | High | M–L | Needs you to decide which fields to track and what is public. |
| 3 | **Audit log viewer.** An eboard-only page showing who changed what and when, using the existing audit log table. | Medium | S | Mostly about accountability. |
| 4 | **Shoutouts.** Members post kudos, optionally anonymously, and eboard can hide them. | Medium | S | A culture feature. |
| 5 | **Semester rollover.** One screen to mark graduating members inactive, start the new cohort, and reassign roles. | Medium | M | Saves manual work every semester. |
| 6 | **Alumni directory.** Inactive members with grad year and current company, optionally public. | Medium | M | Needs data collection from alumni. |
| 7 | **Notifications.** Event reminders and a weekly digest by email. | Medium | M | Sends real emails, so it should be opt-in. |
| 8 | **Reimbursements.** Request, receipt, approve, paid, with a status log. | Low–Med | M–L | Only worth it if the treasurer wants it. |

## Not proposed
- **Applicant decider, interview scoring and interview scheduling:** on hold while the club designs its new applicant decider.
- **Anything that syncs with or reuses DTI's systems:** they're separate clubs.

## Sources
- IDOL source (`cornell-dti/idol`): `common-types/index.d.ts`, `frontend/src/components/*`, `backend/src/API/*`
- [Anthology Engage overview (PDF)](https://www.anthology.com/sites/default/files/2022-06/Engage-Overview.pdf)
- [OU Engage: events and check-in](https://ou.edu/rso/engage.html)
- [Charlotte: student org attendance tracking](https://studentorgs.charlotte.edu/resources/attendance-tracking)
- [Join It: membership software for student clubs](https://joinit.com/categories/student-clubs)
- [Wild Apricot: chapter management software](https://www.wildapricot.com/blog/fraternity-and-sorority-management-software)
- [Startup Consulting at Cornell: services](https://cornell.campusgroups.com/startupcc/services/)
