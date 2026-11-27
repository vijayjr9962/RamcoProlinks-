require('dotenv').config();

const { cert, getApps, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const firebaseKeyEncoded = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;

if (firebaseKeyEncoded && getApps().length === 0) {
  const serviceAccount = JSON.parse(
    Buffer.from(firebaseKeyEncoded, 'base64').toString('utf8')
  );

  initializeApp({ credential: cert(serviceAccount) });
  console.log('Firebase Admin initialized');
}

async function requireFirebaseAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';

  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Please sign in first.' });
  }

  const idToken = authHeader.slice('Bearer '.length);

  try {
    req.firebaseUser = await getAuth().verifyIdToken(idToken);
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error.message);
    return res.status(401).json({
      message: 'Your sign-in is invalid or expired. Please sign in again.',
    });
  }
}

const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const app = express();
const jwt = require('jsonwebtoken');

app.use(cors()); // Development only
app.use(express.json());

const path = require('path');

app.use(
  '/notification-images',
  express.static(path.join(__dirname, 'notification-images'))
);

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

async function requireAppAdmin(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM app_admins
       WHERE firebase_uid = ? AND active = TRUE
       LIMIT 1`,
      [req.firebaseUser.uid]
    );

    if (rows.length === 0) {
      return res.status(403).json({ message: 'Admin access required.' });
    }

    next();
  } catch (error) {
    console.error('Admin permission check failed:', error.code);
    return res.status(500).json({ message: 'Could not verify admin access.' });
  }
}

app.get('/api/admin/access', requireFirebaseAuth, requireAppAdmin, (_req, res) => {
  return res.json({ isAdmin: true });
});

app.post(
  '/api/admin/chat-quota/reset',
  requireFirebaseAuth,
  requireAppAdmin,
  async (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';

    if (!/^\d{10}$/.test(phone)) {
      return res.status(400).json({ message: 'Enter a 10-digit phone number.' });
    }

    try {
      const [result] = await pool.execute(
        `INSERT INTO chat_quota_resets (phone_number, reset_after_id, admin_uid)
         SELECT ?, (
           SELECT COALESCE(MAX(id), 0)
           FROM chat_conversations
           WHERE phone_number = ?
         ), ?
         WHERE EXISTS (
           SELECT 1 FROM registrations WHERE phone_number = ?
         )`,
        [phone, phone, req.firebaseUser.uid, phone]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: 'No registered user has that phone number.' });
      }

      return res.json({ message: 'Daily chat usage reset.' });
    } catch (error) {
      console.error('Chat quota reset failed:', error.code);
      return res.status(500).json({ message: 'Could not reset daily chat usage.' });
    }
  }
);

app.post(
  '/api/chat/transcribe',
  requireFirebaseAuth,
  express.raw({ type: 'audio/mp4', limit: '2mb' }),
  async (req, res) => {
    if (!req.is('audio/mp4')) {
      return res.status(415).json({ message: 'Send an Android M4A recording.' });
    }

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ message: 'The recording was empty.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_AUDIO_MODEL || process.env.GEMINI_MODEL;
    if (!apiKey || !model) {
      return res.status(503).json({ message: 'Voice transcription needs server setup.' });
    }

    try {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/` +
        `${encodeURIComponent(model)}:generateContent`;

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: [
  'Transcribe the speaker’s words in their original language. Preserve colloquial speech, regional pronunciation, and code-switching between Tamil, Hindi, and English.',
  'Use Tamil script for Tamil words and Devanagari for Hindi words when clear. Keep English app terms such as QR, PDF, coupon, and catalog in English.',
  'Set language by the main language of the sentence. English technical terms alone do not make a Tamil or Hindi sentence English.',
  'Example: "QR work aaga maatingudhu nu" is Tamil and should be transcribed as "QR வேலை செய்ய மாட்டேங்குது".',
  'Example: "Coupon redeem nahi ho raha" is Hindi and should be transcribed as "Coupon redeem नहीं हो रहा".',
  'Example: "The QR code won’t scan" is English.',
  'Use Unknown when the dominant language is unclear. Return an empty transcript if the speech is unintelligible. Preserve ticket commands exactly in meaning. Only transcribe.',
].join(' '),
            }],
          },
          contents: [{
            role: 'user',
            parts: [{
              inlineData: {
                mimeType: 'audio/mp4',
                data: req.body.toString('base64'),
              },
            }],
          }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                transcript: { type: 'STRING' },
                language: {
                  type: 'STRING',
                  enum: ['English', 'Tamil', 'Hindi', 'Unknown'],
                },
              },
              required: ['transcript', 'language'],
            },
          },
        }),
      });

      if (!response.ok) {
        console.error('Voice transcription provider status:', response.status);
        return res.status(502).json({ message: 'Voice transcription is unavailable.' });
      }

      const data = await response.json();
      const text = (data.candidates?.[0]?.content?.parts ?? [])
        .map(part => part.text || '')
        .join('');
      const result = JSON.parse(text);
      const transcript = typeof result.transcript === 'string'
        ? result.transcript.trim()
        : '';

      if (!transcript) {
        return res.status(422).json({ message: 'Please say that again.' });
      }

      const language = ['English', 'Tamil', 'Hindi'].includes(result.language)
        ? result.language
        : 'Unknown';

      return res.json({ transcript, language });
    } catch (error) {
      console.error('Voice transcription failed:', error.name);
      return res.status(502).json({ message: 'Could not transcribe the recording.' });
    }
  }
);

const supportIssues = new Map([
  ['qr_scan', new Set(['camera_not_opening', 'qr_not_recognized'])],
  ['product_catalog', new Set(['catalog_not_loading', 'product_missing'])],
  ['product_pdf', new Set(['pdf_not_opening', 'download_failed'])],
  ['coupon_redemption', new Set(['coupon_rejected', 'redemption_pending'])],
  ['other', new Set(['other_issue'])],
]);

