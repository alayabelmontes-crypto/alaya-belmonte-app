/**
 * Server-side validation of application forms, driven by FORM_CONFIG
 * (generated from the same JSON the app uses). The client is never trusted.
 */

var FIELD_PATTERNS_ = {
  mobile: /^[6-9][0-9]{9}$/,
  vehicleNo: /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}$/,
  date: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
};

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
        if (!FIELD_PATTERNS_.mobile.test(value)) {
          throw new ApiError(400, f.label + ' must be a 10-digit mobile number.');
        }
        break;
      case 'vehicleNo':
        value = value.toUpperCase().replace(/[\s\-]/g, '');
        if (!FIELD_PATTERNS_.vehicleNo.test(value)) {
          throw new ApiError(400, f.label + ' is not valid.');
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
  if (rule === 'setting:liftPaymentRequired') {
    return getSettings_().liftPaymentRequired;
  }
  return false;
}

function isIssueType_(type) {
  return formType_(type).workflow === 'issue';
}
