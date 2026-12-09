/**
 * Supervisor screen: approved vehicle sticker applications only.
 * The supervisor sees the application number, flat number and vehicle
 * details, and nothing else: no names, mobile numbers, emails, documents or
 * other application types. Sets the sticker status (Pending / Issued) and a remark.
 */

var STICKER_STATUSES = ['Pending', 'Issued'];

function stickerView_(app) {
  var f = app.payload.fields || {};
  return {
    appNo: app.row.app_no,
    flatNo: app.payload.applicant.flatNo,
    vehicleType: f.vehicleType || '',
    vehicleNumber: f.vehicleNumber || '',
    makeModel: f.makeModel || '',
    colour: f.colour || '',
    stickerStatus: app.row.sticker_status || 'Pending',
    supervisorRemarks: app.payload.supervisorRemarks || '',
    approvedAt: app.payload.approvedAt || app.row.updated_at,
    issuedAt: app.payload.stickerIssuedAt || ''
  };
}

function supervisorList_(data, ctx) {
  var rows = readTable_('Applications').filter(function (r) {
    return r.type === 'vehicleSticker' && r.final_status === 'Approved' &&
      (!data.stickerStatus || (r.sticker_status || 'Pending') === data.stickerStatus);
  });
  var items = [];
  rows.forEach(function (r) {
    try {
      items.push(stickerView_(appFromRow_(r)));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
    }
  });
  // Waiting stickers first (oldest approval first), then issued (newest first).
  items.sort(function (a, b) {
    if (a.stickerStatus !== b.stickerStatus) {
      return a.stickerStatus === 'Pending' ? -1 : 1;
    }
    return a.stickerStatus === 'Pending'
      ? String(a.approvedAt).localeCompare(String(b.approvedAt))
      : String(b.issuedAt).localeCompare(String(a.issuedAt));
  });
  audit_(ctx, 'view', '', 'ok', { screen: 'stickers', count: items.length });
  return { items: items };
}

function updateSticker_(data, ctx) {
  var app = loadApp_(data.appNo);
  if (app.row.type !== 'vehicleSticker' || app.row.final_status !== 'Approved') {
    // Same answer for "does not exist" and "not yours to see".
    throw new ApiError(404, 'Sticker application not found.');
  }
  var changes = {};
  if ((app.row.sticker_status || 'Pending') !== data.stickerStatus) {
    changes.status = { from: app.row.sticker_status, to: data.stickerStatus };
    app.row.sticker_status = data.stickerStatus;
    app.payload.stickerIssuedAt = data.stickerStatus === 'Issued' ? nowIso_() : '';
  }
  if (data.remarks !== undefined && data.remarks !== (app.payload.supervisorRemarks || '')) {
    app.payload.supervisorRemarks = data.remarks;
    changes.remarks = true;
  }
  if (Object.keys(changes).length) {
    addHistory_(app, ctx, 'sticker', 'Sticker: ' + app.row.sticker_status);
    saveApp_(app);
    audit_(ctx, 'update_sticker', app.row.app_no, 'ok', changes);
  }
  return stickerView_(app);
}