// 1. Submit a support request.
app.post('/api/support-requests', requireFirebaseAuth, async (req, res) => {
  const {
  module: moduleName,
  issue_code: issueCode,
  user_remark: rawRemark = '',
  client_request_id: clientRequestId = null,
} = req.body ?? {};

  if (
  clientRequestId !== null &&
  (typeof clientRequestId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(clientRequestId))
) {
  return res.status(400).json({ message: 'Invalid client request ID.' });
}

  if (!supportIssues.get(moduleName)?.has(issueCode)) {
    return res.status(400).json({
      message: 'Choose a valid issue for the selected module.',
    });
  }

  if (typeof rawRemark !== 'string' || rawRemark.length > 1000) {
  return res.status(400).json({
    message: 'Keep your issue description within 1,000 characters.',
  });
}

const userRemark = rawRemark.trim();

if (moduleName === 'other' && !userRemark) {
  return res.status(400).json({
    message: 'Please describe the issue so the support engineer can help.',
  });
}

  const ownerUid = req.firebaseUser.uid;

  try {
    let result;

    try {
      [result] = await pool.execute(
        `INSERT INTO support_requests
           (owner_uid, module, issue_code, user_remark, client_request_id)
         VALUES (?, ?, ?, ?, ?)`,
        [ownerUid, moduleName, issueCode, userRemark || null, clientRequestId]
      );
    } catch (error) {
      if (!clientRequestId || error.code !== 'ER_DUP_ENTRY') {
        throw error;
      }

      const [rows] = await pool.execute(
        `SELECT CAST(id AS CHAR) AS id, status
         FROM support_requests
         WHERE owner_uid = ? AND client_request_id = ?
         LIMIT 1`,
        [ownerUid, clientRequestId]
      );

      if (!rows[0]) {
        throw error;
      }

      return res.status(200).json({
        id: rows[0].id,
        status: rows[0].status,
      });
    }

    try {
      await notifySupportEngineers(result.insertId);
    } catch (pushError) {
      console.error('Ticket saved, but engineer push failed:', pushError.message);
    }

    return res.status(201).json({
      id: String(result.insertId),
      status: 'received',
    });
  } catch (error) {
    console.error('Could not create support request:', error.code);
    return res.status(500).json({ message: 'Could not submit your request.' });
  }});

// 2. Show the signed-in user's 50 most recent requests.
app.get('/api/support-requests', requireFirebaseAuth, async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT CAST(id AS CHAR) AS id, module, issue_code, status,
              created_at, updated_at,user_remark, resolution_remark
       FROM support_requests
       WHERE owner_uid = ?
       ORDER BY id DESC
       LIMIT 50`,
      [req.firebaseUser.uid]
    );

    return res.json({ requests: rows });
  } catch (error) {
    console.error('Could not list support requests:', error.code);
    return res.status(500).json({ message: 'Could not load your requests.' });
  }
});

// 3. Open one request belonging to the signed-in user.
app.get('/api/support-requests/:id', requireFirebaseAuth, async (req, res) => {
  const { id } = req.params;

  if (!/^[1-9]\d{0,19}$/.test(id)) {
    return res.status(400).json({ message: 'Invalid request number.' });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT CAST(id AS CHAR) AS id, module, issue_code, status,
              created_at, updated_at,user_remark, resolution_remark
       FROM support_requests
       WHERE owner_uid = ? AND id = CAST(? AS UNSIGNED)
       LIMIT 1`,
      [req.firebaseUser.uid, id]
    );

    if (!rows.length) {
      return res.status(404).json({ message: 'Request not found.' });
    }

    return res.json({ request: rows[0] });
  } catch (error) {
    console.error('Could not load support request:', error.code);
    return res.status(500).json({ message: 'Could not load your request.' });
  }
});

// Firebase verifies the login first. Then check the engineer's permission.
async function requireSupportEngineer(req, res, next) {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM support_engineers
       WHERE firebase_uid = ? AND active = 1
       LIMIT 1`,
      [req.firebaseUser.uid]
    );

    if (rows.length === 0) {
      return res.status(403).json({ message: 'Support engineer access required.' });
    }

    return next();
  } catch (error) {
    console.error('Could not check engineer access:', error.code);
    return res.status(500).json({ message: 'Could not check engineer access.' });
  }
}

const engineerOnly = [requireFirebaseAuth, requireSupportEngineer];

// Called once after a successful login.
app.get('/api/support/login-alerts', requireFirebaseAuth, async (req, res) => {
  const uid = req.firebaseUser.uid;

  try {
    // Every user can see their own completed tickets.
    const [closedTickets] = await pool.execute(
      `SELECT CAST(id AS CHAR) AS id
       FROM support_requests
       WHERE owner_uid = ?
         AND status = 'resolved'
         AND closure_seen_at IS NULL
       ORDER BY resolved_at ASC, id ASC
       LIMIT 50`,
      [uid]
    );

    // Only an active support engineer can see the waiting count.
    const [engineers] = await pool.execute(
      `SELECT 1 FROM support_engineers
       WHERE firebase_uid = ? AND active = 1
       LIMIT 1`,
      [uid]
    );

    let waitingCount = 0;
    if (engineers.length > 0) {
      const [rows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM support_requests
         WHERE status = 'received' AND assigned_engineer_uid IS NULL`
      );
      waitingCount = Number(rows[0].total);
    }

    return res.json({ waitingCount, closedTickets });
  } catch (error) {
    console.error('Could not load support login alerts:', error.code);
    return res.status(500).json({ message: 'Could not load support alerts.' });
  }
});

