/**
 * Google sign-in, session tokens and the signed-in user's own actions.
 *
 * Session token = base64url(payload) "." base64url(HMAC-SHA256(SESSION_KEY, base64url(payload)))
 * payload = { u: user_idx, r: role, v: session_version, e: expiry (ms), n: nonce, t: acting role }
 * t: an admin testing another role, or the chairman / secretary acting as a
 * resident of their own flat ("resident mode"). Either only lowers access.
 */

/** Roles that choose after sign-in whether to act for the committee or as a resident of their flat. */
var MODE_ROLES_ = ['chairman', 'secretary'];

var GOOGLE_ISSUERS_ = ['accounts.google.com', 'https://accounts.google.com'];

/** Verifies a Google ID token with Google's tokeninfo endpoint. Returns { email, name }. */
function verifyGoogleIdToken_(idToken) {
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 4096 || !/^[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/.test(idToken)) {
    throw new ApiError(400, 'Bad request.');
  }
  var clientId = scriptProps_().getProperty(CONFIG.PROP.OAUTH_CLIENT_ID);
  if (!clientId) {
    console.error('OAUTH_CLIENT_ID Script Property is not set');
    throw new ApiError(503, 'Sign-in is not set up yet. Please contact the society admin.');
  }
  // POST keeps the token out of URLs and request logs.
  var response = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', {
    method: 'post',
    payload: { id_token: idToken },
    muteHttpExceptions: true,
    followRedirects: false
  });
  if (response.getResponseCode() !== 200) {
    throw new ApiError(401, 'Sign-in failed. Please try again.');
  }
  var info;
  try {
    info = JSON.parse(response.getContentText());
  } catch (err) {
    throw new ApiError(401, 'Sign-in failed. Please try again.');
  }
  var ok = info &&
    info.aud === clientId &&
    GOOGLE_ISSUERS_.indexOf(info.iss) >= 0 &&
    Number(info.exp) * 1000 > Date.now() &&
    (info.email_verified === 'true' || info.email_verified === true) &&
    typeof info.email === 'string' && PATTERNS.email.test(info.email);
  if (!ok) {
    throw new ApiError(401, 'Sign-in failed. Please try again.');
  }
  return {
    email: normaliseForIndex_(info.email),
    name: typeof info.name === 'string' ? info.name.slice(0, 80) : ''
  };
}

/* ------------------------------------------------------------------ */
/* Session tokens                                                      */
/* ------------------------------------------------------------------ */

function signSessionPayload_(payload) {
  var body = base64UrlEncode_(utf8Bytes_(JSON.stringify(payload)));
  var sig = base64UrlEncode_(hmacBytes_('session|' + body, CONFIG.KEYS.SESSION));
  return body + '.' + sig;
}

function issueSession_(user, testRole) {
  var payload = {
    u: user.idx,
    r: user.role,
    v: user.sessionVersion,
    e: Date.now() + CONFIG.SESSION_TTL_MS,
    n: Utilities.getUuid()
  };
  if (testRole) {
    payload.t = testRole;
  }
  return { token: signSessionPayload_(payload), expiresAt: new Date(payload.e).toISOString() };
}

/** Checks signature and expiry. Returns the payload or throws 401. */
function readSession_(token) {
  var invalid = new ApiError(401, 'Your session has ended. Please sign in again.');
  if (typeof token !== 'string' || !/^[A-Za-z0-9_\-]{10,1500}\.[A-Za-z0-9_\-]{43}$/.test(token)) {
    throw invalid;
  }
  var parts = token.split('.');
  var expected = base64UrlEncode_(hmacBytes_('session|' + parts[0], CONFIG.KEYS.SESSION));
  if (!constantTimeEquals_(expected, parts[1])) {
    throw invalid;
  }
  var payload;
  try {
    payload = JSON.parse(CryptoJS.enc.Utf8.stringify(bytesToWordArray_(base64UrlDecode_(parts[0]))));
  } catch (err) {
    throw invalid;
  }
  if (!payload || typeof payload.u !== 'string' || typeof payload.e !== 'number' || payload.e <= Date.now()) {
    throw invalid;
  }
  return payload;
}

/** Session -> request context, checked against the user's CURRENT row. */
function authenticate_(token) {
  var payload = readSession_(token);
  var user = findUser_(payload.u);
  if (!user || user.sessionVersion !== payload.v || user.role !== payload.r) {
    throw new ApiError(401, 'Your session has ended. Please sign in again.');
  }
  var testRole = null;
  if (payload.t && user.role === 'admin' && ROLES.indexOf(payload.t) >= 0) {
    testRole = payload.t;
  } else if (payload.t === 'resident' && MODE_ROLES_.indexOf(user.role) >= 0) {
    testRole = 'resident';
  }
  return {
    user: user,
    idx: user.idx,
    realRole: user.role,
    role: testRole || user.role,
    testRole: testRole
  };
}

/** What the app gets about the signed-in user. */
function meView_(user, testRole) {
  var p = user.profile || {};
  return {
    id: user.idx,
    name: p.name || '',
    email: p.email || '',
    mobile: p.mobile || '',
    flatNo: p.flatNo || '',
    requestedFlatNo: p.requestedFlatNo || '',
    role: testRole || user.role,
    realRole: user.role,
    testRole: testRole || null,
    status: user.status,
    profileComplete: !!(p.name && p.mobile && (p.flatNo || p.requestedFlatNo)),
    occupancy: p.occupancy || '',
    mode: MODE_ROLES_.indexOf(user.role) >= 0 ? (testRole === 'resident' ? 'resident' : 'committee') : null,
    society: societyInfo_()
  };
}

