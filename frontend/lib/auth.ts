import 'server-only'
import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'
import { sendMail } from '@/lib/mailer'
import { authOptions } from './auth-options'

const HOUR = 3600

export const auth = betterAuth({
  ...authOptions,
  database: pool,
  emailAndPassword: {
    ...authOptions.emailAndPassword,
    requireEmailVerification: true,
    resetPasswordTokenExpiresIn: HOUR,
    // Whoever knew the old password is signed out.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: 'Reset your UpliftCalls password',
        text: `Open this link within one hour to choose a new password:\n\n${url}\n\nIf you did not ask for this, ignore this email.`,
      })
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: HOUR,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: 'Confirm your email for UpliftCalls',
        text: `Open this link within one hour to finish creating your account:\n\n${url}`,
      })
    },
  },
})