// Called when the user acknowledges the closure popup.
app.post('/api/support/login-alerts/seen', requireFirebaseAuth, async (req, res) => {
  const ids = req.body?.ticketIds;

  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 50 ||
    !ids.every((id) => typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id))
  ) {
    return res.status(400).json({ message: 'Invalid ticket numbers.' });
  }

  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');

  try {
    await pool.execute(
      `UPDATE support_requests
       SET closure_seen_at = CURRENT_TIMESTAMP
       WHERE owner_uid = ?
         AND status = 'resolved'
         AND closure_seen_at IS NULL
         AND id IN (${placeholders})`,
      [req.firebaseUser.uid, ...ids]
    );

    return res.sendStatus(204);
  } catch (error) {
    console.error('Could not acknowledge ticket closures:', error.code);
    return res.status(500).json({ message: 'Could not acknowledge ticket closures.' });
  }
});

app.get('/api/support/engineer-access', ...engineerOnly, (req, res) => {
  return res.sendStatus(204);
});

// Open the engineer inbox.
app.get('/api/support/inbox', ...engineerOnly, async (req, res) => {
  try {
    const [requests] = await pool.execute(
      `SELECT CAST(id AS CHAR) AS id, module, issue_code, status, created_at,user_remark, resolution_remark
       FROM support_requests
       WHERE (status = 'received' AND assigned_engineer_uid IS NULL)
          OR (status = 'in_progress' AND assigned_engineer_uid = ?)
       ORDER BY id DESC`,
      [req.firebaseUser.uid]
    );

    return res.json({ requests });
  } catch (error) {
    console.error('Could not load support inbox:', error.code);
    return res.status(500).json({ message: 'Could not load the support inbox.' });
  }
});

async function sendSupportPushMessages(){
  for (let start = 0; start < messages.length; start += 100) {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages.slice(start, start + 100)),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Expo push returned HTTP ${response.status}`);
    }

    const result = await response.json();
    for (const ticket of result.data ?? []) {
      if (ticket.status === 'error') {
        console.warn('Support push rejected:', ticket.details?.error ?? 'unknown');
      }
    }
  } 
}

async function notifySupportEngineers(requestId) {
  const [devices] = await pool.execute(
    `SELECT DISTINCT d.expo_push_token
     FROM support_engineers AS e
     JOIN device_push_tokens AS d ON d.owner_uid = e.firebase_uid
     WHERE e.active = 1
       AND d.expo_push_token IS NOT NULL
       AND d.expo_push_token <> ''`
  );

  const messages = devices.map(({ expo_push_token }) => ({
    to: expo_push_token,
    title: 'Ramco Prolinks Support',
    body: 'A new support request is waiting for review.',
    sound: 'default',
    channelId: 'default',
    priority: 'high',
    data: {
      type: 'support_request_raised',
      requestId: String(requestId),
    },
  }));

  await sendSupportPushMessages(messages);
}

async function notifySupportRequestOwner(requestId) {
  const [devices] = await pool.execute(
    `SELECT DISTINCT d.expo_push_token
     FROM support_requests AS r
     JOIN device_push_tokens AS d ON d.owner_uid = r.owner_uid
     WHERE r.id = CAST(? AS UNSIGNED) AND r.status = 'resolved'`,
    [requestId]
  );

  const messages = devices.map(({ expo_push_token }) => ({
    to: expo_push_token,
    title: 'Ramco Prolinks',
    body: 'Your support request has been completed.',
    sound: 'default',
    channelId: 'default',
    priority: 'high',
    data: { type: 'support_completed', requestId: String(requestId) },
  }));

  for (let start = 0; start < messages.length; start += 100) {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages.slice(start, start + 100)),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Expo push returned HTTP ${response.status}`);
    }

    const result = await response.json();
    for (const ticket of result.data ?? []) {
      if (ticket.status === 'error') {
        console.warn('Support push rejected:', ticket.details?.error ?? 'unknown');
      }
    }
  }
}

// Take or complete a request.
app.patch('/api/support/inbox/:id', ...engineerOnly, async (req, res) => {
  const { id } = req.params;
  const { action } = req.body ?? {};
  const engineerUid = req.firebaseUser.uid;

  if (!/^[1-9]\d{0,19}$/.test(id) || !['take', 'complete'].includes(action)) {
    return res.status(400).json({ message: 'Invalid request number or action.' });
  }

  try {
    let result;

    if (action === 'take') {
      [result] = await pool.execute(
        `UPDATE support_requests
         SET assigned_engineer_uid = ?, status = 'in_progress'
         WHERE id = CAST(? AS UNSIGNED)
           AND status = 'received'
           AND assigned_engineer_uid IS NULL`,
        [engineerUid, id]
      );
        } else {
const rawRemark = req.body?.engineer_remark ?? req.body?.resolution_remark;
      const engineerRemark =
        typeof rawRemark === 'string' ? rawRemark.trim() : '';

      if (!engineerRemark || engineerRemark.length > 500) {
        return res.status(400).json({
          message: 'Enter an engineer remark between 1 and 500 characters.',
        });
      }

      [result] = await pool.execute(
        `UPDATE support_requests
         SET status = 'resolved',
             engineer_remark = ?,
             resolved_at = CURRENT_TIMESTAMP
         WHERE id = CAST(? AS UNSIGNED)
           AND status = 'in_progress'
           AND assigned_engineer_uid = ?`,
        [engineerRemark, id, engineerUid]
      );
    }

    if (result.affectedRows !== 1) {
      return res.status(409).json({
        message: 'This request changed or is unavailable. Refresh your inbox.',
      });
    }

    if (action === 'complete') {
  try {
    await notifySupportRequestOwner(id);
  } catch (error) {
    console.error('Request completed, but push failed:', error.message);
  }
}

    return res.json({
      id,
      status: action === 'take' ? 'in_progress' : 'resolved',
    });
  } catch (error) {
    console.error('Could not update support request:', error.code);
    return res.status(500).json({ message: 'Could not update the request.' });
  }
});

