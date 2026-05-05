# WhatsApp MCP Server

Servidor MCP para automatizar WhatsApp desde Claude Code.

## Instalación

```bash
cd whatsapp-mcp
npm install
```

## Vinculación inicial (hacer una sola vez)

### Opción A: Código de vinculación (recomendada, sin QR)

```bash
npm run pair -- --pairing-code
```
Ingresa tu número con código de país (ej. `5215512345678`) y sigue las instrucciones en pantalla.

### Opción B: Código QR

```bash
npm run pair
```
Escanea el QR con WhatsApp > Dispositivos vinculados > Vincular dispositivo.

## Configuración en Claude Code

Agrega esto a tu `~/.claude/settings.json` (o `.claude/settings.json` en el proyecto):

```json
{
  "mcpServers": {
    "whatsapp": {
      "command": "node",
      "args": ["/ruta/absoluta/a/whatsapp-mcp/src/index.js"],
      "env": {}
    }
  }
}
```

Reemplaza `/ruta/absoluta/a/` con la ruta real a esta carpeta.

## Herramientas disponibles

| Herramienta | Descripción |
|---|---|
| `whatsapp_get_status` | Verifica el estado de conexión |
| `whatsapp_send_message` | Envía un mensaje de texto |
| `whatsapp_send_image` | Envía una imagen desde una URL |
| `whatsapp_send_reaction` | Reacciona a un mensaje con un emoji |
| `whatsapp_get_chats` | Lista los chats recientes |
| `whatsapp_get_messages` | Obtiene mensajes de un chat |
| `whatsapp_get_contacts` | Lista tus contactos |
| `whatsapp_request_pairing_code` | Obtiene código de vinculación |
| `whatsapp_set_presence` | Cambia tu estado de presencia |

## Ejemplos de uso en Claude

Una vez configurado, puedes decirle a Claude:
- _"Envía un WhatsApp a 5215512345678 con el texto: 'Hola, ya llegué'"_
- _"Muéstrame mis últimos 5 chats de WhatsApp"_
- _"¿Cuáles son mis mensajes no leídos?"_
- _"Envía una imagen a +52 55 1234 5678"_

## Seguridad

- La sesión se guarda en `auth_state/` — **no compartas esta carpeta ni la subas a Git**
- El archivo `.gitignore` ya excluye `auth_state/`
- Este servidor corre localmente en tu máquina; los mensajes no pasan por servidores externos
