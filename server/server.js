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

app.post('/api/chat', requireFirebaseAuth, async (req, res) => {  const { messages } = req.body ?? {};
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

  const dailyLimit = Math.max(1, Number(process.env.CHAT_DAILY_LIMIT) || 20);

  try {
    const [usageRows] = await pool.execute(
  `SELECT COUNT(*) AS used
   FROM chat_conversations
   WHERE phone_number = ?
     AND created_at >= CONVERT_TZ(
       CONCAT(
         DATE(CONVERT_TZ(UTC_TIMESTAMP(), '+00:00', '+05:30')),
         ' 00:00:00'
       ),
       '+05:30',
       '+00:00'
     )`,
  [phone]
);
    const usedToday = Number(usageRows[0]?.used ?? 0);
    if (usedToday >= dailyLimit) {
      return res.status(429).json({
        message: `You have reached your limit of ${dailyLimit} questions for today.`,
      });
    }

    const latestMessage = safeMessages[safeMessages.length - 1];
const question = latestMessage.content.trim();

const isTotalSalesQuestion =
  latestMessage.role === 'user' &&
  /^(?:(?:what (?:are|were|is|was)|show(?: me)?) (?:our |the )?)?total sales[?!.]*$/i.test(question);

if (isTotalSalesQuestion) {
  // `phone` comes from the verified Firebase token earlier in this route.
  const [allowedUsers] = await pool.execute(
    `SELECT 1
     FROM report_access
     WHERE phone_number = ? AND can_view_reports = 1
     LIMIT 1`,
    [phone]
  );

  if (allowedUsers.length === 0) {
    return res.status(403).json({
      message: 'Your account does not have access to sales reports.',
    });
  }

  const [reportRows] = await pool.execute(
    `SELECT COUNT(*) AS rows_with_sales, ROUND(SUM(SALES), 2) AS total_sales
     FROM kaggle_sales
     WHERE SALES IS NOT NULL`
  );

  const { rows_with_sales, total_sales } = reportRows[0];
  const reply = total_sales == null
    ? 'There are no recorded sales amounts yet.'
    : `Total sales across all order statuses are ${Number(total_sales).toLocaleString(
        'en-IN',
        { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      )}, based on ${rows_with_sales} rows.`;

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
            text: 'You are the Ramco Prolinks in-app assistant. Answer only questions directly related to these app modules: (1) scanning QR codes, (2) browsing the product catalog, (3) opening or downloading product PDFs, and (4) coupon redemption. You may explain how to use these modules and help troubleshoot them. If a question is not about one of these four modules, politely say you can only help with those modules. Use simple words. Do not invent product information, prices, coupon rules, or account details. If you do not know an answer about a module, say so clearly.',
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
      `INSERT INTO device_push_tokens (phone_number, expo_push_token)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE
         phone_number = VALUES(phone_number),
         updated_at = CURRENT_TIMESTAMP`,
      [phone, expoPushToken]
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