app.get('/api/chat/history', requireFirebaseAuth, async (req, res) => {
  const verifiedPhone = req.firebaseUser.phone_number;

  if (typeof verifiedPhone !== 'string' || !/^\+91\d{10}$/.test(verifiedPhone)) {
    return res.status(403).json({
      message: 'Sign in with a verified Indian phone number to see your chat history.',
    });
  }

  const phone = verifiedPhone.slice(3);

  try {
    const [rows] = await pool.execute(
      `SELECT question, answer
       FROM chat_conversations
       WHERE phone_number = ?
       ORDER BY id DESC
       LIMIT 100`,
      [phone]
    );

    const messages = rows.reverse().flatMap((row) => [
      { role: 'user', content: row.question },
      { role: 'assistant', content: row.answer },
    ]);

    return res.json({ messages });
  } catch (error) {
    console.error('Could not load chat history:', error.message);
    return res.status(500).json({ message: 'Could not load chat history.' });
  }
});

async function querySalesSummary({ metric, groupBy, year, quarters, country }) {
    const metrics = new Map([
    ['sales_amount', 'ROUND(SUM(SALES), 2)'],
    ['units', 'SUM(QUANTITYORDERED)'],
    ['orders', 'COUNT(DISTINCT ORDERNUMBER)'],
  ]);

  const groups = new Map([
    ['quarter', 'QTR_ID'],
    ['month', 'MONTH_ID'],
    ['country', 'COUNTRY'],
    ['product_line', 'PRODUCTLINE'],
  ]);

  const calculation = metrics.get(metric);
  const groupColumn = groups.get(groupBy);

  if (!calculation || !groupColumn) {
    throw new Error('Unsupported sales calculation or grouping.');
  }

    const conditions = ['1 = 1'];
  const values = [];

  if (year != null) {
    if (!Number.isInteger(year) || year < 1000 || year > 9999) {
      throw new Error('Invalid report year.');
    }
    conditions.push('YEAR_ID = ?');
    values.push(year);
  }

  if (country != null) {
    if (typeof country !== 'string' || !country.trim() || country.length > 100) {
      throw new Error('Invalid report country.');
    }
    conditions.push('LOWER(TRIM(COUNTRY)) = LOWER(?)');
    values.push(country.trim());
  }

  if (quarters !== undefined) {
    if (
      !Array.isArray(quarters) ||
      quarters.length < 1 ||
      quarters.length > 4 ||
      !quarters.every((q) => Number.isInteger(q) && q >= 1 && q <= 4)
    ) {
      throw new Error('Quarters must be numbers from 1 through 4.');
    }

    const placeholders = quarters.map(() => '?').join(', ');
    conditions.push(`QTR_ID IN (${placeholders})`);
    values.push(...quarters);
  }

  const [rows] = await pool.execute(
    `SELECT ${groupColumn} AS group_value, ${calculation} AS result
     FROM kaggle_sales
     WHERE ${conditions.join(' AND ')}
     GROUP BY ${groupColumn}
     ORDER BY ${groupColumn}`,
    values
  );

  return rows;
}

async function planSalesSummary(messages) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: `Interpret the latest sales question using earlier messages for context.
Understand misspellings, English, Tamil, Hindi and mixed-language questions.
Return one JSON object.

For a supported summary, return:
{"metric":"sales_amount","groupBy":"quarter","year":2004,"quarters":[1,4]}

Supported metrics: sales_amount, units, orders.
Supported groupBy values: quarter, month, country, product_line.
Year, country and quarters are optional filters. They can be combined.
A named country is a filter. For a total for one country, use groupBy "country"
and set country to that country's name. For a breakdown by quarter within one
country, use groupBy "quarter" and set country to that country's name.

"Show sales of France for Q4 of 2004" returns:
{"metric":"sales_amount","groupBy":"country","country":"France","year":2004,"quarters":[4]}

"Show sale os France" as a standalone question returns:
{"metric":"sales_amount","groupBy":"country","country":"France"}

For a follow-up, keep filters clearly referenced from the earlier question.
If the user asks for "overall" after discussing France, keep France and remove
the time filters. If they explicitly say "all countries", remove the country filter.
The quarters field is optional. Omit it for a whole year.
For example, "compare Q1 and Q4 sales in 2004" uses quarters [1,4].
"sales by country in 2004" uses groupBy country and omits quarters.

If the year or metric is unclear, return {"question":"a short clarification"}.
If the request needs filters, rankings or calculations this summary cannot express,
return {"question":"a short explanation of what is supported"}.
Never silently drop a requested filter. Never return SQL or calculated figures.`,
          }],
        },
        contents: [{
          role: 'user',
          parts: [{ text: JSON.stringify(messages) }],
        }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini sales planning failed (${response.status}).`);
  }

  const data = await response.json();
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((part) => part.text || '')
    .join('');

  return JSON.parse(text);
}

async function classifyChatQuestion(messages, language) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: `Classify the user's latest question for the Ramco Prolinks app.
Understand typos, informal grammar, English, Tamil, Hindi, and mixed-language questions.
Use earlier messages only to understand references in the latest question.
Interpret colloquial Tamil, Hindi, and English, including Tamil and Hindi written in Latin letters. English app terms can appear inside Tamil or Hindi sentences.
- "QR work aaga maatingudhu nu" means QR scanning is not working. Intent: app_help.
- "PDF open aagala" means the product PDF will not open. Intent: app_help.
- "Coupon redeem nahi ho raha" means coupon redemption is failing. Intent: app_help.
When the issue is clear, give a useful troubleshooting step. For QR problems, ask whether the camera fails to open or the code fails to scan if the user has not said which.
Choose exactly one label:
- total_sales: asks for the overall sales amount across the entire dataset, without filters.
- other_sales: any sales question about a named country, year, quarter, product
  line, or another breakdown outside the specific monthly reports. A follow-up
  such as "overall sales" about a named country also belongs here.
- last_two_months: show or compare sales for the previous two completed calendar months. Examples: "last two month?", "compar last two months sales data", "did sales go up last month compared to the month before?".
- latest_two_data_months: show or compare sales for the latest two months with records in the dataset. Example: "compare the latest two months in my data".
- other_sales: sales questions outside the supported reports. A comparison covered by either two-month label above belongs to that label.
- last_month: asks for sales in the single previous completed calendar month. Examples: "our last month sales", "last mnth sale", "how much did we sell last month?".
- last_two_months: asks for sales in the previous two completed calendar months. Examples: "show last two month sales", "last 2 mnth sale", "past two months sales".
- latest_two_data_months: explicitly asks for the latest two months available in the dataset, even if the data is historical.
- other_sales: asks for any other sales breakdown, filter, comparison, or calculation.
Example: "last 2 mnth sale" means last_two_months.
Return a JSON object with intent and reply.
For app_help, answer the latest question in ${language}.
Help only with QR scanning, the product catalog, product PDFs, and coupon redemption.
Use simple words. Do not invent prices, coupon rules, or account details.
For clarify, ask one short clarification in ${language}.
For unrelated, briefly describe the supported topics in ${language}.
For any sales intent, set reply to an empty string.`,
          }],
        },
        contents: [{
          role: 'user',
          parts: [{ text: JSON.stringify(messages) }],
        }],
        generationConfig: {
  temperature: 0,
  responseMimeType: 'application/json',
  responseJsonSchema: {
    type: 'object',
    properties: {
      intent: {
        type: 'string',
        enum: [
          'total_sales', 'last_month', 'last_two_months',
          'latest_two_data_months', 'other_sales',
          'app_help', 'clarify', 'unrelated',
        ],
      },
      reply: { type: 'string' },
    },
    required: ['intent', 'reply'],
  },
},
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini classification failed with status ${response.status}`);
  }

  const data = await response.json();
