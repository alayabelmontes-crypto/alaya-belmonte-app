/**
 * Web app entry point. Every request is:
 *   POST, Content-Type: text/plain (avoids the CORS preflight), body {action, token, data}
 * Every response is JSON:
 *   { ok: true, data: ... }  or  { ok: false, error: { code, message } }
 *
 * Error codes follow HTTP meanings (400, 401, 403, 404, 409, 413, 429, 500).
 * Apps Script always answers HTTP 200, so the client must read `ok`/`error.code`.
 */

/**
 * Action registry. Each entry: { auth: boolean, handler: function(data, ctx) }.
 * Later phases register more actions (login, submitApplication, ...).
 */
var ACTIONS = {
  ping: {
    auth: false,
    handler: function () {
      return { pong: true, apiVersion: CONFIG.API_VERSION };
    }
  }
};

function doPost(e) {
  try {
    var request = parseRequest_(e);
    var action = ACTIONS[request.action];
    if (!action || !Object.prototype.hasOwnProperty.call(ACTIONS, request.action)) {
      throw new ApiError(400, 'Unknown action.');
    }
    if (action.auth) {
      // Session checks are added in Phase 2. Until then no authenticated action is registered.
      throw new ApiError(401, 'Please sign in.');
    }
    var result = action.handler(request.data, { token: request.token });
    return jsonOut_({ ok: true, data: result === undefined ? null : result });
  } catch (err) {
    return jsonOut_({ ok: false, error: toClientError_(err) });
  }
}

/** GET is not used by the app. Return a minimal, information-free answer. */
function doGet() {
  return jsonOut_({ ok: false, error: { code: 405, message: 'Use POST.' } });
}

/** Parses and shape-checks the request body. */
function parseRequest_(e) {
  if (!e || !e.postData || typeof e.postData.contents !== 'string') {
    throw new ApiError(400, 'Bad request.');
  }
  if (e.postData.contents.length > CONFIG.MAX_BODY_BYTES) {
    throw new ApiError(413, 'Request is too large.');
  }
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (parseErr) {
    throw new ApiError(400, 'Bad request.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (typeof body.action !== 'string' || !/^[a-zA-Z]{1,40}$/.test(body.action)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (body.token !== undefined && body.token !== null && (typeof body.token !== 'string' || body.token.length > 2048)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (body.data !== undefined && body.data !== null && (typeof body.data !== 'object' || Array.isArray(body.data))) {
    throw new ApiError(400, 'Bad request.');
  }
  return { action: body.action, token: body.token || null, data: body.data || {} };
}

/**
 * Converts any thrown value into a safe client error. Details of unexpected
 * errors are logged server-side only; the client never sees stack traces.
 */
function toClientError_(err) {
  if (err instanceof ApiError) {
    return { code: err.code, message: err.message };
  }
  console.error('Unhandled error: ' + (err && err.stack ? err.stack : String(err)));
  return { code: 500, message: 'Something went wrong. Please try again.' };
}
