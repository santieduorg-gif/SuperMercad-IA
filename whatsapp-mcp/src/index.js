#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema
} from '@modelcontextprotocol/sdk/types.js'
import { whatsappClient } from './whatsapp.js'

function log(msg) {
  process.stderr.write(`[WhatsApp MCP] ${msg}\n`)
}

const TOOLS = [
  {
    name: 'whatsapp_get_status',
    description: 'Check WhatsApp connection status. Call this first to verify you are connected.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'whatsapp_send_message',
    description: 'Send a WhatsApp text message to a phone number or group.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Phone number with country code (e.g. "5215512345678") or WhatsApp JID (e.g. "5215512345678@s.whatsapp.net")'
        },
        message: {
          type: 'string',
          description: 'Text message to send'
        }
      },
      required: ['to', 'message']
    }
  },
  {
    name: 'whatsapp_get_chats',
    description: 'Get list of recent WhatsApp chats/conversations.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of chats to return (default: 20, max: 100)'
        }
      }
    }
  },
  {
    name: 'whatsapp_get_messages',
    description: 'Get messages from a specific WhatsApp chat.',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: {
          type: 'string',
          description: 'Phone number or WhatsApp JID of the chat'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of messages to return (default: 20)'
        }
      },
      required: ['chat_id']
    }
  },
  {
    name: 'whatsapp_get_contacts',
    description: 'Get list of WhatsApp contacts.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of contacts to return (default: 100)'
        }
      }
    }
  },
  {
    name: 'whatsapp_request_pairing_code',
    description: 'Request a pairing code to link WhatsApp without scanning a QR code. Use this if you cannot scan the QR. Enter the returned code in WhatsApp > Linked Devices > Link a Device > Link with phone number.',
    inputSchema: {
      type: 'object',
      properties: {
        phone_number: {
          type: 'string',
          description: 'Your WhatsApp phone number with country code, digits only (e.g. "5215512345678")'
        }
      },
      required: ['phone_number']
    }
  },
  {
    name: 'whatsapp_send_image',
    description: 'Send an image via WhatsApp from a URL.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Phone number with country code or WhatsApp JID'
        },
        image_url: {
          type: 'string',
          description: 'Public URL of the image to send'
        },
        caption: {
          type: 'string',
          description: 'Optional caption for the image'
        }
      },
      required: ['to', 'image_url']
    }
  },
  {
    name: 'whatsapp_send_reaction',
    description: 'React to a WhatsApp message with an emoji.',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: {
          type: 'string',
          description: 'Phone number or JID of the chat'
        },
        message_id: {
          type: 'string',
          description: 'ID of the message to react to'
        },
        emoji: {
          type: 'string',
          description: 'Emoji to react with (e.g. "👍", "❤️", "😂")'
        }
      },
      required: ['chat_id', 'message_id', 'emoji']
    }
  },
  {
    name: 'whatsapp_set_presence',
    description: 'Set your WhatsApp presence status.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['available', 'unavailable', 'composing', 'recording', 'paused'],
          description: 'Presence status to set'
        }
      },
      required: ['status']
    }
  }
]

async function handleTool(name, args) {
  switch (name) {
    case 'whatsapp_get_status': {
      const status = whatsappClient.getStatus()
      return JSON.stringify(status, null, 2)
    }

    case 'whatsapp_send_message': {
      const result = await whatsappClient.sendMessage(args.to, args.message)
      return `Message sent successfully!\nTo: ${result.to}\nMessage: "${result.text}"\nID: ${result.messageId}`
    }

    case 'whatsapp_get_chats': {
      const limit = Math.min(args?.limit || 20, 100)
      const chats = whatsappClient.getChats(limit)
      if (chats.length === 0) {
        return 'No chats found yet. Chats load after receiving or sending messages.'
      }
      return JSON.stringify(chats, null, 2)
    }

    case 'whatsapp_get_messages': {
      const limit = Math.min(args?.limit || 20, 100)
      const messages = whatsappClient.getMessages(args.chat_id, limit)
      if (messages.length === 0) {
        return 'No messages found for this chat. Messages appear after they are sent or received during this session.'
      }
      return JSON.stringify(messages, null, 2)
    }

    case 'whatsapp_get_contacts': {
      const limit = Math.min(args?.limit || 100, 500)
      const contacts = whatsappClient.getContacts(limit)
      if (contacts.length === 0) {
        return 'No contacts loaded yet. Contacts sync after connecting.'
      }
      return JSON.stringify(contacts, null, 2)
    }

    case 'whatsapp_request_pairing_code': {
      const code = await whatsappClient.requestPairingCode(args.phone_number)
      return [
        `Pairing code: ${code}`,
        '',
        'Steps to link:',
        '1. Open WhatsApp on your phone',
        '2. Go to Settings > Linked Devices',
        '3. Tap "Link a Device"',
        '4. Tap "Link with phone number instead"',
        `5. Enter your number and the code: ${code}`,
      ].join('\n')
    }

    case 'whatsapp_send_image': {
      const result = await whatsappClient.sendImage(args.to, args.image_url, args.caption)
      return `Image sent successfully! ID: ${result.messageId}`
    }

    case 'whatsapp_send_reaction': {
      await whatsappClient.sendReaction(args.chat_id, args.message_id, args.emoji)
      return `Reaction ${args.emoji} sent to message ${args.message_id}`
    }

    case 'whatsapp_set_presence': {
      const result = await whatsappClient.setPresence(args.status)
      return `Presence set to: ${args.status}`
    }

    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

async function main() {
  log('Starting server...')

  // Connect to WhatsApp in background (non-blocking)
  whatsappClient.connect().catch(err => {
    log(`WhatsApp connection error: ${err.message}`)
  })

  const server = new Server(
    { name: 'whatsapp-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } }
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params
    log(`Tool called: ${name}`)

    try {
      const text = await handleTool(name, args)
      return { content: [{ type: 'text', text }] }
    } catch (error) {
      log(`Tool error (${name}): ${error.message}`)
      return {
        content: [{ type: 'text', text: `Error: ${error.message}` }],
        isError: true
      }
    }
  })

  const transport = new StdioServerTransport()
  await server.connect(transport)
  log('MCP server ready. Waiting for WhatsApp connection...')
}

main().catch(err => {
  process.stderr.write(`Fatal error: ${err.message}\n${err.stack}\n`)
  process.exit(1)
})
