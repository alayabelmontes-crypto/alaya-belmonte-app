/**
 * Server-side validation of application forms, driven by FORM_CONFIG
 * (generated from the same JSON the app uses). The client is never trusted.
 */

var FIELD_PATTERNS_ = {
  mobile: /^[6-9][0-9]{9}$/,
  /**
   * Indian registration numbers, without spaces:
   *   state series  GJ01AB1234, GJ1A1234, GJ011234   (state, RTO, 0-3 letters, 4 digits)
   *   Bharat series 22BH1234AB                       (year, BH, 4 digits, 1-2 letters)
   */
  vehicleNo: /^(?:[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/,
  date: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
};

/* ------------------------------------------------------------------ */
/* Flats: blocks x floors x flats per floor, from FORM_CONFIG.society.  */
/* Flat numbers are "<block>-<floor><unit>", e.g. A-101 ... C-1404.     */
/* ------------------------------------------------------------------ */

var FLATS_CACHE_ = null;

function flatNumbers_() {
  if (!FLATS_CACHE_) {
    var s = FORM_CONFIG.society;
    var list = [];
    s.blocks.forEach(function (block) {
      for (var floor = 1; floor <= s.floors; floor++) {
        for (var unit = 1; unit <= s.flatsPerFloor; unit++) {
          list.push(block + '-' + floor + (unit < 10 ? '0' : '') + unit);
        }
      }
    });
    FLATS_CACHE_ = list;
  }
  return FLATS_CACHE_;
}

/** "a 101", "A101", "a-101" -> "A-101" (not checked against the list). */
function normaliseFlat_(value) {
  var v = String(value || '').toUpperCase().replace(/\s+/g, '');
  var m = /^([A-Z])-?([0-9]{3,4})$/.exec(v);
  return m ? m[1] + '-' + m[2] : v;
}

function isFlat_(value) {
  return flatNumbers_().indexOf(value) >= 0;
}

/** "+91 98765-43210", "098765 43210" -> "9876543210" (not checked). */
function normaliseMobile_(value) {
  var digits = String(value || '').replace(/[\s\-()]/g, '').replace(/^\+/, '');
  if (digits.length === 12 && digits.indexOf('91') === 0) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.charAt(0) === '0') {
    digits = digits.slice(1);
  }
  return digits;
}

/** Application type keys (a function: files load in any order). */
function applicationTypes_() {
  return Object.keys(FORM_CONFIG.types);
}

function formType_(type) {
  if (!Object.prototype.hasOwnProperty.call(FORM_CONFIG.types, type)) {
    throw new ApiError(400, 'Unknown application type.');
  }
  return FORM_CONFIG.types[type];
}

/** Today's date in India (yyyy-MM-dd). */
function todayIst_() {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function addDays_(isoDate, days) {
  var d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isRealDate_(value) {
  if (!FIELD_PATTERNS_.date.test(value)) {
    return false;
  }
  var d = new Date(value + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Validates and normalises the form fields for a type. Returns a clean object. */
function validateApplicationFields_(type, fields) {
  var form = formType_(type);
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new ApiError(400, 'Bad request.');
  }
  var allowed = {};
  form.fields.forEach(function (f) { allowed[f.key] = f; });
  Object.keys(fields).forEach(function (key) {
    if (!allowed[key]) {
      throw new ApiError(400, 'Unexpected field: ' + key);
    }
  });

  var out = {};
  form.fields.forEach(function (f) {
    var value = fields[f.key];
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
      if (f.required) {
        throw new ApiError(400, f.label + ' is required.');
      }
      return;
    }
    if (typeof value !== 'string') {
      throw new ApiError(400, f.label + ' is not valid.');
    }
    value = f.type === 'textarea' ? value.trim().replace(/\r\n/g, '\n') : value.trim().replace(/\s+/g, ' ');
    var max = f.maxLength || (f.type === 'textarea' ? 1000 : 200);
    if (value.length > max) {
      throw new ApiError(400, f.label + ' is too long.');
    }
    switch (f.type) {
      case 'select':
        if (f.options.indexOf(value) < 0) {
          throw new ApiError(400, f.label + ' is not valid.');
        }
        break;
      case 'mobile':
        value = normaliseMobile_(value);
        if (!FIELD_PATTERNS_.mobile.test(value)) {
          throw new ApiError(400, f.label + ' must be a 10-digit mobile number.');
        }
        break;
      case 'vehicleNo':
        value = value.toUpperCase().replace(/[\s\-.]/g, '');
        if (!FIELD_PATTERNS_.vehicleNo.test(value)) {
          throw new ApiError(400, f.label + ' is not valid. Use a number like GJ01AB1234 or 22BH1234AB.');
        }
        break;
      case 'email':
        value = value.toLowerCase();
        if (!PATTERNS.email.test(value)) {
          throw new ApiError(400, f.label + ' is not a valid email address.');
        }
        break;
      case 'personName':
        if (!PATTERNS.personName.test(value)) {
          throw new ApiError(400, f.label + ' is not valid.');
        }
        break;
      case 'date':
        if (!isRealDate_(value)) {
          throw new ApiError(400, f.label + ' is not a valid date.');
        }
        if (f.minDaysFromToday !== undefined && value < addDays_(todayIst_(), f.minDaysFromToday)) {
          throw new ApiError(400, f.label + ' cannot be in the past.');
        }
        break;
      default:
        break;
    }
    out[f.key] = value;
  });

  // Cross-field date rules.
  form.fields.forEach(function (f) {
    if (f.after && out[f.key] && out[f.after] && !(out[f.key] > out[f.after])) {
      throw new ApiError(400, f.label + ' must be after ' + allowed[f.after].label + '.');
    }
    if (f.notBefore && out[f.key] && out[f.notBefore] && out[f.key] < out[f.notBefore]) {
      throw new ApiError(400, f.label + ' cannot be before ' + allowed[f.notBefore].label + '.');
    }
  });
  return out;
}

/** Whether an application type needs payment, given the current settings. */
function paymentRequired_(type) {
  var rule = formType_(type).payment;
  if (rule === 'required') {
    return true;
  }
  if (rule === 'setting:liftDeposit') {
    return getSettings_().liftDeposit > 0;
  }
  return false;
}

/** A fee the committee may collect, or approve without (e.g. the vehicle sticker fee). */
function paymentOptional_(type) {
  return formType_(type).payment === 'optional';
}

/** Amount (rupees) the applicant must pay, when the society fixes it; null when the committee enters it. */
function paymentAmountDue_(type) {
  if (formType_(type).payment === 'setting:liftDeposit') {
    return getSettings_().liftDeposit || null;
  }
  return null;
}

var PAYMENT_MODES = ['Cash', 'UPI', 'Cheque', 'Bank transfer'];

function isIssueType_(type) {
  return formType_(type).workflow === 'issue';
}
