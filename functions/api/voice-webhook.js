import handler from '../../api/voice-webhook.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/voice-webhook (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)
