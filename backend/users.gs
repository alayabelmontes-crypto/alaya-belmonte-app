/**
 * Users tab. Plain columns: user_idx (blind index of the email), role,
 * status, session_version, created_at, approved_by_idx. The profile (name,
 * email, mobile, flat) is encrypted in enc_profile. Each row has a row_mac,
 * so a role edited by hand in the Sheet is detected and refused.
 */

/** Thrown when a row fails its integrity check (manual edit in the Sheet). */
function TamperError(message) {
  this.name = 'TamperError';
  this.message = message;
}
TamperError.prototype = Object.create(Error.prototype);
TamperError.prototype.constructor = TamperError;

function userFromRow_(row) {
  if (!verifyRowMac_('Users', row)) {
    throw new TamperError('Users row ' + row._row + ' failed its integrity check');
  }
  var profile;
  try {
    profile = row.enc_profile ? decryptJson(row.enc_profile) : {};
  } catch (err) {
    throw new TamperError('Users row ' + row._row + ' profile failed to decrypt');
  }
  return {
    _row: row._row,
    idx: row.user_idx,
    role: row.role,
    status: row.status,
    sessionVersion: Number(row.session_version) || 1,
    profile: profile,
    createdAt: row.created_at,
    approvedByIdx: row.approved_by_idx
  };
}

function userToRow_(user) {
  return {
    _row: user._row,
    user_idx: user.idx,
    role: user.role,
    status: user.status,
    session_version: String(user.sessionVersion),
    enc_profile: encryptJson(user.profile || {}),
    created_at: user.createdAt,
    approved_by_idx: user.approvedByIdx || '',
    key_version: currentKeyVersion_()
  };
}

function findUser_(idx) {
  var row = findRow_('Users', 'user_idx', idx);
  return row ? userFromRow_(row) : null;
}

function saveUser_(user) {
  if (ROLES.indexOf(user.role) < 0 || USER_STATUSES.indexOf(user.status) < 0) {
    throw new Error('Invalid role or status');
  }
  var written = writeRow_('Users', userToRow_(user));
  user._row = written._row;
  clearOccupancyCache_();
  return user;
}

function newUser_(email, fields) {
  return {
    idx: blindIndex(email),
    role: fields.role || 'resident',
    status: fields.status || 'pending',
    sessionVersion: 1,
    profile: {
      name: fields.name || '',
      email: normaliseForIndex_(email),
      mobile: fields.mobile || '',
      flatNo: fields.flatNo || '',
      requestedFlatNo: fields.requestedFlatNo || ''
    },
    createdAt: nowIso_(),
    approvedByIdx: fields.approvedByIdx || ''
  };
}

/** All users. Rows that fail the integrity check are returned as { idx, tampered: true }. */
function listUsers_() {
  return readTable_('Users').map(function (row) {
    try {
      return userFromRow_(row);
    } catch (err) {
      if (err instanceof TamperError) {
        console.error(err.message);
        return { _row: row._row, idx: row.user_idx, tampered: true };
      }
      throw err;
    }
  });
}

function countApprovedAdmins_() {
  return listUsers_().filter(function (u) {
    return !u.tampered && u.role === 'admin' && u.status === 'approved';
  }).length;
}

/** What the admin screen sees about a user. */
function publicUser_(user) {
  if (user.tampered) {
    return { id: user.idx, tampered: true };
  }
  var p = user.profile || {};
  return {
    id: user.idx,
    name: p.name || '',
    email: p.email || '',
    mobile: p.mobile || '',
    flatNo: p.flatNo || '',
    requestedFlatNo: p.requestedFlatNo || '',
    occupancy: p.occupancy || '',
    role: user.role,
    status: user.status,
    createdAt: user.createdAt
  };
}
