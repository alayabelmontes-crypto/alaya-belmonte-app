/**
 * Admin actions on users: list, approve/block/role/flat, add by email,
 * transfer admin. Every change is written to the audit log.
 *
 * Safety rules:
 *  - an admin cannot change their own account here (use transfer admin),
 *    except their own flat number and owner/tenant;
 *  - there is always at least one approved admin;
 *  - a role change or block ends the user's sessions (session_version + 1).
 */

function adminListUsers_(data) {
  var order = { pending: 0, approved: 1, blocked: 2 };
  var users = listUsers_()
    .filter(function (u) { return u.tampered || !data.status || u.status === data.status; })
    .sort(function (a, b) {
      var s = (order[a.status] || 0) - (order[b.status] || 0);
      return s !== 0 ? s : String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    })
    .map(publicUser_);
  return { users: users };
}

function adminSetUser_(data, ctx) {
  if (data.status === undefined && data.role === undefined && data.flatNo === undefined && data.occupancy === undefined && !data.forceLogout) {
    throw new ApiError(400, 'Nothing to change.');
  }
  var target = findUser_(data.userId);
  if (!target) {
    throw new ApiError(404, 'User not found.');
  }
  var onlyFlat = (data.flatNo !== undefined || data.occupancy !== undefined) && data.status === undefined && data.role === undefined && !data.forceLogout;
  if (target.idx === ctx.idx && !onlyFlat) {
    // An admin may set their own flat number (to test resident screens), nothing else.
    throw new ApiError(409, 'You cannot change your own account here. Use "Transfer admin" instead.');
  }
  var newRole = data.role || target.role;
  var newStatus = data.status || target.status;
  var wasAdmin = target.role === 'admin' && target.status === 'approved';
  if (wasAdmin && (newRole !== 'admin' || newStatus !== 'approved') && countApprovedAdmins_() <= 1) {
    throw new ApiError(409, 'There must always be at least one admin.');
  }
  var flatNo = data.flatNo || target.profile.flatNo || '';
  if (newStatus === 'approved' && newRole === 'resident' && !flatNo) {
    throw new ApiError(400, 'Enter the flat number before approving a resident.');
  }

  var changes = {};
  if (newRole !== target.role) {
    changes.role = { from: target.role, to: newRole };
    target.role = newRole;
  }
  if (newStatus !== target.status) {
    changes.status = { from: target.status, to: newStatus };
    if (newStatus === 'approved') {
      target.approvedByIdx = ctx.idx;
    }
    target.status = newStatus;
  }
  if (data.flatNo && data.flatNo !== target.profile.flatNo) {
    changes.flatNo = { from: target.profile.flatNo || '', to: data.flatNo };
    target.profile.flatNo = data.flatNo;
  }
  if (data.occupancy && data.occupancy !== target.profile.occupancy) {
    changes.occupancy = { from: target.profile.occupancy || '', to: data.occupancy };
    target.profile.occupancy = data.occupancy;
  }
  if (changes.role || (changes.status && newStatus === 'blocked') || data.forceLogout) {
    target.sessionVersion += 1;
    changes.sessionsEnded = true;
  }
  saveUser_(target);
  audit_(ctx, changes.role ? 'role_change' : 'user_change', '', 'ok', { target: target.idx, changes: changes });
  return { user: publicUser_(target) };
}

/** Adds an approved user by email before they sign in for the first time. */
function adminAddUser_(data, ctx) {
  var idx = blindIndex(data.email);
  if (findUser_(idx)) {
    throw new ApiError(409, 'This email is already registered. Change it in the list instead.');
  }
  if (data.role === 'resident' && !data.flatNo) {
    throw new ApiError(400, 'Enter the flat number for a resident.');
  }
  var user = newUser_(data.email, {
    role: data.role,
    status: 'approved',
    name: data.name || '',
    flatNo: data.flatNo || '',
    approvedByIdx: ctx.idx
  });
  saveUser_(user);
  audit_(ctx, 'role_change', '', 'ok', { target: user.idx, added: true, role: data.role });
  return { user: publicUser_(user) };
}

/**
 * One-click admin transfer: makes the given email an admin (creating the
 * account if it has never signed in) and optionally removes the current
 * admin's access.
 */
function adminTransferAdmin_(data, ctx) {
  var idx = blindIndex(data.email);
  if (idx === ctx.idx) {
    throw new ApiError(400, 'That is your own account. Enter the new admin\'s email.');
  }
  var target = findUser_(idx);
  if (!target) {
    target = newUser_(data.email, { role: 'admin', status: 'approved', approvedByIdx: ctx.idx });
  } else if (target.role !== 'admin' || target.status !== 'approved') {
    target.role = 'admin';
    target.status = 'approved';
    target.approvedByIdx = ctx.idx;
    target.sessionVersion += 1;
  }
  saveUser_(target);

  if (data.removeMe) {
    var me = findUser_(ctx.idx);
    me.status = 'blocked';
    me.sessionVersion += 1;
    saveUser_(me);
  }
  audit_(ctx, 'role_change', '', 'ok', { transferAdminTo: target.idx, removedSelf: !!data.removeMe });
  return { user: publicUser_(target), removedSelf: !!data.removeMe };
}
