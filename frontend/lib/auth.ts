import 'server-only'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { twoFactor } from 'better-auth/plugins'
import { pool } from '@/lib/db'
import { sendMail } from '@/lib/mailer'
import { authOptions } from './auth-options'

const HOUR = 3600

export const auth = betterAuth({
  ...authOptions,
  database: pool,
  plugins: [twoFactor({ issuer: 'UpliftCalls' })],
  databaseHooks: {
    session: {
      create: {
        // Every way of signing in makes a session, so a disabled person is stopped here.
        before: async (session) => {
          const { rows } = await pool.query('select 1 from "user" where id = $1 and "disabledAt" is not null', [session.userId])
          if (rows.length) throw new APIError('FORBIDDEN', { message: 'This account is disabled. Please contact support.' })
        },
      },
    },
  },
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      // Turning two-step login on: sessions opened with the password alone are signed out.
      const { session, newSession } = ctx.context
      if (ctx.path === '/two-factor/verify-totp' && session && !session.user.twoFactorEnabled && newSession)
        await pool.query('delete from session where "userId" = $1 and token <> $2', [session.user.id, newSession.session.token])
    }),
  },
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