const text = data.candidates?.[0]?.content?.parts
  ?.filter((part) => !part.thought)
  .map((part) => part.text || '')
  .join('');

const decision = JSON.parse(text || '{}');
return {
  intent: decision.intent,
  reply: typeof decision.reply === 'string' ? decision.reply.trim() : '',
};
}

app.post('/api/chat', requireFirebaseAuth, async (req, res) => {  
const { messages, language } = req.body ?? {};

if (!['English', 'Tamil', 'Hindi'].includes(language)) {
  return res.status(400).json({
    message: 'Please choose English, Tamil, or Hindi before sending a question.',
  });
}
const firebasePhone = req.firebaseUser.phone_number;

if (
  typeof firebasePhone !== 'string' ||
  !/^\+91\d{10}$/.test(firebasePhone)
) {
  return res.status(403).json({
    message: 'A verified Indian phone number is required.',
  });
}

const phone = firebasePhone.slice(3);

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ message: 'Send a chat message first.' });
  }

  const safeMessages = messages.slice(-12);
  const isValid = safeMessages.every(
    (item) =>
      item &&
      ['user', 'assistant'].includes(item.role) &&
      typeof item.content === 'string' &&
      item.content.trim().length > 0 &&
      item.content.length <= 2000
  );

  if (!isValid) {
    return res.status(400).json({ message: 'One of the chat messages is invalid.' });
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      message: 'The Gemini assistant is not set up on the server yet.',
    });
  }

  const dailyLimit = Math.max(1, Number(process.env.CHAT_DAILY_LIMIT) || 100);

  try {
    const [usageRows] = await pool.execute(
  `SELECT COUNT(*) AS used
   FROM chat_conversations
   WHERE phone_number = ?
     AND id > COALESCE((
       SELECT MAX(reset_after_id)
       FROM chat_quota_resets
       WHERE phone_number = ?
     ), 0)
     AND created_at >= CONVERT_TZ(
       CONCAT(DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')), ' 00:00:00'),
       '+05:30',
       '+00:00'
     )`,
  [phone, phone]
);
    const usedToday = Number(usageRows[0]?.used ?? 0);
    if (usedToday >= dailyLimit) {
      return res.status(429).json({
        message: `You have reached your limit of ${dailyLimit} questions for today.`,
      });
    }

    const latestMessage = safeMessages[safeMessages.length - 1];
const question = latestMessage.content.trim();

if (latestMessage.role !== 'user') {
  return res.status(400).json({ message: 'Send a user question first.' });
}

const { intent, reply: appReply } =
  await classifyChatQuestion(safeMessages, language);

if (intent === 'clarify') {
  if (!appReply) {
    return res.status(502).json({ message: 'The AI returned an empty reply.' });
  }
  return res.json({ reply: appReply });
}



if (['total_sales', 'last_month', 'last_two_months', 'latest_two_data_months', 'other_sales'].includes(intent)) {
    const [allowedUsers] = await pool.execute(
    `SELECT 1 FROM report_access
     WHERE phone_number = ? AND can_view_reports = 1
     LIMIT 1`,
    [phone]
  );

  if (allowedUsers.length === 0) {
    return res.status(403).json({
      message: 'Your account does not have access to sales reports.',
    });
  }
if (intent === 'other_sales') {
  const plan = await planSalesSummary(safeMessages);

  if (typeof plan?.question === 'string' && plan.question.trim()) {
    return res.json({ reply: plan.question.trim() });
  }

  const rows = await querySalesSummary(plan);
  const format = (value) => Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: plan.metric === 'sales_amount' ? 2 : 0,
    maximumFractionDigits: plan.metric === 'sales_amount' ? 2 : 0,
  });

  const label = (value) => {
    if (plan.groupBy === 'quarter') return `Q${value}`;
    if (plan.groupBy === 'month') return `Month ${value}`;
    return String(value ?? 'Unspecified');
  };

  const metricName = {
    sales_amount: 'Sales',
    units: 'Units',
    orders: 'Distinct orders',
  }[plan.metric];

  const lines = rows.map((row) =>
    `${label(row.group_value)}: ${row.result == null ? 'No value recorded' : format(row.result)}`
  );

  // For a two-quarter question, show missing periods explicitly.
  if (plan.groupBy === 'quarter' && plan.quarters?.length === 2) {
    const [first, second] = plan.quarters;
    const findQuarter = (q) => rows.find((row) => Number(row.group_value) === q);
    const a = findQuarter(first);
    const b = findQuarter(second);

    for (const q of new Set(plan.quarters)) {
      if (!findQuarter(q)) lines.push(`Q${q}: No data recorded`);
    }

    if (first !== second && a?.result != null && b?.result != null) {
      const difference = Number(b.result) - Number(a.result);
      const direction = difference > 0 ? 'higher' : 'lower';
      lines.push(difference === 0
        ? `Q${second} and Q${first} were equal.`
        : `Q${second} was ${format(Math.abs(difference))} ${direction} than Q${first}.`);
    }
  }

    const scope = [
    plan.country?.trim(),
    plan.year ?? 'all years',
    ...(plan.quarters ?? []).map((q) => `Q${q}`),
  ].filter(Boolean).join(', ');

  const reply = lines.length
    ? `${metricName} (${scope})\n${lines.join('\n')}`
    : `No matching sales records for ${scope}.`;

  await pool.execute(
    `INSERT INTO chat_conversations (phone_number, question, answer)
     VALUES (?, ?, ?)`,
    [phone, question, reply]
  );

  return res.json({ reply });
}
 let reply;

