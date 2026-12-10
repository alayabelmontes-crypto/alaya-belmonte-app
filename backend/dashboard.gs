/**
 * Committee dashboard: counts for one financial year (April to March).
 *
 * Only totals leave the server: no names, flats of applicants, phone numbers
 * or form text. Application and complaint counts come from the plain
 * columns; a complaint's category and rating are read from its encrypted
 * payload. Rows that fail their integrity check are left out and counted in
 * `tampered`. The result is cached for a few minutes, because decrypting
 * every complaint of a year takes a moment; `fresh` skips the cache.
 */

var DASHBOARD_CACHE_SECONDS_ = 300;
var DASHBOARD_CACHE_PREFIX_ = 'dash:v1:';

/** IST calendar date (yyyy-MM-dd) of an ISO timestamp. */
function istDateOf_(iso) {
  var t = Date.parse(iso);
  if (isNaN(t)) {
    return '';
  }
  return new Date(t + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/** Sorted [{ key, count }] from a { key: count } map, largest first, then by name. */
function rankCounts_(map, keyName) {
  return Object.keys(map)
    .map(function (k) {
      var o = { count: map[k] };
      o[keyName] = k;
      return o;
    })
    .sort(function (a, b) {
      return b.count - a.count || String(a[keyName]).localeCompare(String(b[keyName]));
    });
}

function zeros12_() {
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

/** data { fy?, fresh? }. Chairman, secretary and admin. */
function dashboard_(data, ctx) {
  var fy = data.fy || currentFy_();
  fyMonths_(fy); // validates the year
  var cache = CacheService.getScriptCache();
  var key = DASHBOARD_CACHE_PREFIX_ + fy;
  if (!data.fresh) {
    var hit = cache.get(key);
    if (hit) {
      return JSON.parse(hit);
    }
  }
  var view = buildDashboard_(fy);
  try {
    cache.put(key, JSON.stringify(view), DASHBOARD_CACHE_SECONDS_);
  } catch (err) {
    console.error('Dashboard not cached: ' + err.message);
  }
  audit_(ctx, 'dashboard_view', '', 'ok', { fy: fy });
  return view;
}

function buildDashboard_(fy) {
  var months = fyMonths_(fy);
  var tampered = 0;

  var apps = { total: 0, byMonth: zeros12_(), byType: {}, pending: 0, approved: 0, rejected: 0 };
  var issues = {
    total: 0, open: 0, resolved: 0, rejected: 0, byMonth: zeros12_(), byCategory: {},
    daysSum: 0, daysCount: 0, ratingSum: 0, rated: 0
  };

  readTable_('Applications').forEach(function (r) {
    var date = istDateOf_(r.created_at);
    if (!date || fyOf_(date) !== fy) {
      return;
    }
    if (!verifyRowMac_('Applications', r)) {
      tampered++;
      return;
    }
    var m = months.indexOf(date.slice(0, 7));
    apps.total++;
    apps.byMonth[m]++;
    apps.byType[r.type] = (apps.byType[r.type] || 0) + 1;

    if (r.type === 'issue') {
      issues.total++;
      issues.byMonth[m]++;
      var status = r.issue_status || 'Pending';
      if (status === 'Resolved') {
        issues.resolved++;
      } else if (status === 'Rejected') {
        issues.rejected++;
      } else {
        issues.open++;
      }
      if (status === 'Resolved' && r.days_taken !== '' && !isNaN(Number(r.days_taken))) {
        issues.daysSum += Number(r.days_taken);
        issues.daysCount++;
      }
      var payload;
      try {
        payload = decryptJson(r.enc_payload);
      } catch (err) {
        tampered++;
        return;
      }
      var category = (payload.fields && payload.fields.category) || 'Other';
      issues.byCategory[category] = (issues.byCategory[category] || 0) + 1;
      var rated = (payload.feedbacks || []).filter(function (f) { return f.resolved && f.rating; });
      if (rated.length) {
        issues.ratingSum += Number(rated[rated.length - 1].rating);
        issues.rated++;
      }
      return;
    }

    if (r.final_status === 'Approved') {
      apps.approved++;
    } else if (r.final_status === 'Rejected') {
      apps.rejected++;
    } else {
      apps.pending++;
    }
  });

  var year = duesYear_(fy);
  tampered += year.tampered;
  var paidByMonth = zeros12_();
  var blocks = {};
  var paidFlatMonths = 0;
  var pendingFlats = 0;
  year.flats.forEach(function (f) {
    var block = f.flatNo.split('-')[0];
    var b = blocks[block] || (blocks[block] = { block: block, flats: 0, paidMonths: 0, pendingFlats: 0 });
    b.flats++;
    f.paid.forEach(function (i) {
      paidByMonth[i]++;
      if (i < year.dueCount) {
        paidFlatMonths++;
        b.paidMonths++;
      }
    });
    if (f.pending > 0) {
      pendingFlats++;
      b.pendingFlats++;
    }
  });

  return {
    fy: fy,
    currentFy: currentFy_(),
    months: months,
    generatedAt: nowIso_(),
    tampered: tampered,
    applications: {
      total: apps.total,
      byMonth: apps.byMonth,
      byType: rankCounts_(apps.byType, 'type'),
      pending: apps.pending,
      approved: apps.approved,
      rejected: apps.rejected
    },
    complaints: {
      total: issues.total,
      open: issues.open,
      resolved: issues.resolved,
      rejected: issues.rejected,
      byMonth: issues.byMonth,
      byCategory: rankCounts_(issues.byCategory, 'category'),
      avgDays: issues.daysCount ? Math.round((issues.daysSum / issues.daysCount) * 10) / 10 : null,
      rated: issues.rated,
      avgRating: issues.rated ? Math.round((issues.ratingSum / issues.rated) * 10) / 10 : null
    },
    dues: {
      flats: year.flats.length,
      dueCount: year.dueCount,
      collected: year.collected,
      amounts: year.amounts,
      paidFlatMonths: paidFlatMonths,
      dueFlatMonths: year.flats.length * year.dueCount,
      pendingFlats: pendingFlats,
      paidByMonth: paidByMonth,
      byBlock: Object.keys(blocks).sort().map(function (k) { return blocks[k]; })
    }
  };
}

/** Forgets cached dashboards (after bulk changes such as a migration). */
function clearDashboardCache_() {
  var cache = CacheService.getScriptCache();
  var fy = currentFy_();
  var start = Number(fy.slice(0, 4));
  for (var y = start; y >= start - 15; y--) {
    cache.remove(DASHBOARD_CACHE_PREFIX_ + y + '-' + ('0' + ((y + 1) % 100)).slice(-2));
  }
}
