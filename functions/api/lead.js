import handler from '../../api/lead.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/lead (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)
