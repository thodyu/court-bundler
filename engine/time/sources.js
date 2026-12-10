'use strict';

// The sources of the rule table and the calendar (spec section 3), each page with
// the "last updated" date it showed when it was read on 15 and 16 October 2026,
// and each copy of the Rules with the date it was made on or by, so a later change
// can be spotted. Each "last updated" date is written in one form, the day, the
// month's full name and the year, whatever form the page showed it in (build issue 204,
// ruling 1). Addresses are kept without their scheme, since the app's own
// source holds no web address with one (spec T5.4).

const DIGEST = {
  name: 'Digest 1 of the Rules of Court 2021, Judiciary',
  address: 'www.judiciary.gov.sg/civil/new-rules-of-court-2021/digest-1',
  lastUpdated: '25 June 2026',
};

const STATE_COURTS_PD = {
  name: 'State Courts Practice Directions 2021',
  address: 'epd2021-statecourts.judiciary.gov.sg',
  lastUpdated: '15 July 2026',
};

const MOM = {
  name: 'Ministry of Manpower, public holidays',
  address: 'www.mom.gov.sg/employment-practices/public-holidays',
  lastUpdated: '19 June 2026',
};

// The Rules' own text, for the rules build issue 115 brought to it (R6). The copy shows
// no "last updated" date, so its name holds the date it was copied.
const ROC_2021 = {
  name: 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) on 25 October 2026',
  address: 'sso.agc.gov.sg/SL-Supp/S914-2021',
  lastUpdated: null,
};

// The Rules' own text, for the rules build issue 167 brought to it (R1 and R6): O 3 r
// 3(4), O 7 r 8 and O 28 r 12(11). The words are the copy of Singapore Statutes Online that the round 9
// questions quote. Those questions were written on 3 November 2026 and do not
// give the day of the copy, so the name says only the day it was made by.
const ROC_2021_BY_NOV = {
  name: 'Rules of Court 2021, copied from Singapore Statutes Online (sso.agc.gov.sg) by 3 November 2026',
  address: 'sso.agc.gov.sg/SL-Supp/S914-2021',
  lastUpdated: null,
};

// Section 3.3: the weekend rows rest on the Rules' definition of a non-court day.
const WEEKENDS = {
  name: 'Saturdays and Sundays',
  label: 'Sourced',
  note: 'The Rules of Court 2021, copied from Singapore Statutes Online on 25 October 2026, define a "non‑court day" as "a Saturday, Sunday or public holiday".',
};

module.exports = { DIGEST, STATE_COURTS_PD, MOM, ROC_2021, ROC_2021_BY_NOV, WEEKENDS };
