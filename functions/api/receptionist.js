import handler from '../../api/receptionist.js'
import { adapt } from '../_lib/vercelAdapter.js'

// Pages Function for /api/receptionist (all methods; the handler enforces method rules).
export const onRequest = adapt(handler)
