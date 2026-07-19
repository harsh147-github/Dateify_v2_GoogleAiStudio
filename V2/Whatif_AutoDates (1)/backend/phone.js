'use strict';
/* ------------------------------------------------------------
   phone.js — canonical phone-number normalization
   ------------------------------------------------------------
   The whole app keys users (and OTP challenges) by their raw
   `identifier` string. Without normalization the SAME Indian
   number typed four different ways —
       +919876543210 / 919876543210 / 9876543210 / +91 98765 43210
   — produced FOUR separate `usr_` accounts, so logging in a
   different way silently orphaned the user's agent, matches and
   paid subscription.

   normalizePhone(raw[, defaultRegion]) returns a canonical E.164
   string (e.g. "+919876543210") for anything we can confidently
   interpret, or `null` when the input can't be a valid phone.

   Deliberately tiny + dependency-free: Indian (default region IN)
   numbers are the launch market, and we also pass through numbers
   already written in international `+<cc>...` form so non-Indian
   testers/users are not broken.
------------------------------------------------------------ */

// India: mobile numbers are 10 digits starting 6-9, country code 91.
const IN_CC = '91';
const IN_NSN_LEN = 10;
const isIndianMobileNsn = (nsn) => /^[6-9]\d{9}$/.test(nsn);

// E.164 allows at most 15 digits total (country code + national number).
const E164_MAX_DIGITS = 15;
const E164_MIN_DIGITS = 8; // shortest realistic full international number

/**
 * Normalize a raw phone string to canonical E.164.
 * @param {string} raw  user-supplied identifier
 * @param {string} [defaultRegion='IN']  region used when no country code is present
 * @returns {string|null} E.164 (e.g. "+919876543210") or null if not a valid phone
 */
function normalizePhone(raw, defaultRegion = 'IN') {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;

  // A leading "00" is the international dialing prefix — treat it like "+".
  let hadPlus = s[0] === '+';
  if (!hadPlus && /^00\d/.test(s.replace(/[\s().-]/g, ''))) {
    s = '+' + s.replace(/[\s().-]/g, '').slice(2);
    hadPlus = true;
  }

  // Strip every char that isn't a digit or the single leading '+'.
  const digits = s.replace(/\D/g, '');
  if (!digits) return null;
  // Reject anything with obviously too many digits to be a real number.
  if (digits.length > E164_MAX_DIGITS) return null;

  // Case 1: already international ("+<cc>..."). Trust the country code the
  // user supplied and just canonicalize to "+<digits>".
  if (hadPlus) {
    if (digits.length < E164_MIN_DIGITS) return null;
    return '+' + digits;
  }

  // Case 2: Indian national number, "91XXXXXXXXXX".
  if (digits.length === IN_CC.length + IN_NSN_LEN && digits.startsWith(IN_CC)) {
    const nsn = digits.slice(IN_CC.length);
    if (isIndianMobileNsn(nsn)) return '+' + IN_CC + nsn;
    return null;
  }

  // Case 3: bare Indian mobile, "XXXXXXXXXX" (10 digits, starts 6-9).
  if (defaultRegion === 'IN' && digits.length === IN_NSN_LEN) {
    if (isIndianMobileNsn(digits)) return '+' + IN_CC + digits;
    return null;
  }

  // Anything else we can't confidently place to a country.
  return null;
}

module.exports = { normalizePhone };
