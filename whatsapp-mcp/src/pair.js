#!/usr/bin/env node
/**
 * Interactive script to pair WhatsApp via QR code or pairing code.
 * Run: node src/pair.js
 * This is separate from the MCP server so you can authenticate first.
 */
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import pino from 'pino'
import qrcodeTerminal from 'qrcode-terminal'
import path from 'path'
import { fileURLToPath } from 'url'
import readline from 'readline'
import { mkdir } from 'fs/promises'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const AUTH_DIR = path.join(__dirname, '..', 'auth_state')

function prompt(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(resolve => rl.question(question, ans => { rl.close(); resolve(ans) }))
}

async function main() {
  console.log('='.repeat(50))
  console.log('  WhatsApp MCP - Device Pairing')
  console.log('='.repeat(50))
  console.log()

  await mkdir(AUTH_DIR, { recursive: true })

  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion()

  const usePairingCode = process.argv.includes('--pairing-code')
  let phoneNumber = ''

  if (usePairingCode) {
    phoneNumber = await prompt('Enter your WhatsApp phone number (with country code, digits only): ')
    phoneNumber = phoneNumber.trim().replace(/\D/g, '')
    console.log(`\nUsing phone number: ${phoneNumber}`)
  } else {
    console.log('A QR code will appear below. Scan it with WhatsApp.')
    console.log('Or run: node src/pair.js --pairing-code\n')
  }

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['WhatsApp MCP', 'Chrome', '120.0.0'],
    syncFullHistory: false
  })

  sock.ev.on('creds.update', saveCreds)

  if (usePairingCode && phoneNumber) {
    // Wait a moment for socket to initialize
    await new Promise(r => setTimeout(r, 2000))
    try {
      const code = await sock.requestPairingCode(phoneNumber)
      console.log('\n' + '='.repeat(50))
      console.log(`  PAIRING CODE: ${code}`)
      console.log('='.repeat(50))
      console.log('\nSteps:')
      console.log('1. Open WhatsApp on your phone')
      console.log('2. Settings > Linked Devices > Link a Device')
      console.log('3. Tap "Link with phone number instead"')
      console.log(`4. Enter your number and code: ${code}`)
      console.log('\nWaiting for confirmation...')
    } catch (err) {
      console.error(`Failed to get pairing code: ${err.message}`)
    }
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr && !usePairingCode) {
      console.log('\nScan this QR code with WhatsApp:\n')
      qrcodeTerminal.generate(qr, { small: true })
      console.log('\nWaiting for scan...')
    }

    if (connection === 'open') {
      console.log('\n✓ WhatsApp connected successfully!')
      console.log('✓ Session saved to auth_state/')
      console.log('\nYou can now start the MCP server: npm start')
      process.exit(0)
    }

    if (connection === 'close') {
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
      if (statusCode === DisconnectReason.loggedOut) {
        console.log('\nLogged out. Please try again.')
        process.exit(1)
      }
    }
  })
}

main().catch(err => {
  console.error('Error:', err.message)
  process.exit(1)
})