const formatSales = (amount) =>
  Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

if (intent === 'total_sales') {
  const [rows] = await pool.execute(`
    SELECT COUNT(*) AS row_count, ROUND(SUM(SALES), 2) AS total
    FROM kaggle_sales
    WHERE SALES IS NOT NULL
  `);

  const { row_count, total } = rows[0];
  reply = total == null
    ? 'There are no recorded sales amounts.'
    : `Total sales across all order statuses are ${formatSales(total)} across ${row_count} rows.`;
} else {
  let rows;

  if (intent === 'latest_two_data_months') {
    [rows] = await pool.execute(`
      SELECT YEAR_ID AS yr, MONTH_ID AS mo, ROUND(SUM(SALES), 2) AS total
      FROM kaggle_sales
      WHERE SALES IS NOT NULL
        AND YEAR_ID IS NOT NULL
        AND MONTH_ID BETWEEN 1 AND 12
      GROUP BY YEAR_ID, MONTH_ID
      ORDER BY YEAR_ID DESC, MONTH_ID DESC
      LIMIT 2
    `);
    rows.reverse();
  } else {
    // Use India's calendar and exclude the current, incomplete month.
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric',
    }).formatToParts(new Date());

    const year = Number(parts.find((p) => p.type === 'year').value);
    const month = Number(parts.find((p) => p.type === 'month').value);

const offsets = intent === 'last_month' ? [1] : [2, 1];
const months = offsets.map((offset) => { 
       const date = new Date(Date.UTC(year, month - 1 - offset, 1));
      return [date.getUTCFullYear(), date.getUTCMonth() + 1];
    });

    const [found] = await pool.execute(`
      SELECT YEAR_ID AS yr, MONTH_ID AS mo, ROUND(SUM(SALES), 2) AS total
      FROM kaggle_sales
      WHERE SALES IS NOT NULL
AND (${months.map(() => '(YEAR_ID = ? AND MONTH_ID = ?)').join(' OR ')})
      GROUP BY YEAR_ID, MONTH_ID
      
    `, months.flat());

    rows = months.map(([yr, mo]) =>
      found.find((row) => Number(row.yr) === yr && Number(row.mo) === mo)
      ?? { yr, mo, total: null }
    );
  }

  reply = rows.length
    ? rows.map(({ yr, mo, total }) => {
        const label = `${yr}-${String(mo).padStart(2, '0')}`;
        return `${label}: ${total == null ? 'No sales data recorded' : formatSales(total)}`;
      }).join('\n')
    : 'There are no recorded monthly sales amounts.';
}

  await pool.execute(
    `INSERT INTO chat_conversations (phone_number, question, answer)
     VALUES (?, ?, ?)`,
    [phone, question, reply]
  );

  return res.json({ reply });
}

    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const aiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
      method: 'POST',
      headers: {
        'x-goog-api-key': process.env.GEMINI_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
text: [
  'You are the Ramco Prolinks in-app assistant.',
  `Write every reply in ${language}, even if the user asks in another language.`,
  'Use Tamil script for Tamil and Devanagari script for Hindi.',
  'Keep product names, file names, and exact app button labels as written.',
  'Help only with QR scanning, the product catalog, product PDFs, and coupon redemption.',
  'If the question is outside these modules, explain that politely in the selected language.',
  'Use simple words. Do not invent prices, coupon rules, or account details.',
  'If you do not know the answer, say so in the selected language.',
].join(' '),
          }],
        },
        contents: safeMessages.map((item) => ({
          role: item.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: item.content.trim() }],
        })),
        generationConfig: { maxOutputTokens: 400 },
      }),
      }
    );

    const data = await aiResponse.json();
    if (!aiResponse.ok) {
      console.error(
        'Gemini chat request failed:',
        aiResponse.status,
        data.error?.message || 'No error details returned.'
      );
      return res.status(502).json({ message: 'The AI assistant could not reply.' });
    }

    const reply = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n')
      .trim();

    if (!reply) {
      return res.status(502).json({ message: 'The AI returned an empty reply.' });
    }

    const lastUserMessage = [...safeMessages]
      .reverse()
      .find((item) => item.role === 'user');
    if (!lastUserMessage) {
      return res.status(400).json({ message: 'Send a user message first.' });
    }

   await pool.execute(
  `INSERT INTO chat_conversations (phone_number, question, answer)
   VALUES (?, ?, ?)`,
  [phone, lastUserMessage.content.trim(), reply]
);

    return res.json({ reply });
  } catch (error) {
    console.error('Could not contact Gemini:', error.message);
    return res.status(502).json({ message: 'Could not contact the AI assistant.' });
  }
});

