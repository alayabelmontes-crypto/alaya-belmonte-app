/**
 * Input validation. Every action declares a schema; unknown fields are
 * rejected, strings are trimmed and length-checked, enums are enforced.
 *
 * Rule fields: type ('string' | 'boolean' | 'integer' | 'object'), required, min, max,
 * pattern (RegExp), enumValues (array), multiline (keep line breaks), trim (default true), lower (boolean),
 * flat (must be one of the society's flats; normalised to "A-101"),
 * mobile (normalised from "+91 98765 43210" to "9876543210" before the pattern check).
 */

var PATTERNS = {
  /** Letters (any language), spaces, dot, apostrophe, hyphen. */
  personName: /^[\p{L}\p{M}][\p{L}\p{M} .'\-]{1,79}$/u,
  /** Indian mobile number: 10 digits starting 6-9. */
  mobile: /^[6-9][0-9]{9}$/,
  /** Flat number such as A-101, B 1203, 12/3. */
  flatNo: /^[A-Za-z0-9][A-Za-z0-9 \-\/]{0,11}$/,
  email: /^[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9.\-]{1,190}\.[A-Za-z]{2,24}$/,
  /** A blind index: 64 hex characters. */
  userId: /^[0-9a-f]{64}$/
};

function validate_(data, schema) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'Bad request.');
  }
  Object.keys(data).forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) {
      throw new ApiError(400, 'Unexpected field: ' + key);
    }
  });
  var out = {};
  Object.keys(schema).forEach(function (key) {
    var rule = schema[key];
    var value = data[key];
    var label = rule.label || key;
    if (value === undefined || value === null || value === '') {
      if (rule.required) {
        throw new ApiError(400, label + ' is required.');
      }
      return;
    }
    if (rule.type === 'object') {
      // Plain object; its contents are checked by the handler (e.g. form fields).
      if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > (rule.maxKeys || 20)) {
        throw new ApiError(400, label + ' is not valid.');
      }
    } else if (rule.type === 'boolean') {
      if (typeof value !== 'boolean') {
        throw new ApiError(400, label + ' is not valid.');
      }
    } else if (rule.type === 'integer') {
      if (typeof value !== 'number' || Math.floor(value) !== value ||
        (rule.min !== undefined && value < rule.min) || (rule.max !== undefined && value > rule.max)) {
        throw new ApiError(400, label + ' is not valid.');
      }
    } else {
      if (typeof value !== 'string') {
        throw new ApiError(400, label + ' is not valid.');
      }
      if (rule.multiline) {
        // Keeps line breaks (at most one empty line); other runs of spaces become one.
        value = value.replace(/\r\n?/g, '\n').replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n')
          .replace(/\n{3,}/g, '\n\n').trim();
      } else if (rule.trim !== false) {
        value = value.trim().replace(/\s+/g, ' ');
      }
      if (value === '' && rule.required) {
        throw new ApiError(400, label + ' is required.');
      }
      if (rule.lower) {
        value = value.toLowerCase();
      }
      if (rule.upper) {
        value = value.toUpperCase();
      }
      if (rule.mobile) {
        value = normaliseMobile_(value);
      }
      if (rule.flat) {
        value = normaliseFlat_(value);
        if (!isFlat_(value)) {
          throw new ApiError(400, 'Please choose your flat from the list (for example A-101).');
        }
      }
      if ((rule.min !== undefined && value.length < rule.min) || value.length > (rule.max || 500)) {
        throw new ApiError(400, label + ' has the wrong length.');
      }
      if (rule.pattern && !rule.pattern.test(value)) {
        throw new ApiError(400, label + ' is not valid.');
      }
      if (rule.enumValues && rule.enumValues.indexOf(value) < 0) {
        throw new ApiError(400, label + ' is not valid.');
      }
    }
    out[key] = value;
  });
  return out;
}
