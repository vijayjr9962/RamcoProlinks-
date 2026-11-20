require('dotenv').config();

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function main() {
  const [title, fileName, base64Path] = process.argv.slice(2);

  if (!title || !fileName || !base64Path) {
    throw new Error(
      'Usage: node add-pdf.js "Title" "file.pdf" "pdfs/file-base64.txt"'
    );
  }

  const pdfBase64 = fs
    .readFileSync(path.join(__dirname, base64Path), 'utf8')
    .replace(/^data:application\/pdf;base64,/i, '')
    .replace(/\s/g, '');

  if (!pdfBase64) {
    throw new Error('The Base64 text file is empty.');
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  try {
    await connection.execute(
      'INSERT INTO documents (title, file_name, pdf_base64) VALUES (?, ?, ?)',
      [title, fileName, pdfBase64]
    );

    console.log(`Saved "${title}" to MySQL.`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('Could not save PDF:', error.message);
  process.exit(1);
});