app.delete('/api/device-push-tokens', requireFirebaseAuth, async (req, res) => {
  const token = req.body?.expoPushToken;

  if (typeof token !== 'string' || !token.trim()) {
    return res.status(400).json({ message: 'A device token is required.' });
  }

  try {
    await pool.execute(
      `DELETE FROM device_push_tokens
       WHERE owner_uid = ? AND expo_push_token = ?`,
      [req.firebaseUser.uid, token]
    );
    return res.sendStatus(204);
  } catch (error) {
    console.error('Could not unlink device:', error.code);
    return res.status(500).json({ message: 'Could not unlink this device.' });
  }
});

app.post('/api/device-push-tokens', requireFirebaseAuth, async (req, res) => {  const { phone, expoPushToken } = req.body ?? {};

  if (
    typeof phone !== 'string' ||
    !/^\d{10}$/.test(phone) ||
    typeof expoPushToken !== 'string' ||
    !expoPushToken.startsWith('ExponentPushToken[')
  ) {
    return res.status(400).json({ message: 'Invalid phone or push token.' });
  }

  const verifiedPhone = req.firebaseUser.phone_number;

if (verifiedPhone !== `+91${phone}`) {
  return res.status(403).json({
    message: 'The verified phone number does not match.',
  });
}

  try {
    await pool.execute(
  `INSERT INTO device_push_tokens (phone_number, expo_push_token, owner_uid)
   VALUES (?, ?, ?)
   ON DUPLICATE KEY UPDATE
     phone_number = ?,
     owner_uid = ?,
     updated_at = CURRENT_TIMESTAMP`,
  [phone, expoPushToken, req.firebaseUser.uid, phone, req.firebaseUser.uid]
);

    return res.status(201).json({ message: 'Push token saved.' });
  } catch (error) {
  console.error('Could not save push token:', error.message);
return res.status(500).json({
  message: 'Could not save push token.',
  details: error.message,
});
  }
});

let pushCheckRunning = false;

async function sendDuePushNotifications() {
  if (pushCheckRunning) return;
  pushCheckRunning = true;

  try {
    const [dueNotifications] = await pool.execute(
      `SELECT id, title, message
       FROM notifications
       WHERE valid_from <= NOW()
         AND valid_to >= NOW()
         AND push_sent_at IS NULL
       ORDER BY id ASC`
    );

    for (const notification of dueNotifications) {
      const [tokenRows] = await pool.execute(
        'SELECT expo_push_token FROM device_push_tokens'
      );

      if (tokenRows.length === 0) {
        console.log('No registered devices to notify yet.');
        continue;
      }

      const messages = tokenRows.map((row) => ({
        to: row.expo_push_token,
        sound: 'default',
        title: notification.title,
        body: notification.message,
        data: { notificationId: notification.id },
      }));

      let allBatchesSucceeded = true;

      // Expo accepts up to 100 messages per request.
      for (let start = 0; start < messages.length; start += 100) {
        const batch = messages.slice(start, start + 100);

        const response = await fetch(
          'https://exp.host/--/api/v2/push/send',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(batch),
          }
        );

        const result = await response.json();
        const tickets = Array.isArray(result.data)
          ? result.data
          : [result.data];

        if (
          !response.ok ||
          tickets.length !== batch.length ||
          tickets.some((ticket) => ticket?.status !== 'ok')
        ) {
          allBatchesSucceeded = false;
          console.error('Expo push send failed:', result);
        }
      }

      if (allBatchesSucceeded) {
        await pool.execute(
          'UPDATE notifications SET push_sent_at = NOW() WHERE id = ?',
          [notification.id]
        );
        console.log(`Push sent for notification ${notification.id}`);
      }
    }
  } catch (error) {
    console.error('Could not send due push notifications:', error.message);
  } finally {
    pushCheckRunning = false;
  }
}

// Check for an existing phone number before moving to the OTP screen
app.post('/api/registrations/check-phone', async (req, res) => {
  const { phone } = req.body ?? {};

  if (typeof phone !== 'string' || !/^\d{10}$/.test(phone)) {
    return res.status(400).json({
      message: 'Enter a valid 10-digit phone number.',
    });
  }

  try {
    const [rows] = await pool.execute(
      'SELECT id FROM registrations WHERE phone_number = ? LIMIT 1',
      [phone]
    );

    return res.json({ exists: rows.length > 0 });
  } catch (error) {
    console.error('Could not check phone number:', error.message);
    return res.status(500).json({
      message: 'Could not check the phone number.',
    });
  }
});

