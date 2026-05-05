import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  getContentType
} from '@whiskeysockets/baileys'
import { Boom } from '@hapi/boom'
import pino from 'pino'
import qrcodeTerminal from 'qrcode-terminal'
import path from 'path'
import { fileURLToPath } from 'url'
import { mkdir } from 'fs/promises'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const AUTH_DIR = path.join(__dirname, '..', 'auth_state')
const MAX_MESSAGES_PER_CHAT = 50

function log(msg) {
  process.stderr.write(`[WhatsApp MCP] ${msg}\n`)
}

class WhatsAppClient {
  constructor() {
    this.sock = null
    this.qrCode = null
    this.isConnected = false
    this.reconnectAttempts = 0
    this.maxReconnects = 5
    // In-memory stores
    this.chats = new Map()     // jid -> chat metadata
    this.messages = new Map()  // jid -> Message[]
    this.contacts = new Map()  // jid -> contact
  }

  async connect() {
    await mkdir(AUTH_DIR, { recursive: true })

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
    const { version } = await fetchLatestBaileysVersion()
    log(`Using Baileys v${version.join('.')}`)

    this.sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['WhatsApp MCP', 'Chrome', '120.0.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false
    })

    this.sock.ev.on('creds.update', saveCreds)

    this.sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        this.qrCode = qr
        log('Scan QR code with WhatsApp:')
        qrcodeTerminal.generate(qr, { small: true }, (qrStr) => {
          process.stderr.write(qrStr + '\n')
        })
      }

      if (connection === 'close') {
        const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode
        const loggedOut = statusCode === DisconnectReason.loggedOut
        log(`Connection closed (code ${statusCode})`)
        this.isConnected = false

        if (!loggedOut && this.reconnectAttempts < this.maxReconnects) {
          this.reconnectAttempts++
          const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 30000)
          log(`Reconnecting in ${delay / 1000}s (${this.reconnectAttempts}/${this.maxReconnects})...`)
          setTimeout(() => this.connect(), delay)
        } else if (loggedOut) {
          log('Logged out. Delete auth_state/ and restart to re-link.')
        }
      } else if (connection === 'open') {
        this.isConnected = true
        this.qrCode = null
        this.reconnectAttempts = 0
        log('Connected to WhatsApp!')
      } else if (connection === 'connecting') {
        log('Connecting...')
      }
    })

    this.sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const msg of messages) {
        if (!msg.key?.remoteJid) continue
        const jid = msg.key.remoteJid
        if (!this.messages.has(jid)) this.messages.set(jid, [])
        const chat = this.messages.get(jid)
        chat.push(msg)
        if (chat.length > MAX_MESSAGES_PER_CHAT) chat.shift()

        // Update chat metadata
        this._upsertChat({
          id: jid,
          conversationTimestamp: msg.messageTimestamp,
          unreadCount: msg.key.fromMe ? 0 : (this.chats.get(jid)?.unreadCount || 0) + 1,
          name: this.chats.get(jid)?.name
        })

        if (!msg.key.fromMe && msg.message) {
          const text = this._extractText(msg)
          if (text) log(`Msg from ${msg.pushName || jid.split('@')[0]}: ${text.substring(0, 60)}`)
        }
      }
    })

    this.sock.ev.on('chats.upsert', (chats) => {
      for (const chat of chats) this._upsertChat(chat)
    })

    this.sock.ev.on('chats.update', (updates) => {
      for (const update of updates) {
        if (this.chats.has(update.id)) {
          Object.assign(this.chats.get(update.id), update)
        }
      }
    })

    this.sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts) this.contacts.set(c.id, c)
    })

    this.sock.ev.on('contacts.update', (updates) => {
      for (const u of updates) {
        if (this.contacts.has(u.id)) Object.assign(this.contacts.get(u.id), u)
      }
    })
  }

  _upsertChat(chat) {
    if (!chat.id) return
    const existing = this.chats.get(chat.id) || {}
    this.chats.set(chat.id, { ...existing, ...chat })
  }

  _extractText(msg) {
    if (!msg.message) return null
    const type = getContentType(msg.message)
    switch (type) {
      case 'conversation': return msg.message.conversation
      case 'extendedTextMessage': return msg.message.extendedTextMessage?.text
      case 'imageMessage': return msg.message.imageMessage?.caption || '[Image]'
      case 'videoMessage': return msg.message.videoMessage?.caption || '[Video]'
      case 'audioMessage': return '[Audio message]'
      case 'documentMessage': return `[Document: ${msg.message.documentMessage?.fileName || 'file'}]`
      case 'stickerMessage': return '[Sticker]'
      case 'reactionMessage': return `[Reaction: ${msg.message.reactionMessage?.text}]`
      default: return type ? `[${type}]` : null
    }
  }

  _formatMessage(msg) {
    if (!msg) return null
    return {
      id: msg.key?.id,
      chatId: msg.key?.remoteJid,
      fromMe: msg.key?.fromMe ?? false,
      sender: msg.key?.participant || (msg.key?.fromMe ? 'me' : msg.key?.remoteJid),
      senderName: msg.pushName || null,
      timestamp: msg.messageTimestamp
        ? new Date(Number(msg.messageTimestamp) * 1000).toISOString()
        : null,
      content: this._extractText(msg)
    }
  }

  _formatChat(chat) {
    if (!chat) return null
    const contact = this.contacts.get(chat.id)
    return {
      id: chat.id,
      name: chat.name || contact?.name || contact?.notify || chat.id.split('@')[0],
      unreadCount: chat.unreadCount || 0,
      lastMessageTime: chat.conversationTimestamp
        ? new Date(Number(chat.conversationTimestamp) * 1000).toISOString()
        : null,
      isGroup: chat.id.endsWith('@g.us'),
      pinned: chat.pinned || false
    }
  }

  _toJID(input) {
    if (!input) throw new Error('Phone number or JID is required')
    if (input.includes('@')) return input
    const digits = input.replace(/\D/g, '')
    if (!digits) throw new Error(`Invalid phone number: "${input}"`)
    return `${digits}@s.whatsapp.net`
  }

  _ensureConnected() {
    if (!this.sock || !this.isConnected) {
      const hint = this.qrCode
        ? 'WhatsApp not authenticated yet — scan the QR in the terminal or call whatsapp_request_pairing_code.'
        : 'WhatsApp not connected yet. Server may still be starting up, try again in a moment.'
      throw new Error(hint)
    }
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  async sendMessage(to, text) {
    this._ensureConnected()
    const jid = this._toJID(to)
    const result = await this.sock.sendMessage(jid, { text })
    return { messageId: result?.key?.id, to: jid, text }
  }

  async sendImage(to, imageUrl, caption) {
    this._ensureConnected()
    const jid = this._toJID(to)
    const result = await this.sock.sendMessage(jid, {
      image: { url: imageUrl },
      caption: caption || ''
    })
    return { messageId: result?.key?.id, to: jid }
  }

  async sendDocument(to, documentUrl, filename, mimetype) {
    this._ensureConnected()
    const jid = this._toJID(to)
    const result = await this.sock.sendMessage(jid, {
      document: { url: documentUrl },
      fileName: filename || 'document',
      mimetype: mimetype || 'application/octet-stream'
    })
    return { messageId: result?.key?.id, to: jid }
  }

  async sendReaction(to, messageId, emoji) {
    this._ensureConnected()
    const jid = this._toJID(to)
    await this.sock.sendMessage(jid, {
      react: { text: emoji, key: { remoteJid: jid, id: messageId } }
    })
    return { success: true }
  }

  async setPresence(status) {
    this._ensureConnected()
    await this.sock.sendPresenceUpdate(status)
    return { success: true, status }
  }

  async requestPairingCode(phoneNumber) {
    if (!this.sock) throw new Error('Client not initialized. Restart the server first.')
    if (this.isConnected) throw new Error('Already connected to WhatsApp.')
    const digits = phoneNumber.replace(/\D/g, '')
    if (!digits) throw new Error('Invalid phone number')
    const code = await this.sock.requestPairingCode(digits)
    return code
  }

  getChats(limit = 20) {
    const sorted = [...this.chats.values()]
      .sort((a, b) => Number(b.conversationTimestamp || 0) - Number(a.conversationTimestamp || 0))
      .slice(0, Math.min(limit, 100))
    return sorted.map(c => this._formatChat(c))
  }

  getMessages(chatId, limit = 20) {
    const jid = this._toJID(chatId)
    const msgs = this.messages.get(jid) || []
    return msgs.slice(-Math.min(limit, 100)).map(m => this._formatMessage(m))
  }

  getContacts(limit = 100) {
    return [...this.contacts.values()]
      .slice(0, Math.min(limit, 500))
      .map(c => ({
        id: c.id,
        name: c.name || c.notify || c.id.split('@')[0],
        phone: c.id.split('@')[0],
        isGroup: c.id.endsWith('@g.us')
      }))
  }

  getStatus() {
    return {
      connected: this.isConnected,
      waitingForQR: !!this.qrCode && !this.isConnected,
      reconnectAttempts: this.reconnectAttempts,
      cachedChats: this.chats.size,
      cachedContacts: this.contacts.size,
      message: this.isConnected
        ? 'Connected and ready'
        : this.qrCode
          ? 'Waiting for QR scan — check terminal, or call whatsapp_request_pairing_code'
          : 'Connecting...'
    }
  }
}

export const whatsappClient = new WhatsAppClient()
