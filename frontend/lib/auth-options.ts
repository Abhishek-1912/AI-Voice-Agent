// Shared by the app and db/setup.mjs, so keep the imports here to types only.
import type { BetterAuthOptions } from 'better-auth'

export const authOptions = {
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  user: {
    additionalFields: {
      businessName: { type: 'string', required: true, input: true },
    },
  },
} satisfies BetterAuthOptions