// Save registration after OTP verification
app.post('/api/registrations', requireFirebaseAuth, async (req, res) => {  const { name, phone, category, pincode } = req.body ?? {};

  const submittedPhone = String(req.body.phone || '').replace(/\D/g, '');
const verifiedPhone = req.firebaseUser.phone_number;

if (
  submittedPhone.length !== 10 ||
  verifiedPhone !== `+91${submittedPhone}`
) {
  return res.status(403).json({
    message: 'The verified phone number must match the registration phone number.',
  });
}

  if (
    typeof name !== 'string' || !name.trim() ||
    typeof phone !== 'string' || !/^\d{10}$/.test(phone) ||
    typeof category !== 'string' || !category.trim() ||
    typeof pincode !== 'string' || !/^\d{6}$/.test(pincode)
  ) {
    return res.status(400).json({
      message: 'Please check the registration details.',
    });
  }

  try {
    await pool.execute(
      `INSERT INTO registrations (name, phone_number, category, pincode)
       VALUES (?, ?, ?, ?)`,
      [name.trim(), phone, category.trim(), pincode]
    );

    return res.status(201).json({
      message: 'Registration successful.',
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'This phone number is already registered.',
      });
    }

    console.error('Could not save registration:', error.message);
    return res.status(500).json({
      message: 'Could not save registration.',
    });
  }
});

app.post('/api/coupons/redeem', async (req, res) => {
  const { code, phone } = req.body ?? {};

  if (
    typeof code !== 'string' || !code.trim() ||
    typeof phone !== 'string' || !/^\d{10}$/.test(phone)
  ) {
    return res.status(400).json({
      message: 'A coupon code and valid 10-digit phone number are required.',
    });
  }

  let connection;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [coupons] = await connection.execute(
      'SELECT id, status FROM coupons WHERE code = ? FOR UPDATE',
      [code.trim()]
    );

    if (coupons.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Coupon code was not found.' });
    }

    if (coupons[0].status === 'redeemed') {
      await connection.rollback();
      return res.status(409).json({ message: 'This coupon was already redeemed.' });
    }

    await connection.execute(
      `UPDATE coupons
       SET status = 'redeemed',
           redeemed_by_phone = ?,
           redeemed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [phone, coupons[0].id]
    );

    await connection.commit();
    return res.json({ message: 'Coupon redeemed successfully.' });
  } catch (error) {
    if (connection) await connection.rollback();

    console.error('Could not redeem coupon:', error.message);
    return res.status(500).json({ message: 'Could not redeem the coupon.' });
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/documents/:id', async (req, res) => {
  const documentId = Number(req.params.id);

  if (!Number.isInteger(documentId) || documentId < 1) {
    return res.status(400).json({ message: 'Invalid document ID.' });
  }

  try {
    const [rows] = await pool.execute(
      'SELECT file_name, pdf_base64 FROM documents WHERE id = ?',
      [documentId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'PDF not found.' });
    }

    return res.json({
      fileName: rows[0].file_name,
      pdfBase64: rows[0].pdf_base64,
    });
  } catch (error) {
    console.error('Could not fetch PDF:', error.message);
    return res.status(500).json({ message: 'Could not fetch the PDF.' });
  }
});

app.get('/api/documents/:id/pdf', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT pdf_base64 FROM documents WHERE id = ?',
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).send('PDF not found.');
    }

    const base64 = String(rows[0].pdf_base64)
      .replace(/^data:application\/pdf;base64,/i, '')
      .replace(/\s/g, '');

    const pdfBytes = Buffer.from(base64, 'base64');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="catalog.pdf"');
    return res.send(pdfBytes);
  } catch (error) {
    console.error('Could not load PDF:', error.message);
    return res.status(500).send('Could not load PDF.');
  }
});

app.get('/pdf-viewer/:id', (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).send('Invalid document ID.');
  }

  res.type('html').send(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { margin: 0; padding: 12px; background: #525659; }
    canvas { display: block; max-width: 100%; height: auto; margin: 0 auto 12px; }
    #message { color: white; font: 16px Arial; text-align: center; }
  </style>
</head>
<body>
  <div id="message">Loading PDF…</div>
  <div id="pages"></div>

  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <script>
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    pdfjsLib.getDocument('/api/documents/${id}/pdf').promise
      .then(async (pdf) => {
        document.getElementById('message').textContent = '';

        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          const page = await pdf.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1.25 });
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');

          canvas.width = viewport.width;
          canvas.height = viewport.height;
          document.getElementById('pages').appendChild(canvas);

          await page.render({ canvasContext: context, viewport }).promise;
        }
      })
      .catch((error) => {
        document.getElementById('message').textContent =
          'Could not display PDF: ' + error.message;
      });
  </script>
</body>
</html>`);
});

app.get('/api/documents', async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, title, file_name FROM documents ORDER BY id DESC'
    );

    res.json(rows);
  } catch (error) {
    console.error('Could not list PDFs:', error.message);
    res.status(500).json({ message: 'Could not load the PDF list.' });
  }
});

app.get('/api/documents', async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, title, file_name FROM documents ORDER BY id'
    );

    res.json(rows);
  } catch (error) {
    console.error('Could not list PDFs:', error.message);
    res.status(500).json({ message: 'Could not load the PDF list.' });
  }
});

app.get('/api/notifications', async (_req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT id, title, message, created_at, image_url
       FROM notifications
        WHERE valid_from <= NOW()
        AND valid_to >= NOW()
       ORDER BY created_at DESC
       LIMIT 50`
    );

    res.json(rows);
  } catch (error) {
    console.error('Could not load notifications:', error.message);
    res.status(500).json({ message: 'Could not load notifications.' });
  }
});

function requireLogin(req, res, next) {
  const authorization = req.get('Authorization') || '';
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : '';

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Please log in again.' });
  }
}

const port = Number(process.env.PORT) || 3000;

async function startServer() {
  try {
    await pool.query('SELECT 1');

    app.listen(port, '0.0.0.0', () => {
      console.log(`Ramco Prolinks API is running on port ${port}`);

      sendDuePushNotifications();
      setInterval(sendDuePushNotifications, 10000);  
    });
  } catch (error) {
    console.error(
      'Could not connect to MySQL. Check that MySQL is running and server/.env is correct.'
    );
    console.error(error.message);
    process.exit(1);
  }
}

startServer();