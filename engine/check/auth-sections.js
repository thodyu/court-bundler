'use strict';

// ST-AUTH-SECTIONS (spec F3, PD 73(7)(c)), for the agreed bundle: the scope of
// agreement stated, read from the build record, and without one a person checks.
// The content of the scope and of the sections of authenticity is always for a
// lawyer. A disputed bundle has no lines here.

const RULE = 'ST-AUTH-SECTIONS';

const line = (status, detail) => ({ ruleId: RULE, status, detail });

const lawyer = () => line('needs a lawyer', 'Whether the scope of agreement and the sections of authenticity are right is for a lawyer.');

function checkScope(record) {
  if (!record) return [line('needs a person', 'No build record, so a person checks that the index states the scope of agreement.'), lawyer()];
  if (record.bundle !== 'agreed') return [];
  const scope = typeof record.scope === 'string' ? record.scope : '';
  if (scope.trim() === '') return [line('fail', 'The build record holds no scope of agreement, so the index states none.'), lawyer()];
  return [line('pass', `The scope of agreement is stated on the index: "${scope}".`), lawyer()];
}

module.exports = { checkScope };
