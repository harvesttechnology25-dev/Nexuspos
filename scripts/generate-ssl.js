import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';

const certsDir = path.join(process.cwd(), 'certs');
if (!fs.existsSync(certsDir)) {
  fs.mkdirSync(certsDir, { recursive: true });
}

const keyPath = path.join(certsDir, 'localhost.key');
const crtPath = path.join(certsDir, 'localhost.crt');

// Collect all local IP addresses to add to certificate SAN
const sanList = ['DNS:localhost', 'IP:127.0.0.1', 'IP:0.0.0.0'];
const interfaces = os.networkInterfaces();
for (const name of Object.keys(interfaces)) {
  for (const iface of interfaces[name] || []) {
    if (iface.family === 'IPv4' && !iface.internal) {
      sanList.push(`IP:${iface.address}`);
    }
  }
}

const sanString = sanList.join(',');
console.log('[SSL] Generating SSL Certificate for localhost with SAN:');
console.log('      ' + sanString);

try {
  // Use OpenSSL command to generate a 10-year self-signed certificate
  const cmd = `openssl req -x509 -newkey rsa:2048 -keyout "${keyPath}" -out "${crtPath}" -days 3650 -nodes -subj "/CN=localhost" -addext "subjectAltName=${sanString}"`;
  execSync(cmd, { stdio: 'inherit' });
  console.log('[SSL] Certificate and Key generated successfully in:');
  console.log('      ' + crtPath);
  console.log('      ' + keyPath);
} catch (err) {
  console.error('[SSL] Failed to generate certificate with openssl:', err.message);
}
