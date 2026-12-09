/**
 * Rate limiting with CacheService counters (fixed windows). Counters are
 * approximate under heavy concurrency, which is fine for abuse protection.
 */

var RATE_LIMITS = {
  /** Any API call by a signed-in user. */
  api: { limit: 60, windowSec: 60 },
  /** Sign-ins per account. */
  login: { limit: 5, windowSec: 600 },
  /** File uploads per user (Phase 3). */
  upload: { limit: 10, windowSec: 3600 },
  /** All sign-in attempts together (protects the URL Fetch quota). */
  loginGlobal: { limit: 300, windowSec: 600 },
  /** Export calls per user (Excel pages and backup parts). */
  export: { limit: 400, windowSec: 3600 },
  /** Calls that need no session (ping), all callers together. */
  publicGlobal: { limit: 600, windowSec: 60 }
};

function rateLimit_(bucket, id) {
  var rule = RATE_LIMITS[bucket];
  if (!rule) {
    throw new Error('Unknown rate limit bucket ' + bucket);
  }
  var cache = CacheService.getScriptCache();
  var windowNo = Math.floor(Date.now() / 1000 / rule.windowSec);
  var key = 'rl:' + bucket + ':' + id + ':' + windowNo;
  var count = Number(cache.get(key) || 0) + 1;
  if (count > rule.limit) {
    throw new ApiError(429, 'Too many requests. Please wait a few minutes and try again.');
  }
  cache.put(key, String(count), rule.windowSec + 5);
}