/** What the app shows residents when they apply: lift deposit and where to pay online. */
function societyInfo_() {
  var s = getSettings_();
  return {
    liftDeposit: s.liftDeposit,
    upi: s.upiId ? { id: s.upiId, name: s.upiName || FORM_CONFIG.society.name } : null
  };
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function login_(data) {
  var identity = verifyGoogleIdToken_(data.idToken);
  var idx = blindIndex(identity.email);
  rateLimit_('login', idx);

  return withLock_(function () {
    var user = findUser_(idx);
    var created = false;
    if (!user) {
      user = newUser_(identity.email, { name: identity.name });
      created = true;
    }
    // First admin: only while the society has no approved admin at all.
    var firstAdmin = normaliseForIndex_(scriptProps_().getProperty(CONFIG.PROP.FIRST_ADMIN_EMAIL) || '');
    var promoted = false;
    if (firstAdmin && firstAdmin === identity.email && !(user.role === 'admin' && user.status === 'approved') && countApprovedAdmins_() === 0) {
      user.role = 'admin';
      user.status = 'approved';
      user.approvedByIdx = 'first-admin-setup';
      user.sessionVersion += 1;
      promoted = true;
    }
    if (!user.profile.name && identity.name) {
      user.profile.name = identity.name;
    }
    // Someone who registered while approval was still manual gets in now.
    var autoApproved = !promoted && autoApproveIfReady_(user);
    if (created || promoted || autoApproved || !user._row) {
      saveUser_(user);
    }
    var ctx = { idx: user.idx, role: user.role };
    if (promoted) {
      audit_(ctx, 'role_change', '', 'ok', { reason: 'first admin' });
    }
    if (autoApproved) {
      audit_(ctx, 'user_change', '', 'ok', { autoApproved: true });
    }
    audit_(ctx, 'login', '', 'ok', created ? { newUser: true } : null);
    var session = issueSession_(user, null);
    return { token: session.token, expiresAt: session.expiresAt, user: meView_(user, null) };
  });
}

function me_(data, ctx) {
  return meView_(ctx.user, ctx.testRole);
}

/** Ends every session of this user (all devices). */
function logout_(data, ctx) {
  var user = findUser_(ctx.idx);
  user.sessionVersion += 1;
  saveUser_(user);
  audit_(ctx, 'logout', '', 'ok');
  return { loggedOut: true };
}

/**
 * Residents get in without an admin when the autoApproveResidents setting is
 * on (the default): a pending resident with name, mobile and a valid flat is
 * approved and linked to that flat. Blocked users are never changed. The
 * admin can still correct the flat or block anyone afterwards.
 */
function autoApproveIfReady_(user) {
  var p = user.profile || {};
  if (user.status !== 'pending' || user.role !== 'resident' || !getSettings_().autoApproveResidents) {
    return false;
  }
  if (!p.name || !p.mobile || !isFlat_(p.requestedFlatNo || '')) {
    return false;
  }
  user.status = 'approved';
  user.profile.flatNo = p.requestedFlatNo;
  user.approvedByIdx = 'auto';
  return true;
}

/** A new user enters their details; residents are then let in at once (see autoApproveIfReady_). */
function registerProfile_(data, ctx) {
  var user = findUser_(ctx.idx);
  if (user.status !== 'pending') {
    throw new ApiError(409, 'Your details can only be changed by the society admin.');
  }
  user.profile.name = data.name;
  user.profile.mobile = data.mobile;
  user.profile.requestedFlatNo = data.flatNo;
  if (data.occupancy) {
    // Owner or tenant (sets the maintenance rate); the admin sees it when approving and can correct it.
    user.profile.occupancy = data.occupancy;
  }
  var approved = autoApproveIfReady_(user);
  saveUser_(user);
  audit_(ctx, 'user_change', '', 'ok', { registered: true, autoApproved: approved });
  return meView_(user, null);
}

/**
 * Admins only: act as another role to test its screens. This can only LOWER
 * an admin's access (an admin can already do everything), never raise anyone's.
 * Pass role "admin" or "" to go back to normal.
 */
function switchTestRole_(data, ctx) {
  var testRole = data.role && data.role !== 'admin' ? data.role : null;
  audit_(ctx, 'role_change', '', 'ok', { testRole: testRole || 'none' });
  var session = issueSession_(ctx.user, testRole);
  return { token: session.token, expiresAt: session.expiresAt, user: meView_(ctx.user, testRole) };
}

/**
 * Chairman and secretary: act for the committee, or as a resident of their
 * own flat (to pay its maintenance or apply like any resident). data { mode }.
 */
function switchMode_(data, ctx) {
  if (data.mode === 'resident' && !ctx.user.profile.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat. Please ask the admin to add your flat number.');
  }
  var testRole = data.mode === 'resident' ? 'resident' : null;
  audit_(ctx, 'mode_change', '', 'ok', { mode: data.mode });
  var session = issueSession_(ctx.user, testRole);
  return { token: session.token, expiresAt: session.expiresAt, user: meView_(ctx.user, testRole) };
}
